import UIKit
import UniformTypeIdentifiers

/// All there is: the line, and what comes up under it.
@MainActor
final class Screen: UIViewController {
    private let store = Store()
    private let core: Core
    private let line: Canvas
    private let panel: Panel
    private let eye = makeEye()
    private let feel: Feel
    private let offer = Offer()
    private let header = UIView()
    private let wordmark = UILabel()
    private let caption = UILabel()
    private let back = UILabel()
    private let times = UILabel()
    private var viewer: Viewer?
    private var link: CADisplayLink?

    private enum State: Equatable { case idle, adding, changing(String) }
    private var state = State.idle
    private var discIsOpen = false
    private var captionText = ""
    private var pointed = ""
    private var laidOut = CGSize.zero
    private var insets = UIEdgeInsets.zero
    private var lastTouch = 0.0
    private var onReturn: [Int: CGPoint] = [:]
    /// A finger on the dot has started the camera, and it is not known yet whether that is wanted.
    private var early: (id: Int, at: CGPoint)?

    init() {
        let store = store
        let typefaces = Look.typefaces
        core = try! Core(script: Bundle.main.url(forResource: "core", withExtension: "js")!, typefaces: typefaces)
        line = Canvas(crew: Crew(2, typefaces: typefaces) { [copies = store.copies] in copies[$0] }, ground: 0xFF05_0403, aside: false)
        let disc = Canvas(crew: Crew(4, typefaces: typefaces) { _ in nil }, ground: 0, aside: true)
        feel = Feel { [core] ring in core.call("jewel", ring)?.toArray().map { ($0 as? NSNumber)?.floatValue ?? 0 } ?? [] }
        panel = Panel(eye: eye, disc: disc)
        super.init(nibName: nil, bundle: nil)
        panel.host = self
        core.sizeOf = { [copies = store.copies] id in copies[id].map { ($0.width, $0.height) } ?? (0, 0) }
        core.onClick = { [weak self] ring, loud, late in MainActor.assumeIsolated { self?.feel.click(ring, loud, late) } }
        core.onTell = { [weak self] what, about in MainActor.assumeIsolated { self?.hear(what, about) } }
    }
    required init?(coder: NSCoder) { fatalError() }
    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Look.ground
        for one in [line, panel, header, back, offer, times] { view.addSubview(one) }
        line.onTouch = { [weak self] kind, id, at, time, isFirst in self?.touch(kind, id, at, time, isFirst) }
        panel.disc.onTouch = { [weak self] kind, id, at, time, _ in
            guard let self else { return }
            lastTouch = CACurrentMediaTime()
            let here = panel.disc.convert(at, from: nil)
            core.call("turn", kind, id, here.x, here.y, time)
        }

        wordmark.attributedText = Look.words("Kairoscope", Look.cormorant(28, 500), Look.bright, spacing: 0.32, lineHeight: 34)
        wordmark.isUserInteractionEnabled = true
        wordmark.addGestureRecognizer(UILongPressGestureRecognizer(target: self, action: #selector(toggleTimes)))
        back.numberOfLines = 2
        back.attributedText = Look.words("DOUBLE-TAP TO RETURN\nTO THE PRESENT MOMENT", Look.jost(11), Look.label, spacing: 0.24, lineHeight: 16)
        back.alpha = 0
        times.numberOfLines = 0
        times.isHidden = true
        for one in [wordmark, caption] { header.addSubview(one) }

        panel.onShutter = { [weak self] in self?.shoot() }
        panel.onClose = { [weak self] in self?.closePanel() }
        panel.onFlip = { [weak self] in
            guard let self, eye.flip() else { return }
            panel.resetZoom()
        }
        panel.onShows = { [weak self] in self?.shows($0) }
        panel.onPicked = { [weak self] in self?.picked($0, $1) }
        panel.onSaid = { [weak self] in self?.said() }
        panel.onUnsay = { [weak self] in self?.core.call("unsay") }
        eye.onSees = { [weak self] in self?.panel.sees($0) }
        eye.onCannot = { [weak self] in self?.panel.cannot($0, inSettings: $1) }
        offer.onName = { [weak self] in self?.name($0, $1) }
        offer.onUndo = { [weak self] in self?.remove($0) }

        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(left), name: UIApplication.didEnterBackgroundNotification, object: nil)
        center.addObserver(self, selector: #selector(cameBack), name: UIApplication.willEnterForegroundNotification, object: nil)
        center.addObserver(self, selector: #selector(calm), name: UIAccessibility.reduceMotionStatusDidChangeNotification, object: nil)
        center.addObserver(self, selector: #selector(keyboard), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
        calm()
        tellCore()
        // So that the first tap finds it ready. It looks at nothing until then.
        eye.prepare()
        feel.prepare()
        let link = CADisplayLink(target: self, selector: #selector(frame))
        link.add(to: .main, forMode: .common)
        self.link = link
    }
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        tellLost(store.lost)
        bringIn()
    }
    private func tellLost(_ lost: Int) {
        guard lost > 0 else { return }
        tell(lost == 1 ? "A photo was lost. Kairoscope was closed before the camera had finished it." : "\(lost) photos were lost. Kairoscope was closed before the camera had finished them.")
    }

    // MARK: places (DESIGN.md, "Places on the screen")

    /// How far the tallest tick reaches.
    private var reach: CGFloat { 7 + min(65, view.bounds.height * 0.087) }
    /// Where the line is while something is being added.
    private var raised: CGFloat { max(24, view.safeAreaInsets.top) + reach + 30 }
    private var foot: CGFloat { max(view.bounds.height * 0.05, view.safeAreaInsets.bottom + 24) }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        let (size, safe) = (view.bounds.size, view.safeAreaInsets)
        guard size.width > 0, size != laidOut || safe != insets else { return }
        (laidOut, insets) = (size, safe)
        line.bounds = CGRect(origin: .zero, size: size)
        line.center = CGPoint(x: size.width / 2, y: size.height / 2)
        let top = max(size.height * 0.04, safe.top + 16)
        header.frame = CGRect(x: 0, y: top, width: size.width, height: 70)
        // What spacing there is after the last letter would pull them to the left.
        wordmark.frame = CGRect(x: 4.5, y: 0, width: size.width, height: 34)
        caption.frame = CGRect(x: 0.7, y: 48.4, width: size.width, height: 18)
        back.frame = CGRect(x: 0, y: size.height - foot - 38, width: size.width, height: 36)
        offer.frame = CGRect(x: 0, y: size.height - foot - 42, width: size.width, height: 44)
        times.frame = CGRect(x: 20, y: top + 76, width: size.width - 40, height: 74)
        let y = raised + reach + 14
        panel.frame = CGRect(x: 0, y: y, width: size.width, height: size.height - y)
        viewer?.frame = view.bounds
        // From under the name of the time in view to over the row at the bottom, as on the web.
        core.call("resize", size.width, size.height, top + 116, foot + 49, [])
    }

    private func raise(_ isUp: Bool, soon: Bool = false) {
        let calm = UIAccessibility.isReduceMotionEnabled
        let to = isUp ? CGAffineTransform(translationX: 0, y: raised - view.bounds.height / 2) : .identity
        // A second tap may send it home, so it waits a moment, and is up at the same time all the same.
        let glide = UIViewPropertyAnimator(duration: calm ? 0 : soon ? 0.54 : 0.7, controlPoint1: CGPoint(x: 0.4, y: 0), controlPoint2: CGPoint(x: 0.2, y: 1)) { self.line.transform = to }
        glide.startAnimation(afterDelay: soon && !calm ? 0.16 : 0)
        header.fade(to: isUp ? 0 : 1, 0.45, after: soon ? 0.16 : 0)
        showBack()
    }
    private var isAway = false
    private func showBack() {
        let shows = isAway && state == .idle && offer.id == nil
        back.fade(to: shows ? 1 : 0)
        UIView.animate(withDuration: 0.35) { self.back.transform = shows ? .identity : CGAffineTransform(translationX: 0, y: 8) }
    }

    // MARK: each frame

    private var last: (target: Double, frames: Int, dropped: Int, since: Double) = (0, 0, 0, 0)
    private var coreMs = 0.0, mostCore = 0.0, mostDrawn = 0.0

    private var wasQuick: Bool?

    @objc private func frame(_ link: CADisplayLink) {
        let began = CACurrentMediaTime()
        // While nothing but the clock moves, half as often is as smooth, and keeps the phone cool.
        let isQuick = state != .idle || began - lastTouch < 4
        if isQuick != wasQuick { link.preferredFrameRateRange = isQuick ? CAFrameRateRange(minimum: 80, maximum: 120, preferred: 120) : CAFrameRateRange(minimum: 30, maximum: 60, preferred: 60) }
        wasQuick = isQuick
        guard viewer == nil || isQuick else { return }

        let has = core.frame(at: link.timestamp * 1000)
        core.readStrings()
        let asked = CACurrentMediaTime()
        if has & 1 != 0 {
            core.drawn(1) { numbers, length, strength in
                line.draw(numbers, length, strings: core.strings, scale: line.traitCollection.displayScale)
                if state == .idle || line.alpha != CGFloat(strength) { line.alpha = CGFloat(strength) }
            }
        }
        if discIsOpen, has & 2 != 0 || panel.disc.isBehind {
            core.drawn(2) { numbers, length, _ in panel.disc.draw(numbers, length, strings: core.strings, scale: 1) }
        }
        let gone = Array(Set(line.letGo() + panel.disc.letGo()))
        if !gone.isEmpty { core.call("letGo", gone) }

        guard !times.isHidden else { return }
        let took = (asked - began) * 1000
        coreMs += took
        (mostCore, mostDrawn) = (max(mostCore, took), max(mostDrawn, line.spent))
        last.frames += 1
        let step = link.targetTimestamp - link.timestamp
        if last.target > 0, link.timestamp - last.target > step / 2 { last.dropped += Int(((link.timestamp - last.target) / step).rounded()) }
        last.target = link.targetTimestamp
        if began - last.since > 0.5 {
            let text = String(format: "%.0f frames a second, %d dropped\ncore %.1f ms, most %.1f\nline %.1f ms, most %.1f. disc %.1f ms", Double(last.frames) / (began - last.since), last.dropped,
                              coreMs / Double(last.frames), mostCore, line.spent, mostDrawn, panel.disc.spent)
            times.attributedText = Look.words(text, Look.jost(12, evenDigits: true), Look.label)
            last = (last.target, 0, 0, began)
            (coreMs, mostCore, mostDrawn) = (0, 0, 0)
        }
    }
    @objc private func toggleTimes(_ press: UILongPressGestureRecognizer) {
        guard press.state == .began else { return }
        times.isHidden.toggle()
        last = (0, 0, 0, CACurrentMediaTime())
    }

    // MARK: fingers on the line

    private func touch(_ kind: Int, _ id: Int, _ at: CGPoint, _ time: Double, _ isFirst: Bool) {
        lastTouch = CACurrentMediaTime()
        if kind == 0 {
            if offer.isTyping { offer.leave() }
            if isFirst && back.alpha > 0.5 && state == .idle && back.frame.insetBy(dx: 60, dy: -9).contains(at) { onReturn[id] = at }
            // The camera takes a moment to start, and the time the finger is down is most of it.
            if isFirst, state == .idle, abs(at.y - view.bounds.height / 2) <= reach, core.call("onDot", at.x)?.toBool() == true {
                feel.ready()
                eye.open(mayAsk: false)
                early = (id, at)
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
        if state == .idle { eye.close() }
    }

    // MARK: what the line says

    private func hear(_ what: String, _ about: String) {
        switch what {
        case "caption":
            captionText = about
            showCaption()
        case "pointed":
            pointed = about
            if !about.isEmpty { feel.ready() }
            showCaption()
        case "away":
            isAway = !about.isEmpty
            showBack()
        case "touched": feel.touch()
        case "began":
            early = nil
            offer.leave()
            state = .adding
            feel.ready()
            panel.open(inThePast: about == "then", changing: false)
            raise(true, soon: true)
        case "when": panel.say(when: about)
        case "alone": if state == .adding { panel.reach = .signs }
        case "settled": if state == .adding { panel.reach = .all }
        case "taken back": wentHome()
        case "open": open(about)
        default: break
        }
    }
    private func showCaption() {
        caption.attributedText = Look.words(pointed.isEmpty ? captionText : pointed, Look.jost(12, evenDigits: true), pointed.isEmpty ? Look.label : Look.bright, spacing: 0.12, lineHeight: 18)
    }

    // MARK: adding

    private func shows(_ what: Panel.Shows) {
        if what == .disc {
            view.layoutIfNeeded()
            panel.layoutIfNeeded()
            let size = panel.discSize
            core.call("openDisc", size.width, size.height, view.traitCollection.displayScale)
            discIsOpen = true
            feel.ready()
            // One that is still coming lands when it is there, and the disc can be turned until then.
            if bringing != nil { panel.reach = .all }
        } else {
            core.call("closeDisc")
            discIsOpen = false
        }
        if what == .camera {
            letGoOfBringing()
            // Before the photo and not after it, where it can be known.
            if Library.status == .denied || Library.status == .restricted {
                // A finger on the dot may have opened it, and a picture would take the words away.
                eye.close()
                return panel.cannot("Kairoscope may not put photos into your library, so it could not keep any.", inSettings: true)
            }
            // It opens without a zoom.
            panel.resetZoom()
            eye.open(mayAsk: true)
        } else { eye.close() }
    }

    /// Everything goes back to how it was before the tap.
    private func closePanel() {
        core.call("close")
        wentHome()
    }
    private func wentHome() {
        letGoOfBringing()
        state = .idle
        discIsOpen = false
        panel.leave()
        eye.close()
        raise(false)
    }
    private func said() {
        guard case .changing(let id) = state else { return panel.showUnder() }
        if let timing = core.call("keep")?.toString(), !timing.isEmpty, var entry = store.entries[id] {
            entry.timing = timing
            store.put(entry)
            store.save()
        }
        feel.land()
        wentHome()
    }

    private struct When {
        let timing: String
        let taken: String
        let x: CGFloat
        init?(_ text: String?) {
            guard let text, let all = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any], let x = all["x"] as? Double, let timing = all["timing"] else { return nil }
            let back = { (one: Any?) in one.flatMap { try? JSONSerialization.data(withJSONObject: $0, options: [.fragmentsAllowed, .sortedKeys]) }.flatMap { String(data: $0, encoding: .utf8) } ?? "null" }
            (self.timing, taken, self.x) = (back(timing), back(all["taken"]), x)
        }
    }

    private func shoot() {
        guard state == .adding, panel.shows == .camera else { return }
        // Set off before anything else, so that nothing lies between the thumb and the photo.
        let id = UUID().uuidString.lowercased()
        working.insert(id)
        var arrived: Result<Shot, Error>?
        var waits: CheckedContinuation<Result<Shot, Error>, Never>?
        guard let seen = eye.shoot({ result in
            Task { @MainActor in
                // Before anything is asked of the library, or of them.
                if case .success(let shot) = result {
                    self.store.waits(id, self.store.entries[id] ?? self.coming[id], isProxy: shot.isProxy)
                    if await !self.store.write(shot, for: id) { NSLog("There was no room for a photo on its way to the library.") }
                }
                if let waits { waits.resume(returning: result) } else { arrived = result }
            }
        }) else {
            working.remove(id)
            return
        }
        let now = Date()
        feel.shutter()
        core.call("meant")
        panel.reach = .nothing
        panel.blink()
        let when = When(core.call("took", now.timeIntervalSince1970 * 1000)?.toString())
        let small = Screen.small(seen)
        let entry = when.map { Entry(id: id, timing: $0.timing, taken: $0.taken, ratio: seen.size.width / seen.size.height) }
        coming[id] = entry
        store.waits(id, entry, at: now)
        if entry == nil {
            panel.reach = .all
            tell("That photo could not be put on the line. It goes into your library.")
        }

        // iOS gives it a little more time to finish if they leave right away.
        let time = MoreTime()
        Task {
            defer {
                working.remove(id)
                time.end()
            }
            var isAllowed = Library.isAllowed
            if Library.status == .notDetermined {
                // Only the first time. The photo is there while they are asked about it.
                let still = hold(seen)
                isAllowed = await Library.ask()
                still.removeFromSuperview()
            }
            if isAllowed, let when, let entry {
                fly(seen, from: panel.box.convert(panel.box.bounds, to: view), to: when.x) { self.land(entry, small) }
            }
            let result = if let arrived { arrived } else { await withCheckedContinuation { waits = $0 } }
            if !isAllowed, case .success = result { return leaveWaiting(id, small, over: seen) }
            await keep(result, id)
        }
    }
    /// Kairoscope may not put it into the library. It is on the line, and its file stays here until the library may have it.
    private func leaveWaiting(_ id: String, _ small: CGImage?, over seen: UIImage) {
        if let entry = coming.removeValue(forKey: id) {
            if let small {
                store.show(small, for: id)
                store.save(copy: small, for: id)
            }
            store.put(entry)
            tellCore()
        }
        guard state == .adding else { return }
        panel.reach = .all
        eye.close()
        panel.cannot("This photo is not in your library yet. Kairoscope may not put photos there.", inSettings: true, over: seen)
    }
    /// Everything there is, as it is here.
    private func tellCore() { core.call("have", "[" + store.entries.values.map(\.forCore).joined(separator: ",") + "]") }

    /// What was left from the last time goes into the library now.
    private func bringIn() {
        let ids = store.waiting.keys.filter { !working.contains($0) }
        guard !ids.isEmpty else { return }
        working.formUnion(ids)
        let time = MoreTime()
        Task {
            defer {
                working.subtract(ids)
                time.end()
            }
            // Asked here only if the app was gone while they were being asked.
            let isNew = Library.status == .notDetermined
            guard await Library.ask() else {
                if isNew { tell("That photo is not in your library yet. Kairoscope may not put photos there.", inSettings: true) }
                return
            }
            var lost = 0
            for id in ids {
                let shot = store.shot(id)
                // It may have got there, with only this left to do.
                if let asset = store.noted(id), Library.has(asset) { kept(id, asset, shot?.data) }
                else if let shot { await keep(.success(shot), id) }
                else {
                    lost += 1
                    remove(id)
                    store.erase(id)
                }
            }
            tellLost(lost)
        }
    }
    /// Photos that are being put into the library right now.
    private var working: Set<String> = []

    private func hold(_ image: UIImage) -> UIView {
        let still = UIImageView(image: image)
        still.contentMode = .scaleAspectFill
        still.clipsToBounds = true
        still.frame = panel.box.bounds
        panel.box.addSubview(still)
        return still
    }

    /// Into the library, and only then is it written down. What goes wrong is said, and is not on the line.
    private func keep(_ result: Result<Shot, Error>, _ id: String) async {
        do {
            let shot = try result.get()
            kept(id, try await Library.keep(shot, note: store.note(id)), shot.data)
        } catch {
            let isForbidden = if case Library.Problem.notAllowed = error { true } else { false }
            // With its file here it is not lost. It stays on the line, and is tried again.
            if store.shot(id) != nil {
                return tell(isForbidden ? "That photo is not in your library yet. Kairoscope may not put photos there." : "That photo is not in your library yet. Kairoscope tries again when you come back to it.", inSettings: isForbidden)
            }
            coming[id] = nil
            if store.entries[id] != nil { remove(id) }
            store.erase(id)
            tell("That photo was not kept. Something went wrong as it was taken.")
        }
    }
    /// The library has it.
    private func kept(_ id: String, _ asset: String, _ data: Data?) {
        guard var entry = store.entries[id] ?? coming[id] else { return store.erase(id) } // Taken back meanwhile. It stays in the library.
        entry.asset = asset
        if let data, let small = Library.small(data) {
            entry.ratio = Double(small.width) / Double(small.height)
            store.show(small, for: id)
            store.save(copy: small, for: id)
        }
        // Still in the air: it is written down as it lands.
        if coming[id] != nil { return coming[id] = entry }
        store.put(entry)
        if store.save() { store.erase(id) }
        core.call("put", entry.forCore)
    }
    /// On their way to the line.
    private var coming: [String: Entry] = [:]

    private func land(_ entry: Entry, _ small: CGImage?) {
        // It may have come from the camera meanwhile.
        let now = coming.removeValue(forKey: entry.id)
        guard let now else { return wentHomeAfterAll() }
        if let small {
            if store.copies[entry.id] == nil { store.show(small, for: entry.id) }
            if !store.hasCopy(entry.id) { store.save(copy: small, for: entry.id) }
        }
        store.put(now)
        if store.save(), now.asset != nil { store.erase(entry.id) }
        feel.land()
        core.call("land", now.forCore)
        wentHome()
        offer.show(for: entry.id)
        showBack()
    }
    private func wentHomeAfterAll() {
        core.call("close")
        wentHome()
    }

    /// The picture gets small on its way, and is gone into its point on the line as it gets there.
    private func fly(_ image: UIImage, from: CGRect, to x: CGFloat, _ landed: @escaping @MainActor @Sendable () -> Void) {
        let end = CGPoint(x: x, y: raised)
        panel.fade(to: 0, 0.28)
        guard !UIAccessibility.isReduceMotionEnabled else {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3, execute: landed)
            return
        }
        let picture = UIImageView(image: image)
        picture.contentMode = .scaleAspectFill
        picture.clipsToBounds = true
        picture.layer.cornerRadius = 12
        picture.layer.cornerCurve = .continuous
        picture.layer.borderColor = Look.bright.cgColor
        picture.frame = from
        view.insertSubview(picture, aboveSubview: panel)
        let seconds = 0.52
        let path = UIBezierPath()
        path.move(to: picture.center)
        // Up in a small arc, as something that is tossed.
        path.addQuadCurve(to: end, controlPoint: CGPoint(x: (from.midX + x) / 2 + (x < from.midX ? 46 : -46), y: from.midY - (from.midY - end.y) * 0.35))
        let way = CAKeyframeAnimation(keyPath: "position")
        way.path = path.cgPath
        let small = CABasicAnimation(keyPath: "transform.scale")
        (small.fromValue, small.toValue) = (1, 9 / from.width)
        let round = CABasicAnimation(keyPath: "cornerRadius")
        (round.fromValue, round.toValue) = (12, from.width / 2)
        let edge = CABasicAnimation(keyPath: "borderWidth")
        (edge.fromValue, edge.toValue) = (0, from.width / 9)
        let all = CAAnimationGroup()
        all.animations = [way, small, round, edge]
        all.duration = seconds
        all.timingFunction = CAMediaTimingFunction(controlPoints: 0.45, 0, 0.25, 1)
        all.isRemovedOnCompletion = false
        all.fillMode = .forwards
        CATransaction.begin()
        CATransaction.setCompletionBlock {
            picture.fade(to: 0, 0.12)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { picture.removeFromSuperview() }
        }
        picture.layer.add(all, forKey: "fly")
        CATransaction.commit()
        // It has all but stopped a little before it ends, and that is when it is felt.
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds * 0.88, execute: landed)
    }
    private static func small(_ image: UIImage, longest: CGFloat = 360) -> CGImage? {
        let scale = longest / max(image.size.width, image.size.height)
        let size = CGSize(width: (image.size.width * scale).rounded(), height: (image.size.height * scale).rounded())
        let format = UIGraphicsImageRendererFormat()
        (format.scale, format.opaque) = (1, true)
        return UIGraphicsImageRenderer(size: size, format: format).image { _ in image.draw(in: CGRect(origin: .zero, size: size)) }.cgImage
    }

    // MARK: from the library

    private func picked(_ provider: NSItemProvider, _ asset: String?) {
        guard state == .adding, let asset else { return tell("That photo could not be read.") }
        panel.reach = .signs
        let type = provider.registeredTypeIdentifiers.first { UTType($0)?.conforms(to: .image) == true } ?? UTType.image.identifier
        let adding = UUID()
        bringing = adding
        panel.brings(true)
        bringingIt = provider.loadDataRepresentation(forTypeIdentifier: type) { data, _ in
            // Off the main thread already.
            let small = data.flatMap { Library.small($0) }
            let said = data.map { Library.said(by: $0) } ?? Library.Said()
            Task { @MainActor in
                #if targetEnvironment(simulator)
                try? await Task.sleep(for: .seconds(StandIn.bringing))
                #endif
                guard self.bringing == adding, self.state == .adding else { return }
                self.bringing = nil
                self.panel.brings(false)
                guard let small else {
                    self.panel.reach = .all
                    return self.tell("That photo could not be read.")
                }
                // To open it again later, it has to be allowed to see it. Without that, its small copy is on the line all the same.
                _ = await Library.ask()
                guard self.state == .adding, let when = When(self.core.call("chose", said.when, said.fraction, said.offset)?.toString()) else { return }
                let entry = Entry(id: UUID().uuidString.lowercased(), timing: when.timing, taken: when.taken, ratio: Double(small.width) / Double(small.height), asset: asset)
                self.store.save(copy: small, for: entry.id)
                self.coming[entry.id] = entry
                // It sets out from the middle of the library, as large as it would be in the hand.
                let middle = self.panel.convert(CGPoint(x: self.panel.bounds.midX, y: self.panel.bounds.midY), to: self.view)
                let width = self.view.bounds.width * 0.5
                let from = CGRect(x: middle.x - width / 2, y: middle.y - width / 2 / entry.ratio, width: width, height: width / entry.ratio)
                self.panel.reach = .nothing
                self.fly(UIImage(cgImage: small), from: from, to: when.x) { self.land(entry, small) }
            }
        }
    }
    private var bringing: UUID?
    private var bringingIt: Progress?
    /// They went on to something else.
    private func letGoOfBringing() {
        guard bringing != nil else { return }
        bringing = nil
        bringingIt?.cancel()
        panel.brings(false)
        panel.reach = .all
    }

    // MARK: what is on the line

    private func name(_ id: String, _ name: String) {
        guard var entry = store.entries[id] else { return }
        entry.name = name
        store.put(entry)
        store.save()
        core.call("rename", id, name)
    }
    private func remove(_ id: String) {
        if offer.id == id { offer.leave(keeping: false) }
        store.remove(id)
        core.call("remove", id)
        showBack()
    }
    private func open(_ about: String) {
        struct Opened: Decodable { let ids: [String]; let at: String }
        guard viewer == nil, state == .idle, let opened = try? JSONDecoder().decode(Opened.self, from: Data(about.utf8)) else { return }
        offer.leave()
        let viewer = Viewer(ids: opened.ids.filter { store.entries[$0] != nil }, at: opened.at, store: store) { [core] in core.call("when", $0)?.toString() ?? "" }
        viewer.frame = view.bounds
        viewer.onClose = { [weak self] in self?.close($0) }
        viewer.onName = { [weak self] in self?.name($0, $1) }
        viewer.isOnItsWay = { [weak self] in self?.working.contains($0) == true }
        viewer.onRemove = { [weak self] id, stays in
            guard let self else { return }
            close(nil)
            // Nowhere else, and they said so: then it goes altogether.
            let isOnlyHere = !stays && store.asset(id) == nil && !working.contains(id)
            remove(id)
            if isOnlyHere { store.erase(id) }
        }
        viewer.onWhen = { [weak self] id in
            guard let self else { return }
            close(nil)
            state = .changing(id)
            core.call("edit", id)
            panel.open(inThePast: true, changing: true)
            panel.reach = .all
            raise(true)
        }
        self.viewer = viewer
        core.call("busy", true)
        view.addSubview(viewer)
        viewer.layoutIfNeeded()
        // It comes up from where it lies.
        viewer.alpha = 0
        viewer.hidePicture(true)
        viewer.fade(to: 1, 0.3)
        move(viewer.pictureShown, from: spot(opened.at) ?? viewer.pictureFrame.insetBy(dx: 40, dy: 40), to: viewer.pictureFrame) { viewer.hidePicture(false) }
    }
    private func spot(_ id: String) -> CGRect? {
        guard let lies = core.call("lies", id)?.toDictionary(), let x = lies["x"] as? Double, let y = lies["y"] as? Double, let size = lies["size"] as? Double else { return nil }
        let width = size * min(1.2, max(0.78, store.entries[id]?.ratio ?? 1))
        return CGRect(x: x - width / 2, y: y - size / 2, width: width, height: size)
    }
    private func close(_ id: String?) {
        guard let viewer else { return }
        self.viewer = nil
        lastTouch = CACurrentMediaTime()
        core.call("busy", false)
        viewer.isUserInteractionEnabled = false
        if let id, let to = spot(id) {
            move(viewer.pictureShown, from: viewer.pictureFrame, to: to) {}
            viewer.hidePicture(true)
        }
        viewer.fade(to: 0, 0.25)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { viewer.removeFromSuperview() }
    }
    private func move(_ image: UIImage?, from: CGRect, to: CGRect, _ done: @escaping () -> Void) {
        guard let image, !UIAccessibility.isReduceMotionEnabled else { return done() }
        let picture = UIImageView(image: image)
        picture.contentMode = .scaleAspectFill
        picture.clipsToBounds = true
        picture.layer.cornerRadius = 4
        picture.frame = from
        view.addSubview(picture)
        UIView.animate(withDuration: 0.34, delay: 0, usingSpringWithDamping: 0.95, initialSpringVelocity: 0) {
            picture.frame = to
        } completion: { _ in
            done()
            picture.fade(to: 0, 0.1)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) { picture.removeFromSuperview() }
        }
    }

    // MARK: the rest

    /// Something that has to be said, wherever they are by now.
    private func tell(_ words: String, inSettings: Bool = false) {
        let alert = UIAlertController(title: nil, message: words, preferredStyle: .alert)
        if inSettings {
            alert.addAction(UIAlertAction(title: "Settings", style: .default) { _ in
                if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
            })
        }
        alert.addAction(UIAlertAction(title: "OK", style: .cancel))
        (presentedViewController ?? self).present(alert, animated: true)
    }

    @objc private func calm() { core.call("calm", UIAccessibility.isReduceMotionEnabled) }
    @objc private func left() {
        offer.leave()
        core.call("hide", true)
        link?.isPaused = true
        eye.close()
        feel.rest()
    }
    @objc private func cameBack() {
        bringIn()
        core.call("hide", false)
        link?.isPaused = false
        if state == .adding && panel.shows == .camera { shows(.camera) }
    }
    @objc private func keyboard(_ note: Notification) {
        guard let end = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect else { return }
        let over = max(0, view.bounds.height - view.convert(end, from: nil).minY)
        let isOver = over > foot && viewer == nil
        UIView.animate(withDuration: note.userInfo?[UIResponder.keyboardAnimationDurationUserInfoKey] as? Double ?? 0.25) {
            self.offer.transform = isOver ? CGAffineTransform(translationX: 0, y: -(over + 8 - (self.view.bounds.height - self.offer.center.y - 22))) : .identity
            // The names and pictures are under it, and would show through the words.
            self.offer.backgroundColor = isOver ? Look.ground.withAlphaComponent(0.9) : .clear
        }
    }
}

/// More time from iOS after they leave. It is given back when it is done with, or when iOS wants it, and only once.
@MainActor
private final class MoreTime {
    private var task = UIBackgroundTaskIdentifier.invalid
    init() {
        // What is not done by then has its file, and is done on the next start.
        task = UIApplication.shared.beginBackgroundTask { MainActor.assumeIsolated { self.end() } }
    }
    func end() {
        guard task != .invalid else { return }
        UIApplication.shared.endBackgroundTask(task)
        task = .invalid
    }
}
