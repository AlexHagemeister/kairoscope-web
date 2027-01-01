import UIKit

/// The license of the two faces, which has to be with every copy of them and easy to see. It is read from the file that lies beside
/// them in the app (Fonts). Nothing else that others made is in here.
final class Licenses: UIViewController {
    private let heading = UILabel()
    private let text = UITextView()
    private lazy var close = Chip(sign: .close, saying: "close") { [weak self] in self?.dismiss(animated: true) }

    init() {
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = .overFullScreen
        modalTransitionStyle = .crossDissolve
    }
    required init?(coder: NSCoder) { fatalError() }
    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Look.ground
        view.accessibilityViewIsModal = true
        heading.attributedText = NSAttributedString(string: "Font licenses", attributes: [.font: Look.cormorant(21, 600, italic: true), .foregroundColor: Look.gold])
        heading.accessibilityTraits = .header
        let lines = NSMutableParagraphStyle()
        (lines.minimumLineHeight, lines.maximumLineHeight) = (19, 19)
        let said = Bundle.main.url(forResource: "FONTS-LICENSE", withExtension: "txt").flatMap { try? String(contentsOf: $0, encoding: .utf8) } ?? ""
        text.attributedText = NSAttributedString(string: said, attributes: [.font: Look.jost(13), .foregroundColor: Look.label, .paragraphStyle: lines])
        text.backgroundColor = .clear
        text.isEditable = false
        text.indicatorStyle = .white
        text.contentInsetAdjustmentBehavior = .never
        text.textContainer.lineFragmentPadding = 0
        for one in [heading, text, close] { view.addSubview(one) }
    }
    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        // Where the page under it has the same (Wheel).
        let (size, safe) = (view.bounds.size, view.safeAreaInsets)
        let top = max(size.height * 0.04, safe.top + 16)
        close.bounds.size = CGSize(width: 44, height: 44)
        close.center = CGPoint(x: size.width - 20 - 13.5, y: top + 15.5)
        heading.frame = CGRect(x: 28, y: top + 50, width: size.width - 56, height: 28)
        text.frame = CGRect(x: 0, y: heading.frame.maxY + 12, width: size.width, height: size.height - heading.frame.maxY - 12)
        text.textContainerInset = UIEdgeInsets(top: 0, left: 28, bottom: safe.bottom + 24, right: 28)
    }
    override func accessibilityPerformEscape() -> Bool {
        dismiss(animated: true)
        return true
    }
}
