package com.trailrise.app.widget;

import android.app.Activity;
import android.graphics.Bitmap;
import android.os.Bundle;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.util.Date;

/**
 * DEBUG ONLY. Renders every widget state in light and dark to PNG files in
 * Android/data/com.trailrise.app/files/previews, so the pictures can be checked on a device.
 * Start with: adb shell am start -n com.trailrise.app/.widget.WidgetPreviewActivity
 */
public class WidgetPreviewActivity extends Activity {

    private static final String TAG = "TrailrisePreview";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        File dir = new File(getExternalFilesDir(null), "previews");
        dir.mkdirs();
        try {
            render(dir);
        } catch (Exception e) {
            Log.e(TAG, "preview failed", e);
        }
        finish();
    }

    private void render(File dir) throws Exception {
        Date now = new Date();
        String today = WidgetData.key(now, 0);
        String yesterday = WidgetData.key(now, -1);
        float scale = 2f;

        for (boolean dark : new boolean[]{false, true}) {
            String suffix = dark ? "-dark" : "-light";
            WidgetRenderer r = new WidgetRenderer(scale, dark);

            // Today
            save(dir, "today-normal" + suffix, r.today(day(json(today, 2, 4, null, "Read 12 books", 5, 12, 11)), "Tue 22 Dec", 500, 220));
            save(dir, "today-alldone" + suffix, r.today(day(json(today, 3, 3, null, "Read 12 books", 5, 12, 11)), "Tue 22 Dec", 500, 220));
            save(dir, "today-empty" + suffix, r.today(day(json(today, 0, 0, null, "Read 12 books", 5, 12, 11)), "Tue 22 Dec", 500, 220));
            save(dir, "today-never" + suffix, r.today(day("{}"), "Tue 22 Dec", 500, 220));
            save(dir, "today-long" + suffix, r.today(day(json(today, 1, 6, "Call the dentist about the appointment next Thursday afternoon", "Read 12 books", 5, 12, 11)), "Tue 22 Dec", 500, 220));
            save(dir, "today-rollover" + suffix, r.today(day(json(yesterday, 0, 0, null, "Read 12 books", 5, 12, 11)), "Wed 23 Dec", 500, 220));
            save(dir, "today-many" + suffix, r.today(day(json(today, 2, 6, null, "Read 12 books", 5, 12, 11)), "Tue 22 Dec", 500, 220));

            // Sunrise
            save(dir, "sunrise-normal" + suffix, r.sunrise(day(json(today, 2, 4, null, null, 0, 0, 0)), 220, 220));
            save(dir, "sunrise-alldone" + suffix, r.sunrise(day(json(today, 4, 4, null, null, 0, 0, 0)), 220, 220));
            save(dir, "sunrise-never" + suffix, r.sunrise(day("{}"), 220, 220));
            save(dir, "sunrise-empty" + suffix, r.sunrise(day(json(today, 0, 0, null, null, 0, 0, 0)), 220, 220));

            // Trail
            save(dir, "trail-normal" + suffix, r.trail(WidgetData.parse(json(today, 2, 4, null, "Read 12 books", 5, 12, 11)), 500, 220));
            save(dir, "trail-nogoal" + suffix, r.trail(WidgetData.parse(json(today, 0, 0, null, null, 0, 0, 0)), 500, 220));
            save(dir, "trail-long" + suffix, r.trail(WidgetData.parse(json(today, 0, 0, null, "Finish the very long reading list for the spring term and the summer term", 7, 9, 11)), 500, 220));
            save(dir, "trail-first" + suffix, r.trail(WidgetData.parse(json(today, 0, 0, null, "Save 500 for the trip", 120, 500, 6)), 500, 220));
        }
        // The real data the app saved on this phone, drawn in each size.
        WidgetData live = WidgetData.load(this);
        WidgetData.Day liveDay = live.today(now);
        WidgetRenderer lr = new WidgetRenderer(2f, false);
        save(dir, "live-today-light", lr.today(liveDay, "Tue 22 Dec", 500, 220));
        save(dir, "live-sunrise-light", lr.sunrise(liveDay, 220, 220));
        save(dir, "live-trail-light", lr.trail(live, 500, 220));
        WidgetRenderer ld = new WidgetRenderer(2f, true);
        save(dir, "live-today-dark", ld.today(liveDay, "Tue 22 Dec", 500, 220));
        save(dir, "live-sunrise-dark", ld.sunrise(liveDay, 220, 220));
        save(dir, "live-trail-dark", ld.trail(live, 500, 220));
        Log.i(TAG, "wrote previews to " + dir.getAbsolutePath());
    }

    private static WidgetData.Day day(String json) throws Exception {
        return WidgetData.parse(json).today(new Date());
    }

    /** Builds a contract-shaped JSON. tasks=0 with total=0 gives an empty day. */
    private static String json(String date, int done, int total, String longTask, String goalTitle,
                               int n, int of, int mapTotal) throws Exception {
        JSONObject o = new JSONObject();
        o.put("date", date);
        o.put("done", done);
        o.put("total", total);
        JSONArray tasks = new JSONArray();
        String[] names = {"Call home", "Pay the water bill", "Draft the cover letter", "Walk 20 minutes", "Buy groceries", "Water the plants"};
        int shown = Math.min(total, 6);
        for (int i = 0; i < shown; i++) {
            JSONObject t = new JSONObject();
            String text = names[i % names.length];
            if (i == 0 && longTask != null) text = longTask;
            t.put("t", text);
            t.put("done", i < done);
            tasks.put(t);
        }
        o.put("tasks", tasks);
        if (goalTitle != null) {
            JSONObject g = new JSONObject();
            g.put("t", goalTitle);
            g.put("n", n);
            g.put("of", of);
            g.put("unit", goalTitle.startsWith("Save") ? "" : "books");
            g.put("pct", of > 0 ? Math.round(n * 100f / of) : 0);
            o.put("goal", g);
        } else {
            o.put("goal", JSONObject.NULL);
        }
        JSONObject map = new JSONObject();
        map.put("reached", mapTotal > 0 ? Math.min(3, mapTotal) : 0);
        map.put("total", mapTotal);
        o.put("map", map);
        JSONArray tomorrow = new JSONArray();
        JSONObject t1 = new JSONObject();
        t1.put("t", "Buy groceries");
        t1.put("done", false);
        tomorrow.put(t1);
        o.put("tomorrow", tomorrow);
        return o.toString();
    }

    private static void save(File dir, String name, Bitmap bmp) throws Exception {
        File f = new File(dir, name + ".png");
        try (FileOutputStream out = new FileOutputStream(f)) {
            bmp.compress(Bitmap.CompressFormat.PNG, 100, out);
        }
        Log.i(TAG, "saved " + f.getName() + " " + bmp.getWidth() + "x" + bmp.getHeight());
    }
}
