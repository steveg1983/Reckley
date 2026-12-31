import Capacitor
import Foundation

/// A bank sending a person back into the app.
///
/// The page's side, and the reasons, are in `src/services/banking/appReturn.ts`.
/// Two addresses arrive here, both by way of `SceneDelegate`:
///
///     https://www.reckley.co.uk/auth/callback?…   iOS opened the app for it
///     reckley://auth/callback?…                   the button on that page
///
/// ANY APP OR PAGE CAN OPEN A `reckley://` ADDRESS, so only the query is taken
/// from it. Where it goes is always the callback page of the app's own site,
/// and that page's server refuses a code that this account did not ask for.
enum BankReturn {
    static let scheme = "reckley"
    static let path = "/auth/callback"

    /// The page to load for `url`, or nil when it is not a bank's return.
    static func page(for url: URL, on site: URL) -> URL? {
        guard let arrived = URLComponents(url: url, resolvingAgainstBaseURL: false),
              let query = arrived.percentEncodedQuery, !query.isEmpty,
              var page = URLComponents(url: site, resolvingAgainstBaseURL: false) else { return nil }

        let fromButton = arrived.scheme == scheme && "/\(arrived.host ?? "")\(arrived.path)" == path
        let fromBank = arrived.scheme == "https" && arrived.host == site.host && arrived.path == path
        guard fromButton || fromBank else { return nil }

        page.path = path
        page.percentEncodedQuery = query
        page.fragment = nil
        return page.url
    }
}

/// Registered so that the page can tell this build takes a return, and ask for
/// one. An older build has no such plugin and is never sent one.
@objc(ReckleyBankReturnPlugin)
public class ReckleyBankReturnPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ReckleyBankReturnPlugin"
    public let jsName = "ReckleyBankReturn"
    public let pluginMethods: [CAPPluginMethod] = []
}
