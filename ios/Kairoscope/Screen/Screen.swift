import UIKit

/// All there is: the line, and what comes up under it or over it. It only puts the parts together and says what one has to do with
/// another: LineView runs the line, Catching adds to it, and Opening shows what is on it.
@MainActor
final class Screen: UIViewController {
    private let line: LineView
    private let catching: Catching
    private let opening: Opening

    init() {
        let shelf = Library()
        let keeper = Keeper(store: Screen.store(), shelf: shelf)
        line = LineView(store: keeper.store)
        catching = Catching(line: line, keeper: keeper, shelf: shelf)
        opening = Opening(line: line, keeper: keeper)
        super.init(nibName: nil, bundle: nil)
    }
    required init?(coder: NSCoder) { fatalError() }
    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    private static func store() -> Store {
        let place = URL.applicationSupportDirectory
        // To go on without it would show an empty line to someone who has a full one.
        do { return try Store(place.appending(path: "Kairoscope"), before: place.appending(path: "Line")) } catch { fatalError("What is kept here could not be opened: \(error)") }
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Look.ground
        for one in [line, catching.panel, catching.offer] { view.addSubview(one) }
        catching.panel.host = self
        line.onTell = { [weak self] what, about in self?.hear(what, about) }
        line.onTouch = { [weak self] in
            guard let self, catching.offer.isTyping else { return }
            catching.offer.leave()
        }
        catching.onSay = { [weak self] in self?.opening.say($0, $1, "") }
        catching.onUndo = { [weak self] in self?.opening.takeOff($0) }
        catching.onProblem = { [weak self] in self?.tell($0, inSettings: $1) }
        opening.onProblem = { [weak self] in self?.tell($0) }
        opening.onWhen = { [weak self] in self?.catching.change($0) }
        opening.onAdd = { [weak self] in self?.catching.add(to: $0) }
        catching.onBack = { [weak self] in self?.opening.comeBack(with: $0) }
        catching.onNews = { [weak self] in self?.opening.lookAgain(at: $0) }

        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(left), name: UIApplication.didEnterBackgroundNotification, object: nil)
        center.addObserver(self, selector: #selector(cameBack), name: UIApplication.willEnterForegroundNotification, object: nil)
        center.addObserver(self, selector: #selector(keyboard), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
        catching.findLost()
        line.show()
    }
    private var hasAppeared = false
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard !hasAppeared else { return }
        hasAppeared = true
        catching.bringIn()
    }

    private func hear(_ what: String, _ about: String) {
        if what == "open" {
            guard catching.isIdle else { return }
            catching.offer.leave()
            opening.open(about, in: view)
        } else { catching.hear(what, about) }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        let size = view.bounds.size
        line.frame = view.bounds
        // By its place and size, since the keyboard moves it.
        catching.offer.bounds.size = CGSize(width: size.width, height: 44)
        catching.offer.center = CGPoint(x: size.width / 2, y: size.height - line.foot - 20)
        catching.panel.frame = CGRect(x: 0, y: line.underRaised, width: size.width, height: size.height - line.underRaised)
        opening.layout(view.bounds)
    }

    /// Something that has to be said, wherever they are by now.
    private func tell(_ words: String, inSettings: Bool = false) {
        let alert = UIAlertController(title: nil, message: words, preferredStyle: .alert)
        if inSettings {
            alert.addAction(UIAlertAction(title: "Settings", style: .default) { _ in
                if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
            })
        }
        alert.addAction(UIAlertAction(title: "OK", style: .cancel))
        (presentedViewController ?? self).present(alert, animated: true)
    }

    @objc private func left() {
        opening.left()
        catching.left()
        line.rest(true)
    }
    @objc private func cameBack() {
        catching.bringIn()
        line.rest(false)
        catching.cameBack()
    }
    @objc private func keyboard(_ note: Notification) {
        guard let end = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect else { return }
        let (offer, panel) = (catching.offer, catching.panel)
        let over = max(0, view.bounds.height - view.convert(end, from: nil).minY)
        let isOver = over > line.foot && offer.isTyping
        UIView.animate(withDuration: note.userInfo?[UIResponder.keyboardAnimationDurationUserInfoKey] as? Double ?? 0.25) {
            offer.transform = isOver ? CGAffineTransform(translationX: 0, y: -(over + 8 - (self.view.bounds.height - offer.center.y - 22))) : .identity
            // The names and pictures are under it, and would show through the words.
            offer.backgroundColor = isOver ? Look.ground.withAlphaComponent(0.9) : .clear
            panel.typed = over
            panel.layoutIfNeeded()
        }
    }
}
