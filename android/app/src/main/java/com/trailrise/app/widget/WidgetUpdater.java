package com.trailrise.app.widget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.os.Bundle;
import android.util.DisplayMetrics;
import android.widget.RemoteViews;

import com.trailrise.app.MainActivity;
import com.trailrise.app.R;

import java.util.Calendar;
import java.util.Date;

/**
 * Draws every Trailrise widget from the saved data and pushes it to the launcher.
 * Also keeps one inexact alarm for the next midnight, so the widgets roll over to the
 * new day without polling (no periodic updates: updatePeriodMillis is 0).
 */
public final class WidgetUpdater {

    static final int KIND_TODAY = 0;
    static final int KIND_SUNRISE = 1;
    static final int KIND_TRAIL = 2;

    static final String ACTION_REFRESH = "com.trailrise.app.widget.REFRESH";
    private static final int MIDNIGHT_REQUEST = 4100;
    /** Largest side of a widget bitmap in pixels per dp: keeps RemoteViews small. */
    private static final float MAX_SCALE = 2.0f;

    private WidgetUpdater() {
    }

    /** Re-draw all widgets of every kind. */
    public static void updateAll(Context context) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(context);
        update(context, mgr, KIND_TODAY);
        update(context, mgr, KIND_SUNRISE);
        update(context, mgr, KIND_TRAIL);
        scheduleMidnight(context);
    }

    static void update(Context context, AppWidgetManager mgr, int kind) {
        Class<?> provider = providerFor(kind);
        int[] ids = mgr.getAppWidgetIds(new android.content.ComponentName(context, provider));
        for (int id : ids) {
            updateOne(context, mgr, id, kind);
        }
    }

    static void updateOne(Context context, AppWidgetManager mgr, int id, int kind) {
        Bundle opts = mgr.getAppWidgetOptions(id);
        int[] px = sizePx(context, opts, kind);
        float scale = scaleFor(context);
        boolean dark = isNight(context);

        WidgetRenderer renderer = new WidgetRenderer(scale, dark);
        WidgetData data = WidgetData.load(context);
        Date now = new Date();
        WidgetData.Day day = data.today(now);

        Bitmap bmp;
        switch (kind) {
            case KIND_TODAY:
                bmp = renderer.today(day, dateLabel(now), px[0], px[1]);
                break;
            case KIND_SUNRISE:
                bmp = renderer.sunrise(day, px[0], px[1]);
                break;
            default:
                bmp = renderer.trail(data, px[0], px[1]);
                break;
        }

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_image);
        views.setImageViewBitmap(R.id.widget_image, bmp);
        views.setOnClickPendingIntent(R.id.widget_image, openAppIntent(context, kind));
        mgr.updateAppWidget(id, views);
    }

    /** Width and height in pixels, for the orientation the phone is in right now. */
    private static int[] sizePx(Context context, Bundle opts, int kind) {
        float scale = scaleFor(context);
        boolean portrait = context.getResources().getConfiguration().orientation
                != Configuration.ORIENTATION_LANDSCAPE;
        int wDp;
        int hDp;
        if (opts == null) {
            wDp = kind == KIND_SUNRISE ? 110 : 250;
            hDp = 110;
        } else if (portrait) {
            wDp = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 110);
            hDp = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 110);
        } else {
            wDp = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 250);
            hDp = opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 110);
        }
        return new int[]{Math.round(wDp * scale), Math.round(hDp * scale)};
    }

    private static float scaleFor(Context context) {
        DisplayMetrics dm = context.getResources().getDisplayMetrics();
        return Math.min(dm.density, MAX_SCALE);
    }

    static boolean isNight(Context context) {
        int mode = context.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        return mode == Configuration.UI_MODE_NIGHT_YES;
    }

    private static String dateLabel(Date now) {
        return new java.text.SimpleDateFormat("EEE d MMM", java.util.Locale.getDefault()).format(now);
    }

    static Class<?> providerFor(int kind) {
        switch (kind) {
            case KIND_TODAY:
                return TodayWidgetProvider.class;
            case KIND_SUNRISE:
                return SunriseWidgetProvider.class;
            default:
                return TrailWidgetProvider.class;
        }
    }

    static PendingIntent openAppIntent(Context context, int kind) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction(Intent.ACTION_MAIN);
        intent.addCategory(Intent.CATEGORY_LAUNCHER);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, 4200 + kind, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /**
     * One inexact alarm at about 00:05 local time, so the day rolls over even if nobody
     * opens the phone. Inexact alarms batch with other work, so this costs almost nothing.
     */
    static void scheduleMidnight(Context context) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Calendar next = Calendar.getInstance();
        next.add(Calendar.DAY_OF_YEAR, 1);
        next.set(Calendar.HOUR_OF_DAY, 0);
        next.set(Calendar.MINUTE, 5);
        next.set(Calendar.SECOND, 0);
        next.set(Calendar.MILLISECOND, 0);
        Intent intent = new Intent(context, WidgetRefreshReceiver.class).setAction(ACTION_REFRESH);
        PendingIntent pi = PendingIntent.getBroadcast(context, MIDNIGHT_REQUEST, intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        // Same request code every time: the new alarm replaces the old one, never duplicates.
        am.set(AlarmManager.RTC, next.getTimeInMillis(), pi);
    }
}
