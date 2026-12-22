package com.trailrise.app.widget;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;

public class TodayWidgetProvider extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) WidgetUpdater.updateOne(context, mgr, id, WidgetUpdater.KIND_TODAY);
        WidgetUpdater.scheduleMidnight(context);
    }
}
