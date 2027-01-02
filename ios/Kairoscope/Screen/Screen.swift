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
    private let sending: Sending
    private let keeper: Keeper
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
        sending = Sending(account: account, keys: keys)
        self.keeper = keeper
        wheel = Wheel(account: account)
        opening = Opening(line: line, keeper: keeper, fetching: fetching)
        super.init(nibName: nil, bundle: nil)
    }
    required init?(coder: NSCoder) { fatalError() }
    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Look.ground
        for one in [line, catching.corner, catching.panel, catching.offer, wheel] { view.addSubview(one) }
        catching.panel.host = self
        line.onTell = { [weak self] what, about in self?.hear(what, about) }
        line.onTouch = { [weak self] in
            guard let self else { return }
            putAwayAsking()
            if catching.offer.isTyping { catching.offer.leave() }
        }
        catching.onSay = { [weak self] in self?.opening.say($0, $1, "") ?? true }
        catching.onProblem = { [weak self] in self?.tell($0, inSettings: $1) }
        opening.onProblem = { [weak self] in self?.tell($0) }
        opening.onTakenOff = { [weak self] in self?.catching.offersBack($0, $1) }
        opening.onWhen = { [weak self] in self?.catching.change($0) }
        opening.onAdd = { [weak self] in self?.catching.add(to: $0) }
        catching.onBack = { [weak self] in self?.opening.comeBack(with: $0, known: $1) }
        catching.onMore = { [weak self] in self?.opening.hasMore() }
        catching.onNews = { [weak self] in self?.opening.lookAgain(at: $0) }

        connect()

        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(leaves), name: UIApplication.willResignActiveNotification, object: nil)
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
        account.onBeforeOut = { [sending] in await sending.finish(within: 6) }
        opening.onSettings = { [wheel] in wheel.open() }
        // Whatever is new or changed here goes from here, wherever it was done.
        store.onUnsent = { [weak self] in Task { @MainActor in self?.tidy() } }
        sending.onLine = account.onLine
        sending.onChange = { [weak self] in self?.wheel.show() }
        opening.onLine = account.onLine
        wheel.sends = { [store, account] in account.member.flatMap { try? store.mayGo(for: $0.id) } }
        wheel.isStuck = { [sending] in sending.isStuck }
        wheel.hasHistory = { line.isHistoryOn }
        wheel.onHistory = { line.turnHistory(on: $0) }
        wheel.onSays = { line.core.call("says", $0) }
        wheel.onStuck = { [weak self] in self?.openStuck() }
        wheel.onSends = { [weak self] in self?.agree($0) }
        account.onPerson = { [weak self] in self?.isSomeoneElse() }
        account.onRead = { [weak self] in
            guard let self else { return }
            // Once is now or never: nothing moves under someone who is busy.
            if isToEaseOut == .soon { isToEaseOut = isResting && line.isUntouched(since: cameAt) ? .now : .no }
            catching.goOn(onlyEarly: true)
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
            self?.putAwayAsking()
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
                self.keeper.isFree = isFree
                if isThere && !self.isConnected {
                    self.account.refresh()
                    self.fetching.wakeAnew()
                    self.sending.wakeAnew()
                }
                if isFree && !wasFree {
                    self.fetching.fetchAhead()
                    // Originals that are only in iCloud may be read now.
                    Task {
                        await self.keeper.lookUp()
                        self.tidy()
                    }
                }
                self.isConnected = isThere
            }
        }
        network.start(queue: .main)
    }
    private var isConnected = true

    /// What was another's is gone at once, before anything else is read. Also where it cannot be read.
    private func isSomeoneElse() {
        fetching.forget()
        sending.forget()
        putAwayAsking()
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
            catching.goOn()
        }
        tidy()
    }
    /// The first time that someone signs in here, the line shows once that their life has come.
    private enum Easing { case no, soon, now }
    private var isToEaseOut = Easing.no
    private var cameAt = 0.0
    /// Nothing is added, looked at, or can still be taken back.
    private var isResting: Bool { catching.isIdle && catching.inTheAir.isEmpty && !catching.offer.isThere && !opening.isOpen && !opening.isReading }
    /// The line shows something that is not so any more.
    private var isStale = false
    private var tidying: Task<Void, Never>?
    /// Nothing but what is opened goes by the ID of a moment, and that hears of a new one (Opening.rename).
    private var mayRename: Bool { !catching.hasMoment && catching.inTheAir.isEmpty && !catching.offer.isThere && !opening.isChoosing }
    /// What is here gets the IDs that the account knows it by, or will. True when there is more of that to do.
    private func getReady() -> Bool {
        func rename(_ ids: [String: String]) {
            guard !ids.isEmpty else { return }
            line.copies.rename(ids)
            opening.rename(ids)
            isStale = true
        }
        do {
            let (isNew, renamed) = try store.joinTwins()
            if isNew { isStale = true }
            rename(renamed)
        } catch { NSLog("What is there twice could not be told: \(type(of: error))") }
        do {
            let (renamed, hasMore) = try store.getReady()
            rename(renamed)
            return hasMore
        } catch {
            // It may have got as far as the rows.
            isStale = true
            NSLog("What is to be sent could not be got ready: \(type(of: error))")
            return false
        }
    }
    /// Shows what is new, and what is there twice once, and lets it go. It waits while something is added, or can still be taken back:
    /// those go by the IDs of moments, and nothing moves under a finger. Under a moment that is open it does not wait.
    private func tidy() {
        guard tidying == nil else { return }
        tidying = Task { [weak self] in
            while let self, !catching.isIdle || !mayRename || !opening.isOpen && !line.isUntouched(since: CACurrentMediaTime() - 0.5) { try? await Task.sleep(for: .seconds(0.5)) }
            guard let self else { return }
            tidying = nil
            let hasMore = getReady()
            if isStale {
                isStale = !line.show()
                opening.hasNews()
            }
            if isStale {
                // Left as it was, and tried again.
                try? await Task.sleep(for: .seconds(5))
                return self.tidy()
            }
            if isToEaseOut == .now {
                isToEaseOut = .no
                if isResting {
                    line.wasTouched()
                    line.core.call("easeOut")
                }
            }
            fetching.fetchAhead()
            sending.wake()
            if hasMore { return self.tidy() }
            askSoon()
        }
    }

    // MARK: whether anything goes from here

    /// It opens, or the list of names where there are several.
    private func openStuck() {
        // An end that the account refused has nothing to open.
        let all = Set(sending.stuck.compactMap { store.entry($0)?.id ?? store.photo($0)?.entry }).sorted()
        guard !all.isEmpty, catching.isIdle, !opening.isOpen else { return }
        wheel.close()
        line.core.call("pickOf", all)
    }

    private var asking: Asking?
    private var asksSoon: Task<Void, Never>?
    /// They went on with something else, and are asked the next time.
    private var wasPutAway = false
    /// Once they are signed in, have seen their life on the line, and do nothing.
    private func askSoon() {
        guard asking == nil, asksSoon == nil, !wasPutAway, mayAsk else { return }
        asksSoon = Task { [weak self] in
            defer { self?.asksSoon = nil }
            try? await Task.sleep(for: .seconds(4))
            while let self, mayAsk, !wasPutAway {
                if isResting, !wheel.isOpen, line.isUntouched(since: CACurrentMediaTime() - 3), presentedViewController == nil, account.says == nil { return ask() }
                try? await Task.sleep(for: .seconds(1))
            }
        }
    }
    private var mayAsk: Bool {
        guard let member = account.member else { return false }
        // What cannot be read is no reason to ask again.
        do { return try store.mayGo(for: member.id) == nil && store.hasRead() } catch { return false }
    }
    private func ask() {
        let asking = Asking { [weak self] in
            self?.agree($0)
            self?.putAwayAsking()
        }
        self.asking = asking
        line.core.call("asks", true)
        view.insertSubview(asking, belowSubview: wheel)
        view.setNeedsLayout()
        asking.fade(to: 1, 0.45)
        UIAccessibility.post(notification: .layoutChanged, argument: asking)
    }
    private func putAwayAsking() {
        guard let asking else { return }
        (self.asking, wasPutAway) = (nil, true)
        line.core.call("asks", false)
        asking.isUserInteractionEnabled = false
        asking.fade(to: 0, 0.3)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { asking.removeFromSuperview() }
    }
    private func agree(_ mayGo: Bool) {
        guard let member = account.member else { return }
        do { try store.agree(member.id, mayGo) } catch { return tell(Catching.noRoom) }
        if mayGo { catching.goOn(onlyEarly: true) } else { sending.forget() }
        wheel.show()
        tidy()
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
            account.lookAgain()
        } else if what == "choose" {
            guard catching.isIdle else { return }
            catching.offer.leave()
            opening.choose(about, in: view, under: line.underHome)
        } else if what == "read" {
            guard about.isEmpty || catching.isIdle else {
                line.core.call("unread")
                return
            }
            if !about.isEmpty { catching.offer.leave() }
            opening.read(about, in: view)
            catching.makesWay(!about.isEmpty)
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
        catching.corner.frame = CGRect(x: 0, y: size.height - line.foot - 20 - 62, width: size.width, height: 44)
        catching.panel.frame = CGRect(x: 0, y: line.underRaised, width: size.width, height: size.height - line.underRaised)
        opening.layout(view.bounds)
        asking?.frame = CGRect(x: 0, y: line.underHome, width: size.width, height: size.height - line.underHome)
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

    /// Such as for a call, or on the way out. They may be back at once, so it is only written down.
    @objc private func leaves() {
        catching.writeDown()
        opening.writeDown()
    }
    @objc private func left() {
        // Before anything else, since iOS stops the app as soon as this is over and nobody asked for more.
        let time = MoreTime()
        opening.left()
        catching.left()
        line.rest(true)
        // What was just caught goes now. What does not get there goes the next time.
        Task {
            defer { time.end() }
            guard account.member != nil, (try? store.sends()) == true else { return }
            await sending.finishAll(within: 25, isAtWork: { self.keeper.isAtWork }, getReady: { await self.getReadyAway() }, fetch: { await self.keeper.lookUp() })
        }
    }
    /// False while something is still in the air.
    private func getReadyAway() async -> Bool {
        // They are back, and it goes on as always (tidy).
        guard UIApplication.shared.applicationState == .background else { return true }
        // What landed after they left cannot be taken back any more.
        catching.offer.leave()
        guard !catching.hasMoment else { return true }
        guard mayRename else { return false }
        await keeper.lookUp(mayWait: false)
        while getReady() {}
        if isStale { isStale = !line.show() }
        return true
    }
    @objc private func cameBack() {
        catching.bringIn()
        account.refresh()
        fetching.wakeAnew()
        sending.wakeAnew()
        wasPutAway = false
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
