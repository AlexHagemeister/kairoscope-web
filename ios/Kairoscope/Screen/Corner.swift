import UIKit

/// One quiet line in the bottom right corner, over the row at the foot: how far it is with photos that were chosen together, or
/// what has to be said of them. Where something can be done about it, a tap does it.
@MainActor
final class Corner: UIView {
    private let chip = Chip(saying: "") {}
    private var does: (() -> Void)?
    private var goes: DispatchWorkItem?
    private(set) var isSaying = false
    /// The line is up, or something is open over it.
    var isAway = false { didSet { show() } }

    init() {
        super.init(frame: .zero)
        alpha = 0
        chip.addAction(UIAction { [weak self] _ in self?.does?() }, for: .touchUpInside)
        addSubview(chip)
    }
    required init?(coder: NSCoder) { fatalError() }

    /// It stays until something else is said, or for so many seconds.
    func say(_ text: String, for seconds: Double? = nil, does: (() -> Void)? = nil) {
        goes?.cancel()
        self.does = does
        isSaying = !text.isEmpty
        if isSaying {
            chip.say(Look.words(text, Look.jost(13, evenDigits: true), does == nil ? Look.label : Look.gold, spacing: 0.06, underlined: does != nil))
            chip.accessibilityTraits = does == nil ? .staticText : .button
            setNeedsLayout()
        }
        show()
        guard let seconds else { return }
        let goes = DispatchWorkItem { [weak self] in self?.say("") }
        self.goes = goes
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: goes)
    }
    private func show() {
        isUserInteractionEnabled = isSaying && !isAway && does != nil
        fade(to: isSaying && !isAway ? 1 : 0)
    }
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        let found = super.hitTest(point, with: event)
        return found === self ? nil : found
    }
    override func layoutSubviews() {
        super.layoutSubviews()
        chip.sizeToFit()
        chip.frame = CGRect(x: bounds.width - 20 - chip.bounds.width, y: 0, width: chip.bounds.width, height: 44)
    }
}
