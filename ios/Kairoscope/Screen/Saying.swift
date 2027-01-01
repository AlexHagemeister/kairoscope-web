import UIKit

/// When something is, over the disc and over everything else that is under the line. It is said once, and where it stands it can
/// be typed (InWords in when.tsx): what stands there goes dim and is replaced whole, one more tap brings it back to be changed,
/// and leaving it changes nothing. Of a stretch both ends stand there, and the one that is being said is the field.
@MainActor
final class Saying: UIView, UITextFieldDelegate {
    /// A tap while the disc is not there.
    var onAsk: () -> Void = {}
    /// Gives what stands there, to be replaced.
    var onBegin: () -> String = { "" }
    var onMore: () -> String = { "" }
    var onType: (String) -> Void = { _ in }
    var onEnd: () -> Void = {}
    var onSide: (String) -> Void = { _ in }
    /// The keyboard's own sign for done, and there is a date.
    var onDone: () -> Void = {}
    /// It is as tall as it was not before.
    var onHeight: () -> Void = {}

    struct Beside: Decodable, Equatable {
        var note = ""
        /// What each end of a stretch says.
        var ends: [String]?
        var side = "start"
        /// All of a stretch in one piece.
        var whole: String?
        var isSaid = false
        /// Their words have no place on the line yet.
        var waits = false
    }
    private(set) var beside = Beside()
    private var text = ""
    /// The disc is there.
    var isOpen = false { didSet { if isOpen != oldValue { show() } } }
    /// It can be said at all.
    var mayChange = true { didSet { show() } }
    /// What is asked, such as of photos without a date. It stands where the quiet line is else.
    var asks = "" { didSet { show() } }
    var isTyping: Bool { field.isFirstResponder }

    private let chip = Chip(saying: "when") {}
    private let other = Chip(saying: "the other end") {}
    private let field = Field()
    private let note = UILabel()

    init() {
        super.init(frame: .zero)
        chip.addAction(UIAction { [weak self] _ in self?.tapped() }, for: .touchUpInside)
        other.addAction(UIAction { [weak self] _ in
            guard let self else { return }
            stop()
            onSide(beside.side == "start" ? "end" : "start")
        }, for: .touchUpInside)
        field.delegate = self
        field.addAction(UIAction { [weak self] _ in
            guard let self else { return }
            onType(field.text ?? "")
        }, for: .editingChanged)
        field.onTap = { [weak self] in
            guard let self, field.text?.isEmpty != false else { return }
            let stands = onMore()
            if !stands.isEmpty { field.text = stands }
        }
        field.isHidden = true
        note.adjustsFontSizeToFitWidth = true
        note.minimumScaleFactor = 0.7
        note.textAlignment = .center
        for view in [chip, other, field, note] { addSubview(view) }
    }
    required init?(coder: NSCoder) { fatalError() }

    func say(_ text: String) {
        self.text = text
        show()
    }
    func say(beside text: String) {
        beside = (try? JSONDecoder().decode(Beside.self, from: Data(text.utf8))) ?? Beside()
        show()
    }
    /// The end of typing, whatever else is done.
    func stop() { if isTyping { field.resignFirstResponder() } }

    private func tapped() {
        guard isOpen else { return onAsk() }
        let stands = onBegin()
        field.text = ""
        field.attributedPlaceholder = Look.words(stands, Look.jost(size(of: stands)), Look.dim, spacing: 0.06)
        field.isHidden = false
        chip.isHidden = true
        field.becomeFirstResponder()
    }
    func textFieldDidEndEditing(_ field: UITextField) {
        field.isHidden = true
        chip.isHidden = false
        onEnd()
    }
    func textFieldShouldReturn(_ field: UITextField) -> Bool {
        field.resignFirstResponder()
        if beside.isSaid && !beside.waits { onDone() }
        return false
    }
    func textField(_ field: UITextField, shouldChangeCharactersIn range: NSRange, replacementString new: String) -> Bool {
        (field.text?.utf16.count ?? 0) - range.length + new.utf16.count <= 200
    }

    private var ends: [String]? { isOpen ? beside.ends : nil }
    private func size(of text: String) -> CGFloat { text.count > 34 ? 13 : 15 }
    private func show() {
        let height = height
        let stands = ends == nil ? beside.whole ?? text : text
        let name = { (side: String) in side == "start" ? "began " : "ended " }
        let words = NSMutableAttributedString(attributedString: Look.words(ends == nil ? "" : name(beside.side), Look.jost(13), Look.label, spacing: 0.06))
        words.append(Look.words(stands, Look.jost(size(of: stands)), !mayChange || beside.waits ? Look.label : Look.gold, spacing: 0.06, underlined: mayChange))
        chip.say(words)
        chip.isUserInteractionEnabled = mayChange
        chip.accessibilityHint = isOpen && mayChange ? "type it in your words" : nil
        field.accessibilityLabel = ends == nil ? "when, in your words" : beside.side == "start" ? "when it began, in your words" : "when it ended, in your words"
        if let ends {
            let side = beside.side == "start" ? "end" : "start", says = ends[side == "start" ? 0 : 1]
            other.say(Look.words(name(side) + says, Look.jost(13), Look.label, spacing: 0.06))
        }
        other.isHidden = ends == nil
        // What is asked makes way for what there is to say about the answer.
        let isPlain = !beside.waits && !beside.isSaid && !asks.isEmpty
        let quiet = !isOpen ? "" : isPlain ? asks : beside.note
        if quiet != note.attributedText?.string {
            note.attributedText = Look.words(quiet, Look.cormorant(16, 500, italic: true), isPlain || beside.waits ? Look.bright : Look.label)
            note.textAlignment = .center
            if beside.waits && !quiet.isEmpty { UIAccessibility.post(notification: .announcement, argument: quiet) }
        }
        setNeedsLayout()
        if self.height != height { onHeight() }
    }

    /// 44 for the date alone, and more with what stands under it over the disc.
    var height: CGFloat { isOpen ? (ends == nil ? 64 : 94) : 44 }
    var middle: CGRect { chip.frame }

    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        let found = super.hitTest(point, with: event)
        return found === self || found === note ? nil : found
    }
    override func layoutSubviews() {
        super.layoutSubviews()
        let w = bounds.width
        let isFirst = ends == nil || beside.side == "start"
        for (one, y) in [(chip, isFirst ? 22.0 : 52), (other, isFirst ? 52 : 22)] {
            one.sizeToFit()
            one.bounds.size = CGSize(width: min(w, one.bounds.width), height: ends == nil ? 44 : 30)
            one.center = CGPoint(x: w / 2, y: ends == nil ? 22 : y)
        }
        field.frame = CGRect(x: 0, y: chip.center.y - 22, width: w, height: 44)
        note.frame = CGRect(x: -50, y: height - 24, width: w + 100, height: 20)
    }
}

/// The date as it is typed, in the voice of the one that stands there.
private final class Field: UITextField {
    var onTap: () -> Void = {}
    init() {
        super.init(frame: .zero)
        font = Look.jost(15)
        textColor = Look.bright
        tintColor = Look.gold
        textAlignment = .center
        autocapitalizationType = .none
        returnKeyType = .done
        keyboardAppearance = .dark
        adjustsFontSizeToFitWidth = true
        minimumFontSize = 11
        let tap = UITapGestureRecognizer(target: self, action: #selector(tapped))
        tap.cancelsTouchesInView = false
        addGestureRecognizer(tap)
    }
    required init?(coder: NSCoder) { fatalError() }
    @objc private func tapped() { if isFirstResponder { onTap() } }
}

/// The photos that are asked about, small and in a row. What does not fit is a number.
@MainActor
final class Row: UIView {
    private var pictures: [UIImageView] = []
    private let more = UILabel()
    private var count = 0
    private static let side: CGFloat = 60
    init() {
        super.init(frame: .zero)
        isUserInteractionEnabled = false
        addSubview(more)
    }
    required init?(coder: NSCoder) { fatalError() }
    func show(_ images: [UIImage]) {
        pictures.forEach { $0.removeFromSuperview() }
        count = images.count
        // More than these never fit on a phone.
        pictures = images.prefix(8).map { image in
            let picture = UIImageView(image: image)
            picture.contentMode = .scaleAspectFill
            picture.clipsToBounds = true
            picture.layer.cornerRadius = 4
            addSubview(picture)
            return picture
        }
        setNeedsLayout()
    }
    var height: CGFloat { count == 0 ? 0 : Row.side + 12 }
    override func layoutSubviews() {
        super.layoutSubviews()
        let step = Row.side + 6, room = Int((bounds.width - 40) / step)
        let shown = min(pictures.count, count > room ? room - 1 : count)
        let all = CGFloat(count > shown ? shown + 1 : shown) * step - 6
        for (i, picture) in pictures.enumerated() {
            picture.isHidden = i >= shown
            picture.frame = CGRect(x: (bounds.width - all) / 2 + CGFloat(i) * step, y: 4, width: Row.side, height: Row.side)
        }
        more.isHidden = count <= shown
        more.attributedText = Look.words("+\(count - shown)", Look.jost(15), Look.label)
        more.textAlignment = .center
        more.frame = CGRect(x: (bounds.width - all) / 2 + CGFloat(shown) * step, y: 4, width: Row.side, height: Row.side)
    }
}
