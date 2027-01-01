import UIKit

/// Colors, faces, and signs, from DESIGN.md, "Values".
@MainActor
enum Look {
    nonisolated static let ground = UIColor(red: 5 / 255, green: 4 / 255, blue: 3 / 255, alpha: 1)
    nonisolated static let gold = UIColor(red: 232 / 255, green: 197 / 255, blue: 106 / 255, alpha: 1)
    nonisolated static let bright = UIColor(red: 255 / 255, green: 215 / 255, blue: 128 / 255, alpha: 1)
    nonisolated static let label = UIColor(red: 156 / 255, green: 138 / 255, blue: 94 / 255, alpha: 1)
    nonisolated static let dim = UIColor(red: 58 / 255, green: 48 / 255, blue: 32 / 255, alpha: 1)

    static let typefaces = Typefaces(folder: Bundle.main.resourceURL!)
    static func jost(_ size: CGFloat, evenDigits: Bool = false) -> UIFont { typefaces.font("Jost", size, evenDigits: evenDigits) as UIFont }
    static func cormorant(_ size: CGFloat, _ weight: Int, italic: Bool = false) -> UIFont { typefaces.font("Cormorant", size, weight: weight, italic: italic) as UIFont }

    static func words(_ text: String, _ font: UIFont, _ color: UIColor, spacing: CGFloat = 0, lineHeight: CGFloat? = nil, underlined: Bool = false) -> NSAttributedString {
        let paragraph = NSMutableParagraphStyle()
        paragraph.alignment = .center
        if let lineHeight { (paragraph.minimumLineHeight, paragraph.maximumLineHeight) = (lineHeight, lineHeight) }
        var all: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: color, .paragraphStyle: paragraph, .kern: spacing * font.pointSize]
        if underlined { (all[.underlineStyle], all[.underlineColor]) = (NSUnderlineStyle.single.rawValue, dim) }
        return NSAttributedString(string: text, attributes: all)
    }

    enum Sign { case close, check, photos, camera, flip, back, pen, up }

    /// Drawn in 24 by 24, in lines 1.3 thick with round ends.
    static func sign(_ sign: Sign, _ size: CGFloat = 26, _ color: UIColor = label) -> UIImage {
        UIGraphicsImageRenderer(size: CGSize(width: size, height: size)).image { drawing in
            let c = drawing.cgContext
            c.scaleBy(x: size / 24, y: size / 24)
            c.setLineWidth(1.3)
            c.setLineCap(.round)
            c.setLineJoin(.round)
            c.setStrokeColor(color.cgColor)
            func line(_ points: (CGFloat, CGFloat)...) { c.addLines(between: points.map { CGPoint(x: $0.0, y: $0.1) }) }
            func box(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ r: CGFloat) {
                c.addPath(UIBezierPath(roundedRect: CGRect(x: x, y: y, width: w, height: h), cornerRadius: r).cgPath)
            }
            switch sign {
            case .close:
                line((6.5, 6.5), (17.5, 17.5))
                line((17.5, 6.5), (6.5, 17.5))
            case .check: line((5, 12.8), (9.6, 17.4), (19, 7.4))
            case .photos:
                box(3.5, 5.5, 17, 13, 1.6)
                c.addEllipse(in: CGRect(x: 7.1, y: 8.5, width: 3, height: 3))
                line((4, 16.6), (8.6, 13.2), (11.6, 15.4), (15.4, 11.4), (20.4, 16))
            case .camera:
                box(3.5, 7.5, 17, 11.5, 1.8)
                line((8.4, 7.5), (9.8, 5), (14.2, 5), (15.6, 7.5))
                c.addEllipse(in: CGRect(x: 8.7, y: 9.9, width: 6.6, height: 6.6))
            case .pen:
                line((4.5, 19.5), (5.7, 15.1), (15.9, 4.9), (19.1, 8.1), (8.9, 18.3), (4.5, 19.5))
                line((13.4, 7.4), (16.6, 10.6))
            case .up:
                line((12, 19.5), (12, 5))
                line((6.4, 10.6), (12, 5), (17.6, 10.6))
            case .flip:
                c.addArc(center: CGPoint(x: 12, y: 12), radius: 7, startAngle: .pi * 1.08, endAngle: .pi * 1.85, clockwise: false)
                c.strokePath()
                c.addArc(center: CGPoint(x: 12, y: 12), radius: 7, startAngle: .pi * 0.08, endAngle: .pi * 0.85, clockwise: false)
                c.strokePath()
                line((18.4, 5.4), (18.4, 9), (14.9, 9))
                line((5.6, 18.6), (5.6, 15), (9.1, 15))
            case .back:
                line((8.6, 5.6), (4.8, 9.4), (8.6, 13.2))
                line((4.8, 9.4), (14.4, 9.4))
                c.addArc(center: CGPoint(x: 14.4, y: 14), radius: 4.6, startAngle: -.pi / 2, endAngle: .pi / 2, clockwise: false)
                c.addLine(to: CGPoint(x: 10, y: 18.6))
            }
            c.strokePath()
        }.withRenderingMode(.alwaysOriginal)
    }
}

/// Words or a sign that take a touch at least 44 wide and tall, larger than what is drawn.
final class Chip: UIButton {
    private let does: () -> Void
    init(sign: Look.Sign? = nil, color: UIColor = Look.label, saying: String, does: @escaping () -> Void) {
        self.does = does
        super.init(frame: .zero)
        if let sign { setImage(Look.sign(sign, 26, color), for: .normal) }
        accessibilityLabel = saying
        addAction(UIAction { [weak self] _ in self?.does() }, for: .touchUpInside)
    }
    required init?(coder: NSCoder) { fatalError() }
    private var before: CGFloat = 1
    override var isHighlighted: Bool {
        didSet {
            guard isHighlighted != oldValue else { return }
            // What the tap did may have faded it meanwhile, and then it stays so.
            if isHighlighted { (before, alpha) = (alpha, 0.5) } else if alpha == 0.5 { alpha = before }
        }
    }
    func say(_ text: NSAttributedString) {
        setAttributedTitle(text, for: .normal)
        accessibilityLabel = text.string
    }
    override func point(inside point: CGPoint, with event: UIEvent?) -> Bool {
        bounds.insetBy(dx: min(0, (bounds.width - 44) / 2), dy: min(0, (bounds.height - 44) / 2)).contains(point)
    }
}

extension UIView {
    /// In and out, and never in the way while it is not there.
    func fade(to alpha: CGFloat, _ seconds: Double = 0.35, after delay: Double = 0) {
        UIView.animate(withDuration: seconds, delay: delay, options: [.curveEaseInOut, .beginFromCurrentState, .allowUserInteraction]) { self.alpha = alpha }
    }
}
