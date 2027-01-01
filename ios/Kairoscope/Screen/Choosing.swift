import UIKit

/// Several moments that one tap may have meant, by their names, under the line (opened.tsx). A tap on a name opens it, and one
/// anywhere else puts them away.
@MainActor
final class Choosing: UIView {
    private let top: CGFloat
    private let onPick: (String?) -> Void
    private let ground = UIView()
    /// What is cut off there goes softly.
    private let edge = CAGradientLayer()
    private static let soft: CGFloat = 24
    private let list = UIScrollView()
    private var rows: [UIButton] = []

    init(_ all: [Core.Choice], under top: CGFloat, onPick: @escaping (_ entry: String?) -> Void) {
        (self.top, self.onPick) = (top, onPick)
        super.init(frame: .zero)
        accessibilityViewIsModal = true
        ground.backgroundColor = Look.ground
        edge.colors = [Look.ground.withAlphaComponent(0).cgColor, Look.ground.cgColor]
        list.alwaysBounceVertical = false
        list.contentInsetAdjustmentBehavior = .never
        rows = all.map { one in
            let row = UIButton(primaryAction: UIAction { _ in onPick(one.entry) })
            let words = NSMutableAttributedString(attributedString: Look.words(one.name + "\n", Look.cormorant(21, 600), Look.gold, lineHeight: 25))
            words.append(Look.words(one.when, Look.jost(12), Look.label, spacing: 0.06, lineHeight: 17))
            row.setAttributedTitle(words, for: .normal)
            row.titleLabel?.numberOfLines = 3
            row.titleLabel?.lineBreakMode = .byTruncatingTail
            row.accessibilityLabel = "\(one.name), \(one.when)"
            return row
        }
        layer.addSublayer(edge)
        addSubview(ground)
        addSubview(list)
        rows.forEach(list.addSubview)
        addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped)))
    }
    required init?(coder: NSCoder) { fatalError() }
    @objc private func tapped() { onPick(nil) }
    override func accessibilityPerformEscape() -> Bool {
        onPick(nil)
        return true
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        ground.frame = CGRect(x: 0, y: top, width: bounds.width, height: bounds.height - top)
        edge.frame = CGRect(x: 0, y: top - Choosing.soft, width: bounds.width, height: Choosing.soft)
        list.frame = ground.frame
        var y: CGFloat = 16
        for row in rows {
            let high = row.titleLabel!.sizeThatFits(CGSize(width: bounds.width - 56, height: .infinity)).height
            row.frame = CGRect(x: 28, y: y, width: bounds.width - 56, height: max(56, high + 12))
            y = row.frame.maxY
        }
        list.contentSize = CGSize(width: bounds.width, height: y + max(24, safeAreaInsets.bottom))
    }
}
