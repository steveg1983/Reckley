import Capacitor
import LocalAuthentication
import UIKit

/// "Lock when I leave the app": Face ID, a fingerprint or the phone's passcode
/// before anything of Reckley's is on screen.
///
/// The page's side is `src/services/appLock/appLock.ts`. The session stays
/// signed in behind the lock, so two things are done here and not on the page:
///
/// THE COVER IS A WINDOW OF ITS OWN, above the app's. A view inside the app's
/// window would sit under a share sheet or the camera. It goes up as the app
/// stops being active, because iOS takes the app switcher's picture after that,
/// and it is up before the first page loads when the app is started.
///
/// WHETHER TO LOCK IS KEPT BY THE APP. The page is fetched from the network and
/// arrives after there would already be something to hide.
///
/// The cover goes up every time the app is left. Coming back within
/// `grace` seconds takes it down without asking, as "sign out when I leave"
/// allows; but only when the app was unlocked when it was left.
final class AppLock {
    static let shared = AppLock()

    private enum Key {
        static let enabled = "appLock.enabled"
        static let signedIn = "appLock.signedIn"
    }
    private static let grace: TimeInterval = 30

    private let store = UserDefaults.standard
    private weak var scene: UIWindowScene?
    private var window: UIWindow?
    /// What the cover is over, and had the keyboard.
    private weak var covered: UIWindow?
    private var locked = false
    /// "Sign out" was pressed on the cover, and the page is doing it.
    private var signingOut = false
    private var leftAt: TimeInterval?
    private var asking = false
    /// One question by itself for each time the app is opened. Closing Apple's
    /// own sheet makes the app active again, and would otherwise ask for ever.
    private var hasAsked = false

    var onSignOut: (() -> Void)?

    var isEnabled: Bool { store.bool(forKey: Key.enabled) }
    /// Nobody signed in is nothing to hide: the sign-in page asks for itself.
    private var guards: Bool { isEnabled && store.bool(forKey: Key.signedIn) }
    var isLocked: Bool { guards && locked }

    // MARK: The app coming and going

    func connect(to scene: UIWindowScene) {
        self.scene = scene
        // A start is locked: nothing says how long the app was closed.
        locked = guards
        if guards { cover() }
    }

    func willResignActive() {
        if guards { cover() }
    }

    func didEnterBackground() {
        guard guards else { return }
        if !locked { leftAt = Self.now() }
        hasAsked = false
    }

    func didBecomeActive() {
        guard guards else { return uncover() }
        if let leftAt {
            self.leftAt = nil
            if Self.now() - leftAt > Self.grace { locked = true }
        }
        guard locked else { return uncover() }
        cover()
        if !hasAsked { unlock() }
    }

    // MARK: What the page asks for

    /// Turned on only by somebody who has just passed the check it will make.
    func enable(_ done: @escaping (Bool) -> Void) {
        ask("Lock Reckley when you leave it") { passed in
            if passed {
                self.store.set(true, forKey: Key.signedIn)
                self.store.set(true, forKey: Key.enabled)
                self.locked = false
            }
            done(passed)
        }
    }

    /// Refused while locked: whoever is asking has not shown who they are.
    func disable() -> Bool {
        if isLocked { return false }
        store.set(false, forKey: Key.enabled)
        uncover()
        return true
    }

    func setSignedIn(_ signedIn: Bool) {
        guard signedIn != store.bool(forKey: Key.signedIn) else { return }
        store.set(signedIn, forKey: Key.signedIn)
        if signedIn {
            // Still locked only when the page said "nobody" before anybody had
            // unlocked, and then "somebody". That may be a slow start and not a
            // sign-in, so it is asked.
            if isLocked { cover(); unlock() }
        } else {
            if signingOut { locked = false }
            signingOut = false
            uncover()
        }
    }

    /// What this phone unlocks with, or nil when it has no passcode at all.
    static func method() -> String? {
        let context = LAContext()
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) else { return nil }
        guard context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil) else { return "passcode" }
        switch context.biometryType {
        case .faceID: return "face"
        case .touchID: return "fingerprint"
        default: return "passcode"
        }
    }

    // MARK: The question

    private func ask(_ reason: String, _ done: @escaping (Bool) -> Void) {
        guard !asking else { return done(false) }
        asking = true
        LAContext().evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { passed, _ in
            DispatchQueue.main.async {
                self.asking = false
                done(passed)
            }
        }
    }

    private func unlock() {
        guard !asking else { return }
        hasAsked = true
        ask("Unlock Reckley") { passed in
            guard passed else { return }
            self.locked = false
            // Passed, and left again before the answer came: stay covered.
            if self.scene?.activationState != .background { self.uncover() }
        }
    }

    // MARK: The cover

    private func cover() {
        guard window == nil, let scene else { return }
        scene.windows.forEach { $0.endEditing(true) }
        covered = scene.windows.first { $0.rootViewController is ReckleyBridgeViewController }
        let window = UIWindow(windowScene: scene)
        window.windowLevel = .alert + 1
        window.rootViewController = AppLockViewController(
            onUnlock: { [weak self] in self?.unlock() },
            onSignOut: { [weak self] in self?.signOut() }
        )
        window.accessibilityViewIsModal = true
        // Covered is not only out of sight: VoiceOver read the page's balances
        // from underneath, and a keyboard types into whichever window is key.
        covered?.accessibilityElementsHidden = true
        window.makeKeyAndVisible()
        self.window = window
    }

    /// The page does it. One that cannot (no network) would leave the cover up
    /// with nothing said, so that is said.
    private func signOut() {
        signingOut = true
        onSignOut?()
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in
            guard let self, self.signingOut, self.isLocked else { return }
            self.signingOut = false
            let notice = UIAlertController(
                title: "Not signed out yet",
                message: "Reckley could not sign you out. Check your connection and try again. It is still locked.",
                preferredStyle: .alert
            )
            notice.addAction(UIAlertAction(title: "OK", style: .default))
            self.window?.rootViewController?.present(notice, animated: true)
        }
    }

    private func uncover() {
        guard let window else { return }
        covered?.accessibilityElementsHidden = false
        covered?.makeKey()
        window.isHidden = true
        self.window = nil
    }

    /// Counts on while the phone sleeps, and cannot be moved by changing the time.
    private static func now() -> TimeInterval {
        TimeInterval(clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW)) / 1_000_000_000
    }
}

/// The cover: the lockup, and the two ways on.
private final class AppLockViewController: UIViewController {
    private let onUnlock: () -> Void
    private let onSignOut: () -> Void

    init(onUnlock: @escaping () -> Void, onSignOut: @escaping () -> Void) {
        self.onUnlock = onUnlock
        self.onSignOut = onSignOut
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground

        // The launch screen's own picture, so that starting the app is one
        // screen and not two.
        let splash = UIImageView(image: UIImage(named: "Splash"))
        splash.contentMode = .scaleAspectFill
        splash.clipsToBounds = true
        splash.isAccessibilityElement = true
        splash.accessibilityLabel = "Reckley is locked"

        let unlock = button("Unlock", .filled(), #selector(unlockPressed))
        let signOut = button("Sign out", .plain(), #selector(signOutPressed))
        let buttons = UIStackView(arrangedSubviews: [unlock, signOut])
        buttons.axis = .vertical
        buttons.spacing = 8

        for child in [splash, buttons] {
            child.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(child)
        }
        let safe = view.safeAreaLayoutGuide
        let width = buttons.widthAnchor.constraint(equalTo: safe.widthAnchor, constant: -48)
        width.priority = .defaultHigh
        NSLayoutConstraint.activate([
            splash.topAnchor.constraint(equalTo: view.topAnchor),
            splash.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            splash.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            splash.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            buttons.centerXAnchor.constraint(equalTo: safe.centerXAnchor),
            buttons.bottomAnchor.constraint(equalTo: safe.bottomAnchor, constant: -24),
            buttons.widthAnchor.constraint(lessThanOrEqualToConstant: 360),
            width,
        ])
    }

    private func button(_ title: String, _ style: UIButton.Configuration, _ action: Selector) -> UIButton {
        var style = style
        style.title = title
        style.buttonSize = .large
        let button = UIButton(configuration: style)
        // Reckley's navy, and its reverse in the dark.
        button.tintColor = UIColor { $0.userInterfaceStyle == .dark ? .white : UIColor(red: 0.10, green: 0.14, blue: 0.20, alpha: 1) }
        if title == "Unlock" {
            button.configuration?.baseForegroundColor = UIColor { $0.userInterfaceStyle == .dark ? .black : .white }
        }
        button.addTarget(self, action: action, for: .touchUpInside)
        return button
    }

    @objc private func unlockPressed() { onUnlock() }

    @objc private func signOutPressed() {
        let question = UIAlertController(
            title: "Sign out of Reckley?",
            message: "You will need your passkey or password to get back in. Nothing in your ledger changes.",
            preferredStyle: .alert
        )
        question.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        question.addAction(UIAlertAction(title: "Sign out", style: .destructive) { [onSignOut] _ in onSignOut() })
        present(question, animated: true)
    }
}

/// What the page can ask. The session's end is the page's to do, so "Sign out"
/// on the cover is an event; it is kept until a page is there to hear it, and
/// the cover stays up until that page says nobody is signed in.
@objc(ReckleyAppLockPlugin)
public class ReckleyAppLockPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ReckleyAppLockPlugin"
    public let jsName = "ReckleyAppLock"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "enable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "disable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSignedIn", returnType: CAPPluginReturnPromise),
    ]

    override public func load() {
        AppLock.shared.onSignOut = { [weak self] in
            self?.notifyListeners("signOutRequested", data: [:], retainUntilConsumed: true)
        }
    }

    @objc func status(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve(["enabled": AppLock.shared.isEnabled, "method": AppLock.method() as Any? ?? NSNull()])
        }
    }

    @objc func enable(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            AppLock.shared.enable { call.resolve(["enabled": $0]) }
        }
    }

    @objc func disable(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if AppLock.shared.disable() { call.resolve() } else { call.reject("Reckley is locked") }
        }
    }

    @objc func setSignedIn(_ call: CAPPluginCall) {
        guard let signedIn = call.getBool("signedIn") else { return call.reject("Say whether somebody is signed in") }
        DispatchQueue.main.async {
            AppLock.shared.setSignedIn(signedIn)
            call.resolve()
        }
    }
}
