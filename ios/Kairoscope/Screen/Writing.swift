import UIKit

/// A few words in one piece, which wrap when they are long. Three lines are in sight, and what is longer scrolls.
final class Title: UITextView, UITextViewDelegate {
    var onChange: () -> Void = {}
    var onBegin: () -> Void = {}
    var onEnd: () -> Void = {}
    var onReturn: () -> Void = {}
    private let asks = UILabel()
    /// How tall one line of it stands.
    static let low: CGFloat = 40

    init(_ size: CGFloat, asking: String, returns: UIReturnKeyType) {
        super.init(frame: .zero, textContainer: nil)
        let face = Look.cormorant(size, 600)
        font = face
        textColor = Look.bright
        tintColor = Look.gold
        textAlignment = .center
        returnKeyType = returns
        keyboardAppearance = .dark
        backgroundColor = .clear
        let over = (Title.low - face.lineHeight) / 2
        textContainerInset = UIEdgeInsets(top: over, left: 0, bottom: over, right: 0)
        textContainer.lineFragmentPadding = 0
        showsVerticalScrollIndicator = false
        contentInsetAdjustmentBehavior = .never
        accessibilityLabel = asking
        asks.attributedText = Look.words(asking, Look.cormorant(size - 2, 500, italic: true), Look.label)
        addSubview(asks)
        delegate = self
    }
    required init?(coder: NSCoder) { fatalError() }
    func say(_ words: String) {
        text = words
        asks.isHidden = !words.isEmpty
    }
    func height(for width: CGFloat) -> CGFloat {
        min(Title.low + 2 * (font?.lineHeight ?? 0), max(Title.low, ceil(sizeThatFits(CGSize(width: width, height: .infinity)).height)))
    }

    func textView(_ view: UITextView, shouldChangeTextIn range: NSRange, replacementText new: String) -> Bool {
        guard new.contains(where: \.isNewline) else { return true }
        if new == "\n" { onReturn() } else { insertText(new.split(whereSeparator: \.isNewline).joined(separator: " ")) }
        return false
    }
    func textViewDidChange(_ view: UITextView) {
        asks.isHidden = !text.isEmpty
        onChange()
    }
    func textViewDidBeginEditing(_ view: UITextView) { onBegin() }
    func textViewDidEndEditing(_ view: UITextView) { onEnd() }
    override func layoutSubviews() {
        super.layoutSubviews()
        asks.frame = CGRect(x: 0, y: 0, width: bounds.width, height: Title.low)
        // It scrolled as a line was added, and has grown since.
        if contentOffset.y != 0, contentSize.height <= bounds.height + 1 { contentOffset.y = 0 }
    }
}

/// Words that may go on over several lines, in the light face. Where there are none yet, it says what it is for.
final class More: UITextView {
    var onChange: () -> Void = {}
    var onEnd: () -> Void = {}
    private let asks = UILabel()
    /// Past this many letters they are read from a straight left edge.
    private static let many = 160

    init() {
        super.init(frame: .zero, textContainer: nil)
        backgroundColor = .clear
        tintColor = Look.gold
        keyboardAppearance = .dark
        textContainerInset = UIEdgeInsets(top: 4, left: 0, bottom: 4, right: 0)
        textContainer.lineFragmentPadding = 0
        showsVerticalScrollIndicator = false
        contentInsetAdjustmentBehavior = .never
        accessibilityLabel = "More"
        asks.attributedText = Look.words("More", Look.cormorant(19, 500, italic: true), Look.label)
        addSubview(asks)
        say("")
        NotificationCenter.default.addObserver(self, selector: #selector(changed), name: UITextView.textDidChangeNotification, object: self)
        NotificationCenter.default.addObserver(self, selector: #selector(ended), name: UITextView.textDidEndEditingNotification, object: self)
    }
    required init?(coder: NSCoder) { fatalError() }

    private var isLong = false
    private var face: [NSAttributedString.Key: Any] {
        let lines = NSMutableParagraphStyle()
        lines.alignment = isLong ? .left : .center
        (lines.minimumLineHeight, lines.maximumLineHeight) = (27, 27)
        return [.font: Look.cormorant(19, 300), .foregroundColor: Look.label, .paragraphStyle: lines, .kern: 0.38]
    }
    func say(_ words: String) {
        isLong = words.count > More.many
        attributedText = NSAttributedString(string: words, attributes: face)
        typingAttributes = face
        asks.isHidden = !words.isEmpty
    }
    /// How tall all of it is.
    func height(for width: CGFloat) -> CGFloat { max(35, ceil(sizeThatFits(CGSize(width: width, height: .infinity)).height)) }

    @objc private func changed() {
        asks.isHidden = !text.isEmpty
        if (text.count > More.many) != isLong, markedTextRange == nil {
            let at = selectedRange
            say(text)
            selectedRange = at
        } else if text.isEmpty { typingAttributes = face }
        onChange()
    }
    @objc private func ended() { onEnd() }
    override func layoutSubviews() {
        super.layoutSubviews()
        asks.frame = CGRect(x: 0, y: 4, width: bounds.width, height: 27)
    }
}

/// A few words under the line, and more of them, with no photo or before one: in the voice of an opened moment. One sign puts
/// them up, right under what was written.
@MainActor
final class Writing: UIView {
    var onPutUp: () -> Void = {}
    var onChange: () -> Void = {}
    /// By hand, and not as something is put in there.
    var onType: () -> Void = {}
    private let title = Title(24, asking: "A few words", returns: .next)
    private let more = More()
    private let wrong = UILabel()
    private lazy var up = Chip(sign: .up, color: Look.bright, saying: "put it up") { [weak self] in self?.onPutUp() }

    init() {
        super.init(frame: .zero)
        title.onChange = { [weak self] in self?.typed() }
        title.onReturn = { [weak self] in self?.goOn() }
        more.onChange = { [weak self] in self?.typed() }
        wrong.numberOfLines = 2
        up.alpha = 0
        for view in [title, more, wrong, up] { addSubview(view) }
        addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped)))
    }
    required init?(coder: NSCoder) { fatalError() }

    struct Draft: Codable, Equatable {
        var title = ""
        var more = ""
        var isNothing: Bool { (title + more).trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    }
    var draft: Draft {
        get { Draft(title: title.text, more: more.text) }
        set {
            title.say(newValue.title)
            more.say(newValue.more)
            changed()
        }
    }
    func begin() { _ = more.text.isEmpty ? title.becomeFirstResponder() : more.becomeFirstResponder() }
    /// What cannot be kept, and why.
    func say(wrong text: String) {
        wrong.attributedText = Look.words(text, Look.cormorant(17, 500, italic: true), Look.bright)
        UIAccessibility.post(notification: .announcement, argument: text)
        setNeedsLayout()
    }

    private func typed() {
        changed()
        onType()
    }
    private func changed() {
        wrong.attributedText = nil
        // What outgrows a title was never one, and goes on below in one piece (few-words.ts, which also sees to it at the end).
        if let text = title.text, text.utf16.count > 200, more.text.isEmpty, title.markedTextRange == nil {
            title.say("")
            more.say(text)
            goOn()
        }
        up.fade(to: draft.isNothing ? 0 : 1, 0.25)
        setNeedsLayout()
        onChange()
    }
    /// To what there is more to say, once the keyboard is done with the key. In the middle of one it goes on correcting the title, and
    /// letters were lost.
    private func goOn() { DispatchQueue.main.async { self.more.becomeFirstResponder() } }
    @objc private func tapped(_ tap: UITapGestureRecognizer) { _ = tap.location(in: self).y < title.frame.maxY ? title.becomeFirstResponder() : more.becomeFirstResponder() }

    override func layoutSubviews() {
        super.layoutSubviews()
        let w = bounds.width
        guard w > 64 else { return }
        title.frame = CGRect(x: 28, y: 4, width: w - 56, height: title.height(for: w - 56))
        let y = title.frame.maxY + 4
        let high = more.height(for: w - 64)
        let said: CGFloat = wrong.attributedText == nil ? 0 : 26
        // The sign stays in sight, and what is longer scrolls.
        more.frame = CGRect(x: 32, y: y, width: w - 64, height: max(35, min(high, bounds.height - y - 52 - said)))
        wrong.frame = CGRect(x: 28, y: more.frame.maxY + 2, width: w - 56, height: said)
        up.frame = CGRect(x: w / 2 - 32, y: more.frame.maxY + 4 + said, width: 64, height: 46)
    }
}
