import Foundation
import Capacitor
import WidgetKit

/// window.Capacitor.Plugins.TrailriseWidget.update({data: "<json>"}) from native.js.
@objc(TrailriseWidgetPlugin)
public class TrailriseWidgetPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "TrailriseWidgetPlugin"
    public let jsName = "TrailriseWidget"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise)
    ]

    private let maxBytes = 64 * 1024

    @objc func update(_ call: CAPPluginCall) {
        guard let json = call.getString("data"), !json.isEmpty else {
            call.reject("No widget data was sent.")
            return
        }
        guard json.utf8.count <= maxBytes else {
            call.reject("The widget data is too large.")
            return
        }
        WidgetStore.save(json)
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }
}
