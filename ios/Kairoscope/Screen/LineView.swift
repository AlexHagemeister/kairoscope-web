import UIKit

/// The running line, with the name over it, the time, and the way back at the foot. It has the core, and every finger on it goes
/// there. What the core says of it is shown here, and the rest is handed on.
@MainActor
final class LineView: UIView {
    let core: Core
    let copies: Copies
    private let store: Store
    private let canvas: Canvas
    private let header = UIView()
    private let wordmark = UILabel()
    private let caption = UILabel()
    /// What to call the time in view, near the beginning.
    private let age = UILabel()
    private let back = UILabel()
    #if DEBUG
    private let times = Times()
    #endif
    private let hint = UILabel()
    private let dot = Dot()

    /// What the core says that is not only about the line: what happened, and about what.
    var onTell: (_ what: String, _ about: String) -> Void = { _, _ in }
    /// A finger comes down, before anything is done about it.
    var onTouch: () -> Void = {}
    /// A finger on the dot may be about to take a photo, or it is not.
    var onReady: (Bool) -> Void = { _ in }
    /// Something begins to be added, or that is over.
    var onRaise: (Bool) -> Void = { _ in }
    var onCover: (Bool) -> Void = { _ in }
    /// Drawn with every frame while it is open.
    weak var disc: Canvas?
    /// Something is being added, and the line is up.
    private(set) var isRaised = false
    /// Something stands where the words for the way back would be.
    var isFootTaken = false { didSet { showBack() } }
    /// Something else has the whole screen.
    var isCovered = false {
        didSet {
            wasTouched()
            core.call("busy", isCovered)
            onCover(isCovered)
        }
    }

    /// Something of the world's history is open under it. A tap on the line closes that.
    var isRead = false { didSet { showBack() } }
    /// Words that are read have scrolled over this share of it, and it makes way for them.
    var covered: CGFloat = 0 {
        didSet {
            guard covered != oldValue else { return }
            canvas.alpha = 1 - 0.92 * covered
            core.call("covered", covered)
        }
    }

    private var captionText = ""
    private var pointed = ""
    private var ageText = ""
    private var isAway = false
    private var laidOut = CGSize.zero
    private var insets = UIEdgeInsets.zero
    private var lastTouch = 0.0
    private var onReturn: [Int: CGPoint] = [:]
    private var early: (id: Int, at: CGPoint)?
    private var link: CADisplayLink?

    init(store: Store) {
        let typefaces = Look.typefaces
        let copies = Copies(store)
        (self.store, self.copies) = (store, copies)
        core = try! Core(script: Bundle.main.url(forResource: "core", withExtension: "js")!, typefaces: typefaces)
        canvas = Canvas(crew: Crew(4, typefaces: typefaces) { copies[$0] }, ground: 0xFF05_0403, aside: false)
        super.init(frame: .zero)
        core.sizeOf = { copies.size($0) }
        core.onTell = { [weak self] what, about in MainActor.assumeIsolated { self?.hear(what, about) } }
        for one in [canvas, header, back, hint, dot] { addSubview(one) }
        canvas.onTouch = { [weak self] in self?.touch($0, $1, $2, $3, $4) }
        wordmark.attributedText = Look.words("Kairoscope", Look.cormorant(28, 500), Look.bright, spacing: 0.32, lineHeight: 34)
        #if DEBUG
        addSubview(times)
        wordmark.isUserInteractionEnabled = true
        wordmark.addGestureRecognizer(UILongPressGestureRecognizer(target: self, action: #selector(toggleTimes)))
        #endif
        for one in [wordmark, caption, age] { header.addSubview(one) }
        back.numberOfLines = 2
        back.alpha = 0
        hint.alpha = 0
        // Until it can be read what they know, nothing is taught.
        known = (try? Set(Hint.allCases.filter { try store.note($0.rawValue) != nil })) ?? Set(Hint.allCases)
        // As the last time. Where that cannot be read, it is there.
        isHistoryOn = (try? store.note(LineView.noHistory)) ?? nil == nil
        core.call("history", isHistoryOn)
        showBack()
        dot.onPress = { [weak self] in self?.core.call("addNow") }
        NotificationCenter.default.addObserver(self, selector: #selector(isShort), name: UIApplication.didReceiveMemoryWarningNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(calm), name: UIAccessibility.reduceMotionStatusDidChangeNotification, object: nil)
        calm()
        let link = CADisplayLink(target: self, selector: #selector(drawFrame))
        link.add(to: .main, forMode: .common)
        self.link = link
    }
    required init?(coder: NSCoder) { fatalError() }

    /// Everything there is, but for the moments and photos that are still in the air. False when it could not be read just now, and
    /// then what the line showed is there still.
    @discardableResult
    func show(without inTheAir: Set<String> = []) -> Bool {
        do {
            let (entries, photos) = try (store.entries(), store.photos())
            core.have(entries.filter { !inTheAir.contains($0.id) }, photos.filter { !inTheAir.contains($0.id) })
            return true
        } catch {
            NSLog("The line could not be read: \(error)")
            return false
        }
    }
    /// Nothing is on it, until it is shown anew.
    func clear() {
        core.have([], [])
    }
    /// Whether a finger was on it since then, on the clock of CACurrentMediaTime.
    func isUntouched(since: Double) -> Bool { lastTouch < since }
    private var rests = 0
    func rest(_ isResting: Bool) {
        rests += 1
        core.call("hide", isResting)
        link?.isPaused = isResting
        if isResting {
            // iOS takes a picture of the app once it has left, and shows that when it comes back. The light is to be in it.
            let (time, mine) = (MoreTime(), rests)
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
                if let self, self.rests == mine { self.canvas.dropLight() }
                time.end()
            }
            return
        }
        // At once, and not in the next frame, or that picture would give way to a dark one.
        canvas.owesLight()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        canvas.drawLight()
        CATransaction.commit()
        if lightsAre == .missing { readyLights() }
    }
    /// Small copies that are off the screen leave memory. The core knows which, and asks again when one is seen.
    func thin(to most: Int) { core.call("forget", copies.thin(core.call("unseen")?.toArray() as? [String] ?? [], to: most)) }
    @objc private func isShort() { thin(to: 0) }
    private var frames = 0
    @objc private func calm() { core.call("calm", UIAccessibility.isReduceMotionEnabled) }

    // MARK: places (DESIGN.md, "Places on the screen")

    /// How far the tallest tick reaches.
    private var reach: CGFloat { 7 + min(65, bounds.height * 0.087) }
    /// Where the line is while something is being added.
    var raisedTo: CGFloat { max(24, safeAreaInsets.top) + reach + 30 }
    /// From where on there is room under it then.
    var underRaised: CGFloat { raisedTo + reach + 14 }
    /// Where words stand that are read under it, as on the web, and how far up they may scroll.
    var underRuler: CGFloat { bounds.height / 2 + reach + 20 }
    var forReading: CGRect {
        let top = max(bounds.height * 0.04, safeAreaInsets.top + 16) + 96
        return CGRect(x: 0, y: top, width: bounds.width, height: bounds.height - foot - 38 - top)
    }
    /// And where it runs otherwise.
    var underHome: CGFloat { bounds.height / 2 + reach + 24 }
    /// The height of the row at the foot, from the bottom.
    var foot: CGFloat { max(bounds.height * 0.05, safeAreaInsets.bottom + 24) }

    override func layoutSubviews() {
        super.layoutSubviews()
        let (size, safe) = (bounds.size, safeAreaInsets)
        // Before there is a window nobody knows what the phone keeps for itself, and history would be laid out twice.
        guard window != nil, size.width > 0, size != laidOut || safe != insets else { return }
        (laidOut, insets) = (size, safe)
        canvas.bounds = CGRect(origin: .zero, size: size)
        canvas.center = CGPoint(x: size.width / 2, y: size.height / 2)
        let top = max(size.height * 0.04, safe.top + 16)
        header.frame = CGRect(x: 0, y: top, width: size.width, height: 104)
        // What spacing there is after the last letter would pull them to the left.
        wordmark.frame = CGRect(x: 4.5, y: 0, width: size.width, height: 34)
        caption.frame = CGRect(x: 0.7, y: 48.4, width: size.width, height: 18)
        age.frame = CGRect(x: 12, y: 78.3, width: size.width - 24, height: 24)
        back.bounds.size = CGSize(width: size.width, height: 36)
        back.center = CGPoint(x: size.width / 2, y: size.height - foot - 20)
        hint.frame = CGRect(x: 0, y: size.height - foot - 18, width: size.width, height: 16)
        dot.frame = CGRect(x: size.width / 2 - 22, y: size.height / 2 - 22, width: 44, height: 44)
        #if DEBUG
        times.frame = CGRect(x: 20, y: top + 76, width: size.width - 40, height: 90)
        #endif
        // From under the name of the time in view to over the row at the bottom, as on the web.
        core.call("resize", size.width, size.height, top + 116, foot + 49, [row(caption), row(age)])
    }
    /// As the core has it, which knows how wide its words are.
    private func row(_ label: UILabel) -> [String: CGFloat] {
        let box = label.frame.offsetBy(dx: 0, dy: header.frame.minY)
        return ["left": box.minX, "right": box.maxX, "top": box.minY, "bottom": box.maxY]
    }
    override func safeAreaInsetsDidChange() { setNeedsLayout() }
    override func didMoveToWindow() { setNeedsLayout() }

    func raise(_ isUp: Bool, soon: Bool = false) {
        isRaised = isUp
        onRaise(isUp)
        let calm = UIAccessibility.isReduceMotionEnabled
        let to = isUp ? CGAffineTransform(translationX: 0, y: raisedTo - bounds.height / 2) : .identity
        // A second tap may send it home, so it waits a moment, and is up at the same time all the same.
        let glide = UIViewPropertyAnimator(duration: calm ? 0 : soon ? 0.54 : 0.7, controlPoint1: CGPoint(x: 0.4, y: 0), controlPoint2: CGPoint(x: 0.2, y: 1)) { self.canvas.transform = to }
        glide.startAnimation(afterDelay: soon && !calm ? 0.16 : 0)
        header.fade(to: isUp ? 0 : 1, 0.45, after: soon ? 0.16 : 0)
        showBack()
    }
    private func showBack() {
        let shows = (isAway || isRead) && !isRaised && !isFootTaken
        // It says what it said until it is gone.
        if shows { back.attributedText = Look.words(isRead ? "TAP ANYWHERE TO CLOSE" : "DOUBLE-TAP TO RETURN\nTO THE PRESENT MOMENT", Look.jost(11), Look.label, spacing: 0.24, lineHeight: 16) }
        back.fade(to: shows ? 1 : 0)
        UIView.animate(withDuration: 0.35) { self.back.transform = shows ? .identity : CGAffineTransform(translationX: 0, y: 8) }
        // One line stands where the second of two does.
        back.center.y = bounds.height - foot - (isRead ? 12 : 20)
        // Away from now it is nowhere near the middle.
        dot.isAccessibilityElement = !isAway && !isRaised
        showHint()
    }

    // MARK: what there is to know (hints.ts)

    /// One at a time, and the next one only once this was done.
    enum Hint: String, CaseIterable {
        case see = "knows the pinch", now = "knows the dot"
        var words: String { self == .now ? "tap the dot to add now" : "Pinch to see all of time" }
    }
    private var known: Set<Hint> = []
    /// With history off there is little to see, however far out.
    private var toTeach: Hint? { Hint.allCases.first { !known.contains($0) && ($0 != .see || isHistoryOn) } }
    private var taught: Hint?
    /// They did it, so it is never said again.
    func learned(_ hint: Hint) {
        guard known.insert(hint).inserted else { return }
        do { try store.note(hint.rawValue, "yes") } catch { NSLog("What they know could not be written down: \(error)") }
        showHint()
    }
    private func showHint() {
        let next = toTeach
        let shows = taught != nil && taught == next && !isAway && !isRaised && !isFootTaken && !isRead
        hint.fade(to: shows ? 1 : 0, 1.2)
        guard taught != next else { return }
        // The one before has to be gone.
        DispatchQueue.main.asyncAfter(deadline: .now() + (taught == nil ? 0 : 1.2)) { [weak self] in
            guard let self, taught != next, next == toTeach else { return }
            taught = next
            hint.attributedText = next.map { Look.words($0.words.uppercased(), Look.jost(10), Look.label, spacing: 0.24) }
            hint.accessibilityLabel = next?.words
            showHint()
        }
    }

    // MARK: the world's history

    private static let noHistory = "history is off"
    private(set) var isHistoryOn = true
    func turnHistory(on: Bool) {
        isHistoryOn = on
        core.call("history", on)
        do { try store.note(LineView.noHistory, on ? nil : "yes") } catch { NSLog("Whether history shows could not be written down: \(error)") }
        showHint()
    }

    // MARK: each frame

    private var wasQuick: Bool?
    /// What the light at the beginning is drawn with. It gets ready when one is still a few pinches away.
    private var lights: Light.Kit?
    private var lightsAre = Lights.notWanted
    private enum Lights { case notWanted, comingUp, here, missing }
    private func readyLights() {
        guard lightsAre == .notWanted || lightsAre == .missing else { return }
        lightsAre = .comingUp
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            let kit = Result { try Light.Kit(tables: Bundle.main.url(forResource: "light", withExtension: "bin")) }
            DispatchQueue.main.async {
                guard let self else { return }
                switch kit {
                case .success(let kit):
                    (self.lights, self.lightsAre) = (kit, .here)
                    self.core.call("lights", true)
                case .failure(let error):
                    // The line is plain there, and it is tried again when they come back to the app.
                    NSLog("There is no light at the beginning: \((error as? Light.Missing)?.what ?? "\(error)")")
                    self.lightsAre = .missing
                }
            }
        }
    }

    @objc private func drawFrame(_ link: CADisplayLink) {
        let began = CACurrentMediaTime()
        // While nothing but the clock moves, half as often is as smooth, and keeps the phone cool.
        let isQuick = isRaised || began - lastTouch < 4
        if isQuick != wasQuick { link.preferredFrameRateRange = isQuick ? CAFrameRateRange(minimum: 80, maximum: 120, preferred: 120) : CAFrameRateRange(minimum: 30, maximum: 60, preferred: 60) }
        wasQuick = isQuick
        guard !isCovered || isQuick else { return }

        let has = core.frame(at: link.timestamp * 1000)
        core.readStrings()
        #if DEBUG
        let asked = CACurrentMediaTime()
        #endif
        // What is drawn of the light and of the line goes onto the screen together.
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        defer { CATransaction.commit() }
        if has & 4 != 0, let lights { core.light { canvas.lit($0, with: lights) } }
        canvas.drawLight()
        if has & 1 != 0, canvas.isReady() {
            core.drawn(1) { numbers, length, strength in
                canvas.draw(numbers, length, strings: core.strings, scale: canvas.traitCollection.displayScale)
                let shows = CGFloat(strength) * (1 - 0.92 * covered)
                if !isRaised || canvas.alpha != shows { canvas.alpha = shows }
            }
        }
        if let disc, has & 2 != 0, disc.isReady() {
            core.drawn(2) { numbers, length, _ in disc.draw(numbers, length, strings: core.strings, scale: 1) }
        }
        let gone = Array(Set(canvas.letGo() + (disc?.letGo() ?? [])))
        if !gone.isEmpty { core.call("letGo", gone) }
        frames += 1
        if frames % 120 == 0, copies.bytes > Copies.most { thin(to: Copies.most) }
        #if DEBUG
        if !times.isHidden { times.count(link, core: asked - began, line: canvas.spent, light: canvas.lit, waited: canvas.waited, disc: disc?.spent ?? 0) }
        #endif
    }
    #if DEBUG
    @objc private func toggleTimes(_ press: UILongPressGestureRecognizer) {
        if press.state == .began { times.toggle() }
    }
    #endif

    // MARK: fingers

    func wasTouched() { lastTouch = CACurrentMediaTime() }

    private func touch(_ kind: Int, _ id: Int, _ at: CGPoint, _ time: Double, _ isFirst: Bool) {
        wasTouched()
        if kind == 0 {
            onTouch()
            if isFirst && back.alpha > 0.5 && !isRaised && !isRead && back.frame.insetBy(dx: 60, dy: -9).contains(at) { onReturn[id] = at }
            // The camera takes a moment to start, and the time the finger is down is most of it.
            if isFirst, !isRaised, abs(at.y - bounds.height / 2) <= reach, core.call("onDot", at.x)?.toBool() == true {
                early = (id, at)
                onReady(true)
            } else { giveUpEarly() }
        } else if let early, early.id == id {
            if kind == 1, hypot(at.x - early.at.x, at.y - early.at.y) > 10 { giveUpEarly() }
            // A tap has begun something by now. If not, it was none.
            if kind >= 2 { DispatchQueue.main.async { self.giveUpEarly() } }
        }
        core.call("touch", kind, id, at.x, at.y, time, isFirst, onReturn[id] != nil)
        if kind >= 2, let began = onReturn.removeValue(forKey: id), kind == 2, hypot(at.x - began.x, at.y - began.y) <= 10 { core.call("returnToNow") }
    }
    private func giveUpEarly() {
        guard early != nil else { return }
        early = nil
        onReady(false)
    }

    // MARK: what the core says

    private func hear(_ what: String, _ about: String) {
        switch what {
        case "caption":
            captionText = about
            showCaption()
        case "pointed":
            pointed = about
            showCaption()
        case "age":
            guard let all = try? JSONSerialization.jsonObject(with: Data(about.utf8)) as? [String: Any], let name = all["name"] as? String else { break }
            if !name.isEmpty, name != ageText { age.attributedText = Look.words(name, Look.cormorant(17, 500, italic: true), Look.label, lineHeight: 24) }
            ageText = name
            age.alpha = all["strength"] as? CGFloat ?? 0
        case "light": readyLights()
        case "light late": if lightsAre == .comingUp { NSLog("The light at the beginning is in view, and not ready yet.") }
        // Some of history showed, so they know that it is there.
        case "seen": learned(.see)
        case "away":
            isAway = !about.isEmpty
            showBack()
        // It was wanted.
        case "began": early = nil
        default: break
        }
        onTell(what, about)
    }
    private func showCaption() {
        caption.attributedText = Look.words(pointed.isEmpty ? captionText : pointed, Look.jost(12, evenDigits: true), pointed.isEmpty ? Look.label : Look.bright, spacing: 0.12, lineHeight: 18)
        // It names the middle of the screen, and the finger is somewhere else.
        age.isHidden = !pointed.isEmpty
    }

    /// Where a photo lies on the line, when it is the one on top.
    func lies(_ photo: String) -> CGRect? {
        guard let lies = core.call("lies", photo)?.toDictionary(), let x = lies["x"] as? Double, let y = lies["y"] as? Double, let size = lies["size"] as? Double else { return nil }
        let width = size * min(1.2, max(0.78, store.photo(photo)?.ratio ?? 1))
        return CGRect(x: x - width / 2, y: y - size / 2, width: width, height: size)
    }
}

/// The dot, for someone who cannot see it. A finger that is not VoiceOver's goes to the line.
private final class Dot: UIView {
    var onPress: () -> Void = {}
    override init(frame: CGRect) {
        super.init(frame: frame)
        isUserInteractionEnabled = false
        accessibilityTraits = .button
        accessibilityLabel = "add now"
    }
    required init?(coder: NSCoder) { fatalError() }
    override func accessibilityActivate() -> Bool {
        onPress()
        return true
    }
}

#if DEBUG
/// How long everything takes: a long press on the wordmark shows it. Only in a Debug build, since Apple wants nothing hidden in
/// an app (2.5.19), and ship.sh looks that it is so.
private final class Times: UILabel {
    private var last: (target: Double, frames: Int, dropped: Int, since: Double) = (0, 0, 0, 0)
    private var coreMs = 0.0, mostCore = 0.0, mostDrawn = 0.0, mostLit = 0.0, mostWaited = 0.0

    override init(frame: CGRect) {
        super.init(frame: frame)
        numberOfLines = 0
        isHidden = true
    }
    required init?(coder: NSCoder) { fatalError() }
    func toggle() {
        isHidden.toggle()
        last = (0, 0, 0, CACurrentMediaTime())
    }
    /// `core` in seconds, the others in ms.
    func count(_ link: CADisplayLink, core: Double, line: Double, light: Double, waited: Double, disc: Double) {
        let now = CACurrentMediaTime()
        coreMs += core * 1000
        (mostCore, mostDrawn) = (max(mostCore, core * 1000), max(mostDrawn, line))
        (mostLit, mostWaited) = (max(mostLit, light), max(mostWaited, waited))
        last.frames += 1
        let step = link.targetTimestamp - link.timestamp
        if last.target > 0, link.timestamp - last.target > step / 2 { last.dropped += Int(((link.timestamp - last.target) / step).rounded()) }
        last.target = link.targetTimestamp
        guard now - last.since > 0.5 else { return }
        let text = String(format: "%.0f frames a second, %d dropped\ncore %.1f ms, most %.1f\nline %.1f ms, most %.1f. disc %.1f ms\nlight %.1f ms, most %.1f. waited %.1f, most %.1f", Double(last.frames) / (now - last.since), last.dropped,
                          coreMs / Double(last.frames), mostCore, line, mostDrawn, disc, light, mostLit, waited, mostWaited)
        attributedText = Look.words(text, Look.jost(12, evenDigits: true), Look.label)
        last = (last.target, 0, 0, now)
        (coreMs, mostCore, mostDrawn, mostLit, mostWaited) = (0, 0, 0, 0, 0)
    }
}
#endif
