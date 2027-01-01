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
    /// What it is up for: something new, another date for what is there, or another photo for it.
    enum Purpose { case adding, changing, joining }
    private var under = Shows.camera
    /// Where the picture comes from, when one goes back from writing.
    private var source = Shows.camera

    var onShutter: () -> Void = {}
    var onClose: () -> Void = {}
    var onFlip: () -> Void = {}
    /// It shows something else now.
    var onShows: (Shows) -> Void = { _ in }
    var onPicked: (NSItemProvider, String?) -> Void = { _, _ in }
    /// The disc is done with: what it says is kept.
    var onSaid: () -> Void = {}
    var onUnsay: () -> Void = {}

    let eye: Eye
    let disc: Canvas
    let writing = Writing()
    /// They looked at what is written, so it goes with the photo that comes next. What was left from another time does not.
    private(set) var hasWritten = false
    /// Where the camera's picture is.
    let box = UIView()
    private let when = Chip(saying: "when") {}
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
    private lazy var check = Chip(sign: .check, color: Look.bright, saying: "done") { [weak self] in self?.onSaid() }
    private lazy var now = Chip(saying: "just now") { [weak self] in self?.onUnsay() }
    /// It began in the past, so the library is there too.
    private var isPast = false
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
        for view in [box, libraryBox, coming, writing, discBox, message, shutter, flip, other, check, now, pen, when, close] { addSubview(view) }
        now.say(Look.words("just now", Look.jost(13), Look.label, spacing: 0.06, underlined: true))
        when.addAction(UIAction { [weak self] _ in
            guard let self else { return }
            if shows == .disc { onSaid() } else { show(.disc) }
        }, for: .touchUpInside)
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

    func open(inThePast: Bool, for purpose: Purpose) {
        (isPast, self.purpose) = (inThePast, purpose)
        // Another photo does not change when it was.
        when.isUserInteractionEnabled = purpose != .joining
        hasWritten = false
        reach = .nothing
        message.isHidden = true
        factor = 1
        under = inThePast ? .library : .camera
        source = under
        show(purpose == .changing ? .disc : under, isFirst: true)
        // Above it the line glides, and it comes as the line makes room.
        fade(to: 1, 0.3, after: purpose == .adding ? 0.16 : 0)
    }
    func leave() {
        reach = .nothing
        writing.endEditing(true)
        brings(false)
        fade(to: 0, 0.2)
        picker?.willMove(toParent: nil)
        picker?.view.removeFromSuperview()
        picker?.removeFromParent()
        picker = nil
    }

    func show(_ next: Shows, isFirst: Bool = false) {
        if next != .disc { under = next }
        shows = next
        if next == .camera || next == .library { source = next }
        if next == .words { hasWritten = true }
        if next == .library && picker == nil { addPicker() }
        let seconds = isFirst ? 0 : 0.25
        box.fade(to: next == .camera ? 1 : 0, seconds)
        libraryBox.fade(to: next == .library ? 1 : 0, seconds)
        writing.fade(to: next == .words ? 1 : 0, seconds)
        // What is said of a moment that is there is said where it is opened.
        pen.fade(to: next == .disc || purpose == .joining ? 0 : 1, seconds)
        showPen()
        if next == .words { writing.begin() } else { writing.endEditing(true) }
        for view in [discBox, check] { view.fade(to: next == .disc ? 1 : 0, seconds) }
        now.fade(to: next == .disc && purpose != .changing ? 1 : 0, seconds)
        for view in [shutter, flip] { view.fade(to: next == .camera && message.isHidden ? 1 : 0, seconds) }
        other.fade(to: (isPast || purpose == .joining) && (next == .camera || next == .library) ? 1 : 0, seconds)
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
    /// The pen is lit while something is written, so that it is not forgotten there.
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

    func say(when text: String) {
        let size: CGFloat = text.count > 34 ? 13 : 15
        when.say(Look.words(text, Look.jost(size), purpose == .joining ? Look.label : Look.gold, spacing: 0.06, underlined: purpose != .joining))
        setNeedsLayout()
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
        showComing()
    }
    private var isBringing = false
    private func showComing() {
        let shows = isBringing && shows == .library
        coming.fade(to: shows ? 1 : 0, shows ? 0.35 : 0.15, after: shows ? 0.4 : 0)
        picker?.view.fade(to: shows ? 0.15 : 1, shows ? 0.35 : 0.15, after: shows ? 0.4 : 0)
    }

    private func addPicker() {
        var wanted = PHPickerConfiguration(photoLibrary: .shared())
        wanted.filter = .images
        wanted.selectionLimit = 1
        // One tap is an answer, with nothing to confirm.
        wanted.selection = .continuous
        // As it is in there, with what it says about when it was taken.
        wanted.preferredAssetRepresentationMode = .current
        wanted.disabledCapabilities = [.stagingArea, .selectionActions]
        wanted.edgesWithoutContentMargins = .all
        let picker = PHPickerViewController(configuration: wanted)
        picker.delegate = self
        picker.overrideUserInterfaceStyle = .dark
        picker.view.tintColor = Look.gold
        host?.addChild(picker)
        libraryBox.addSubview(picker.view)
        picker.didMove(toParent: host)
        self.picker = picker
    }
    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        // A second tap on the same one lets go of it.
        guard let one = results.first else { return }
        onPicked(one.itemProvider, one.assetIdentifier)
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

    /// What the disc gets.
    var discSize: CGSize { CGSize(width: bounds.width - 40, height: max(200, min(310, bounds.height - 54 - safe - 56))) }
    private var safe: CGFloat { max(10, window?.safeAreaInsets.bottom ?? 0) }

    override func layoutSubviews() {
        super.layoutSubviews()
        let w = bounds.width
        when.sizeToFit()
        when.frame.size = CGSize(width: min(w - 120, when.frame.width), height: 44)
        when.center = CGPoint(x: w / 2, y: 22)
        close.frame = CGRect(x: w - 54, y: 0, width: 44, height: 44)
        pen.frame = CGRect(x: 10, y: 0, width: 44, height: 44)
        writing.frame = CGRect(x: 0, y: 48, width: w, height: max(140, bounds.height - 48 - max(typed, safe)))
        now.sizeToFit()
        now.frame = CGRect(x: 20, y: 0, width: now.frame.width, height: 44)
        // The day may need the room that the sign at the left has.
        if when.frame.minX < now.frame.maxX + 10 { now.frame.origin.y = 54 + discSize.height + 6 }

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
        flip.backgroundColor = other.backgroundColor
        flip.layer.cornerRadius = 28

        discBox.frame = CGRect(origin: CGPoint(x: 20, y: 54), size: discSize)
        disc.frame = discBox.bounds
        check.frame = CGRect(x: w / 2 - 32, y: discBox.frame.maxY + 4, width: 64, height: 46)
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
