import UIKit

/// What a tap on the world's history opened (opened.tsx): its name, when it was, a sentence, and where that is from. It stands under
/// the ruler without a ground of its own. The line goes on above it and keeps every finger, but for one on the source, or on words
/// that are too long for their room, which scroll up over the line.
@MainActor
final class Reading: UIView, UIScrollViewDelegate {
    struct About: Decodable, Equatable {
        struct Source: Decodable, Equatable {
            let title: String
            let url: URL
        }
        let id: String
        let name: String
        let when: String
        let words: String?
        let source: Source?
    }
    let about: About
    /// How much of the line the words have scrolled over, 0 to 1.
    var onCover: (CGFloat) -> Void = { _ in }
    var onClose: () -> Void = {}

    private let page = UIScrollView()
    private let soft = CAGradientLayer()
    private let name = UILabel(), when = UILabel(), words = UILabel()
    private lazy var source = Chip(saying: about.source?.title ?? "") { [weak self] in
        if let url = self?.about.source?.url { UIApplication.shared.open(url) }
    }
    /// Longer words than this read better from a straight left edge.
    private static let short = 160
    /// Scrolled by this share of their room, words have the place to themselves.
    private static let covers: CGFloat = 0.2

    private var isLong: Bool { (about.words?.count ?? 0) > Reading.short }

    init(_ about: About) {
        self.about = about
        super.init(frame: .zero)
        func say(_ label: UILabel, _ text: String, _ font: UIFont, _ color: UIColor, _ spacing: CGFloat, _ lineHeight: CGFloat) {
            let all = NSMutableAttributedString(attributedString: Look.words(text, font, color, spacing: spacing, lineHeight: lineHeight))
            let paragraph = NSMutableParagraphStyle()
            (paragraph.minimumLineHeight, paragraph.maximumLineHeight, paragraph.alignment) = (lineHeight, lineHeight, isLong ? .left : .center)
            // Letters that are set apart are not joined, as on the web.
            all.addAttributes([.paragraphStyle: paragraph, .ligature: 0], range: NSRange(location: 0, length: all.length))
            label.attributedText = all
            label.numberOfLines = 0
        }
        say(name, about.name, Look.cormorant(24, 600), Look.bright, 0.02, 30)
        say(when, about.when, Look.jost(13), Look.label, 0.08, 19)
        say(words, about.words ?? "", Look.cormorant(19, 300), Look.label, 0.02, 27.5)
        source.say(Look.words(about.source?.title ?? "", Look.jost(12), Look.label, spacing: 0.06, lineHeight: 16, underlined: true))
        source.titleLabel?.numberOfLines = 0
        source.contentHorizontalAlignment = isLong ? .left : .center
        source.accessibilityTraits = .link
        source.isHidden = about.source == nil
        name.accessibilityTraits = .header
        page.showsVerticalScrollIndicator = false
        page.contentInsetAdjustmentBehavior = .never
        page.delegate = self
        // Words that take the finger to scroll close with a tap, as all around them does.
        page.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped)))
        for one in [name, when, words, source] { page.addSubview(one) }
        addSubview(page)
        soft.colors = [0, 1, 1, 0].map { UIColor(white: 0, alpha: $0).cgColor }
        layer.mask = soft
        // The name first, then the rest.
        alpha = 0
        for one in [name, when, words, source] { one.alpha = 0 }
    }
    required init?(coder: NSCoder) { fatalError() }

    func come() {
        let isCalm = UIAccessibility.isReduceMotionEnabled
        fade(to: 1, isCalm ? 0 : 0.45)
        name.fade(to: 1, isCalm ? 0 : 0.5)
        for one in [when, words, source] { one.fade(to: 1, isCalm ? 0 : 0.8, after: isCalm ? 0 : 0.18) }
        UIAccessibility.post(notification: .screenChanged, argument: name)
    }
    func go() {
        isUserInteractionEnabled = false
        onCover(0)
        let isCalm = UIAccessibility.isReduceMotionEnabled
        fade(to: 0, isCalm ? 0 : 0.45)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.removeFromSuperview() }
    }
    @objc private func tapped() { onClose() }
    override func accessibilityPerformEscape() -> Bool {
        onClose()
        return true
    }

    /// From where the words begin, in this view. Above that is the line, which they may scroll over.
    var under: CGFloat = 0 { didSet { setNeedsLayout() } }
    private var scrolls: Bool { page.contentSize.height > page.bounds.height + 1 }

    override func layoutSubviews() {
        super.layoutSubviews()
        page.frame = bounds
        let w = min(570, bounds.width) - 56, x = (bounds.width - w) / 2
        var y = under
        func put(_ one: UIView, _ high: CGFloat, after gap: CGFloat) {
            one.frame = CGRect(x: x, y: y + gap, width: w, height: high)
            y = one.frame.maxY
        }
        let high = { (label: UILabel) in ceil(label.sizeThatFits(CGSize(width: w, height: .infinity)).height) }
        // Lines about even, or only no word alone on the last one, as long as they stay as many.
        func even(_ label: UILabel, from least: CGFloat, after gap: CGFloat) {
            let most = high(label)
            guard !isLong else { return put(label, most, after: gap) }
            var (narrow, wide) = (w * least, w)
            while wide - narrow > 2 {
                let middle = (narrow + wide) / 2
                if ceil(label.sizeThatFits(CGSize(width: middle, height: .infinity)).height) > most { narrow = middle } else { wide = middle }
            }
            put(label, most, after: gap)
            label.frame = CGRect(x: (bounds.width - ceil(wide)) / 2, y: label.frame.minY, width: ceil(wide), height: most)
        }
        even(name, from: 0.5, after: 0)
        put(when, high(when), after: 6)
        if about.words != nil { even(words, from: 0.88, after: 13) }
        if about.source != nil {
            let size = source.attributedTitle(for: .normal)!.boundingRect(with: CGSize(width: w, height: .infinity), options: .usesLineFragmentOrigin, context: nil)
            put(source, max(44, ceil(size.height) + 28), after: 0)
            // No wider than it is, since beside it a tap closes.
            let wide = min(w, ceil(size.width) + 20)
            source.frame = CGRect(x: isLong ? x : (bounds.width - wide) / 2, y: source.frame.minY, width: wide, height: source.frame.height)
        }
        page.contentSize = CGSize(width: bounds.width, height: y + edge)
        page.isScrollEnabled = scrolls
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        soft.frame = bounds
        soft.locations = [0, NSNumber(value: 28 / bounds.height), NSNumber(value: 1 - edge / bounds.height), 1]
        CATransaction.commit()
    }
    /// How softly they end at the foot. On low phones there is less room for that.
    private var edge: CGFloat { (superview?.bounds.height ?? 0) > 700 ? 28 : 12 }

    func scrollViewDidScroll(_ page: UIScrollView) {
        guard page.bounds.height > 0, isUserInteractionEnabled else { return }
        onCover(min(1, max(0, page.contentOffset.y / (page.bounds.height * Reading.covers))))
    }
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        // What is further down than the page shows is not there for a finger.
        guard isUserInteractionEnabled, bounds.contains(point) else { return nil }
        let at = convert(point, to: page)
        if !source.isHidden, source.frame.contains(at) { return source }
        // Beside them and between them is the line's.
        return scrolls && [name, when, words].contains { $0.frame.contains(at) } ? page : nil
    }
}
