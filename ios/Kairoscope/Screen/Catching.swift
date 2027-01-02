import UIKit
import UniformTypeIdentifiers

/// A moment is caught: a tap on the line, and the camera is there. A photo flies to its point, a few words go up, or one is
/// chosen out of the library for a time that is over. Saying anew when something was happens here too, since it takes the disc,
/// and so does giving it another photo.
@MainActor
final class Catching {
    private enum State: Equatable { case idle, adding, changing(String), joining(String), dating }
    private var state = State.idle
    var isIdle: Bool { state == .idle }
    /// It goes by the ID of a moment that is on the line.
    var hasMoment: Bool { switch state { case .idle, .adding, .dating: false; case .changing, .joining: true } }
    /// The moment that gets another photo.
    private var joined: String? { if case .joining(let id) = state { id } else { nil } }
    private var isTaking: Bool { state == .adding || joined != nil }

    private let line: LineView
    private let keeper: Keeper
    private let shelf: Shelf
    private var store: Store { keeper.store }
    private var core: Core { line.core }
    private let eye = makeEye()
    private let feel: Feel
    let panel: Panel
    let offer = Offer()
    let corner = Corner()
    private let bringing: Bringing
    var onSay: (_ entry: String, _ title: String) -> Bool = { _, _ in true }
    /// It is over with the moment that was to get another photo. It may have got one, which is there now, in the hand.
    struct Got {
        let photo: String
        let image: UIImage
        let from: CGRect
    }
    var onBack: (_ got: Got?, _ known: String?) -> Void = { _, _ in }
    /// Something else is known of a photo: it is in the library, or is not and will not be yet, or was lost.
    var onNews: (_ photo: String) -> Void = { _ in }
    /// The moment that is about to be seen again has more photos.
    var onMore: () -> Void = {}
    /// More may be known of photos than before, such as what their files are.
    var onLookedUp: () -> Void = {}
    /// Something that has to be said, wherever they are by now.
    var onProblem: (_ words: String, _ inSettings: Bool) -> Void = { _, _ in }

    static let noRoom = "That could not be kept. This phone may have no room left."
    private static let draft = Store.draft

    init(line: LineView, keeper: Keeper, shelf: Shelf) {
        (self.line, self.keeper, self.shelf) = (line, keeper, shelf)
        let core = line.core
        bringing = Bringing(keeper: keeper, when: core.dated) {
            let time = MoreTime()
            return { time.end() }
        }
        feel = Feel { ring in core.call("jewel", ring)?.toArray().map { ($0 as? NSNumber)?.floatValue ?? 0 } ?? [] }
        panel = Panel(eye: eye, disc: Canvas(crew: Crew(4, typefaces: Look.typefaces) { _ in nil }, ground: 0, aside: true))
        core.onClick = { [weak self] ring, loud, late in MainActor.assumeIsolated { self?.feel.click(ring, loud, late) } }
        keeper.onCopy = { [weak self] in self?.hasCopy($0, $1) }
        line.onReady = { [weak self] in self?.getReady($0) }

        panel.disc.onTouch = { [weak self] kind, id, at, time, _ in
            guard let self else { return }
            self.line.wasTouched()
            let here = panel.disc.convert(at, from: nil)
            core.call("turn", kind, id, here.x, here.y, time)
        }
        panel.onShutter = { [weak self] in self?.shoot() }
        panel.onClose = { [weak self] in self?.close() }
        panel.onFlip = { [weak self] in
            guard let self, eye.flip() else { return }
            panel.resetZoom()
        }
        panel.onShows = { [weak self] in self?.shows($0) }
        panel.onPicked = { [weak self] in self?.picked($0) }
        panel.opensAt = {
            guard let ms = core.call("near"), ms.isNumber else { return nil }
            return shelf.nearest(to: Date(timeIntervalSince1970: ms.toDouble() / 1000))
        }
        panel.when.onBegin = { [weak self] in
            self?.panel.reach = .all
            return core.call("startTyping")?.toString() ?? ""
        }
        panel.when.onMore = { core.call("typeMore")?.toString() ?? "" }
        panel.when.onType = { core.call("type", $0) }
        panel.when.onEnd = { core.call("stopTyping") }
        panel.when.onSide = { core.call("turnSide", $0) }
        bringing.onCame = { [weak self] in self?.came($0, $1, isFirst: $2) }
        bringing.onOver = { [weak self] in self?.isOver($0, $1) }
        bringing.onChange = { [weak self] in self?.showCorner() }
        panel.onSaid = { [weak self] in self?.saidWhen() }
        panel.onLeaveOut = { [weak self] in self?.leaveOut() }
        panel.onUnsay = { core.call("unsay") }
        panel.writing.onType = { [weak self] in self?.typing.typed() }
        panel.writing.onPutUp = { [weak self] in self?.putUp() }
        eye.onSees = { [weak self] in self?.panel.sees($0) }
        eye.onCannot = { [weak self] in self?.panel.cannot($0, inSettings: $1) }
        offer.onName = { [weak self] in self?.onSay($0, $1) ?? true }
        offer.onType = { [weak self] id, text in
            guard let self else { return }
            do { if text.isEmpty { try store.finished(id) } else { try store.write(text, "", for: id, was: nil) } } catch { NSLog("What is being written could not be written down: \(type(of: error))") }
        }
        offer.onLeave = { [weak self] in
            self?.line.isFootTaken = false
            self?.core.call("top", "")
        }
        // So that the first tap finds it ready. It looks at nothing until then.
        eye.prepare()
        feel.prepare()
    }

    // MARK: beginning and ending

    /// A finger is on the dot. The camera starts now, and not when it is known that they want it.
    private func getReady(_ isWanted: Bool) {
        if isWanted {
            feel.ready()
            eye.open(mayAsk: false)
        } else if isIdle { eye.close() }
    }
    func hear(_ what: String, _ about: String) {
        switch what {
        case "pointed": if !about.isEmpty { feel.ready() }
        case "touched": feel.touch()
        case "began": begin(inThePast: about == "then")
        case "when": panel.say(when: about)
        case "beside": panel.say(beside: about)
        case "alone": if state == .adding && panel.reach == .nothing { panel.reach = .signs }
        case "settled": if state == .adding { panel.reach = .all }
        case "taken back": wentHome()
        default: break
        }
    }
    private var isFromDot = false
    private func begin(inThePast: Bool) {
        offer.leave()
        state = .adding
        isFromDot = !inThePast
        feel.ready()
        // What was written and not put up is still there.
        panel.writing.draft = readDraft()
        // What could not be kept is still there, and not in the way.
        offer.isHidden = true
        corner.isAway = true
        panel.open(inThePast: inThePast, for: .adding)
        line.raise(true, soon: true)
    }
    /// Something that is on the line gets another date.
    func change(_ entry: String) {
        state = .changing(entry)
        corner.isAway = true
        core.call("edit", entry)
        panel.open(inThePast: true, for: .changing)
        panel.reach = .all
        line.raise(true)
    }
    /// Something that is on the line gets another photo, and stays where it is, whatever the photo says.
    func add(to entry: String) {
        state = .joining(entry)
        corner.isAway = true
        line.isUserInteractionEnabled = false
        // First, since the library opens at its date.
        core.call("edit", entry)
        panel.open(inThePast: core.call("isLately", entry)?.toBool() != true, for: .joining)
        panel.reach = .all
        line.raise(true)
    }
    /// Everything goes back to how it was before the tap.
    private func close() {
        // One that was picked just now goes as if it had not been. Those that wait in the corner go on waiting there.
        if let asked, asked.isJustPicked { bringing.leave(asked.all) }
        core.call("close")
        wentHome()
    }
    private func wentHome(with got: Got? = nil, known: String? = nil) {
        letGoOfBringing()
        keepDraft()
        let isBack = joined != nil
        (state, asked) = (.idle, nil)
        line.disc = nil
        panel.leave()
        eye.close()
        line.raise(false)
        line.isUserInteractionEnabled = true
        offer.isHidden = false
        corner.isAway = false
        if isBack { onBack(got, known) }
    }
    /// What is read of history stands where the corner has its sign, and the question behind it would open over that.
    func makesWay(_ is: Bool) { if isIdle { corner.isAway = `is` } }
    /// Someone else is about to be here. What is written and what was caught is kept with who did it, and the rest goes.
    func putAway() {
        offer.leave()
        if offer.isThere { offer.leave(keeping: false) }
        flying = [:]
        // All that was chosen and is not there yet waits for them.
        (onward, asked) = (nil, nil)
        bringing.stopAll()
        if !isIdle { close() }
    }
    func left() {
        offer.leave()
        keepDraft()
        eye.close()
        feel.rest()
    }
    func cameBack() { if isTaking && panel.shows == .camera { shows(.camera) } }

    private func shows(_ what: Panel.Shows) {
        if what == .disc {
            panel.superview?.layoutIfNeeded()
            panel.layoutIfNeeded()
            let size = panel.discSize
            core.call("openDisc", size.width, size.height, panel.traitCollection.displayScale)
            line.disc = panel.disc
            feel.ready()
            // One that is still coming lands when it is there, and the disc can be turned until then.
            if coming != nil { panel.reach = .all }
        } else {
            core.call("closeDisc")
            line.disc = nil
        }
        if what == .camera || what == .words { letGoOfBringing() }
        if what == .words {
            // A second tap does not take it back any more.
            core.call("meant")
            panel.reach = .all
        }
        guard what == .camera else { return eye.close() }
        // Before the photo and not after it, where it can be known.
        if shelf.wasAsked && !shelf.isAllowed {
            // A finger on the dot may have opened it, and a picture would take the words away.
            eye.close()
            return panel.cannot("Kairoscope cannot put photos into your library, so it takes no new ones.", inSettings: true)
        }
        // It opens without a zoom.
        panel.resetZoom()
        eye.open(mayAsk: true)
    }
    private func saidWhen() {
        switch state {
        case .changing(let id):
            do {
                // The line moves it only once it is written down. What cannot be kept stays where it was.
                if var entry = try store.read(entry: id) {
                    // What happened may have been said in the same breath.
                    guard let title = core.said(entry.name) else { return }
                    if let timing = core.call("keep")?.toString(), !timing.isEmpty {
                        (entry.timing, entry.name) = (timing, title)
                        try store.put(entry)
                        core.land(entry, nil)
                    }
                }
            } catch { onProblem(Catching.noRoom, false) }
            core.call("close")
            feel.land()
            wentHome()
        case .dating:
            // A title for all of them was not asked for, so the date keeps all of their words.
            guard let asked, core.said("photos") != nil, let when = core.when("wrote") else { return }
            core.call("close")
            wentHome()
            do {
                let said = try bringing.answer(when.timing, for: asked.all)
                if asked.isJustPicked { bringing.settle(said.map(\.id)) }
                // One alone gets that as it lands, and something can be said of it then.
                if said.reduce(0, { $0 + $1.left.count }) > 1 { offersAll(said) }
            } catch { onProblem(Catching.noRoom, false) }
        default:
            var draft = panel.writing.draft
            guard let title = core.said(draft.title) else { return }
            // It goes with the next photo, as the lit pen says.
            if draft.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, !title.isEmpty {
                draft.title = title
                panel.writing.draft = draft
            }
            panel.showUnder()
        }
    }

    // MARK: words

    /// False when there is a draft that could not be read. Then nothing is written over it, unless they wrote something.
    private var isDraftRead = true
    private func readDraft() -> Writing.Draft {
        do {
            let text = try store.note(Catching.draft)
            isDraftRead = true
            return try text.map { try JSONDecoder().decode(Writing.Draft.self, from: Data($0.utf8)) } ?? Writing.Draft()
        } catch {
            isDraftRead = false
            return Writing.Draft()
        }
    }
    private lazy var typing = WhileTyping { [weak self] in self?.keepDraft() }
    /// They type still, and go elsewhere.
    func writeDown() {
        typing.now()
        offer.typing.now()
    }
    /// Written down while they type, and when they leave it, so that nothing typed is lost.
    private func keepDraft() {
        typing.drop()
        guard state == .adding else { return }
        let draft = panel.writing.draft
        guard isDraftRead || !draft.isNothing else { return }
        try? store.note(Catching.draft, draft.isNothing ? nil : (try? JSONEncoder().encode(draft)).flatMap { String(data: $0, encoding: .utf8) })
    }
    /// What is written goes with the next photo, also from another time: that is what the lit pen says. A photo never waits for it: what is too long for a title is more.
    /// They leave the field and the draft only once they are written down with it (wereTaken).
    private func wordsToTake() -> (name: String, words: String?, from: String?) {
        let draft = panel.writing.draft
        guard !draft.isNothing else { return ("", nil, nil) }
        var reads = core.reads(draft.title, draft.more)
        if reads.problem != nil { reads = core.reads("", draft.title + "\n" + draft.more) }
        // Then it is still there, to be written shorter.
        if reads.problem != nil { return ("", nil, nil) }
        return (reads.name ?? "", reads.words, Catching.draft)
    }
    private func wereTaken() {
        panel.writing.draft = Writing.Draft()
        isDraftRead = true
    }
    /// With no photo.
    private func putUp() {
        guard state == .adding, panel.shows == .words else { return }
        let draft = panel.writing.draft
        let reads = core.reads(draft.title, draft.more)
        if let problem = reads.problem { return panel.writing.say(wrong: problem) }
        guard !reads.isNothing, let when = core.when("wrote") else { return }
        let entry = Entry(id: Catching.newID(), name: reads.name ?? "", words: reads.words, timing: when.timing)
        do { try store.put(entry, nil, from: Catching.draft) } catch { return panel.writing.say(wrong: Catching.noRoom) }
        wereTaken()
        feel.land()
        core.land(entry, nil)
        wentHome()
        offers(entry, nil)
    }

    // MARK: taking it back

    /// It has landed. For a while it can be taken back, and something can be said of it if nothing is yet.
    private func offers(_ entry: Entry, _ photo: String?, of batch: String? = nil) {
        if isFromDot { line.learned(.now) }
        offer.show(for: entry.id, asking: entry.isBare, undo: { [weak self] in
            guard let self else { return }
            // One that waited for its date waits again.
            if let batch, bringing.wasAnswered(batch) { takeAllBack([batch], Writing.Draft()) } else { takeBack(entry.id) }
        }, ends: { [weak self] in if let batch { self?.bringing.settle([batch]) } })
        line.isFootTaken = true
        if let photo { core.call("top", photo) }
    }
    /// The same for something that was taken off. `over` erases it.
    func offersBack(_ undo: @escaping () -> Void, _ over: @escaping () -> Void) {
        offer.show(for: nil, asking: false, undo: undo, ends: over)
        line.isFootTaken = true
    }
    /// As if it had not been put there. What was written is in the field again. The photo stays in the library.
    private func takeBack(_ id: String) {
        do {
            guard let entry = try store.read(entry: id) else { return }
            let photos = try store.photos(of: id).map(\.id)
            let draft = Writing.Draft(title: entry.name, more: entry.words ?? "")
            try store.remove(entry: id, into: draft.isNothing ? nil : String(data: JSONEncoder().encode(draft), encoding: .utf8).map { (Catching.draft, $0) })
            core.call("remove", id)
            line.copies.forget(photos)
        } catch { onProblem(Opening.stillThere, false) }
    }

    // MARK: a photo from the camera

    private static func newID() -> String { UUID().uuidString.lowercased() }
    /// New moments on their way to the line, each by its photo. They are written down already, and the line has not got them yet.
    private var flying: [String: String] = [:]
    /// The photos and their moments.
    var inTheAir: Set<String> { Set(flying.keys).union(flying.values) }

    private func shoot() {
        guard isTaking, panel.shows == .camera else { return }
        // Set off before anything else, so that nothing lies between the thumb and the photo.
        let id = Catching.newID()
        var hasCome = false
        var waits: CheckedContinuation<Void, Never>?
        guard let seen = eye.shoot({ result in
            Task { @MainActor in
                // Before anything is asked of the library, or of them.
                if case .success(let shot) = result { await self.keeper.came(id, shot) }
                hasCome = true
                waits?.resume()
            }
        }) else { return }
        let now = Date()
        feel.shutter()
        core.call("meant")
        panel.reach = .nothing
        panel.blink()
        let when = core.when("took", now.timeIntervalSince1970 * 1000)
        let moment = joined.flatMap(store.entry)
        let said = when == nil || joined != nil ? (name: "", words: nil, from: nil) : wordsToTake()
        // A moment that cannot be read just now gets no photo, and no other one is made in its place.
        let entry = joined != nil && moment == nil ? nil : when.map { moment ?? Entry(id: Catching.newID(), name: said.name, words: said.words, timing: $0.timing) }
        let photo = entry.map { Photo(id: id, entry: $0.id, place: next(on: $0.id), taken: when?.taken, ratio: seen.size.width / seen.size.height) }
        let small = Catching.small(seen)
        let isOnLine = keeper.began(id, at: now, entry, photo, from: said.from)
        if isOnLine {
            if said.from != nil { wereTaken() }
            if let entry, moment == nil { flying[id] = entry.id }
        } else {
            panel.reach = .all
            onProblem("That photo could not be put on the line. It goes into your library.", false)
        }

        // iOS gives it a little more time to finish if they leave right away.
        let time = MoreTime()
        Task {
            defer { time.end() }
            if !shelf.wasAsked {
                // Only the first time. The photo is there while they are asked about it.
                let still = hold(seen)
                _ = await shelf.ask()
                still.removeFromSuperview()
            }
            let isAllowed = shelf.isAllowed
            if moment != nil {
                // Also when it may not go into the library. Where it is opened it says so.
                if isOnLine, let photo { join(photo, small, seen, from: panel.box.convert(panel.box.bounds, to: nil)) }
            } else if isAllowed, isOnLine, let when, let view = panel.superview {
                panel.fade(to: 0, 0.28)
                Flight.toss(seen, from: panel.box.convert(panel.box.bounds, to: view), to: CGPoint(x: when.x, y: line.raisedTo), in: view, above: panel) { self.land(id, small) }
            }
            if !hasCome { await withCheckedContinuation { waits = $0 } }
            switch await keeper.keep(id) {
            case .kept:
                onNews(id)
                await keeper.lookUp()
                onLookedUp()
            case .later where !isAllowed && moment != nil: onNews(id)
            case .later where !isAllowed: leaveWaiting(id, small, over: seen)
            case .later(let isForbidden):
                onNews(id)
                onProblem(isForbidden ? "That photo is not in your library yet. Kairoscope cannot put photos there." : "That photo is not in your library yet. Kairoscope tries again when you come back to it.", isForbidden)
            case .lost(let hasCopy):
                if hasCopy { onNews(id) } else if let entry { lost(entry.id, photo: id) }
                onProblem(hasCopy ? "Only a small copy of that photo was kept. Something went wrong as it was taken." : "That photo was not kept. Something went wrong as it was taken.", false)
            }
        }
    }
    /// What was written with it stays.
    private func lost(_ entry: String, photo: String) {
        line.copies.forget([photo])
        onNews(photo)
        if offer.id == entry && store.entry(entry) == nil { offer.leave(keeping: false) }
        // In the air, it finds that out as it lands. Nothing flies while it may not go into the library.
        if flying[photo] != nil && shelf.isAllowed { return }
        let wasWaiting = arrived(photo)
        line.show(without: inTheAir)
        if wasWaiting && state == .adding { close() }
    }
    /// After those that are there.
    private func next(on entry: String) -> Double { (((try? store.photos(of: entry)) ?? []).map(\.place).max() ?? 0) + 1 }
    /// It does not go by the line: they came from the opened moment, and it goes there.
    private func join(_ photo: Photo, _ small: CGImage?, _ image: UIImage, from: CGRect) {
        keep(small, for: photo.id)
        core.call("join", photo.forCore)
        core.call("close")
        feel.land()
        wentHome(with: Got(photo: photo.id, image: image, from: from))
    }
    /// Kairoscope may not put it into the library. It is on the line, and its file stays here until the library may have it.
    private func leaveWaiting(_ id: String, _ small: CGImage?, over seen: UIImage) {
        arrived(id)
        keep(small, for: id)
        line.show(without: inTheAir)
        guard state == .adding else { return }
        panel.reach = .all
        eye.close()
        if isFromDot { line.learned(.now) }
        panel.cannot("It is on the line, but not in your library yet. Kairoscope cannot put photos there.", inSettings: true, over: seen)
    }
    /// What the camera showed is its copy until the photo itself has come.
    private func keep(_ small: CGImage?, for id: String) {
        guard let small, line.copies[id] == nil, store.photo(id) != nil else { return }
        line.copies.show(small, for: id)
        // One that is there, or may be, is the better one.
        if (try? store.hasCopy(of: id)) == false { try? store.put(copy: small, of: id) }
    }
    private func hasCopy(_ id: String, _ copy: CGImage) {
        line.copies.show(copy, for: id)
        if flying[id] == nil, let photo = store.photo(id) { core.call("put", photo.forCore) }
        onNews(id)
    }
    /// False when it was not in the air any more.
    @discardableResult
    private func arrived(_ id: String) -> Bool { flying.removeValue(forKey: id) != nil }

    private func land(_ id: String, _ small: CGImage?) {
        guard arrived(id) else { return }
        // It may have been lost meanwhile.
        guard let photo = store.photo(id), let entry = store.entry(photo.entry) else {
            line.show(without: inTheAir)
            return close()
        }
        keep(small, for: id)
        feel.land()
        core.land(entry, photo)
        wentHome()
        offers(entry, id)
    }

    private func hold(_ image: UIImage) -> UIView {
        let still = UIImageView(image: image)
        still.contentMode = .scaleAspectFill
        still.clipsToBounds = true
        still.frame = panel.box.bounds
        panel.box.addSubview(still)
        return still
    }
    private static func small(_ image: UIImage) -> CGImage? {
        let scale = min(1, CGFloat(PhotoFile.longest) / max(image.size.width, image.size.height))
        let size = CGSize(width: (image.size.width * scale).rounded(), height: (image.size.height * scale).rounded())
        let format = UIGraphicsImageRendererFormat()
        (format.scale, format.opaque) = (1, true)
        return UIGraphicsImageRenderer(size: size, format: format).image { _ in image.draw(in: CGRect(origin: .zero, size: size)) }.cgImage
    }

    // MARK: photos from the library

    /// One is on its way, or the first of several that go on a moment, and the library waits for it.
    private var coming: (id: UUID, task: Task<Void, Never>?)?
    /// What the library picker gives back is up to the person: one, or many.
    private func picked(_ all: [Panel.Picked]) {
        guard isTaking, coming == nil else { return }
        let handed = Dictionary(all.map { ($0.asset, Handed(provider: $0.provider)) }) { first, _ in first }
        bringing.hand(handed.mapValues { one in { await one.data() } })
        panel.reach = .signs
        if all.count > 1 { return several(all.map(\.asset)) }
        let (asset, id) = (all[0].asset, UUID())
        coming = (id, nil)
        panel.brings(true)
        coming?.task = Task { await one(asset, handed[asset]!) { [weak self] in self?.coming?.id == id } }
    }
    /// The library is there again, with what was chosen.
    private func comesNot(_ why: String? = nil) {
        coming = nil
        panel.brings(false)
        panel.unchoose()
        panel.reach = .all
        if let why { onProblem(why, false) }
    }
    /// After each wait they may have gone on to something else (letGoOfBringing), and then it is not `wanted`.
    private func one(_ asset: String, _ handed: Handed, wanted: () -> Bool) async {
        // One that is there already is not put there twice.
        let known: Photo?
        do { known = try await keeper.known(asset, on: joined) } catch {
            if wanted() { comesNot("That photo could not be read.") }
            return
        }
        guard wanted() else { return }
        if let known {
            comesNot()
            return go(to: known)
        }
        var data = await handed.data()
        guard wanted() else { return }
        if data == nil, shelf.isAllowed, let file = await shelf.file(asset, mayFetch: true) { data = file.edited ?? file.original }
        guard wanted() else { return }
        let small = await Task.detached(priority: .userInitiated) { [data] in data.flatMap { PhotoFile.small($0) } }.value
        guard wanted() else { return }
        guard let data, let small else { return comesNot("That photo could not be read.") }
        // To open it again later, it has to be allowed to see it. Without that, its small copy is on the line all the same.
        _ = await shelf.ask()
        guard wanted() else { return }
        let time = await keeper.time(of: asset, picked: data, when: core.dated)
        guard wanted() else { return }
        // It lands with what they say about when, so not while they are still at it, or while that cannot be kept.
        while wanted(), panel.when.isTyping || panel.when.beside.waits { try? await Task.sleep(for: .seconds(0.2)) }
        guard wanted() else { return }
        // Where it goes is known without its own time, and then that holds nothing back.
        guard let said = time ?? (joined != nil || core.chosen()?.isSaid == true ? PhotoFile.Said() : nil) else { return comesNot("That photo could not be reached.") }
        let dated = core.dated(said)
        // It is never put at just now without a word.
        if joined == nil, dated.timing == nil, core.chosen()?.hasPlace == false, panel.writing.draft.isNothing {
            comesNot()
            return ask(asset, small, isAhead: dated.isAhead)
        }
        guard let when = core.when("chose", said.when, said.fraction, said.offset) else { return comesNot() }
        coming = nil
        panel.brings(false)
        await chose(data, small, asset, when)
    }
    private func chose(_ data: Data, _ small: CGImage, _ asset: String, _ when: Core.When) async {
        let moment = joined.flatMap(store.entry)
        guard joined == nil || moment != nil else {
            panel.reach = .all
            return onProblem(Catching.noRoom, false)
        }
        let words = moment == nil ? wordsToTake() : (name: "", words: nil, from: nil)
        let entry = moment ?? Entry(id: Catching.newID(), name: words.name, words: words.words, timing: when.timing)
        let photo = Photo(id: Catching.newID(), entry: entry.id, place: next(on: entry.id), taken: when.taken, ratio: Double(small.width) / Double(small.height), asset: asset)
        if moment == nil { flying[photo.id] = entry.id }
        panel.reach = .nothing
        let added = keeper.add(entry, photo, asset: asset, on: joined, from: words.from)
        guard case .put = added, let view = panel.superview else {
            arrived(photo.id)
            panel.reach = .all
            // It came with several others, just before this.
            if case .known(let there) = added { return go(to: there) }
            return onProblem(Catching.noRoom, false)
        }
        if words.from != nil { wereTaken() }
        let from = middle(photo.ratio, in: view)
        if moment != nil { join(photo, small, UIImage(cgImage: small), from: from) } else {
            panel.fade(to: 0, 0.28)
            Flight.toss(UIImage(cgImage: small), from: from, to: CGPoint(x: when.x, y: line.raisedTo), in: view, above: panel) { self.land(photo.id, small) }
        }
        // The library gives its original, and this is how it looks now. Where Kairoscope may not see it, this is all there is.
        await keeper.read(data, of: photo.id, asItStays: !shelf.has(asset))
        await keeper.lookUp()
        onLookedUp()
    }
    /// A photo sets out from the middle of the library, as large as it would be in the hand.
    private func middle(_ ratio: Double, in view: UIView) -> CGRect {
        let middle = panel.convert(CGPoint(x: panel.bounds.midX, y: panel.bounds.midY), to: view)
        let width = view.bounds.width * 0.5
        return CGRect(x: middle.x - width / 2, y: middle.y - width / 2 / ratio, width: width, height: width / ratio)
    }
    /// It is on the line, or on the moment that was to get it.
    private func go(to photo: Photo) {
        let isHere = joined != nil
        core.call("close")
        wentHome(known: photo.id)
        if !isHere { core.call("visit", photo.entry, photo.id) }
    }
    /// They went on to something else.
    private func letGoOfBringing() {
        guard let coming else { return }
        coming.task?.cancel()
        self.coming = nil
        // Of those that were to go on a moment none was seen yet. The first may be there all the same.
        if let batch = onward {
            onward = nil
            let how = bringing.stop(batch, isJoining: true)
            do { try store.takeBack(batch, [], photos: how?.photos ?? []) } catch {
                line.show(without: inTheAir)
                onProblem(Opening.stillThere, false)
            }
        }
        panel.brings(false)
        panel.reach = .all
    }

    // MARK: several at once

    /// Those that go on the moment that is waiting behind the library, until the first of them is there.
    private var onward: String?
    /// What can be taken back with the sign at the foot, all of it in one go.
    private var mayGoBack: [String] = []
    /// Written down before anything is read, with what was said so far, and then the line has the screen again.
    private func several(_ assets: [String]) {
        guard let said = core.chosen() else { return }
        let words = joined == nil ? wordsToTake() : (name: "", words: nil, from: nil)
        let isOne = joined != nil || !words.name.isEmpty || words.words != nil
        let first = joined.map(next(on:)) ?? 1
        var batch = Batch(left: assets.enumerated().map { .init(asset: $1, place: first + Double($0)) }, timing: said.timing, isSaid: said.isSaid, hasPlace: said.hasPlace)
        (batch.moment, batch.isJoining, batch.name, batch.words) = (joined ?? (isOne ? Catching.newID() : nil), joined != nil, words.name, words.words)
        do { try store.chose(batch, from: words.from) } catch {
            panel.reach = .all
            return onProblem(Catching.noRoom, false)
        }
        if words.from != nil { wereTaken() }
        if joined != nil {
            onward = batch.id
            coming = (UUID(), nil)
            panel.brings(true)
        } else {
            core.call("close")
            feel.land()
            wentHome()
            offersAll([batch])
        }
        Task {
            _ = await shelf.ask()
            // They may have gone on meanwhile.
            guard let batch = try? store.batch(batch.id) else { return }
            bringing.start(batch)
        }
    }
    private func offersAll(_ batches: [Batch]) {
        if isFromDot { line.learned(.now) }
        let draft = Writing.Draft(title: batches[0].name, more: batches[0].words ?? "")
        let ids = batches.map(\.id)
        offer.show(for: nil, asking: false, waits: true, undo: { [weak self] in self?.takeAllBack(ids, draft) }, ends: { [weak self] in
            self?.mayGoBack = []
            self?.bringing.settle(ids)
        })
        (mayGoBack, gone) = (ids, [:])
        line.isFootTaken = true
    }
    /// As if none had been chosen, and nothing more comes. What was written is in the field again, and the library keeps its photos. Those
    /// that had waited for a date wait for one again.
    private func takeAllBack(_ ids: [String], _ draft: Writing.Draft) {
        mayGoBack = []
        var note = draft.isNothing ? nil : (try? JSONEncoder().encode(draft)).flatMap { String(data: $0, encoding: .utf8) }.map { (Catching.draft, $0) }
        for id in ids {
            let how = bringing.stop(id) ?? gone.removeValue(forKey: id)
            do {
                if bringing.wasAnswered(id) { try bringing.askAgain(id, how) } else {
                    try store.takeBack(id, how?.entries ?? [], into: note)
                    note = nil
                }
                core.call("removeAll", how?.entries ?? [])
                line.copies.forget(how?.photos ?? [])
            } catch {
                line.show(without: inTheAir)
                onProblem(Opening.stillThere, false)
            }
        }
        showCorner()
    }
    /// Batches that are over, as long as they can be taken back.
    private var gone: [String: Bringing.Going] = [:]

    private func came(_ id: String, _ some: [Landed], isFirst: Bool) {
        if onward == id, let first = some.first, let photo = first.photo, let copy = first.copy {
            onward = nil
            coming = nil
            panel.brings(false)
            guard let view = panel.superview else { return }
            core.arrive([], some.dropFirst().compactMap(\.photo), isFirst: false, follows: false)
            join(photo, copy, UIImage(cgImage: copy), from: middle(photo.ratio, in: view))
            return onMore()
        }
        // The same moment may have come several times, and as it is now it came last.
        var entries: [String: Entry] = [:]
        for one in some { entries[one.entry.id] = one.entry }
        let sorted = some.map(\.entry.id).reduce(into: [String]()) { if !$0.contains($1) { $0.append($1) } }.compactMap { entries[$0] }
        // It goes along only while nobody does anything else.
        let follows = isIdle && !line.isCovered && line.isUntouched(since: bringing.going[id]?.began ?? .infinity)
        core.arrive(sorted, some.compactMap(\.photo), isFirst: isFirst, follows: follows)
        if follows || isFirst { feel.land() }
        onMore()
        // One that was asked about, as any other that lands.
        if bringing.going[id]?.total == 1, bringing.going[id]?.isResumed == false, isIdle, let one = some.first { offers(one.entry, one.photo?.id, of: id) }
    }
    private func isOver(_ id: String, _ how: Bringing.Going) {
        if onward == id {
            onward = nil
            comesNot()
            if let known = how.known.first { go(to: known) }
        }
        if bringing.wasAnswered(id) { gone[id] = how }
        if mayGoBack.contains(id) {
            gone[id] = how
            if mayGoBack.allSatisfy({ gone[$0] != nil }) { if gone.values.allSatisfy(\.entries.isEmpty) { offer.leave() } else { offer.hasCome() } }
        }
        // What was left from before is there, or is not, and only what never will be is said.
        if how.isFull { onProblem(Catching.noRoom, false) }
        if how.unread > 0 { onProblem(how.unread == 1 ? "One photo could not be read." : "\(how.unread) photos could not be read.", false) }
        if how.missing > 0 {
            onProblem((how.missing == 1 ? "One photo was not added." : "\(how.missing) photos were not added.") + (how.isResumed ? " Kairoscope was closed before it had \(how.missing == 1 ? "it" : "them")." : ""), false)
        }
        if how.refused > 0 { onProblem((how.refused == 1 ? "One photo was not added" : "\(how.refused) photos were not added") + ", since nothing goes to your account.", false) }
        if how.away > 0, !how.isResumed { onProblem("\(how.away == 1 ? "One photo" : "\(how.away) photos") could not be reached. Kairoscope tries again when you come back to it.", false) }
        if !how.isResumed, !how.known.isEmpty {
            if how.known.count == how.total, how.total == 1 || how.photos.isEmpty && how.undated.isEmpty, isIdle, let first = how.known.first { core.call("visit", first.entry, first.id) }
            says = how.known.count < how.total ? (how.known.count == 1 ? "One is on the line already." : "\(how.known.count) are on the line already.") : "These photos are on the line already."
            DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in
                self?.says = nil
                self?.showCorner()
            }
        }
        // With none on the line there is nothing to look at first.
        if !how.undated.isEmpty, how.photos.isEmpty, !how.isResumed, isIdle, line.isUntouched(since: how.began) { DispatchQueue.main.async { if self.isIdle { self.askWhen() } } }
        Task {
            await keeper.lookUp()
            onLookedUp()
        }
    }

    // MARK: those without a date

    private var says: String?
    private func showCorner() {
        let all = bringing.going.values.filter { $0.total > 1 }
        let (total, settled) = (all.reduce(0) { $0 + $1.total }, all.reduce(0) { $0 + $1.settled })
        let undated = bringing.undated.values.reduce(0) { $0 + $1.count }
        // A few are there before it could be read.
        if total > settled, total > 12 || all.contains(where: { CACurrentMediaTime() - $0.began > 1.5 }) { corner.say("\(settled) of \(total)") }
        else if let says { corner.say(says) }
        else if undated > 0 && all.isEmpty { corner.say(undated == 1 ? "One has no date." : "\(undated) have no date.") { [weak self] in self?.askWhen() } }
        else { corner.say("") }
    }
    /// Those that the question is about, and no others, whatever comes meanwhile.
    private var asked: (all: Bringing.Asked, isJustPicked: Bool)?
    private func asking(_ asked: Bringing.Asked) -> (words: String, images: [UIImage]) {
        let all = asked.values.flatMap { $0 }
        let isAhead = all.allSatisfy(\.isAhead)
        let words = all.count == 1 ? "This photo \(isAhead ? "is dated in the future" : "has no date")." : "These \(all.count) photos \(isAhead ? "are dated in the future" : "have no date")."
        return (words, all.map { UIImage(cgImage: $0.image) })
    }
    private func askWhen() {
        guard isIdle else { return }
        // First, since what was taken away a moment ago is not asked about again, and an answer of a moment ago stands.
        offer.leave()
        let all = bringing.toAsk()
        guard !all.isEmpty else { return }
        asked = (all, false)
        state = .dating
        isFromDot = false
        offer.isHidden = true
        corner.isAway = true
        let (words, images) = asking(all)
        // First, since the disc needs something to turn.
        core.call("ask")
        panel.open(inThePast: true, for: .dating, asks: words, of: images, mayLeaveOut: true)
        panel.reach = .all
        line.raise(true)
    }
    /// The only one that was chosen. What was under the line stays there, and the disc comes in its place.
    private func ask(_ asset: String, _ small: CGImage, isAhead: Bool) {
        let one = Batch.One(asset: asset, place: 1)
        var batch = Batch(left: [one], timing: "")
        batch.timing = core.chosen()?.timing ?? ""
        do { try store.chose(batch) } catch { return onProblem(Catching.noRoom, false) }
        keepDraft()
        state = .dating
        let undated = Bringing.Undated(one: one, image: small, isAhead: isAhead)
        bringing.isUndated(undated, of: batch.id)
        asked = ([batch.id: [undated]], true)
        core.call("ask")
        let (words, images) = asking([batch.id: [undated]])
        panel.ask(words, of: images)
        panel.reach = .all
    }

    /// None of those is wanted on the line, and for a while that can be taken back.
    private func leaveOut() {
        guard state == .dating, let all = (asked?.all).map(bringing.standing) else { return }
        core.call("close")
        wentHome()
        bringing.putAside(all)
        offersBack({ [weak self] in self?.bringing.takeBackIn(all) }, { [weak self] in self?.bringing.leave(all) })
    }

    // MARK: what was left from the last time

    /// Before the line is shown. What is said of it comes later (bringIn), when there is a screen to say it on.
    func findLost() {
        let lost = keeper.findLost()
        lostAtStart.whole += lost.whole
        lostAtStart.butCopies += lost.butCopies
    }
    private var lostAtStart = Keeper.Lost()

    /// Shots go into the library, and what is not known yet of its photos is looked up.
    func bringIn() {
        findLost()
        do {
            let isNew = try store.freeUnfinished { [core] in
                let reads = core.reads($0, $1)
                return reads.problem == nil ? (reads.name ?? "", reads.words) : ("", $0 + "\n" + $1)
            } > 0
            if isNew { line.show(without: inTheAir) }
        } catch { NSLog("Words without their moment could not be read: \(type(of: error))") }
        tellLost(lostAtStart)
        if lostAtStart != .init() { line.show(without: inTheAir) }
        lostAtStart = .init()
        bringing.goOn()
        let time = MoreTime()
        Task {
            defer { time.end() }
            let brought = await keeper.bringIn()
            if brought.lost != .init() {
                line.show(without: inTheAir)
                tellLost(brought.lost)
            }
            if brought.isRefused { onProblem("That photo is not in your library yet. Kairoscope cannot put photos there.", true) }
            if brought.later > 0 { onProblem("That photo is not in your library yet. Kairoscope tries again when you come back to it.", false) }
            await keeper.lookUp()
            onLookedUp()
        }
    }
    /// Someone is here again, and with them what they had chosen. `onlyEarly` when what some waited for may be so by now: the account was
    /// read, or they said that things may go there.
    func goOn(onlyEarly: Bool = false) { bringing.goOn(onlyEarly: onlyEarly) }
    private func tellLost(_ lost: Keeper.Lost) {
        if lost.whole > 0 { onProblem(lost.whole == 1 ? "A photo was lost. Kairoscope was closed before the camera had finished it." : "\(lost.whole) photos were lost. Kairoscope was closed before the camera had finished them.", false) }
        if lost.butCopies > 0 { onProblem(lost.butCopies == 1 ? "Only a small copy of a photo was kept. Kairoscope was closed before the camera had finished it." : "Only small copies of \(lost.butCopies) photos were kept. Kairoscope was closed before the camera had finished them.", false) }
    }
}

/// More time from iOS after they leave. It is given back when it is done with, or when iOS wants it, and only once.
@MainActor
final class MoreTime {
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
