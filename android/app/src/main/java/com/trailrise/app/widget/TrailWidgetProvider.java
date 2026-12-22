package com.trailrise.app.widget;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;

public class TrailWidgetProvider extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) WidgetUpdater.updateOne(context, mgr, id, WidgetUpdater.KIND_TRAIL);
        WidgetUpdater.scheduleMidnight(context);
    }
}
