import AuthenticationServices
import UIKit

/// The one button (DESIGN.md), and the page it opens over the line. What works here so far is whether the world's history shows, the
/// account, and whether what is caught here goes there.
@MainActor
final class Wheel: UIView {
    private let account: Account
    var onTouch: () -> Void = {}
    private let page = UIView()
    private let heading = UILabel()
    private let history = Switch(saying: "History")
    private let ruleOver = UIView()
    /// Whether the world's history shows.
    var hasHistory: () -> Bool = { true } { didSet { show() } }
    var onHistory: (Bool) -> Void = { _ in }
    /// Where what is said on the line's own screen ends, from the top, or 0 when nothing is.
    var onSays: (CGFloat) -> Void = { _ in }
    private let name = UILabel()
    private let address = UILabel()
    private let rule = UIView()
    private let caught = UILabel()
    private let goes = UILabel()
    private let ruleUnder = UIView()
    /// What would go, while nothing does.
    private let would = UILabel()
    /// What does not go by itself. A tap opens it.
    private lazy var stuck = Chip(saying: Wheel.stuckWords) { [weak self] in
        guard let self, isOpen, !isTooSoon else { return }
        onStuck()
    }
    private static let stuckWords = "Something here could not go to your account. It is still on this phone."
    /// Whether what is caught here goes to the account. Nil until they were asked.
    var sends: () -> Bool? = { nil }
    var onSends: (Bool) -> Void = { _ in }
    /// Something does not go by itself (Sending).
    var isStuck: () -> Bool = { false }
    var onStuck: () -> Void = {}
    private lazy var turn = Chip(saying: "start") { [weak self] in
        guard let self, isOpen, !isTooSoon, !account.isBusy else { return }
        onSends(sends() != true)
        show()
    }
    private let said = UILabel()
    /// The same words on the line's own screen, under the time in view.
    private let saidOut = UILabel()
    private lazy var press = Chip(saying: "sign in") { [weak self] in self?.pressed() }
    private lazy var button = Chip(saying: "settings") { [weak self] in self?.toggle() }
    /// On the line's own screen while nobody is signed in, as on the web.
    private lazy var signIn = Chip(saying: "Sign in") { [weak self] in
        guard let self, !isTooSoon, !account.isBusy else { return }
        onTouch()
        begin()
    }
    /// At the foot of the page, for whoever looks for it.
    private lazy var licenses = Chip(saying: "font licenses") { [weak self] in
        guard let self, isOpen, !isTooSoon else { return }
        window?.rootViewController?.present(Licenses(), animated: true)
    }
    private let sheet = SignInSheet()
    private(set) var isOpen = false
    /// Something else has the screen.
    var isAway = false { didSet { show() } }
    /// Something is open over all of it.
    var isCovered = false { didSet { show() } }

    init(account: Account) {
        self.account = account
        super.init(frame: .zero)
        button.setImage(Wheel.drawing(Look.label), for: .normal)
        page.backgroundColor = Look.ground.withAlphaComponent(0.94)
        page.alpha = 0
        page.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tapped)))
        heading.attributedText = Wheel.left("Settings", Look.cormorant(21, 600, italic: true), Look.gold)
        name.attributedText = Wheel.left("Account", Look.jost(15), Look.label, spacing: 0.02)
        address.lineBreakMode = .byTruncatingTail
        for one in [ruleOver, rule, ruleUnder] { one.backgroundColor = Look.dim }
        caught.attributedText = Wheel.left("What you catch here", Look.jost(15), Look.label, spacing: 0.02)
        signIn.say(Look.words("Sign in", Look.jost(12), Look.label, spacing: 0.06, underlined: true))
        for one in [would, said, saidOut] { one.numberOfLines = 0 }
        would.attributedText = Wheel.left(Question.would, Look.cormorant(17, 500, italic: true), Look.label, lineHeight: 22)
        stuck.titleLabel?.numberOfLines = 0
        stuck.contentHorizontalAlignment = .left
        let words = NSMutableAttributedString(attributedString: Wheel.left(Wheel.stuckWords, Look.cormorant(17, 500, italic: true), Look.gold, lineHeight: 22))
        words.addAttributes([.underlineStyle: NSUnderlineStyle.single.rawValue, .underlineColor: Look.dim], range: NSRange(location: 0, length: words.length))
        stuck.say(words)
        licenses.say(Look.words("Font licenses", Look.jost(12), Look.label, spacing: 0.06, underlined: true))
        for one in [heading, history, ruleOver, name, address, rule, press, caught, goes, turn, ruleUnder, would, stuck, said, licenses] { page.addSubview(one) }
        history.addAction(UIAction { [weak self] _ in
            guard let self, isOpen, !isTooSoon else { return }
            onHistory(!hasHistory())
            show()
        }, for: .touchUpInside)
        for one in [signIn, page, saidOut, button] { addSubview(one) }
        show()
    }
    required init?(coder: NSCoder) { fatalError() }

    private static func left(_ text: String, _ font: UIFont, _ color: UIColor, spacing: CGFloat = 0, lineHeight: CGFloat? = nil) -> NSAttributedString {
        let words = NSMutableAttributedString(attributedString: Look.words(text, font, color, spacing: spacing, lineHeight: lineHeight))
        let paragraph = NSMutableParagraphStyle()
        if let lineHeight { (paragraph.minimumLineHeight, paragraph.maximumLineHeight) = (lineHeight, lineHeight) }
        words.addAttribute(.paragraphStyle, value: paragraph, range: NSRange(location: 0, length: words.length))
        return words
    }

    // MARK: what it says

    private var leaves: Task<Void, Never>?
    private var shown: Account.Says?
    /// Who is signed in, and what there is to say, as they are now.
    func show() {
        let member = account.member
        history.show(hasHistory())
        address.attributedText = member.map { Wheel.left($0.email, Look.jost(12), Look.label.withAlphaComponent(0.85), spacing: 0.02) }
        address.lineBreakMode = .byTruncatingTail
        press.say(Look.words(member == nil ? "sign in" : "sign out", Look.jost(15), account.isBusy ? Look.label : Look.gold, spacing: 0.02))
        let goesThere = sends() == true
        goes.attributedText = Wheel.left(goesThere ? "goes to your account" : "stays on this phone", Look.jost(12), Look.label.withAlphaComponent(0.85), spacing: 0.02)
        turn.say(Look.words(goesThere ? "stop" : "start", Look.jost(15), account.isBusy ? Look.label : Look.gold, spacing: 0.02))
        turn.accessibilityLabel = goesThere ? "stop sending what you catch here" : "send what you catch here to your account"
        for one in [caught, goes, turn, ruleUnder] { one.isHidden = member == nil }
        would.isHidden = member == nil || goesThere
        stuck.isHidden = member == nil || !goesThere || !isStuck()
        let text = account.says?.rawValue
        said.attributedText = text.map { Wheel.left($0, Look.cormorant(19, 500), Look.label, lineHeight: 26) }
        saidOut.attributedText = text.map { Look.words($0, Look.cormorant(19, 500), Look.label, lineHeight: 26) }
        saidOut.fade(to: isOpen || isAway ? 0 : 1)
        button.fade(to: isAway ? 0 : 1, 0.45)
        button.isUserInteractionEnabled = !isAway
        let asks = member == nil && !isAway && !isCovered && !isOpen
        signIn.fade(to: asks ? 1 : 0, 0.45)
        signIn.isUserInteractionEnabled = asks
        setNeedsLayout()
        guard account.says != shown else { return }
        shown = account.says
        leaves?.cancel()
        guard let says = shown else { return }
        UIAccessibility.post(notification: .announcement, argument: says.rawValue)
        guard !says.stays else { return }
        leaves = Task { [weak self] in
            try? await Task.sleep(for: .seconds(8))
            if !Task.isCancelled { self?.account.saidEnough() }
        }
    }

    // MARK: open and closed

    private var changed = 0.0
    /// The second of a double-tap is not for what the first one brought.
    private var isTooSoon: Bool { CACurrentMediaTime() - changed < 0.4 }
    private func toggle() {
        guard !isTooSoon else { return }
        onTouch()
        swing(open: !isOpen)
    }
    func close() { if isOpen { swing(open: false) } }
    func open() { if !isOpen { swing(open: true) } }
    private func swing(open: Bool) {
        changed = CACurrentMediaTime()
        isOpen = open
        let isCalm = UIAccessibility.isReduceMotionEnabled
        page.fade(to: isOpen ? 1 : 0, isCalm ? 0 : isOpen ? 0.45 : 0.9)
        button.setImage(Wheel.drawing(isOpen ? Look.gold : Look.label), for: .normal)
        button.accessibilityLabel = isOpen ? "close" : "settings"
        // All of this and not only the page, since the wheel closes it.
        accessibilityViewIsModal = isOpen
        UIAccessibility.post(notification: .screenChanged, argument: isOpen ? heading : button)
        // One tooth.
        UIView.animate(withDuration: isCalm ? 0 : 0.45, delay: 0, usingSpringWithDamping: 0.5, initialSpringVelocity: 0) {
            self.button.transform = self.isOpen ? CGAffineTransform(rotationAngle: .pi / 10) : .identity
        }
        show()
    }
    override func accessibilityPerformEscape() -> Bool {
        guard isOpen else { return false }
        close()
        return true
    }
    @objc private func tapped(_ tap: UITapGestureRecognizer) {
        // A slip beside the row's words is meant for them.
        let y = tap.location(in: page).y
        if isOpen, !(history.frame.minY...(ruleUnder.isHidden ? rule : ruleUnder).frame.maxY).contains(y) { toggle() }
    }
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        let found = super.hitTest(point, with: event)
        // Shut, there is only the wheel. Just shut, the line waits for a moment, or a second tap would add something.
        if isOpen || found === signIn && !isTooSoon || found === button || found?.isDescendant(of: button) == true { return found }
        return isTooSoon && changed > 0 && !isAway ? self : nil
    }

    private func pressed() {
        guard isOpen, !isTooSoon, !account.isBusy else { return }
        if account.member != nil { Task { await account.signOut() } } else { begin() }
    }
    private func begin() {
        guard let window, let trying = SigningIn() else { return account.couldNotBegin() }
        sheet.open(trying.address(at: Kairoscope.here.base, as: Kairoscope.test), over: window) { [account] result in
            switch result {
            case .success(let address): if let address { Task { await account.signIn(trying.read(address), of: trying) } }
            case .failure: account.couldNotBegin()
            }
        }
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let (w, top) = (bounds.width, max(bounds.height * 0.04, safeAreaInsets.top + 16))
        page.frame = bounds
        // Its middle is 15.5 under the top of the wordmark.
        button.bounds.size = CGSize(width: 44, height: 44)
        button.center = CGPoint(x: w - 20 - 13.5, y: top + 15.5)
        signIn.sizeToFit()
        signIn.center = CGPoint(x: 20 + signIn.bounds.width / 2, y: button.center.y)
        heading.frame = CGRect(x: 28, y: top + 50, width: w - 56, height: 28)
        history.frame = CGRect(x: 28, y: heading.frame.maxY + 6, width: w - 56, height: 50)
        ruleOver.frame = CGRect(x: 28, y: history.frame.maxY, width: w - 56, height: 1)
        let row = CGRect(x: 28, y: ruleOver.frame.maxY, width: w - 56, height: 56)
        press.sizeToFit()
        press.frame = CGRect(x: row.maxX - press.frame.width, y: row.minY, width: press.frame.width, height: row.height)
        let isTwo = address.attributedText != nil
        name.frame = CGRect(x: 28, y: row.minY + (isTwo ? 8 : 17), width: 120, height: 22)
        address.frame = CGRect(x: 28, y: row.minY + 30, width: press.frame.minX - 28 - 20, height: 18)
        let high = { (label: UILabel, width: CGFloat) in label.attributedText == nil ? 0 : ceil(label.sizeThatFits(CGSize(width: width, height: .infinity)).height) }
        // What is said of the account stands in its row, and the next one begins under that.
        said.frame = CGRect(x: 28, y: row.maxY, width: row.width, height: high(said, row.width))
        let under = said.attributedText == nil ? row.maxY : said.frame.maxY + 14
        rule.frame = CGRect(x: 28, y: under, width: row.width, height: 1)
        turn.sizeToFit()
        turn.frame = CGRect(x: row.maxX - turn.frame.width, y: under, width: turn.frame.width, height: row.height)
        caught.frame = CGRect(x: 28, y: under + 8, width: 200, height: 22)
        goes.frame = CGRect(x: 28, y: under + 30, width: turn.frame.minX - 28 - 20, height: 18)
        ruleUnder.frame = rule.frame.offsetBy(dx: 0, dy: row.height)
        would.frame = CGRect(x: 28, y: ruleUnder.frame.maxY + 12, width: row.width, height: high(would, row.width))
        let size = stuck.titleLabel?.attributedText?.boundingRect(with: CGSize(width: row.width, height: .infinity), options: .usesLineFragmentOrigin, context: nil).size ?? .zero
        stuck.frame = CGRect(x: 28, y: ruleUnder.frame.maxY + 6, width: row.width, height: max(44, ceil(size.height) + 12))
        licenses.sizeToFit()
        licenses.center = CGPoint(x: 28 + licenses.bounds.width / 2, y: bounds.height - max(bounds.height * 0.05, safeAreaInsets.bottom + 24) - 9)
        saidOut.frame = CGRect(x: 24, y: top + 116, width: w - 48, height: high(saidOut, w - 48))
        onSays(saidOut.attributedText == nil || isOpen || isAway ? 0 : saidOut.frame.maxY)
    }
    override func safeAreaInsetsDidChange() { setNeedsLayout() }

    /// wheel.tsx: a rim, 20 teeth, 5 spokes, a hub, and the jewel.
    private static func drawing(_ color: UIColor) -> UIImage {
        UIGraphicsImageRenderer(size: CGSize(width: 27, height: 27)).image { drawing in
            let c = drawing.cgContext
            c.scaleBy(x: 27 / 24, y: 27 / 24)
            c.translateBy(x: 12, y: 12)
            c.setStrokeColor(color.cgColor)
            func around(_ count: Int, _ from: CGFloat, _ to: CGFloat, _ width: CGFloat) {
                c.setLineWidth(width)
                for i in 0..<count {
                    let turn = CGFloat(i) / CGFloat(count) * 2 * .pi
                    c.strokeLineSegments(between: [CGPoint(x: from * sin(turn), y: -from * cos(turn)), CGPoint(x: to * sin(turn), y: -to * cos(turn))])
                }
            }
            func circle(_ radius: CGFloat) -> CGRect { CGRect(x: -radius, y: -radius, width: 2 * radius, height: 2 * radius) }
            around(20, 8.2, 10.4, 0.9)
            c.strokeEllipse(in: circle(8.2))
            around(5, 3.9, 8.2, 0.8)
            c.strokeEllipse(in: circle(3.7))
            c.setFillColor(Look.bright.cgColor)
            c.fillEllipse(in: circle(1.7))
        }.withRenderingMode(.alwaysOriginal)
    }
}

/// A setting that is on or off. All of its row takes the tap. A button, since the page's own tap leaves only those alone.
private final class Switch: UIButton {
    private let name = UILabel(), turned = UILabel()
    init(saying: String) {
        super.init(frame: .zero)
        name.attributedText = Look.words(saying, Look.jost(15), Look.label, spacing: 0.02)
        for one in [name, turned] { addSubview(one) }
        isAccessibilityElement = true
        accessibilityLabel = saying
        accessibilityTraits = .toggleButton
    }
    required init?(coder: NSCoder) { fatalError() }
    func show(_ isOn: Bool) {
        turned.attributedText = Look.words(isOn ? "on" : "off", Look.jost(15), isOn ? Look.gold : Look.label, spacing: 0.02)
        accessibilityValue = isOn ? "on" : "off"
        setNeedsLayout()
    }
    override var isHighlighted: Bool { didSet { alpha = isHighlighted ? 0.5 : 1 } }
    override func layoutSubviews() {
        super.layoutSubviews()
        for one in [name, turned] { one.sizeToFit() }
        name.center = CGPoint(x: name.bounds.width / 2, y: bounds.midY)
        turned.center = CGPoint(x: bounds.width - turned.bounds.width / 2, y: bounds.midY)
    }
}

/// The system's own sheet, where the person picks their Google account.
@MainActor
private final class SignInSheet: NSObject, ASWebAuthenticationPresentationContextProviding {
    private var session: ASWebAuthenticationSession?
    private var window: UIWindow?
    enum Problem: Error { case didNotOpen }

    /// Nil when they closed it themselves.
    func open(_ address: URL, over window: UIWindow, _ done: @escaping @MainActor (Result<URL?, Error>) -> Void) {
        guard session == nil else { return }
        self.window = window
        let session = ASWebAuthenticationSession(url: address, callbackURLScheme: SigningIn.scheme) { back, error in
            Task { @MainActor in
                self.session = nil
                if let back { done(.success(back)) } else if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin { done(.success(nil)) } else { done(.failure(Problem.didNotOpen)) }
            }
        }
        session.presentationContextProvider = self
        self.session = session
        if !session.start() {
            self.session = nil
            done(.failure(Problem.didNotOpen))
        }
    }
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { window! }
}
