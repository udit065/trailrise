package com.trailrise.app;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.trailrise.app.widget.WidgetData;
import com.trailrise.app.widget.WidgetUpdater;

/** window.Capacitor.Plugins.TrailriseWidget.update({data: "<json>"}) from native.js. */
@CapacitorPlugin(name = "TrailriseWidget")
public class TrailriseWidgetPlugin extends Plugin {

    private static final int MAX_JSON = 64 * 1024;

    @PluginMethod
    public void update(PluginCall call) {
        String json = call.getString("data");
        if (json == null || json.isEmpty()) {
            call.reject("No widget data was sent.");
            return;
        }
        if (json.length() > MAX_JSON) {
            call.reject("The widget data is too large.");
            return;
        }
        WidgetData.save(getContext(), json);
        WidgetUpdater.updateAll(getContext());
        call.resolve(new JSObject());
    }
}
