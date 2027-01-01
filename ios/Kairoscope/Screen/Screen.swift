import Network
import UIKit

/// All there is: the line, and what comes up under it or over it. It only puts the parts together and says what one has to do with
/// another: LineView runs the line, Catching adds to it, Opening shows what is on it, and Wheel is the way to one's
/// account, from which more comes onto it.
@MainActor
final class Screen: UIViewController {
    private let line: LineView
    private let catching: Catching
    private let opening: Opening
    private let store: Store
    private let account: Account
    private let fetching: Fetching
    private let wheel: Wheel
    private let network = NWPathMonitor()

    init(store: Store) {
        let shelf = Library()
        let keeper = Keeper(store: store, shelf: shelf)
        self.store = store
        line = LineView(store: keeper.store)
        catching = Catching(line: line, keeper: keeper, shelf: shelf)
        let keys = Keychain()
        account = Account(store: store, server: Kairoscope.here, keys: keys)
        fetching = Fetching(account: account, keys: keys)
        wheel = Wheel(account: account)
        opening = Opening(line: line, keeper: keeper, fetching: fetching)
        super.init(nibName: nil, bundle: nil)
    }
    required init?(coder: NSCoder) { fatalError() }
    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Look.ground
        for one in [line, catching.panel, catching.offer, wheel] { view.addSubview(one) }
        catching.panel.host = self
        line.onTell = { [weak self] what, about in self?.hear(what, about) }
        line.onTouch = { [weak self] in
            guard let self, catching.offer.isTyping else { return }
            catching.offer.leave()
        }
        catching.onSay = { [weak self] in self?.opening.say($0, $1, "") ?? true }
        catching.onProblem = { [weak self] in self?.tell($0, inSettings: $1) }
        opening.onProblem = { [weak self] in self?.tell($0) }
        opening.onTakenOff = { [weak self] in self?.catching.offersBack($0, $1) }
        opening.onWhen = { [weak self] in self?.catching.change($0) }
        opening.onAdd = { [weak self] in self?.catching.add(to: $0) }
        catching.onBack = { [weak self] in self?.opening.comeBack(with: $0, known: $1) }
        catching.onNews = { [weak self] in self?.opening.lookAgain(at: $0) }

        connect()

        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(left), name: UIApplication.didEnterBackgroundNotification, object: nil)
        center.addObserver(self, selector: #selector(cameBack), name: UIApplication.willEnterForegroundNotification, object: nil)
        center.addObserver(self, selector: #selector(keyboard), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
        catching.findLost()
        line.show()
        account.refresh()
        fetching.thin(isStart: true)
    }

    // MARK: what comes from the account

    private func connect() {
        let (line, fetching) = (line, fetching)
        account.onChange = { [weak self] in self?.wheel.show() }
        account.onLine = { [weak self] in
            self?.isStale = true
            self?.tidy()
        }
        account.onLeaving = { [weak self] in
            self?.catching.putAway()
            self?.opening.putAway()
        }
        account.onPerson = { [weak self] in self?.isSomeoneElse() }
        account.onRead = { [weak self] in
            guard let self else { return }
            // Once is now or never: nothing moves under someone who is busy.
            if isToEaseOut == .soon { isToEaseOut = isResting && line.isUntouched(since: cameAt) ? .now : .no }
            tidy()
        }
        fetching.all = { line.core.call("newest")?.toArray() as? [String] ?? [] }
        fetching.wanted = { line.copies.wanted() }
        fetching.onGiveUp = { line.copies.giveUp($0) }
        fetching.onCopy = { [weak self] id, copy in
            line.copies.show(copy, for: id)
            self?.opening.came(copy, of: id)
        }
        line.copies.onMissing = { Task { @MainActor in fetching.wake() } }
        line.onRaise = { [weak self] in self?.wheel.isAway = $0 }
        line.onCover = { [weak self] in self?.wheel.isCovered = $0 }
        wheel.onTouch = { [weak self] in
            self?.catching.offer.leave()
            self?.catching.hear("touched", "")
        }
        catching.onLookedUp = { [weak self] in self?.tidy() }
        // There is a connection again. What is new is read without waiting for the next try, and so are photos.
        network.pathUpdateHandler = { [weak self] path in
            let isThere = path.status == .satisfied
            let isFree = isThere && !path.isExpensive && !path.isConstrained
            Task { @MainActor in
                guard let self else { return }
                let wasFree = self.fetching.isFree
                self.fetching.isFree = isFree
                if isThere && !self.isConnected {
                    self.account.refresh()
                    self.fetching.wakeAnew()
                }
                if isFree && !wasFree { self.fetching.fetchAhead() }
                self.isConnected = isThere
            }
        }
        network.start(queue: .main)
    }
    private var isConnected = true

    /// What was another's is gone at once, before anything else is read. Also where it cannot be read.
    private func isSomeoneElse() {
        fetching.forget()
        line.clear()
        isStale = !line.show()
        line.thin(to: 0)
        isToEaseOut = .no
        if let member = account.member {
            wheel.close()
            cameAt = CACurrentMediaTime()
            let note = "knows that their life came \(member.id)"
            do {
                if try store.note(note) == nil {
                    try store.note(note, "yes")
                    isToEaseOut = .soon
                }
            } catch { NSLog("Whether they were here before could not be told: \(type(of: error))") }
        }
        tidy()
    }
    /// The first time that someone signs in here, the line shows once that their life has come.
    private enum Easing { case no, soon, now }
    private var isToEaseOut = Easing.no
    private var cameAt = 0.0
    /// Nothing is added, looked at, or can still be taken back.
    private var isResting: Bool { catching.isIdle && catching.inTheAir.isEmpty && !catching.offer.isThere && !opening.isOpen }
    /// The line shows something that is not so any more.
    private var isStale = false
    private var tidying: Task<Void, Never>?
    /// Shows what is new, and what is there twice once. It waits while something is added or looked at, or can still be taken back:
    /// those go by the IDs of moments, and nothing moves under a finger.
    private func tidy() {
        guard tidying == nil else { return }
        tidying = Task { [weak self] in
            while let self, !isResting { try? await Task.sleep(for: .seconds(0.5)) }
            guard let self else { return }
            tidying = nil
            do { if try store.joinTwins() { isStale = true } } catch { NSLog("What is there twice could not be told: \(type(of: error))") }
            if isStale { isStale = !line.show() }
            if isStale {
                // Left as it was, and tried again.
                try? await Task.sleep(for: .seconds(5))
                return self.tidy()
            }
            if isToEaseOut == .now {
                isToEaseOut = .no
                line.wasTouched()
                line.core.call("easeOut")
            }
            fetching.fetchAhead()
        }
    }
    private var hasAppeared = false
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if presentedViewController == nil { tellNext() }
        guard !hasAppeared else { return }
        hasAppeared = true
        if store.hasBegunAnew { tell("What was on your line could not be read. It was put aside on this phone, and the line begins anew.") { [store] in store.wasTold() } }
        catching.bringIn()
    }

    private func hear(_ what: String, _ about: String) {
        if what == "open" {
            guard catching.isIdle else { return }
            catching.offer.leave()
            opening.open(about, in: view)
        } else if what == "choose" {
            guard catching.isIdle else { return }
            catching.offer.leave()
            opening.choose(about, in: view, under: line.underHome)
        } else { catching.hear(what, about) }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        let size = view.bounds.size
        line.frame = view.bounds
        // By its place and size, since the keyboard moves it.
        wheel.frame = view.bounds
        catching.offer.bounds.size = CGSize(width: size.width, height: 44)
        catching.offer.center = CGPoint(x: size.width / 2, y: size.height - line.foot - 20)
        catching.panel.frame = CGRect(x: 0, y: line.underRaised, width: size.width, height: size.height - line.underRaised)
        opening.layout(view.bounds)
    }

    /// One after another, since UIKit shows none over one that has another over it already.
    private var tellings: [UIAlertController] = []
    private func tellNext() {
        // Before there is a window UIKit shows nothing, and it waits until there is one (viewDidAppear).
        guard viewIfLoaded?.window != nil, let next = tellings.first, next.presentingViewController == nil else { return }
        // Nor over one that is just coming or going (Licenses), and what is not shown would hold up all that follow.
        if let over = presentedViewController, over.isBeingPresented || over.isBeingDismissed, let passing = over.transitionCoordinator {
            passing.animate(alongsideTransition: nil) { [weak self] _ in DispatchQueue.main.async { self?.tellNext() } }
            return
        }
        (presentedViewController ?? self).present(next, animated: true)
    }
    /// Something that has to be said, wherever they are by now.
    private func tell(_ words: String, inSettings: Bool = false, then: @escaping () -> Void = {}) {
        let alert = UIAlertController(title: nil, message: words, preferredStyle: .alert)
        let isOver = { [weak self] in
            self?.tellings.removeFirst()
            self?.tellNext()
        }
        if inSettings {
            alert.addAction(UIAlertAction(title: "Settings", style: .default) { _ in
                if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                isOver()
            })
        }
        alert.addAction(UIAlertAction(title: "OK", style: .cancel) { _ in
            then()
            isOver()
        })
        tellings.append(alert)
        if tellings.count == 1 { tellNext() }
    }

    @objc private func left() {
        opening.left()
        catching.left()
        line.rest(true)
    }
    @objc private func cameBack() {
        catching.bringIn()
        account.refresh()
        fetching.wakeAnew()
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
            offer.isOver = isOver
            panel.typed = over
            panel.layoutIfNeeded()
        }
    }
}
