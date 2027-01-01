import UIKit

/// The one question before anything goes from here to the person's account: what goes there, and what does not. It lies under the line,
/// which goes on above it, and the first touch there puts it away until the app is opened again. So it is in the way of nothing.
@MainActor
final class Asking: UIView {
    private let words = UILabel(), more = UILabel()
    private var chips: [Chip] = []
    /// The second of a double-tap is no answer (DESIGN.md).
    private let answersFrom = CACurrentMediaTime() + 0.6

    init(_ onAnswer: @escaping (_ mayGo: Bool) -> Void) {
        super.init(frame: .zero)
        backgroundColor = Look.ground
        for one in [words, more] {
            one.numberOfLines = 0
            addSubview(one)
        }
        chips = Question.answers.map { text, mayGo in
            let chip = Chip(saying: text) { [weak self] in if let self, CACurrentMediaTime() >= answersFrom { onAnswer(mayGo) } }
            chip.say(Look.words(text, Look.jost(16), mayGo ? Look.gold : Look.label, spacing: 0.04, underlined: true))
            addSubview(chip)
            return chip
        }
        alpha = 0
    }
    required init?(coder: NSCoder) { fatalError() }
    override func safeAreaInsetsDidChange() { setNeedsLayout() }

    override func layoutSubviews() {
        super.layoutSubviews()
        let w = Question.width(in: bounds.width), x = (bounds.width - w) / 2
        let high = { (label: UILabel) in ceil(label.sizeThatFits(CGSize(width: w, height: .infinity)).height) }
        let plan = Question.fitting(bounds.height - safeAreaInsets.bottom) { [words] text, size, weight in
            words.attributedText = Look.words(text, Look.cormorant(size, weight), Look.gold, lineHeight: 20)
            return Int((high(words) / 20).rounded())
        }
        words.attributedText = Look.words(Question.asks, Look.cormorant(plan.asks.size, 600), Look.gold, lineHeight: plan.asks.line)
        more.attributedText = Look.words(Question.what, Look.cormorant(plan.what.size, 500), Look.label, lineHeight: plan.what.line)
        var y = plan.top
        for one in [words, more] {
            one.frame = CGRect(x: x, y: y, width: w, height: high(one))
            y += one.frame.height + plan.gap
        }
        // One under the other, so that a thumb never takes one for the other.
        for chip in chips {
            chip.sizeToFit()
            chip.frame = CGRect(x: (bounds.width - chip.frame.width) / 2, y: y, width: chip.frame.width, height: plan.answer)
            y += plan.answer + plan.between
        }
    }
}
