import UIKit

/// The one question before anything goes from here to the person's account: what goes there, and what does not. It lies under the line,
/// which goes on above it, and the first touch there puts it away until the app is opened again. So it is in the way of nothing.
@MainActor
final class Asking: UIView {
    static let question = "Keep what you catch here in your account too?"
    /// True as it stands: what goes is what Keeping/Ours.swift sends.
    static let what = "Your words and dates go to Kairoscope, with a small copy of each photo. The photos themselves stay in your library."
    /// The same, while nothing goes.
    static let would = "Sent, it is your words and dates that go to Kairoscope, with a small copy of each photo. The photos themselves stay in your library."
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
        words.attributedText = Look.words(Asking.question, Look.cormorant(24, 600), Look.gold, lineHeight: 29)
        more.attributedText = Look.words(Asking.what, Look.cormorant(19, 500), Look.label, lineHeight: 26)
        chips = [("yes", true, Look.gold), ("no, only here", false, Look.label)].map { text, mayGo, color in
            let chip = Chip(saying: text) { [weak self] in if let self, CACurrentMediaTime() >= answersFrom { onAnswer(mayGo) } }
            chip.say(Look.words(text, Look.jost(16), color, spacing: 0.04, underlined: true))
            addSubview(chip)
            return chip
        }
        alpha = 0
    }
    required init?(coder: NSCoder) { fatalError() }

    override func layoutSubviews() {
        super.layoutSubviews()
        let w = min(bounds.width - 64, 420), x = (bounds.width - w) / 2
        var y: CGFloat = 20
        for one in [words, more] {
            let high = ceil(one.sizeThatFits(CGSize(width: w, height: .infinity)).height)
            one.frame = CGRect(x: x, y: y, width: w, height: high)
            y += high + 12
        }
        // One under the other, so that a thumb never takes one for the other.
        for chip in chips {
            chip.sizeToFit()
            chip.frame = CGRect(x: (bounds.width - chip.frame.width) / 2, y: y, width: chip.frame.width, height: 48)
            y += 52
        }
    }
}
