package com.trailrise.app.widget;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.text.TextPaint;
import android.text.TextUtils;

import java.util.List;

/**
 * Draws the three widgets into bitmaps. Colours and words follow docs/architecture.md.
 * Everything is drawn in pixels: `s` is pixels per dp.
 */
final class WidgetRenderer {

    // Light palette
    private static final int L_SKY_TOP = 0xffff9b78, L_SKY_BOTTOM = 0xffffdcc0, L_SUN = 0xfffff3d6;
    private static final int[] L_RIDGES = {0xfff4b8a2, 0xffdb968e, 0xff7c5f6f, 0xff46566a, 0xff1f4a56, 0xff0c3239};
    private static final int L_PAGE = 0xfff1f8f7, L_INK = 0xff0c2f36, L_BUTTON = 0xff0f5560, L_ACCENT = 0xffc8371b;
    private static final int L_ROAD = 0xfff3dcb4, L_ROAD_EDGE = 0xffd9b684;

    // Dark palette
    private static final int D_SKY_TOP = 0xff0a1c33, D_SKY_BOTTOM = 0xff2c6076, D_MOON = 0xfff3f6e8;
    private static final int[] D_RIDGES = {0xff3d6b7c, 0xff315a6b, 0xff264b5b, 0xff1c3d4b, 0xff143039, 0xff0d252d};
    private static final int D_PAGE = 0xff071a1f, D_INK = 0xffe9f4f2, D_BUTTON = 0xff8fd6cf, D_ACCENT = 0xffff8f70;
    private static final int D_ROAD = 0xff2d5560, D_ROAD_EDGE = 0xff1c3c45;

    // Shared
    private static final int GOLD = 0xffffc93a;

    private final float s;
    private final boolean dark;
    private final int page, ink, button, accent, road, roadEdge;

    WidgetRenderer(float pixelsPerDp, boolean dark) {
        this.s = pixelsPerDp;
        this.dark = dark;
        this.page = dark ? D_PAGE : L_PAGE;
        this.ink = dark ? D_INK : L_INK;
        this.button = dark ? D_BUTTON : L_BUTTON;
        this.accent = dark ? D_ACCENT : L_ACCENT;
        this.road = dark ? D_ROAD : L_ROAD;
        this.roadEdge = dark ? D_ROAD_EDGE : L_ROAD_EDGE;
    }

    private static Bitmap newBitmap(int w, int h) {
        return Bitmap.createBitmap(Math.max(1, w), Math.max(1, h), Bitmap.Config.ARGB_8888);
    }

    private int muted() {
        return (ink & 0x00ffffff) | 0x99000000;
    }

    /* ------------------------------------------------------------------ Today */

    Bitmap today(WidgetData.Day day, String dateLabel, int w, int h) {
        Bitmap bmp = newBitmap(w, h);
        Canvas c = new Canvas(bmp);
        c.drawColor(page);

        float band = clamp(h * 0.38f, 40 * s, 92 * s);
        // Sky band with the sun rising by today's progress.
        c.save();
        c.clipRect(0, 0, w, band);
        float p = day.total > 0 ? day.done / (float) day.total : 0f;
        if (day.needsPlan) p = 0f;
        skyBackground(c, w, band);
        sun(c, w * 0.82f, lerp(band * 1.05f, band * 0.22f, p), band * 0.20f, p);
        ridges(c, w, band, 0.80f, 1, 0.10f);
        c.restore();

        float pad = 12 * s;
        paint(c, dateLabel, pad, 14 * s, 11 * s, dark ? D_INK : L_INK, false, 0.85f);
        String head;
        if (day.needsPlan) head = "Open Trailrise";
        else if (day.total == 0) head = "No tasks yet";
        else head = day.done + " of " + day.total + " done";
        float headSize = day.needsPlan ? 13 * s : 17 * s;
        paint(c, ellipsize(head, headSize, true, w * 0.62f), pad, band * 0.66f, headSize, ink, true, 1f);

        // Body: rows with done circles.
        float rowH = 18 * s;
        float y0 = band + 8 * s;
        float rowsArea = h - y0 - 6 * s;
        int rows = (int) Math.floor(rowsArea / rowH);
        if (day.needsPlan || day.total == 0 || day.tasks.isEmpty()) {
            String msg;
            if (day.needsPlan) msg = "Open the app to plan today.";
            else if (day.total == 0) msg = "Open Trailrise and add a few things for today.";
            else msg = "Tasks are still loading.";
            drawWrapped(c, msg, pad, y0 + 14 * s, w - 2 * pad, 12 * s, muted(), 2);
        } else {
            listRows(c, day.tasks, day.total, w, y0, rowH, Math.max(rows, 1), pad);
        }
        return bmp;
    }

    private void listRows(Canvas c, List<WidgetData.Task> tasks, int total, int w, float y0,
                          float rowH, int rows, float pad) {
        int shown = Math.min(tasks.size(), rows);
        boolean more = total > shown || tasks.size() > shown;
        int visible = more && shown > 0 ? shown - 1 : shown;
        if (visible < 0) visible = 0;
        float r = 5.5f * s;
        for (int i = 0; i < visible; i++) {
            WidgetData.Task t = tasks.get(i);
            float cy = y0 + i * rowH + rowH / 2f;
            doneCircle(c, pad + r, cy, r, t.done);
            int col = t.done ? muted() : ink;
            String text = ellipsize(t.text, 13 * s, false, w - pad * 2 - 18 * s);
            paint(c, text, pad + 16 * s, cy + 4.5f * s, 13 * s, col, false, 1f);
            if (t.done) {
                float tw = measure(text, 13 * s, false);
                c.drawLine(pad + 16 * s, cy + 0.5f, pad + 16 * s + tw, cy + 0.5f, strokePaint(muted(), 1 * s));
            }
        }
        if (more) {
            int left = total - visible;
            float cy = y0 + visible * rowH + rowH / 2f;
            paint(c, "+" + left + " more in the app", pad, cy + 4.5f * s, 12 * s, muted(), false, 1f);
        }
    }

    private void doneCircle(Canvas c, float cx, float cy, float r, boolean done) {
        if (done) {
            Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
            fill.setColor(button);
            c.drawCircle(cx, cy, r, fill);
            Paint check = strokePaint(page, 1.6f * s);
            check.setStrokeCap(Paint.Cap.ROUND);
            Path p = new Path();
            p.moveTo(cx - r * 0.45f, cy + r * 0.05f);
            p.lineTo(cx - r * 0.1f, cy + r * 0.4f);
            p.lineTo(cx + r * 0.5f, cy - r * 0.35f);
            c.drawPath(p, check);
        } else {
            c.drawCircle(cx, cy, r - 0.8f * s, strokePaint(button, 1.6f * s));
        }
    }

    /* --------------------------------------------------------------- Sunrise */

    Bitmap sunrise(WidgetData.Day day, int w, int h) {
        Bitmap bmp = newBitmap(w, h);
        Canvas c = new Canvas(bmp);
        float p = day.total > 0 ? day.done / (float) day.total : 0f;
        if (day.needsPlan) p = 0f;
        skyBackground(c, w, h);
        float cx = w / 2f;
        float r = Math.min(w, h) * 0.15f;
        sun(c, cx, lerp(h * 0.95f, h * 0.28f, (float) Math.sqrt(p)), r, p);
        ridges(c, w, h, 0.70f, 2, 0.10f);

        float pad = 12 * s;
        String big;
        String small;
        if (day.needsPlan) {
            big = "Open";
            small = "Trailrise to plan";
        } else if (day.total == 0) {
            big = "No tasks";
            small = "yet today";
        } else if (day.done == day.total) {
            big = "All done";
            small = day.total == 1 ? "1 task" : day.total + " tasks";
        } else {
            big = day.done + " of " + day.total;
            small = "done today";
        }
        float bigSize = 24 * s;
            paint(c, ellipsize(big, bigSize, true, w - 2 * pad), pad, pad + bigSize, bigSize, ink, true, 1f);
        paint(c, ellipsize(small, 12 * s, false, w - 2 * pad), pad, pad + bigSize + 14 * s, 12 * s, ink, false, 0.85f);
        return bmp;
    }

    /* ----------------------------------------------------------------- Trail */

    Bitmap trail(WidgetData data, int w, int h) {
        Bitmap bmp = newBitmap(w, h);
        Canvas c = new Canvas(bmp);
        skyBackground(c, w, h);
        ridges(c, w, h, 0.50f, 3, 0.10f);

        float pad = 12 * s;
        float textRight = w - pad;
        WidgetData.Goal g = data.goal;
        float ringR = 0;
        if (g != null) {
            ringR = Math.min(h * 0.26f, 26 * s);
            float rcx = w - pad - ringR;
            float rcy = pad + ringR;
            ring(c, rcx, rcy, ringR, g.pct);
            textRight = rcx - ringR - 8 * s;
        }

        if (g == null) {
            paint(c, ellipsize("Set a goal in Trailrise", 15 * s, true, textRight - pad), pad, pad + 14 * s, 15 * s, ink, true, 1f);
            paint(c, ellipsize("Your road starts there", 12 * s, false, textRight - pad), pad, pad + 32 * s, 12 * s, ink, false, 0.8f);
        } else {
            String title = g.title.isEmpty() ? "Your goal" : g.title;
            paint(c, ellipsize(title, 15 * s, true, textRight - pad), pad, pad + 14 * s, 15 * s, ink, true, 1f);
            String count;
            if (g.of > 0) {
                count = g.n + " of " + g.of + (g.unit.isEmpty() ? "" : " " + g.unit);
            } else {
                count = g.pct + "% there";
            }
            paint(c, ellipsize(count, 12 * s, false, textRight - pad), pad, pad + 32 * s, 12 * s, ink, false, 0.8f);
        }

        // The winding road with milestones.
        float roadTop = h * 0.56f;
        float roadBottom = h * 0.90f;
        if (data.hasMap && data.mapTotal > 0) {
            int total = data.mapTotal;
            int nodes = Math.min(total, 9);
            int reachedNodes = total <= nodes ? data.reached : Math.round(data.reached * nodes / (float) total);
            float[] xs = new float[nodes];
            float[] ys = new float[nodes];
            float left = pad + 8 * s, right = w - pad - 8 * s;
            for (int i = 0; i < nodes; i++) {
                float t = nodes == 1 ? 0.5f : i / (float) (nodes - 1);
                xs[i] = left + (right - left) * t;
                float wave = (float) Math.sin(i * 1.9 + 0.6);
                ys[i] = lerp(roadBottom, roadTop, (wave + 1f) / 2f);
            }
            Path path = smoothPath(xs, ys);
            c.drawPath(path, strokePaint(roadEdge, 9 * s));
            c.drawPath(path, strokePaint(road, 5 * s));
            int current = Math.min(reachedNodes, nodes - 1);
            for (int i = 0; i < nodes; i++) {
                float r = 6.5f * s;
                if (i < reachedNodes) {
                    Paint gold = new Paint(Paint.ANTI_ALIAS_FLAG);
                    gold.setColor(GOLD);
                    c.drawCircle(xs[i], ys[i], r, gold);
                    c.drawCircle(xs[i], ys[i], r, strokePaint(roadEdge, 1.5f * s));
                } else {
                    Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
                    fill.setColor(page);
                    c.drawCircle(xs[i], ys[i], r, fill);
                    c.drawCircle(xs[i], ys[i], r, strokePaint(ink, 1.5f * s));
                }
                if (i == current && reachedNodes < nodes) {
                    c.drawCircle(xs[i], ys[i], r + 4 * s, strokePaint(accent, 2 * s));
                }
            }
        }
        return bmp;
    }

    /* ------------------------------------------------------------ scenery */

    private void skyBackground(Canvas c, float w, float h) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setShader(new LinearGradient(0, 0, 0, h,
                dark ? D_SKY_TOP : L_SKY_TOP, dark ? D_SKY_BOTTOM : L_SKY_BOTTOM, Shader.TileMode.CLAMP));
        c.drawRect(0, 0, w, h, p);
    }

    private void sun(Canvas c, float cx, float cy, float r, float progress) {
        int core = dark ? D_MOON : L_SUN;
        float glowA = 0.25f + 0.35f * progress;
        Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
        glow.setShader(new RadialGradient(cx, cy, r * 2.6f,
                withAlpha(core, glowA), withAlpha(core, 0f), Shader.TileMode.CLAMP));
        c.drawCircle(cx, cy, r * 2.6f, glow);
        Paint disc = new Paint(Paint.ANTI_ALIAS_FLAG);
        disc.setColor(core);
        c.drawCircle(cx, cy, r, disc);
    }

    /**
     * Layered ridges, far to near. `count` layers are used from the list (far ones first),
     * so the band reads as a mountain range. `top` is the fraction of height where the far
     * ridge starts; `amp` is the wave height as a fraction of height.
     */
    private void ridges(Canvas c, float w, float h, float top, int count, float amp) {
        int[] colours = dark ? D_RIDGES : L_RIDGES;
        int n = colours.length;
        int from = Math.max(0, n - count * 2);
        int used = n - from;
        for (int k = 0; k < used; k++) {
            int idx = from + k;
            float frac = used <= 1 ? 1f : k / (float) (used - 1);
            float base = h * (top + (1f - top) * frac);
            float a = h * amp * (0.6f + 0.6f * frac);
            float phase = idx * 1.7f;
            Path p = new Path();
            p.moveTo(0, h);
            int steps = 48;
            for (int i = 0; i <= steps; i++) {
                float x = w * i / steps;
                float t = (float) (i / (double) steps * Math.PI * 2.0);
                float y = base - a * (0.55f * (float) Math.sin(1.3f * t + phase)
                        + 0.35f * (float) Math.sin(2.9f * t + phase * 0.6f) + 0.15f);
                p.lineTo(x, y);
            }
            p.lineTo(w, h);
            p.close();
            Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
            paint.setColor(colours[idx]);
            c.drawPath(p, paint);
        }
    }

    /* ------------------------------------------------------------- helpers */

    private void ring(Canvas c, float cx, float cy, float r, int pct) {
        float stroke = 4.5f * s;
        RectF box = new RectF(cx - r + stroke / 2, cy - r + stroke / 2, cx + r - stroke / 2, cy + r - stroke / 2);
        Paint track = strokePaint(ink, stroke);
        track.setAlpha(60);
        c.drawArc(box, 0, 360, false, track);
        if (pct > 0) {
            c.drawArc(box, -90, 360f * Math.min(100, pct) / 100f, false, strokePaint(accent, stroke));
        }
        paint(c, pct + "%", cx, cy + 4 * s, 11 * s, ink, true, 1f, Paint.Align.CENTER);
    }

    private Path smoothPath(float[] xs, float[] ys) {
        Path p = new Path();
        p.moveTo(xs[0] - 10 * s, ys[0] + 4 * s);
        p.lineTo(xs[0], ys[0]);
        for (int i = 1; i < xs.length; i++) {
            float mx = (xs[i - 1] + xs[i]) / 2f;
            float my = (ys[i - 1] + ys[i]) / 2f;
            p.quadTo(xs[i - 1], ys[i - 1], mx, my);
        }
        p.lineTo(xs[xs.length - 1], ys[xs.length - 1]);
        p.lineTo(xs[xs.length - 1] + 10 * s, ys[xs.length - 1] - 4 * s);
        return p;
    }

    private Paint strokePaint(int colour, float width) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(width);
        p.setColor(colour);
        return p;
    }

    private static int withAlpha(int colour, float a) {
        return Color.argb(Math.round(255 * Math.max(0f, Math.min(1f, a))),
                Color.red(colour), Color.green(colour), Color.blue(colour));
    }

    private static float lerp(float a, float b, float t) {
        return a + (b - a) * t;
    }

    private static float clamp(float v, float lo, float hi) {
        return Math.max(lo, Math.min(hi, v));
    }

    private TextPaint textPaint(float size, boolean bold, int colour) {
        TextPaint p = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        p.setTextSize(size);
        p.setTypeface(Typeface.create(bold ? "sans-serif-medium" : "sans-serif", Typeface.NORMAL));
        p.setColor(colour);
        return p;
    }

    private float measure(String text, float size, boolean bold) {
        return textPaint(size, bold, ink).measureText(text);
    }

    private String ellipsize(String text, float size, boolean bold, float maxWidth) {
        if (text == null) return "";
        CharSequence out = TextUtils.ellipsize(text, textPaint(size, bold, ink), Math.max(4 * s, maxWidth),
                TextUtils.TruncateAt.END);
        return out.toString();
    }

    private void paint(Canvas c, String text, float x, float y, float size, int colour, boolean bold, float alpha) {
        paint(c, text, x, y, size, colour, bold, alpha, Paint.Align.LEFT);
    }

    private void paint(Canvas c, String text, float x, float y, float size, int colour, boolean bold,
                       float alpha, Paint.Align align) {
        TextPaint p = textPaint(size, bold, colour);
        p.setTextAlign(align);
        p.setAlpha(Math.round(255 * alpha));
        c.drawText(text, x, y, p);
    }

    private void drawWrapped(Canvas c, String text, float x, float y, float maxW, float size, int colour, int maxLines) {
        TextPaint p = textPaint(size, false, colour);
        android.text.StaticLayout layout = android.text.StaticLayout.Builder
                .obtain(text, 0, text.length(), p, (int) Math.max(1, maxW))
                .setMaxLines(maxLines)
                .setEllipsize(TextUtils.TruncateAt.END)
                .setLineSpacing(0, 1.1f)
                .build();
        c.save();
        c.translate(x, y - size);
        layout.draw(c);
        c.restore();
    }
}
