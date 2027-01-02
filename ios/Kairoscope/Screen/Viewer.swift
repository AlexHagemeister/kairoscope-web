import Photos
import UIKit

/// A moment that was tapped on the line: its photo, the real one out of the library, and what was said about it. A moment may
/// have several photos, or none and only its words. Those of a stack lie side by side.
@MainActor
final class Viewer: UIView, UIScrollViewDelegate, UIGestureRecognizerDelegate {
    var onClose: () -> Void = {}
    /// False when it could not be kept.
    var onSay: (_ entry: String, _ title: String, _ more: String, _ was: Entry?) -> (isKept: Bool, now: Entry?, isMore: Bool) = { _, _, _, _ in (true, nil, false) }
    var onWhen: (_ entry: String) -> Void = { _ in }
    var onAdd: (_ entry: String) -> Void = { _ in }
    /// The moment as they saw it, or only the one photo of it. `stays` is what they were told: what goes from here stays in their library,
    /// or may.
    var onRemove: (_ seen: Seen, _ only: String?, _ stays: Bool) -> Void = { _, _, _ in }
    /// They want to let things go to their account, so that this can be changed.
    var onSettings: () -> Void = {}

    private var all: [Core.Page]
    private let keeper: Keeper
    private var store: Store { keeper.store }
    private let fetching: Fetching
    private let whenOf: (String) -> String
    private var at: Int
    private let pages = UIScrollView()
    /// By photo.
    private var made: [String: Page] = [:]
    private var page: Page? { photo.flatMap { made[$0] } }
    private let name = Title(24, asking: "say something", returns: .next)
    private let more = More()
    private let when = Chip(saying: "when") {}
    private let says = UILabel()
    private let settings = Chip(saying: "open Settings") {
        if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
    }
    private lazy var add = Chip(sign: .photos, saying: "add a photo") { [weak self] in
        guard let self, !isTheirs, rests() else { return }
        onAdd(entry)
    }
    private lazy var remove = Chip(saying: "take it off the line") { [weak self] in self?.removes() }
    private lazy var close = Chip(sign: .close, saying: "close") { [weak self] in self?.leave() }
    /// Said when they try to change what cannot be changed here.
    private lazy var why = Chip(saying: Viewer.why) { [weak self] in
        guard let self, isTheirs else { return }
        onSettings()
    }
    private static let why = "To change this here, let what you catch go to your account."
    /// What becomes of it, over the button that takes it off.
    private let fate = UILabel()
    private let words = UIView()
    /// Which one of how many.
    private let which = UILabel()
    /// What was said of it when it was first tapped. Nil while nothing is asked.
    private var said: String?
    /// Once the next field has the keyboard, if they went on to that.
    private func hasNewsSoon() { DispatchQueue.main.async { [weak self] in self?.hasNews() } }
    /// How much of the screen the keyboard has.
    private var typed: CGFloat = 0
    private var entry: String { all[at].entry }
    var photo: String? { all[at].photo }

    init(_ opened: Core.Opened, keeper: Keeper, fetching: Fetching, when whenOf: @escaping (String) -> String) {
        (all, self.keeper, self.fetching, self.whenOf, at) = (opened.pages, keeper, fetching, whenOf, opened.at)
        super.init(frame: .zero)
        backgroundColor = Look.ground
        pages.isPagingEnabled = true
        pages.showsHorizontalScrollIndicator = false
        pages.contentInsetAdjustmentBehavior = .never
        pages.delegate = self
        accessibilityViewIsModal = true
        name.onChange = { [weak self] in
            self?.setNeedsLayout()
            self?.typing.typed()
        }
        name.onBegin = { [weak self] in
            self?.asksNoMore()
            self?.setNeedsLayout()
        }
        name.onEnd = { [weak self] in
            self?.keep()
            self?.setNeedsLayout()
            self?.hasNewsSoon()
        }
        // Once the keyboard is done with the key (Writing).
        name.onReturn = { [weak self] in DispatchQueue.main.async { _ = self?.more.becomeFirstResponder() } }
        more.onChange = { [weak self] in
            self?.setNeedsLayout()
            self?.typing.typed()
        }
        more.onEnd = { [weak self] in
            self?.keep()
            self?.hasNewsSoon()
        }
        says.numberOfLines = 0
        settings.say(Look.words("open Settings", Look.jost(13), Look.gold, spacing: 0.06, underlined: true))
        when.addAction(UIAction { [weak self] _ in
            guard let self else { return }
            if isTheirs { sayWhy() } else if rests() { onWhen(self.entry) }
        }, for: .touchUpInside)
        for one in [remove, why] {
            one.titleLabel?.numberOfLines = 0
            one.titleLabel?.textAlignment = .center
        }
        why.say(Look.words(Viewer.why, Look.jost(13), Look.gold, spacing: 0.02, lineHeight: 19, underlined: true))
        words.backgroundColor = Look.ground
        for view in [name, more, when, add, says, settings, fate, remove, why] { words.addSubview(view) }
        for view in [pages, words, which, close] { addSubview(view) }
        let pull = UIPanGestureRecognizer(target: self, action: #selector(pulled))
        pull.delegate = self
        addGestureRecognizer(pull)
        // The words are over the pages, and a swipe on them turns the page too.
        addGestureRecognizer(pages.panGestureRecognizer)
        tap.addTarget(self, action: #selector(tapped))
        tap.cancelsTouchesInView = false
        tap.delegate = self
        addGestureRecognizer(tap)
        NotificationCenter.default.addObserver(self, selector: #selector(keyboard), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
        tell()
    }
    required init?(coder: NSCoder) { fatalError() }
    private let tap = UITapGestureRecognizer()

    /// What is said of the one in view.
    private func tell() {
        asksNoMore()
        let kept = store.entry(entry)
        (seen, shown) = (kept, (kept?.name ?? "", kept?.words ?? ""))
        // Nothing is written over words that could not be read.
        isTheirs = kept?.isFromAccount == true && (try? store.sends()) != true
        // What they were writing as the app was gone.
        let left = kept == nil || isTheirs || unkept[entry] != nil ? nil : try? store.unfinished(entry)
        if let left { seen = left.was(entry) }
        isLeft = left != nil
        let words = unkept[entry] ?? left.map { ($0.name, $0.more) } ?? (kept?.name ?? "", kept?.words ?? "")
        name.say(words.name)
        more.say(words.more)
        (name.isEditable, more.isEditable) = (kept != nil && !isTheirs, kept != nil && !isTheirs)
        // Nothing is asked where nothing can be written.
        name.alpha = isTheirs && words.name.isEmpty ? 0 : 1
        when.say(Look.words(whenOf(self.entry), Look.jost(13), Look.label, spacing: 0.08, underlined: !isTheirs))
        when.accessibilityTraits = isTheirs ? .staticText : .button
        for one in [add, remove] { one.isHidden = isTheirs }
        why.isHidden = true
        which.attributedText = all.count > 1 ? Look.words("\(at + 1) of \(all.count)", Look.jost(13), Look.label, spacing: 0.08) : nil
        says.attributedText = nil
        settings.isHidden = true
        page?.tellAgain()
        openFull()
        setNeedsLayout()
    }
    /// What came from the account while it is open is shown. But not while they write, are asked something, or have a finger on it: what
    /// they write is put together with it (keep), and the rest they see when they are done.
    func hasNews() {
        guard said == nil, unkept[entry] == nil, !name.isFirstResponder, !more.isFirstResponder, !more.isTracking, !more.isDecelerating, !pages.isTracking, !pages.isDecelerating,
              pages.transform.isIdentity, (page?.zoomScale ?? 1) == 1, let seen, let now = store.entry(entry), Content(now) != Content(seen) else { return }
        tell()
    }
    private func sayWhy() {
        guard why.isHidden else { return }
        why.isHidden = false
        why.alpha = 0
        why.fade(to: 1, 0.35)
        setNeedsLayout()
        UIAccessibility.post(notification: .layoutChanged, argument: why)
    }
    /// What is in view is the account's, and nothing may go there from here. So nothing looks as if it could be changed.
    private var isTheirs = false
    /// What it said when it was shown, or was last written down. It may say more by now, if something came from the account.
    private var seen: Entry?
    /// What stood in the fields then.
    private var shown: (name: String, more: String) = ("", "")
    fileprivate func found(_ what: Library.Found, of photo: String) {
        guard photo == self.photo else { return }
        let page = made[photo], isBlank = page?.hasPicture == false && store.photo(photo)?.isFromAccount == true
        let text: String? = switch what {
        case .image, .coming: nil
        // Its small copy may be on its way.
        case _ where isBlank: page?.isFetching == true ? nil : "This photo is not on this phone yet."
        case .gone: "It is no longer in your photos. This small copy is what the line kept."
        case .waiting: "It is not in your photos yet. This is the small copy."
        case .onlyCopy: "Only this small copy of it was kept."
        case .hidden: "Kairoscope cannot see this one in your photos. This is the small copy."
        case .elsewhere: "Kairoscope cannot see this one in your photos. This is the small copy."
        case .notLoaded: "That photo could not be loaded. This is the small copy."
        case .unreached: "It is in iCloud, and did not come just now. This is the small copy."
        }
        says.attributedText = text.map { Look.words($0, Look.cormorant(17, 500, italic: true), Look.label, lineHeight: 22) }
        let isNoUse = switch what {
        case .hidden: false
        case .elsewhere: Library.status == .authorized || Library.status == .notDetermined
        case .waiting: Library.status != .denied
        default: true
        }
        settings.isHidden = isBlank || isNoUse
        setNeedsLayout()
        if case .coming = what { openFull() }
    }

    /// Asked first, with what becomes of it, and asked again if that is not true any more.
    private func removes() {
        guard !isTheirs, rests() else { return }
        // What they are told has to be true.
        guard let all = try? store.photos(of: entry), let kept = store.entry(entry), let seen else { return }
        // They cannot mean what came from the account since this was opened. It is shown first.
        if let new = all.first(where: { one in !self.all.contains { $0.photo == one.id } }) { return add(new.id) }
        if !Content(kept).saysTheSame(as: Content(seen)) { return tell() }
        // One of several goes by itself. With the last one goes the moment.
        let only = all.count > 1 ? photo : nil
        let its = all.first { only == nil || $0.id == only }.map(keeper.whereabouts)
        let (fate, ask) = Viewer.fate(of: its, isOneOfSeveral: only != nil)
        guard said == fate else {
            said = fate
            self.fate.attributedText = Look.words(fate, Look.cormorant(17, 500, italic: true), Look.bright)
            remove.say(Look.words(ask, Look.jost(13), Look.gold, spacing: 0.02, underlined: true))
            // The second of a double-tap is no answer (DESIGN.md).
            answersFrom = CACurrentMediaTime() + Viewer.waits
            for one in [self.fate, remove] {
                one.alpha = 0.2
                one.fade(to: 1, Viewer.waits)
            }
            setNeedsLayout()
            return UIAccessibility.post(notification: .layoutChanged, argument: self.fate)
        }
        guard CACurrentMediaTime() >= answersFrom else { return }
        onRemove(Seen(entry: kept, photos: Set(all.map(\.id))), only, its != .nowhereElse)
    }
    /// One line that is true, and what the button says. `its` is nil where there is no photo.
    private static func fate(of its: Keeper.Whereabouts?, isOneOfSeveral: Bool) -> (String, ask: String) {
        switch its {
        // Not the words, and nothing in the account.
        case .library: (isOneOfSeveral ? "This photo stays in your library." : "Only the photo stays, in your library.", "take it off")
        case .nowhereElse, nil: ("It will be gone for good.", "erase it")
        case .notKnown: ("It may be gone for good.", "erase it")
        }
    }
    /// They went on with something else.
    private func asksNoMore() {
        (said, fate.attributedText) = (nil, nil)
        remove.say(Look.words("take it off the line", Look.jost(13), Look.label, spacing: 0.02, underlined: true))
        setNeedsLayout()
    }
    private var answersFrom = 0.0
    private static let waits = 0.6
    private func leave() {
        if rests() { onClose() } else { settle() }
    }
    /// Nothing is being written any more. False when it could not be kept: they were told just now, and it is nowhere else. The
    /// second time it goes.
    private func rests() -> Bool {
        let was = unkept.count
        endEditing(true)
        return unkept.count <= was
    }

    // MARK: pages

    private func fill() {
        let w = bounds.width
        guard w > 0 else { return }
        for i in max(0, at - 1)...min(all.count - 1, at + 1) {
            guard let id = all[i].photo, made[id] == nil else { continue }
            let page = Page(id, small: (try? store.copy(of: id)).map { UIImage(cgImage: $0) }) { [weak self] in self?.found($0, of: $1) }
            page.fallsBack = store.photo(id).map { $0.isFromAccount && $0.fullKept } ?? false
            pages.addSubview(page)
            made[id] = page
            lookAgain(at: id)
            if !page.hasPicture, store.photo(id)?.isFromAccount == true {
                page.isFetching = true
                Task {
                    let small = try? await fetching.small(id)
                    page.isFetching = false
                    if let small { page.show(small: UIImage(cgImage: small)) }
                    page.tellAgain()
                }
            }
        }
        for (i, one) in all.enumerated() {
            guard let id = one.photo, let page = made[id] else { continue }
            if abs(i - at) > 2 {
                page.removeFromSuperview()
                made[id] = nil
            } else if page.zoomScale == 1 { page.frame = CGRect(x: CGFloat(i) * w, y: 0, width: w, height: pages.bounds.height) }
        }
    }
    /// Where it is may have changed: one from the camera gets into the library while it is looked at.
    func lookAgain(at id: String) {
        guard let page = made[id], let photo = store.photo(id) else { return }
        guard !photo.isFromAccount else { return lookForTheirs(photo, page) }
        let waiting = store.waiting(id)
        guard let asset = photo.asset ?? waiting.flatMap({ $0.hasFile ? nil : $0.asset }) else { return page.look(for: nil, else: keeper.working.contains(id) ? nil : waiting == nil ? .onlyCopy : .waiting) }
        // On another phone than before it has another name.
        guard photo.libraryId != nil else { return page.look(for: asset) }
        Task { page.look(for: await keeper.find(photo) ?? asset) }
    }
    /// One from the account: out of this library if it is there too, and else from the server if that has the whole photo.
    private func lookForTheirs(_ photo: Photo, _ page: Page) {
        Task {
            let isLink = !photo.fullKept
            // They are asked about their library only for one that is nowhere else.
            let asset = isLink || Library.status == .authorized || Library.status == .limited ? await keeper.find(photo) : nil
            if let asset { page.look(for: asset) } else { page.look(for: nil, else: isLink ? Library.status == .denied ? .hidden : .elsewhere : .coming) }
        }
    }
    /// Its small copy has come, so the connection is back, and the whole one may come too.
    func came(_ small: UIImage, of id: String) {
        guard let page = made[id], !page.hasPicture else { return }
        page.show(small: small)
        page.tellAgain()
        if id == photo { openFull() }
    }
    /// The server sends a full photo only while it is in view, and each once.
    private func openFull() {
        if photo.flatMap({ made[$0] })?.isLoading == true { return }
        guard let id = photo, let page = made[id], page.isComing, let photo = store.photo(id), photo.isFromAccount, photo.fullKept else { return fetching.stopFull() }
        page.isLoading = true
        Task {
            do {
                let image = try await fetching.full(id, longest: 2400)
                page.isLoading = false
                page.found(image.map { .image(UIImage(cgImage: $0), isWhole: true) } ?? .notLoaded)
            } catch is CancellationError {
                page.isLoading = false
                // They swiped away, and are back already.
                if self.photo == id, superview != nil, isUserInteractionEnabled { openFull() }
            } catch {
                page.isLoading = false
                if self.photo == id { page.found(.notLoaded) }
            }
        }
    }
    /// One of those that are here.
    func show(_ id: String) {
        guard let i = all.firstIndex(where: { $0.photo == id }) else { return }
        at = i
        hasMoved()
    }
    /// Its moment has got another one, which is looked at now.
    func add(_ id: String) {
        guard let entry = store.photo(id)?.entry else { return }
        let new = Core.Page(entry: entry, photo: id)
        // It had only words, and they are under the photo now.
        if let words = all.firstIndex(where: { $0.entry == entry && $0.photo == nil }) { (all[words], at) = (new, words) }
        else {
            at = (all.lastIndex { $0.entry == entry } ?? all.count - 1) + 1
            all.insert(new, at: at)
        }
        hasMoved()
    }
    /// More that were chosen with it have come meanwhile. What is looked at stays in view.
    func hasMore() {
        guard !pages.isTracking, !pages.isDecelerating else {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in self?.hasMore() }
            return
        }
        guard let photo = photo, let there = try? store.photos(of: entry) else { return }
        // In the order of their moment, and what is open beside it stays where it is.
        let order = there.map(\.id), known = Set(all.compactMap(\.photo))
        guard !known.isSuperset(of: order), let first = all.firstIndex(where: { $0.entry == entry }) else { return }
        let entry = entry
        all.removeAll { $0.entry == entry }
        all.insert(contentsOf: order.map { Core.Page(entry: entry, photo: $0) }, at: first)
        at = all.firstIndex { $0.photo == photo } ?? first
        hasMoved()
    }
    /// It is gone. False when there is nothing left to look at.
    func drop(_ id: String) -> Bool {
        guard let i = all.firstIndex(where: { $0.photo == id }) else { return true }
        let entry = all[i].entry
        made.removeValue(forKey: id)?.removeFromSuperview()
        if store.entry(entry) != nil && !all.contains(where: { $0.entry == entry && $0.photo != id }) { all[i] = Core.Page(entry: entry, photo: nil) } else { all.remove(at: i) }
        guard !all.isEmpty else { return false }
        if at > i || at == all.count { at -= 1 }
        hasMoved()
        return true
    }
    /// It has other IDs from now on. What is being written stays as it is.
    func rename(_ ids: [String: String]) {
        guard all.contains(where: { ids[$0.entry] != nil || $0.photo.flatMap { ids[$0] } != nil }) else { return }
        let inView = photo
        var new: [Core.Page] = []
        for one in all {
            let page = Core.Page(entry: ids[one.entry] ?? one.entry, photo: one.photo.map { ids[$0] ?? $0 })
            // The same photo twice on one moment became one.
            if page.photo == nil || !new.contains(page) { new.append(page) }
        }
        all = new
        at = inView.flatMap { old in all.firstIndex { $0.photo == ids[old] ?? old } } ?? min(at, all.count - 1)
        for (old, new) in ids {
            if let words = unkept.removeValue(forKey: old) { unkept[new] = words }
            guard let page = made.removeValue(forKey: old) else { continue }
            if made[new] == nil { (made[new], page.id) = (page, new) } else { page.removeFromSuperview() }
        }
        if let was = seen, let id = ids[was.id] { seen = Entry(id: id, name: was.name, words: was.words, timing: was.timing, isFromAccount: store.entry(id)?.isFromAccount == true) }
        which.attributedText = all.count > 1 ? Look.words("\(at + 1) of \(all.count)", Look.jost(13), Look.label, spacing: 0.08) : nil
        laid = .zero
        setNeedsLayout()
    }
    private func hasMoved() {
        laid = .zero
        tell()
    }
    func scrollViewDidScroll(_ scroll: UIScrollView) {
        slide()
        guard bounds.width > 0, scroll.isDragging || scroll.isDecelerating else { return }
        let i = min(all.count - 1, max(0, Int((scroll.contentOffset.x / bounds.width).rounded())))
        guard i != at else { return }
        endEditing(true)
        keepLeft()
        at = i
        fill()
        tell()
        slide()
    }
    /// Where there is no photo the words are the page, and go with the finger.
    private func slide() { words.transform = photo == nil ? CGAffineTransform(translationX: CGFloat(at) * bounds.width - pages.contentOffset.x, y: 0) : .identity }

    /// The pages as they were last laid side by side.
    private var laid = CGSize.zero

    override func layoutSubviews() {
        super.layoutSubviews()
        let (w, safe) = (bounds.width, safeAreaInsets)
        guard w > 72 else { return }
        let top = max(safe.top, 20) + 44
        let under = max(12, safe.bottom)
        let isAlone = photo == nil
        // More is asked for once something is said, and not of a photo that says nothing.
        let hasMore = isTheirs ? !more.text.isEmpty : isAlone || !more.text.isEmpty || more.isFirstResponder || name.isFirstResponder || !name.text.isEmpty
        more.isHidden = !hasMore
        /// What a longer title takes.
        let long = name.height(for: w - 56) - Title.low
        // What is said, the way to Settings, and the way off the line have room of their own, and a thumb never takes one for another.
        let high = says.attributedText == nil ? 0 : says.sizeThatFits(CGSize(width: w - 72, height: .infinity)).height
        let notes = 44 + high + (settings.isHidden ? 0 : 52)
        let wanted = more.height(for: w - 64)
        let room = bounds.height - top
        // Over a keyboard there is only what is being written. With a photo the rest of the screen is the photo's, and a few lines are in sight.
        let most = typed > 0 ? room - typed - 94 - long : isAlone ? room - 86 - notes - 60 - under - room * 0.16 - long : 117
        let words = hasMore ? max(35, min(wanted, most)) : 0
        let foot = isAlone ? room : max(176, 82 + words + notes + 50) + long + under
        pages.bounds.size = CGSize(width: w, height: isAlone ? room : bounds.height - foot - top)
        if pages.transform.isIdentity { pages.center = CGPoint(x: w / 2, y: top + pages.bounds.height / 2) }
        pages.contentSize = CGSize(width: w * CGFloat(all.count), height: pages.bounds.height)
        if laid != pages.bounds.size && !pages.isDragging && !pages.isDecelerating {
            laid = pages.bounds.size
            pages.contentOffset.x = w * CGFloat(at)
        }
        fill()
        close.frame = CGRect(x: w - 54, y: top - 44, width: 44, height: 44)
        which.frame = CGRect(x: 60, y: top - 44, width: w - 120, height: 44)
        // The words have to be seen over a keyboard, and not what stands at their foot.
        let lifted = typed > 0 ? max(0, typed - (foot - 86 - long - words - 8)) : 0
        self.words.transform = .identity
        self.words.frame = CGRect(x: 0, y: bounds.height - foot - lifted, width: w, height: foot + lifted)
        slide()
        let y: CGFloat = isAlone && typed == 0 ? room * 0.16 : 10
        name.frame = CGRect(x: 28, y: y, width: w - 56, height: Title.low + long)
        when.sizeToFit()
        // As high as a thumb needs, so it reaches a little over the words above and below.
        when.frame = CGRect(x: (w - when.frame.width) / 2, y: y + 33 + long, width: when.frame.width, height: 44)
        more.frame = CGRect(x: 32, y: y + 74 + long, width: w - 64, height: words)
        // Right under the words, where they write.
        add.frame = CGRect(x: w / 2 - 32, y: y + 74 + long + words, width: 64, height: 44)
        // It would show through the keyboard. And what becomes of it is said where these are.
        add.alpha = typed > 0 || said != nil && !isAlone ? 0 : 1
        for one in [says, settings] { one.alpha = said == nil ? 1 : 0 }
        says.frame = CGRect(x: 36, y: add.isHidden ? add.frame.minY : add.frame.maxY, width: w - 72, height: high)
        settings.frame = CGRect(x: w / 2 - 70, y: says.frame.maxY + 4, width: 140, height: 44)
        for one in [remove, why] {
            let size = one.titleLabel?.attributedText?.boundingRect(with: CGSize(width: w - 56, height: .infinity), options: .usesLineFragmentOrigin, context: nil).size ?? .zero
            one.frame = CGRect(x: (w - ceil(size.width) - 8) / 2, y: foot - under - 44, width: ceil(size.width) + 8, height: 44)
        }
        remove.alpha = typed > 0 && isAlone ? 0 : 1
        fate.sizeToFit()
        fate.center = CGPoint(x: w / 2, y: remove.frame.minY - 6)
    }

    // MARK: fingers and keys

    /// A button does what it is for with the first tap, also while something is written. Were the keyboard sent away first, the button
    /// would move from under the finger.
    func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool { gesture !== tap || !(touch.view is UIControl) }
    /// A text has taps of its own, which would keep this one from being heard.
    func gestureRecognizer(_ gesture: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { gesture === tap && other is UITapGestureRecognizer }
    @objc private func tapped(_ tap: UITapGestureRecognizer) {
        if said != nil { asksNoMore() }
        let at = tap.location(in: words)
        if isTheirs, name.frame.contains(at) || !more.isHidden && more.frame.contains(at) { return sayWhy() }
        if name.isFirstResponder || more.isFirstResponder, !name.frame.contains(at), !more.frame.contains(at) { endEditing(true) }
    }
    override func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
        guard let pull = gesture as? UIPanGestureRecognizer else { return true }
        let v = pull.velocity(in: self)
        if pull === pages.panGestureRecognizer { return abs(v.x) > abs(v.y) }
        return v.y > abs(v.x) * 1.5 && (page?.zoomScale ?? 1) == 1 && !name.isFirstResponder && !more.isFirstResponder && more.contentOffset.y <= 0
    }
    @objc private func pulled(_ pull: UIPanGestureRecognizer) {
        let y = max(0, pull.translation(in: self).y)
        switch pull.state {
        case .changed:
            pages.transform = CGAffineTransform(translationX: 0, y: y).scaledBy(x: 1 - y / 1600, y: 1 - y / 1600)
            words.alpha = max(0, 1 - y / 120)
            backgroundColor = Look.ground.withAlphaComponent(max(0.35, 1 - y / 500))
        case .ended where y > 90 || pull.velocity(in: self).y > 700: leave()
        default: settle()
        }
    }
    private func settle() {
        UIView.animate(withDuration: 0.25) {
            self.pages.transform = .identity
            self.words.alpha = 1
            self.backgroundColor = Look.ground
        }
    }
    @objc private func keyboard(_ note: Notification) {
        guard let end = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect, window != nil else { return }
        typed = max(0, bounds.height - convert(end, from: nil).minY)
        UIView.animate(withDuration: note.userInfo?[UIResponder.keyboardAnimationDurationUserInfoKey] as? Double ?? 0.25) {
            self.setNeedsLayout()
            self.layoutIfNeeded()
        }
    }
    /// What could not be kept, by entry. It stays on the screen.
    private var unkept: [String: (name: String, more: String)] = [:]
    func keep() {
        guard !isTheirs, name.isEditable else { return }
        isLeft = false
        let words = (name: name.text ?? "", more: more.text ?? "")
        guard words != shown else {
            finished(entry)
            return unkept[entry] = nil
        }
        let (isKept, now, isMore) = onSay(entry, words.name, words.more, seen)
        guard isKept else {
            unkept[entry] = words
            return typing.now()
        }
        unkept[entry] = nil
        finished(entry)
        (seen, shown) = (now ?? seen, words)
        // They go on from all that it says, and see it.
        guard isMore, let now, now.id == entry else { return }
        shown = (now.name, now.words ?? "")
        name.say(shown.name)
        more.say(shown.more)
        setNeedsLayout()
    }

    private(set) lazy var typing = WhileTyping { [weak self] in
        guard let self, !isTheirs, name.isEditable else { return }
        let words = (name: name.text ?? "", more: more.text ?? "")
        do { if words == shown { try store.finished(entry) } else { try store.write(words.name, words.more, for: entry, was: seen) } } catch { NSLog("What is being written could not be written down: \(type(of: error))") }
    }
    private func finished(_ entry: String) {
        typing.drop()
        do { try store.finished(entry) } catch { NSLog("What was being written is still beside its moment: \(type(of: error))") }
    }
    /// The words in the field are from before the app was gone, and nobody has touched them since.
    private var isLeft = false
    /// They looked at those and went on, and that is the end of writing them, as it is otherwise.
    func keepLeft() { if isLeft { keep() } }

    /// Where the picture stands, to come from the line to it and go back.
    var pictureFrame: CGRect { page.map { $0.convert($0.picture.frame, to: self) } ?? pages.frame }
    var pictureShown: UIImage? { page?.picture.image }
    func hidePicture(_ isHidden: Bool) { page?.picture.isHidden = isHidden }

    /// One photo, which can be pinched into.
    private final class Page: UIScrollView, UIScrollViewDelegate {
        let picture = UIImageView()
        var id: String
        private let onFound: (Library.Found, String) -> Void
        private var asset: String?
        private var last: Library.Found?
        private var request: PHImageRequestID?
        private var laid = CGSize.zero

        init(_ id: String, small: UIImage?, found: @escaping (_ what: Library.Found, _ photo: String) -> Void) {
            (self.id, onFound) = (id, found)
            super.init(frame: .zero)
            (minimumZoomScale, maximumZoomScale) = (1, 5)
            showsVerticalScrollIndicator = false
            showsHorizontalScrollIndicator = false
            contentInsetAdjustmentBehavior = .never
            delegate = self
            picture.image = small
            picture.contentMode = .scaleAspectFit
            addSubview(picture)
            let twice = UITapGestureRecognizer(target: self, action: #selector(closer))
            twice.numberOfTapsRequired = 2
            addGestureRecognizer(twice)
        }
        /// Gets the photo itself out of the library. Nil for one that is not there, and then `why`, or nothing while it is on its way.
        func look(for asset: String?, else why: Library.Found? = nil) {
            guard let asset else {
                guard let why else { return }
                Task { @MainActor in
                    guard self.asset == nil else { return }
                    self.found(why)
                }
                return
            }
            guard asset != self.asset else { return }
            self.asset = asset
            request = Library.open(asset, for: CGSize(width: 2400, height: 2400)) { [weak self] what in
                guard let self else { return }
                // The server has it whole, too.
                if fallsBack { switch what { case .gone, .hidden, .unreached: return found(.coming); default: break } }
                found(what)
            }
        }
        /// The server keeps the whole photo.
        var fallsBack = false
        /// It is the server's to send, and has not come.
        var isComing: Bool { switch last { case .coming, .notLoaded: true; default: false } }
        var isLoading = false
        func found(_ what: Library.Found) {
            if case .image(let image, let isWhole) = what {
                // Never a smaller one over what is there.
                if isWhole || image.size.width * image.scale > (picture.image?.size.width ?? 0) * (picture.image?.scale ?? 1) { picture.image = image }
                if zoomScale == 1 { place() }
            }
            last = what
            onFound(what, id)
        }
        /// Its small copy is asked of the server.
        var isFetching = false
        var hasPicture: Bool { picture.image != nil }
        func show(small: UIImage) {
            guard !hasPicture else { return }
            picture.image = small
            place()
        }
        required init?(coder: NSCoder) { fatalError() }
        func tellAgain() { if let last { onFound(last, id) } }
        override func removeFromSuperview() {
            if let request { PHImageManager.default().cancelImageRequest(request) }
            super.removeFromSuperview()
        }

        override func layoutSubviews() {
            super.layoutSubviews()
            if laid != bounds.size && zoomScale == 1 { place() }
        }
        private func place() {
            laid = bounds.size
            guard let size = picture.image?.size, size.width > 0, bounds.width > 0 else { return }
            let scale = min(bounds.width / size.width, bounds.height / size.height)
            picture.frame.size = CGSize(width: size.width * scale, height: size.height * scale)
            contentSize = picture.frame.size
            center(picture)
        }
        private func center(_ view: UIView) {
            view.center = CGPoint(x: max(bounds.width, contentSize.width) / 2, y: max(bounds.height, contentSize.height) / 2)
        }
        func viewForZooming(in scrollView: UIScrollView) -> UIView? { picture }
        func scrollViewDidZoom(_ scrollView: UIScrollView) { center(picture) }
        @objc private func closer(_ tap: UITapGestureRecognizer) {
            if zoomScale > 1 { return setZoomScale(1, animated: true) }
            let at = tap.location(in: picture)
            zoom(to: CGRect(x: at.x - bounds.width / 5, y: at.y - bounds.height / 5, width: bounds.width / 2.5, height: bounds.height / 2.5), animated: true)
        }
    }
}
