import Capacitor

/// Capacitor's bridge view controller, plus the plugins that live in the
/// app target rather than in a package.
///
/// `capacitorDidLoad()` runs after the bridge exists and BEFORE the web view
/// loads its first page, and registering there adds the plugin's script at
/// document start — so the page finds `ReckleyWidget` from its first line,
/// on the remote site as on a bundled one. `Main.storyboard` names this class.
class ReckleyBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(ReckleyWidgetPlugin())
        bridge?.registerPluginInstance(ReckleyBankReturnPlugin())
        bridge?.registerPluginInstance(ReckleyAppLockPlugin())
    }

    /// A return that arrived before there was a web view to show it in.
    private var waitingReturn: URL?

    override func viewDidLoad() {
        super.viewDidLoad()
        if let url = waitingReturn {
            waitingReturn = nil
            takeBankReturn(url)
        }
    }

    /// Show the callback page for a bank's return. Anything else is ignored.
    func takeBankReturn(_ url: URL) {
        guard let webView, let site = bridge?.config.serverURL else {
            waitingReturn = url
            return
        }
        guard let page = BankReturn.page(for: url, on: site) else { return }
        webView.load(URLRequest(url: page))
    }
}
