import PhotosUI
import UIKit

/// What stands under the line while something is being added: when, and the camera, the library, a place to write, or the disc.
@MainActor
final class Panel: UIView, PHPickerViewControllerDelegate {
    enum Shows { case camera, library, words, disc }
    /// What a finger may touch: nothing while a second tap may still come, then what stands far from the first, then all of it.
    enum Reach { case nothing, signs, all }
    var reach = Reach.nothing
    private(set) var shows = Shows.camera
    /// What it is up for: something new, another date for what is there, more photos for it, or a date for photos that have none.
    enum Purpose { case adding, changing, joining, dating }
    private var under = Shows.camera
    /// Where the picture comes from, when one goes back from writing.
    private var source = Shows.camera

    var onShutter: () -> Void = {}
    var onClose: () -> Void = {}
    var onFlip: () -> Void = {}
    /// It shows something else now.
    var onShows: (Shows) -> Void = { _ in }
    /// Those that were chosen, in that order, are to go up.
    var onPicked: ([Picked]) -> Void = { _ in }
    struct Picked {
        let asset: String
        /// Nil for the one that the library opened at, which comes out of the library itself.
        let provider: NSItemProvider?
    }
    /// The photo of the library that it is to open at, if it may be asked.
    var opensAt: () -> String? = { nil }
    /// The disc is done with: what it says is kept.
    var onSaid: () -> Void = {}
    var onUnsay: () -> Void = {}
    var onLeaveOut: () -> Void = {}

    let eye: Eye
    let disc: Canvas
    let writing = Writing()
    /// Where the camera's picture is.
    let box = UIView()
    let when = Saying()
    private let row = Row()
    private let shutter = Shutter()
    private let message = Message()
    private let discBox = UIView()
    private let libraryBox = UIView()
    private let coming = UILabel()
    private var picker: PHPickerViewController?
    /// Whose view this stands in. The library's own view controller goes under it.
    weak var host: UIViewController?
    private lazy var close = Chip(sign: .close, saying: "close") { [weak self] in self?.onClose() }
    private lazy var flip = Chip(sign: .flip, color: Look.bright, saying: "other camera") { [weak self] in self?.onFlip() }
    private lazy var other = Chip(sign: .camera, color: Look.bright, saying: "camera") { [weak self] in
        guard let self else { return }
        show(shows == .library ? .camera : .library)
    }
    /// To a few words, and from there back to where the picture comes from.
    private lazy var pen = Chip(sign: .pen, saying: "write") { [weak self] in
        guard let self else { return }
        show(shows == .words ? source : .words)
    }
    private lazy var check = Chip(sign: .check, color: Look.bright, saying: "done") { [weak self] in
        self?.when.stop()
        self?.onSaid()
    }
    /// Those that are asked about are not wanted on the line.
    private lazy var out = Chip(saying: "leave them out") { [weak self] in
        self?.when.stop()
        self?.onLeaveOut()
    }
    private var mayLeaveOut = false
    private lazy var up = Chip(sign: .up, color: Look.bright, saying: "put it up") { [weak self] in
        guard let self, !chosen.isEmpty else { return }
        onPicked(chosen)
    }
    /// One tap is one photo. Who wants several says so first, and then the sign that puts them up stands here.
    private lazy var several = Chip(saying: "several") { [weak self] in
        self?.isSeveral = true
        self?.showUp()
    }
    private var isSeveral = false
    private lazy var now = Chip(saying: "just now") { [weak self] in
        self?.when.stop()
        self?.onUnsay()
    }
    private var purpose = Purpose.adding
    private var factor: CGFloat = 1
    private var isSeen = false

    init(eye: Eye, disc: Canvas) {
        (self.eye, self.disc) = (eye, disc)
        super.init(frame: .zero)
        alpha = 0
        box.layer.cornerRadius = 12
        box.layer.cornerCurve = .continuous
        box.clipsToBounds = true
        box.backgroundColor = UIColor(red: 12 / 255, green: 10 / 255, blue: 8 / 255, alpha: 1)
        eye.view.alpha = 0
        box.addSubview(eye.view)
        eye.view.addGestureRecognizer(UIPinchGestureRecognizer(target: self, action: #selector(pinched)))
        eye.view.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped)))
        eye.view.isUserInteractionEnabled = true
        libraryBox.clipsToBounds = true
        libraryBox.layer.cornerRadius = 12
        libraryBox.layer.cornerCurve = .continuous
        discBox.addSubview(disc)
        coming.attributedText = Look.words("it is on its way", Look.cormorant(21, 500, italic: true), Look.bright)
        coming.alpha = 0
        for view in [box, libraryBox, coming, writing, row, discBox, message, shutter, flip, other, several, up, check, out, now, pen, when, close] { addSubview(view) }
        now.say(Look.words("just now", Look.jost(13), Look.label, spacing: 0.06, underlined: true))
        when.onAsk = { [weak self] in self?.show(.disc) }
        when.onDone = { [weak self] in self?.onSaid() }
        when.onHeight = { [weak self] in self?.setNeedsLayout() }
        several.say(Look.words("several", Look.jost(15), Look.bright, spacing: 0.06))
        for view in [several, up] { view.alpha = 0 }
        writing.alpha = 0
        writing.onChange = { [weak self] in self?.showPen() }
        // At once as the finger comes down: the best photo is the one they saw.
        shutter.addAction(UIAction { [weak self] _ in self?.onShutter() }, for: .touchDown)
        let fades = CAGradientLayer()
        (fades.startPoint, fades.endPoint) = (CGPoint(x: 0, y: 0.5), CGPoint(x: 1, y: 0.5))
        discBox.layer.mask = fades
        let foot = CAGradientLayer()
        disc.layer.mask = foot
    }
    required init?(coder: NSCoder) { fatalError() }

    // MARK: what it shows

    /// `asks` is what is said of those `images` that have no date.
    func open(inThePast: Bool, for purpose: Purpose, asks: String = "", of images: [UIImage] = [], mayLeaveOut: Bool = false) {
        self.mayLeaveOut = mayLeaveOut
        out.say(Look.words(images.count == 1 ? "leave it out" : "leave them out", Look.jost(13), Look.label, spacing: 0.06, underlined: true))
        self.purpose = purpose
        // Another photo does not change when it was.
        when.mayChange = purpose != .joining
        when.asks = asks
        row.show(images)
        reach = .nothing
        message.isHidden = true
        factor = 1
        isSeveral = false
        under = inThePast ? .library : .camera
        source = under
        show(purpose == .changing || purpose == .dating ? .disc : under, isFirst: true)
        // Above it the line glides, and it comes as the line makes room.
        fade(to: 1, 0.3, after: purpose == .adding ? 0.16 : 0)
    }
    /// What was chosen has no date, and that is asked in its place.
    func ask(_ asks: String, of images: [UIImage]) {
        purpose = .dating
        when.asks = asks
        row.show(images)
        show(.disc)
    }
    func leave() {
        reach = .nothing
        writing.endEditing(true)
        isStale = false
        brings(false)
        fade(to: 0, 0.2)
        removePicker()
    }

    func show(_ next: Shows, isFirst: Bool = false) {
        if next != .disc { under = next }
        shows = next
        if next == .camera || next == .library { source = next }
        if next == .library { addPicker() }
        let seconds = isFirst ? 0 : 0.25
        box.fade(to: next == .camera ? 1 : 0, seconds)
        libraryBox.fade(to: next == .library ? 1 : 0, seconds)
        writing.fade(to: next == .words ? 1 : 0, seconds)
        // What is said of a moment that is there is said where it is opened.
        pen.fade(to: next == .disc || purpose == .joining ? 0 : 1, seconds)
        when.stop()
        when.isOpen = next == .disc
        row.fade(to: next == .disc ? 1 : 0, seconds)
        showPen()
        if next == .words { writing.begin() } else { writing.endEditing(true) }
        discBox.fade(to: next == .disc ? 1 : 0, seconds)
        showCheck()
        showUp()
        now.fade(to: next == .disc && purpose != .changing ? 1 : 0, seconds)
        out.fade(to: next == .disc && mayLeaveOut ? 1 : 0, seconds)
        for view in [shutter, flip] { view.fade(to: next == .camera && message.isHidden ? 1 : 0, seconds) }
        other.fade(to: next == .camera || next == .library ? 1 : 0, seconds)
        if next == .camera || next == .library {
            let isLibrary = next == .library
            other.setImage(Look.sign(isLibrary ? .camera : .photos, 26, Look.bright), for: .normal)
            other.accessibilityLabel = isLibrary ? "camera" : "photos"
        }
        if next != .camera { message.isHidden = true }
        showComing()
        setNeedsLayout()
        onShows(next)
    }
    /// The pen is lit while something is written, which goes with the next photo.
    private func showPen() {
        if shows == .words {
            pen.setImage(Look.sign(source == .library ? .photos : .camera), for: .normal)
            pen.accessibilityLabel = source == .library ? "photos" : "camera"
        } else {
            pen.setImage(Look.sign(.pen, 26, writing.draft.isNothing ? Look.label : Look.bright), for: .normal)
            pen.accessibilityLabel = "write"
        }
    }
    /// How much of the screen the keyboard has.
    var typed: CGFloat = 0 { didSet { setNeedsLayout() } }

    /// Back from the disc to what was there.
    func showUnder() { show(under) }

    func say(when text: String) { when.say(text) }
    func say(beside text: String) {
        when.say(beside: text)
        showCheck()
    }
    /// Words with no place on the line yet, or photos that nobody has given a date, are not done with.
    private func showCheck() {
        let isDone = !when.beside.waits && (purpose != .dating || when.beside.isSaid)
        check.fade(to: shows != .disc ? 0 : isDone ? 1 : 0.3, 0.25)
        check.isUserInteractionEnabled = isDone
    }

    func sees(_ isSeen: Bool) {
        self.isSeen = isSeen
        eye.view.fade(to: isSeen ? 1 : 0, isSeen ? 0.18 : 0)
        // Whatever was in the way is over.
        guard isSeen, shows == .camera, !message.isHidden else { return }
        message.isHidden = true
        for view in [shutter, flip] { view.fade(to: 1) }
    }
    /// As the shutter goes, the picture blinks.
    func blink() {
        eye.view.alpha = 0
        eye.view.fade(to: 1, 0.25, after: 0.05)
    }

    /// Why there is no photo, in the camera's place.
    func cannot(_ why: String, inSettings: Bool, over picture: UIImage? = nil) {
        message.say(why, inSettings: inSettings, over: picture)
        message.isHidden = false
        for view in [shutter, flip] { view.fade(to: 0) }
        setNeedsLayout()
    }

    // MARK: the library

    /// The one that was chosen is not there at once: it may have to come from iCloud. Said only when it takes a moment.
    func brings(_ isComing: Bool) {
        isBringing = isComing
        if !isComing, isStale, shows == .library { renew() }
        showComing()
    }
    private var isBringing = false
    private func showComing() {
        showUp()
        let shows = isBringing && shows == .library
        coming.fade(to: shows ? 1 : 0, shows ? 0.35 : 0.15, after: shows ? 0.4 : 0)
        picker?.view.fade(to: shows ? 0.15 : isUnseen ? 0 : 1, shows ? 0.35 : 0.15, after: shows ? 0.4 : 0)
    }

    /// Those that are marked in there now.
    private var chosen: [Picked] = []
    /// It opened at this one, which was marked for that.
    private var openedAt: String?
    private func showUp() {
        let isHere = shows == .library && !isBringing
        several.fade(to: isHere && !isSeveral ? 1 : 0, 0.2)
        up.fade(to: !isHere || !isSeveral ? 0 : chosen.isEmpty ? 0.35 : 1, 0.2)
        up.isUserInteractionEnabled = !chosen.isEmpty
        up.setAttributedTitle(chosen.count > 1 ? Look.words("\(chosen.count)", Look.jost(13, evenDigits: true), Look.bright) : nil, for: .normal)
        up.accessibilityLabel = chosen.count > 1 ? "put \(chosen.count) photos up" : "put it up"
    }
    /// The one that was tapped did not go up, and can be tapped again.
    func unchoose() {
        guard !isSeveral, !chosen.isEmpty else { return }
        picker?.deselectAssets(withIdentifiers: chosen.map(\.asset))
        chosen = []
    }
    private func removePicker() {
        picker?.willMove(toParent: nil)
        picker?.view.removeFromSuperview()
        picker?.removeFromParent()
        (picker, chosen, openedAt, isMarked, isUnseen, isStale) = (nil, [], nil, false, false, false)
        showUp()
    }

    /// False once a mark did not go again, until the app is opened anew.
    private static var canMark = true
    private func addPicker(marking kept: [Picked] = []) {
        #if targetEnvironment(simulator)
        if StandIn.chooses > 0 { DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.onPicked(StandIn.chosen()) } }
        #endif
        let at = Panel.canMark && kept.isEmpty ? opensAt() : nil
        if picker != nil {
            // Another date was said since, and nothing in there would be lost.
            guard chosen.isEmpty, at != openedAt else { return }
            removePicker()
        }
        var wanted = PHPickerConfiguration(photoLibrary: .shared())
        wanted.filter = .images
        // As many as they like. The numbers on them say how many, and in which order they go on a moment.
        wanted.selectionLimit = 0
        wanted.selection = .continuousAndOrdered
        // It has no way to say where it opens, but it opens where the first is that is marked (seen on iOS 27.3, and said nowhere by
        // Apple). Where it does not, it opens at the newest, as it did. The mark goes at once.
        if let at { wanted.preselectedAssetIdentifiers = [at] } else if !kept.isEmpty { wanted.preselectedAssetIdentifiers = kept.map(\.asset) }
        // As it is in there, with what it says about when it was taken.
        wanted.preferredAssetRepresentationMode = .current
        wanted.disabledCapabilities = [.stagingArea, .selectionActions]
        wanted.edgesWithoutContentMargins = .all
        let picker = PHPickerViewController(configuration: wanted)
        picker.delegate = self
        picker.overrideUserInterfaceStyle = .dark
        picker.view.tintColor = Look.gold
        host?.addChild(picker)
        picker.view.frame = libraryBox.bounds
        libraryBox.addSubview(picker.view)
        picker.didMove(toParent: host)
        (self.picker, chosen) = (picker, kept)
        showUp()
        (openedAt, isMarked, isUnmarking, isUnseen) = (at, at != nil, false, at != nil)
        if isMarked {
            picker.view.alpha = 0
            // What is in there until the library comes gets there only now.
            DispatchQueue.main.async { [weak self] in self?.open(picker, from: picker.children.first) }
        }
    }
    /// The one that it opens at is marked for a moment, and nobody chose it. Unmarked while the library still comes, it would open at
    /// the newest after all, and Apple gives no word of when it has come. What can be seen is that another view controller is in
    /// there then. So it is seen shortly after that, and unmarked when it has settled. Until then what is marked there is not taken
    /// for chosen.
    private var isMarked = false
    /// From now on it may be this that takes the mark off, and not a finger.
    private var isUnmarking = false
    private func open(_ picker: PHPickerViewController, from empty: UIViewController?, _ times: Int = 0) {
        guard picker === self.picker, isMarked else { return }
        // Where that is not how it goes, it is long there after two seconds.
        guard picker.children.first !== empty || times == 20 else {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in self?.open(picker, from: empty, times + 1) }
            return
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
            guard let self, picker === self.picker else { return }
            isUnseen = false
            reveal()
            var seconds = 0.7
            #if targetEnvironment(simulator)
            seconds = StandIn.marks
            #endif
            DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { [weak self] in self?.unmark(in: picker) }
        }
    }
    /// Until it answers (didFinishPicking).
    private func unmark(in picker: PHPickerViewController, _ times: Int = 0) {
        guard picker === self.picker, isMarked, let at = openedAt else { return }
        // It does not go, so this library is not to be opened that way. It comes again as it is without, at the newest.
        guard times < 5 else {
            Panel.canMark = false
            // The one that is on its way has the library covered, and it is made anew when it is seen again.
            if isBringing { isStale = true } else { renew() }
            return
        }
        isUnmarking = true
        #if targetEnvironment(simulator)
        if !StandIn.keepsMark { picker.deselectAssets(withIdentifiers: [at]) }
        #else
        picker.deselectAssets(withIdentifiers: [at])
        #endif
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in self?.unmark(in: picker, times + 1) }
    }
    /// A mark that nobody made is still in there. In its place comes one where just those are marked that they chose.
    private func renew() {
        // The one tap of one photo is over, and that one can be tapped again.
        let chosen = isSeveral ? chosen : []
        removePicker()
        addPicker(marking: chosen)
    }
    private var isStale = false
    /// One that was marked from the beginning comes without its file, and that was handed over before.
    private func picked(_ results: [PHPickerResult]) -> [Picked] {
        let before = Dictionary(chosen.map { ($0.asset, $0.provider) }) { first, _ in first }
        return results.compactMap { one in one.assetIdentifier.map { Picked(asset: $0, provider: before[$0] ?? one.itemProvider) } }
    }
    private var isUnseen = false
    private func reveal() { if !isBringing { picker?.view.fade(to: 1, 0.2) } }
    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        guard picker === self.picker else { return }
        var results = results
        var tapped: String?
        if isMarked, let at = openedAt {
            if let marked = results.firstIndex(where: { $0.assetIdentifier == at }) { results.remove(at: marked) } else {
                isMarked = false
                // A finger took the mark off before this did: it is one they want.
                if !isUnmarking {
                    if isSeveral {
                        chosen = picked(results) + [Picked(asset: at, provider: nil)]
                        return renew()
                    }
                    if results.isEmpty { tapped = at }
                }
            }
        }
        chosen = picked(results)
        if isSeveral || isBringing { return showUp() }
        if let tapped { return onPicked([Picked(asset: tapped, provider: nil)]) }
        // A finger that went across several means all of them.
        if chosen.count > 1 { isSeveral = true }
        showUp()
        if chosen.count == 1 { onPicked(chosen) }
    }

    // MARK: fingers

    @objc private func pinched(_ pinch: UIPinchGestureRecognizer) {
        if pinch.state == .began { pinch.scale = factor }
        factor = eye.zoom(to: pinch.scale)
        if factor != pinch.scale { pinch.scale = factor }
    }
    @objc private func tapped(_ tap: UITapGestureRecognizer) {
        let at = tap.location(in: eye.view)
        eye.focus(at: at)
        let ring = UIView(frame: CGRect(x: at.x - 34, y: at.y - 34, width: 68, height: 68))
        ring.layer.cornerRadius = 34
        ring.layer.borderWidth = 1
        ring.layer.borderColor = Look.bright.withAlphaComponent(0.8).cgColor
        ring.isUserInteractionEnabled = false
        eye.view.addSubview(ring)
        ring.transform = CGAffineTransform(scaleX: 1.25, y: 1.25)
        UIView.animate(withDuration: 0.25, delay: 0, options: .curveEaseOut) { ring.transform = .identity } completion: { _ in
            UIView.animate(withDuration: 0.4, delay: 0.5) { ring.alpha = 0 } completion: { _ in ring.removeFromSuperview() }
        }
    }
    func resetZoom() { factor = 1 }

    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        let found = super.hitTest(point, with: event)
        switch reach {
        case .nothing: return nil
        case .signs: return found is Chip || found is Shutter ? found : nil
        // What is empty is the line's.
        case .all: return found === self ? nil : found
        }
    }

    // MARK: places

    /// What the disc gets. It stays that large while a second end of a stretch comes and goes over it.
    var discSize: CGSize { CGSize(width: bounds.width - 40, height: max(200, min(310, bounds.height - 94 - row.height - safe - 56))) }
    private var discTop: CGFloat { max(64, when.height) + row.height }
    private var safe: CGFloat { max(10, window?.safeAreaInsets.bottom ?? 0) }

    override func layoutSubviews() {
        super.layoutSubviews()
        let w = bounds.width
        when.frame = CGRect(x: 60, y: 0, width: w - 120, height: max(44, when.height))
        when.layoutIfNeeded()
        row.frame = CGRect(x: 0, y: when.height, width: w, height: row.height)
        close.frame = CGRect(x: w - 54, y: 0, width: 44, height: 44)
        pen.frame = CGRect(x: 10, y: 0, width: 44, height: 44)
        writing.frame = CGRect(x: 0, y: 48, width: w, height: max(140, bounds.height - 48 - max(typed, safe)))
        now.sizeToFit()
        now.frame = CGRect(x: 20, y: 0, width: now.frame.width, height: 44)
        // The day may need the room that the sign at the left has.
        if 60 + when.middle.minX < now.frame.maxX + 10 || when.height > 64 { now.frame.origin.y = discTop + discSize.height + 6 }

        // All of what will be on the photo, three to four, as large as there is room.
        let high = min(w * 4 / 3, bounds.height - 48 - min(safe, 20))
        box.frame = CGRect(x: (w - high * 3 / 4) / 2, y: 48, width: high * 3 / 4, height: high)
        eye.view.frame = box.bounds
        message.frame = box.frame
        libraryBox.frame = CGRect(x: 0, y: 48, width: w, height: bounds.height - 48)
        picker?.view.frame = libraryBox.bounds
        coming.frame = CGRect(x: 0, y: libraryBox.frame.midY - 20, width: w, height: 40)
        let y = min(box.frame.maxY - 58, bounds.height - safe - 46)
        shutter.frame = CGRect(x: w / 2 - 38, y: y - 38, width: 76, height: 76)
        flip.frame = CGRect(x: box.frame.maxX - 76, y: y - 28, width: 56, height: 56)
        // The library has a row of its own at its foot, and the sign stands over it.
        other.frame = CGRect(x: box.frame.minX + 20, y: y - 28, width: 56, height: 56)
        other.backgroundColor = UIColor(red: 5 / 255, green: 4 / 255, blue: 3 / 255, alpha: 0.55)
        other.layer.cornerRadius = 28
        several.sizeToFit()
        several.frame = CGRect(x: box.frame.maxX - 20 - several.bounds.width - 32, y: y - 22, width: several.bounds.width + 32, height: 44)
        several.backgroundColor = other.backgroundColor?.withAlphaComponent(0.8)
        several.layer.cornerRadius = 22
        up.frame = CGRect(x: box.frame.maxX - 84, y: y - 32, width: 64, height: 64)
        up.backgroundColor = other.backgroundColor?.withAlphaComponent(0.8)
        up.layer.cornerRadius = 32
        flip.backgroundColor = other.backgroundColor
        flip.layer.cornerRadius = 28

        discBox.frame = CGRect(origin: CGPoint(x: 20, y: discTop), size: discSize)
        disc.frame = discBox.bounds
        check.frame = CGRect(x: w / 2 - 32, y: discBox.frame.maxY + 4, width: 64, height: 46)
        out.sizeToFit()
        out.frame = CGRect(x: w - 20 - out.bounds.width, y: check.frame.minY, width: out.bounds.width, height: 46)
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        if let fades = discBox.layer.mask as? CAGradientLayer, discSize.width > 0 {
            fades.frame = discBox.bounds
            let at = { (px: CGFloat) in NSNumber(value: Double(px / self.discSize.width)) }
            fades.locations = [0, at(16), at(48), at(64), at(discSize.width - 64), at(discSize.width - 48), at(discSize.width - 16), 1]
            fades.colors = [0, 0.16, 0.84, 1, 1, 0.84, 0.16, 0].map { UIColor(white: 0, alpha: $0).cgColor }
        }
        if let foot = disc.layer.mask as? CAGradientLayer {
            foot.frame = disc.bounds
            foot.locations = [0, NSNumber(value: Double((discSize.height - 9) / discSize.height)), 1]
            foot.colors = [1, 1, 0].map { UIColor(white: 0, alpha: $0).cgColor }
        }
        CATransaction.commit()
    }
}

/// A ring, and in it what a thumb presses.
final class Shutter: UIControl {
    private let inner = UIView()
    override init(frame: CGRect) {
        super.init(frame: frame)
        layer.borderWidth = 2.5
        layer.borderColor = Look.bright.cgColor
        inner.backgroundColor = UIColor(red: 1, green: 0.93, blue: 0.78, alpha: 0.94)
        inner.isUserInteractionEnabled = false
        addSubview(inner)
        accessibilityLabel = "take a photo"
        isAccessibilityElement = true
        accessibilityTraits = .button
    }
    required init?(coder: NSCoder) { fatalError() }
    override func accessibilityActivate() -> Bool {
        sendActions(for: .touchDown)
        return true
    }
    override var isHighlighted: Bool {
        didSet { UIView.animate(withDuration: isHighlighted ? 0.05 : 0.2, delay: 0, options: [.allowUserInteraction, .beginFromCurrentState]) { self.inner.transform = self.isHighlighted ? CGAffineTransform(scaleX: 0.86, y: 0.86) : .identity } }
    }
    override func layoutSubviews() {
        super.layoutSubviews()
        layer.cornerRadius = bounds.width / 2
        inner.bounds.size = CGSize(width: bounds.width - 13, height: bounds.height - 13)
        inner.center = CGPoint(x: bounds.midX, y: bounds.midY)
        inner.layer.cornerRadius = inner.bounds.width / 2
    }
}

/// A few quiet words where the picture would be, and the way to Settings when that can help.
final class Message: UIView {
    private let words = UILabel()
    private let picture = UIImageView()
    private let settings = Chip(saying: "Settings") {
        if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
    }
    override init(frame: CGRect) {
        super.init(frame: frame)
        clipsToBounds = true
        layer.cornerRadius = 12
        layer.cornerCurve = .continuous
        picture.contentMode = .scaleAspectFill
        picture.alpha = 0.25
        words.numberOfLines = 0
        settings.say(Look.words("open Settings", Look.jost(15), Look.gold, spacing: 0.06, underlined: true))
        backgroundColor = Look.ground
        for view in [picture, words, settings] { addSubview(view) }
    }
    required init?(coder: NSCoder) { fatalError() }
    func say(_ text: String, inSettings: Bool, over image: UIImage?) {
        words.attributedText = Look.words(text, Look.cormorant(19, 500, italic: true), Look.label, lineHeight: 26)
        picture.image = image
        settings.isHidden = !inSettings
        UIAccessibility.post(notification: .announcement, argument: text)
        setNeedsLayout()
    }
    override func layoutSubviews() {
        super.layoutSubviews()
        picture.frame = bounds
        let size = words.sizeThatFits(CGSize(width: bounds.width - 64, height: .infinity))
        words.frame = CGRect(x: 32, y: bounds.midY - size.height / 2 - 24, width: bounds.width - 64, height: size.height)
        settings.frame = CGRect(x: bounds.midX - 80, y: words.frame.maxY + 14, width: 160, height: 44)
    }
}
