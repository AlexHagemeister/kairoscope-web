import UIKit

@main
final class App: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let scene = UISceneConfiguration(name: nil, sessionRole: session.role)
        scene.delegateClass = Scene.self
        return scene
    }
}

final class Scene: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.backgroundColor = Look.ground
        self.window = window
        open()
        window.makeKeyAndVisible()
    }
    func sceneWillEnterForeground(_ scene: UIScene) { if window?.rootViewController is Unread { open() } }

    /// To go on with what could not be read would show an empty line to someone who has a full one.
    private func open() {
        let place = URL.applicationSupportDirectory
        do { window?.rootViewController = Screen(store: try Store(place.appending(path: "Kairoscope"), before: place.appending(path: "Line"))) } catch {
            NSLog("What is kept here could not be opened: \(error)")
            window?.rootViewController = Unread()
        }
    }
}

/// In place of the line, when what is kept could not be read. Nothing is touched then. It is tried again each time they come back.
final class Unread: UIViewController {
    private let words = UILabel()
    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Look.ground
        words.numberOfLines = 0
        words.attributedText = Look.words("Your line could not be read just now. Nothing was erased. If this phone is full, make some room, and come back.", Look.cormorant(21, 500, italic: true), Look.label, lineHeight: 29)
        view.addSubview(words)
    }
    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        words.frame = view.bounds.insetBy(dx: 40, dy: 120)
    }
}
