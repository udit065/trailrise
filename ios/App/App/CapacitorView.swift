import SwiftUI
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> TrailriseViewController {
        TrailriseViewController()
    }

    public func updateUIViewController(_ vc: TrailriseViewController, context: Context) {}
}

/// Registers the Trailrise plugin before the web view loads.
public class TrailriseViewController: CAPBridgeViewController {
    open override func capacitorDidLoad() {
        bridge?.registerPluginInstance(TrailriseWidgetPlugin())
    }
}
