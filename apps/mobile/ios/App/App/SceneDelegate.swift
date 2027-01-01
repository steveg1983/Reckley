import UIKit

/**
 * The scene lifecycle, which the iOS 27 SDK REQUIRES.
 *
 * Capacitor's template still ships the pre-scene shape — `@UIApplicationMain`,
 * a `window` on the AppDelegate, `UIMainStoryboardFile` in Info.plist — and
 * UIKit now traps that at launch rather than warning
 * (`NoSceneLifecycleAdoption`, measured 25 Aug 2026: EXC_BREAKPOINT before
 * the first frame). The scene manifest in Info.plist names the Main
 * storyboard, so UIKit instantiates Capacitor's bridge view controller into
 * the scene's window itself.
 *
 * What it does do is hear the addresses the app is opened with: under scenes,
 * iOS brings them here and never to the AppDelegate. A bank's return is the only
 * one the app takes (ReckleyBankReturn.swift). It also tells the lock when the
 * app comes and goes (ReckleyAppLock.swift).
 */
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    /// The app was not running: iOS started it with the address.
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        if let scene = scene as? UIWindowScene { AppLock.shared.connect(to: scene) }
        open(connectionOptions.userActivities.first?.webpageURL ?? connectionOptions.urlContexts.first?.url)
    }

    func sceneWillResignActive(_ scene: UIScene) { AppLock.shared.willResignActive() }
    func sceneDidEnterBackground(_ scene: UIScene) { AppLock.shared.didEnterBackground() }
    func sceneDidBecomeActive(_ scene: UIScene) { AppLock.shared.didBecomeActive() }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        open(userActivity.webpageURL)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        open(URLContexts.first?.url)
    }

    private func open(_ url: URL?) {
        guard let url, let app = window?.rootViewController as? ReckleyBridgeViewController else { return }
        app.takeBankReturn(url)
    }
}
