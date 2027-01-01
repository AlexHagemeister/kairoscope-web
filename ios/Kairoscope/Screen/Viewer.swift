import Photos
import UIKit

/// A moment that was tapped on the line: its photo, the real one out of the library, and what was said about it. A moment may
/// have several photos, or none and only its words. Those of a stack lie side by side.
@MainActor
final class Viewer: UIView, UIScrollViewDelegate, UITextFieldDelegate, UIGestureRecognizerDelegate {
    var onClose: () -> Void = {}
    var onSay: (_ entry: String, _ title: String, _ more: String) -> Void = { _, _, _ in }
    var onWhen: (_ entry: String) -> Void = { _ in }
    /// `stays` is what they were told: its photos stay in their library.
    var onRemove: (_ entry: String, _ stays: Bool) -> Void = { _, _ in }
    /// A photo that is on its way into the library right now.
    var isOnItsWay: (_ photo: String) -> Bool = { _ in false }

    private let all: [Core.Page]
    private let store: Store
    private let whenOf: (String) -> String
    private var at: Int
    private let pages = UIScrollView()
    private var made: [Int: Page] = [:]
    private let name = UITextField()
    private let more = More()
    private let when = Chip(saying: "when") {}
    private let says = UILabel()
    private let settings = Chip(saying: "open Settings") {
        if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
    }
    private lazy var remove = Chip(saying: "take it off the line") { [weak self] in self?.removes() }
    private lazy var close = Chip(sign: .close, saying: "close") { [weak self] in self?.leave() }
    private let words = UIView()
    /// What was said when it was first tapped.
    private var said: String?
    /// How much of the screen the keyboard has.
    private var typed: CGFloat = 0
    private var entry: String { all[at].entry }
    var photo: String? { all[at].photo }

    init(_ opened: Core.Opened, store: Store, when whenOf: @escaping (String) -> String) {
        (all, self.store, self.whenOf, at) = (opened.pages, store, whenOf, opened.at)
        super.init(frame: .zero)
        backgroundColor = Look.ground
        pages.isPagingEnabled = true
        pages.showsHorizontalScrollIndicator = false
        pages.contentInsetAdjustmentBehavior = .never
        pages.delegate = self
        name.delegate = self
        name.font = Look.cormorant(24, 600)
        name.textColor = Look.bright
        name.tintColor = Look.gold
        name.textAlignment = .center
        name.returnKeyType = .done
        name.keyboardAppearance = .dark
        name.attributedPlaceholder = Look.words("say something", Look.cormorant(22, 500, italic: true), Look.label)
        more.onChange = { [weak self] in self?.setNeedsLayout() }
        more.onEnd = { [weak self] in self?.keep() }
        says.numberOfLines = 0
        settings.say(Look.words("open Settings", Look.jost(13), Look.gold, spacing: 0.06, underlined: true))
        when.addAction(UIAction { [weak self] _ in if let self { onWhen(self.entry) } }, for: .touchUpInside)
        words.backgroundColor = Look.ground
        for view in [name, when, more, says, settings, remove] { words.addSubview(view) }
        for view in [pages, words, close] { addSubview(view) }
        let pull = UIPanGestureRecognizer(target: self, action: #selector(pulled))
        pull.delegate = self
        addGestureRecognizer(pull)
        addGestureRecognizer({ let tap = UITapGestureRecognizer(target: self, action: #selector(tapped)); tap.cancelsTouchesInView = false; return tap }())
        NotificationCenter.default.addObserver(self, selector: #selector(keyboard), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
        tell()
    }
    required init?(coder: NSCoder) { fatalError() }

    /// What is said of the one in view.
    private func tell() {
        said = nil
        let entry = store.entry(entry)
        name.text = entry?.name
        more.say(entry?.words ?? "")
        when.say(Look.words(whenOf(self.entry), Look.jost(13), Look.label, spacing: 0.08, underlined: true))
        remove.say(Look.words("take it off the line", Look.jost(13), Look.label, spacing: 0.02, underlined: true))
        says.attributedText = nil
        settings.isHidden = true
        made[at]?.tellAgain()
        setNeedsLayout()
    }
    fileprivate func found(_ what: Library.Found, of page: Int) {
        guard page == at else { return }
        let text: String? = switch what {
        case .image: nil
        case .gone: "It is no longer in your photos. This small copy is what the line kept."
        case .waiting: "It is not in your photos yet. This is the small copy."
        case .hidden: "Kairoscope may not see this one in your photos. This is the small copy."
        case .unreached: "It is in iCloud, and did not come just now. This is the small copy."
        }
        says.attributedText = text.map { Look.words($0, Look.cormorant(17, 500, italic: true), Look.label, lineHeight: 22) }
        settings.isHidden = switch what {
        case .hidden: false
        case .waiting: Library.status != .denied
        default: true
        }
        setNeedsLayout()
    }

    /// Asked first, with what becomes of it, and asked again if that is not true any more.
    private func removes() {
        let photos = store.photos(of: entry)
        let stays = !photos.isEmpty && photos.allSatisfy { $0.asset != nil || store.waiting($0.id)?.asset != nil || isOnItsWay($0.id) }
        let asks = !stays ? "it is nowhere else. erase it?" : more.text.isEmpty ? "it stays in your photos. take it off?" : "the photo stays, your words go. take it off?"
        guard said == asks else {
            said = asks
            remove.say(Look.words(asks, Look.jost(13), Look.gold, spacing: 0.02, underlined: true))
            return setNeedsLayout()
        }
        onRemove(entry, stays)
    }
    private func leave() {
        endEditing(true)
        onClose()
    }

    // MARK: pages

    private func fill() {
        let w = bounds.width
        guard w > 0 else { return }
        for i in max(0, at - 1)...min(all.count - 1, at + 1) where made[i] == nil {
            guard let id = all[i].photo else { continue }
            let page = Page(asset: store.photo(id)?.asset ?? store.waiting(id).flatMap { $0.hasFile ? nil : $0.asset }, small: store.copy(of: id).map { UIImage(cgImage: $0) }) { [weak self] in self?.found($0, of: i) }
            pages.addSubview(page)
            made[i] = page
        }
        for (i, page) in made {
            if abs(i - at) > 2 {
                page.removeFromSuperview()
                made[i] = nil
            } else if page.zoomScale == 1 { page.frame = CGRect(x: CGFloat(i) * w, y: 0, width: w, height: pages.bounds.height) }
        }
    }
    func scrollViewDidScroll(_ scroll: UIScrollView) {
        guard bounds.width > 0, scroll.isDragging || scroll.isDecelerating else { return }
        let i = min(all.count - 1, max(0, Int((scroll.contentOffset.x / bounds.width).rounded())))
        guard i != at else { return }
        endEditing(true)
        at = i
        fill()
        tell()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let (w, safe) = (bounds.width, safeAreaInsets)
        guard w > 72 else { return }
        let top = max(safe.top, 20) + 44
        let under = max(12, safe.bottom)
        let isAlone = photo == nil
        // More is asked for once something is said, and not of a photo that says nothing.
        let hasMore = isAlone || !more.text.isEmpty || more.isFirstResponder || name.isFirstResponder || !(name.text ?? "").isEmpty
        more.isHidden = !hasMore
        // What is said, the way to Settings, and the way off the line have room of their own, and a thumb never takes one for another.
        let high = says.attributedText == nil ? 0 : says.sizeThatFits(CGSize(width: w - 72, height: .infinity)).height
        let notes = high + (settings.isHidden ? 0 : 52)
        let wanted = more.height(for: w - 64)
        let room = bounds.height - top
        // Over a keyboard there is only what is being written. With a photo the rest of the screen is the photo's, and a few lines are in sight.
        let most = typed > 0 ? room - typed - 94 : isAlone ? room - 86 - notes - 60 - under - room * 0.16 : 117
        let words = hasMore ? max(35, min(wanted, most)) : 0
        let foot = isAlone ? room : max(176, 86 + words + notes + 52) + under
        let was = pages.bounds.size
        pages.bounds.size = CGSize(width: w, height: isAlone ? room : bounds.height - foot - top)
        if pages.transform.isIdentity { pages.center = CGPoint(x: w / 2, y: top + pages.bounds.height / 2) }
        pages.contentSize = CGSize(width: w * CGFloat(all.count), height: pages.bounds.height)
        if was != pages.bounds.size && !pages.isDragging && !pages.isDecelerating { pages.contentOffset.x = w * CGFloat(at) }
        fill()
        close.frame = CGRect(x: w - 54, y: top - 44, width: 44, height: 44)
        // The words have to be seen over a keyboard, and not what stands at their foot.
        let lifted = typed > 0 ? max(0, typed - (foot - 86 - words - 8)) : 0
        self.words.frame = CGRect(x: 0, y: bounds.height - foot - lifted, width: w, height: foot + lifted)
        let y: CGFloat = isAlone && typed == 0 ? room * 0.16 : 10
        name.frame = CGRect(x: 28, y: y, width: w - 56, height: 40)
        when.sizeToFit()
        when.frame = CGRect(x: (w - when.frame.width) / 2, y: y + 40, width: when.frame.width, height: 30)
        more.frame = CGRect(x: 32, y: y + 74, width: w - 64, height: words)
        says.frame = CGRect(x: 36, y: y + 76 + words, width: w - 72, height: high)
        settings.frame = CGRect(x: w / 2 - 70, y: says.frame.maxY + 4, width: 140, height: 44)
        remove.sizeToFit()
        remove.frame = CGRect(x: (w - remove.frame.width) / 2, y: foot - under - 44, width: remove.frame.width, height: 44)
        remove.alpha = typed > 0 && isAlone ? 0 : 1
    }

    // MARK: fingers and keys

    @objc private func tapped(_ tap: UITapGestureRecognizer) {
        let at = tap.location(in: words)
        if name.isFirstResponder || more.isFirstResponder, !name.frame.contains(at), !more.frame.contains(at) { endEditing(true) }
    }
    override func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
        guard let pull = gesture as? UIPanGestureRecognizer else { return true }
        let v = pull.velocity(in: self)
        return v.y > abs(v.x) * 1.5 && (made[at]?.zoomScale ?? 1) == 1 && !name.isFirstResponder && !more.isFirstResponder && more.contentOffset.y <= 0
    }
    @objc private func pulled(_ pull: UIPanGestureRecognizer) {
        let y = max(0, pull.translation(in: self).y)
        switch pull.state {
        case .changed:
            pages.transform = CGAffineTransform(translationX: 0, y: y).scaledBy(x: 1 - y / 1600, y: 1 - y / 1600)
            words.alpha = max(0, 1 - y / 120)
            backgroundColor = Look.ground.withAlphaComponent(max(0.35, 1 - y / 500))
        case .ended where y > 90 || pull.velocity(in: self).y > 700: leave()
        default:
            UIView.animate(withDuration: 0.25) {
                self.pages.transform = .identity
                self.words.alpha = 1
                self.backgroundColor = Look.ground
            }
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
    func textFieldShouldReturn(_ field: UITextField) -> Bool {
        field.resignFirstResponder()
        return false
    }
    func textFieldDidBeginEditing(_ field: UITextField) { setNeedsLayout() }
    func textFieldDidEndEditing(_ field: UITextField) {
        keep()
        setNeedsLayout()
    }
    private func keep() { onSay(entry, name.text ?? "", more.text) }

    /// Where the picture stands, to come from the line to it and go back.
    var pictureFrame: CGRect { made[at].map { $0.convert($0.picture.frame, to: self) } ?? pages.frame }
    var pictureShown: UIImage? { made[at]?.picture.image }
    func hidePicture(_ isHidden: Bool) { made[at]?.picture.isHidden = isHidden }

    /// One photo, which can be pinched into.
    private final class Page: UIScrollView, UIScrollViewDelegate {
        let picture = UIImageView()
        private let found: (Library.Found) -> Void
        private let asset: String?
        private var last: Library.Found?
        private var request: PHImageRequestID?
        private var laid = CGSize.zero

        init(asset: String?, small: UIImage?, found: @escaping (Library.Found) -> Void) {
            (self.asset, self.found) = (asset, found)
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
            guard let asset else {
                Task { @MainActor in
                    self.last = .waiting
                    self.found(.waiting)
                }
                return
            }
            request = Library.open(asset, for: CGSize(width: 2400, height: 2400)) { [weak self] what in
                guard let self else { return }
                if case .image(let image, let isWhole) = what {
                    // Never a smaller one over what is there.
                    if isWhole || image.size.width * image.scale > (picture.image?.size.width ?? 0) * (picture.image?.scale ?? 1) { picture.image = image }
                    if zoomScale == 1 { place() }
                }
                last = what
                self.found(what)
            }
        }
        required init?(coder: NSCoder) { fatalError() }
        func tellAgain() { if let last { found(last) } }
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
