import CoreGraphics
import Foundation
import QuartzCore

/// Brings photos that were chosen together (Batch) onto the line, a few at a time, while the line is used. It knows how far each of
/// them is, and says what came and how it ended. What is to be seen of that is for Catching.
@MainActor
final class Bringing {
    /// One that nobody knows the date of.
    struct Undated {
        let one: Batch.One
        let image: CGImage
        let isAhead: Bool
    }
    /// Those that one question is about, by what they were chosen with. More may come to wait while it is asked, and it is not about them.
    typealias Asked = [String: [Undated]]
    /// How it went, and how far it is.
    struct Going {
        /// The same photos may be brought again while one of an earlier run is still on its way, and what that one says is not about this.
        let run = UUID()
        let total: Int
        /// Left from before the app was closed.
        let isResumed: Bool
        let began = CACurrentMediaTime()
        /// Moments that were made, and photos that were put on the line.
        var entries: [String] = []
        var photos: [String] = []
        /// On the line already.
        var known: [Photo] = []
        var undated: [Undated] = []
        var unread = 0
        /// Their file cannot be had any more.
        var missing = 0
        /// They are asked for again the next time.
        var away = 0
        /// Their moment cannot get them yet.
        var early = 0
        /// Their moment is the account's, and nothing may go there.
        var refused = 0
        var isFull = false
        var settled: Int { photos.count + known.count + undated.count + unread + missing + away + early + refused }
    }
    var onCame: (_ id: String, _ some: [Landed], _ isFirst: Bool) -> Void = { _, _, _ in }
    var onOver: (_ id: String, _ how: Going) -> Void = { _, _ in }
    var onChange: () -> Void = {}

    private let keeper: Keeper
    private let when: (PhotoFile.Said) -> Keeper.Dated
    /// Asks iOS for more time after they leave, and gives what ends that.
    private let moreTime: () -> () -> Void
    private(set) var going: [String: Going] = [:]
    /// Those that wait until someone says when they were.
    private(set) var undated: Asked = [:]
    /// Taken away, for as long as that can be taken back.
    private var aside: Asked = [:]
    /// What the picker handed over, by what the library calls it. It is not there any more after a new start.
    typealias File = () async -> Data?
    private var handed: [String: File] = [:]
    private var tasks: [String: Task<Void, Never>] = [:]
    /// Batches with some that were too early.
    private var early: Set<String> = []

    init(keeper: Keeper, when: @escaping (PhotoFile.Said) -> Keeper.Dated, moreTime: @escaping () -> () -> Void = { {} }) {
        (self.keeper, self.when, self.moreTime) = (keeper, when, moreTime)
        keeper.onWords = { [weak self] in self?.lostPhotos($0, $1) }
    }

    func hand(_ some: [String: File]) { handed.merge(some) { $1 } }

    /// Two at once: one is read while another comes out of the library, and never many of them are in memory. Those that wait for a date
    /// go on waiting.
    func start(_ batch: Batch, isResumed: Bool = false) {
        let id = batch.id, waiting = ((undated[id] ?? []) + (aside[id] ?? [])).map(\.one)
        var left = batch.left.filter { !waiting.contains($0) }[...]
        guard going[id] == nil, !left.isEmpty else { return }
        let now = Going(total: left.count, isResumed: isResumed), run = now.run
        going[id] = now
        early.remove(id)
        onChange()
        let end = moreTime()
        tasks[id] = Task {
            defer { end() }
            await withTaskGroup(of: Void.self) { group in
                for _ in 0..<2 {
                    group.addTask { @MainActor in
                        while !Task.isCancelled, self.going[id]?.isFull == false, let one = left.popFirst() { await self.bring(one, of: id, in: run) }
                    }
                }
            }
            self.under[run] = nil
            guard !Task.isCancelled else { return }
            self.isOver(id)
        }
    }
    /// Those that are on their way right now, by run, and what they were chosen with.
    private var under: [UUID: [Batch.One: String]] = [:]
    private func bring(_ one: Batch.One, of id: String, in run: UUID) async {
        let handed = handed[one.asset]
        under[run, default: [:]][one] = id
        defer { under[run]?[one] = nil }
        let came = await keeper.bring(one, of: id, picked: { await handed?() }, when: when)
        guard going[id]?.run == run else {
            guard case .put(let entry, let photo, let copy) = came else { return }
            // It was written down just before they signed in or out, and the line may have been drawn before that.
            guard let isJoining = undone[id] else { return landSoon(Landed(entry: entry, photo: photo, copy: copy), of: id) }
            // Or just before they took it all back.
            do { if isJoining { try keeper.store.remove(photo: photo.id) } else { _ = try keeper.store.remove(entry: entry.id) } } catch { NSLog("One that was taken back could not be taken off: \(error)") }
            return
        }
        switch came {
        case .put(let entry, let photo, let copy):
            if going[id]?.entries.contains(entry.id) == false { going[id]?.entries.append(entry.id) }
            going[id]?.photos.append(photo.id)
            landSoon(Landed(entry: entry, photo: photo, copy: copy), of: id)
        case .known(let photo): going[id]?.known.append(photo)
        case .undated(let copy, let isAhead): going[id]?.undated.append(Undated(one: one, image: PhotoFile.scaled(copy, to: 240), isAhead: isAhead))
        case .unread: going[id]?.unread += 1
        case .unreached(let isWaiting): if isWaiting { going[id]?.away += 1 } else { going[id]?.missing += 1 }
        case .early:
            going[id]?.early += 1
            early.insert(id)
        case .refused: going[id]?.refused += 1
        case .noRoom: going[id]?.isFull = true
        case .over: break
        }
        switch came {
        case .undated, .early, .over, .unreached(isWaiting: true), .noRoom: break
        default: self.handed[one.asset] = nil
        }
        onChange()
    }
    private func lostPhotos(_ id: String, _ words: Entry) {
        guard undone[id] == nil else { return }
        going[id]?.entries.append(words.id)
        landSoon(Landed(entry: words), of: id)
    }
    private func isOver(_ id: String) {
        land()
        tasks[id] = nil
        guard let how = going.removeValue(forKey: id) else { return }
        if !how.undated.isEmpty { undated[id, default: []] += how.undated.filter { one in undated[id]?.contains { $0.one == one.one } != true } }
        _ = toAsk()
        onOver(id, how)
        onChange()
    }

    // MARK: in groups, since the line lays itself out anew for each

    private var fresh: [String: [Landed]] = [:]
    private var hasLanded: Set<String> = []
    private var landing: DispatchWorkItem?
    private var lastLanded = 0.0
    private func landSoon(_ one: Landed, of id: String) {
        fresh[id, default: []].append(one)
        guard landing == nil else { return }
        let landing = DispatchWorkItem { [weak self] in MainActor.assumeIsolated { self?.land() } }
        self.landing = landing
        DispatchQueue.main.asyncAfter(deadline: .now() + max(0.15, lastLanded + 0.7 - CACurrentMediaTime()), execute: landing)
    }
    private func land() {
        landing?.cancel()
        landing = nil
        lastLanded = CACurrentMediaTime()
        let all = fresh
        fresh = [:]
        for (id, some) in all {
            let some = keeper.store.still(some)
            if !some.isEmpty { onCame(id, some, hasLanded.insert(id).inserted) }
        }
    }

    // MARK: ending it

    /// What they took back, and whether it went onto a moment that was there.
    private var undone: [String: Bool] = [:]
    /// Nothing more of it comes. Gives what was made so far. Taking that off is for whoever asks.
    func stop(_ id: String, isJoining: Bool = false) -> Going? {
        undone[id] = isJoining
        tasks.removeValue(forKey: id)?.cancel()
        fresh[id] = nil
        undated[id] = nil
        defer { onChange() }
        return going.removeValue(forKey: id)
    }
    /// Someone else is about to be here. What is written down goes on when the one is back who chose it.
    func stopAll() {
        tasks.values.forEach { $0.cancel() }
        (tasks, fresh, undated, aside, going, answered, early) = ([:], [:], [:], [:], [:], [:], [])
        onChange()
    }
    /// What was left when the app was closed, or could not be reached. `onlyEarly` when what those waited for may be so by now.
    func goOn(onlyEarly: Bool = false) {
        do { for batch in try keeper.store.batches() where !onlyEarly || early.contains(batch.id) { start(batch, isResumed: true) } } catch { NSLog("What was chosen and is not on the line yet could not be read: \(error)") }
    }

    // MARK: those without a date

    /// It is known of this one before anything was brought.
    func isUndated(_ one: Undated, of id: String) {
        undated[id] = [one]
        onChange()
    }
    /// All that wait now, each photo once. One that was put on the line meanwhile does not wait any more.
    func toAsk() -> Asked {
        // One that was taken back while it landed is there for a moment still, and goes.
        let goes = Set(under.values.flatMap { $0.filter { undone[$0.value] != nil }.map(\.key.asset) })
        var seen: [String: (id: String, one: Batch.One)] = [:]
        for (id, some) in undated {
            let over = some.filter { one in
                do { if try !goes.contains(one.one.asset) && keeper.store.photo(one.one.asset, on: nil) != nil { return true } } catch { return false }
                guard let first = seen[one.one.asset] else {
                    seen[one.one.asset] = (id, one.one)
                    return false
                }
                // Never for itself.
                return first != (id, one.one)
            }
            if !over.isEmpty { leave([id: over]) }
        }
        return undated
    }
    /// What was answered, as long as that can be taken back.
    private var answered: [String: (some: [Undated], timing: String)] = [:]
    /// Where those wait now. One of them may have come with other photos too, and then it waits only once (toAsk), and not always with
    /// those it was asked about with.
    func standing(_ asked: Asked) -> Asked {
        var all: Asked = [:]
        for (id, some) in asked {
            for one in some {
                let waits = { (id: String) in self.undated[id]?.contains { $0.one.asset == one.one.asset } == true }
                guard let home = waits(id) ? id : undated.keys.first(where: waits), let now = undated[home]?.first(where: { $0.one.asset == one.one.asset }) else { continue }
                all[home, default: []].append(now)
            }
        }
        return all
    }
    /// They said when those were that they were asked about. The others go on waiting.
    func answer(_ timing: String, for asked: Asked) throws -> [Batch] {
        var all: [Batch] = []
        defer { onChange() }
        for (id, some) in standing(asked) {
            let before = try keeper.store.batch(id)?.timing ?? timing
            let said = try keeper.store.answer(some.map(\.one), of: id, timing: timing)
            drop(some, of: id)
            guard let said, !said.left.isEmpty else { continue }
            answered[said.id] = (some, before)
            all.append(said)
            start(said)
        }
        return all
    }
    private func drop(_ some: [Undated], of id: String) {
        let ones = some.map(\.one), left = undated[id]?.filter { !ones.contains($0.one) } ?? []
        undated[id] = left.isEmpty ? nil : left
    }
    /// Whether these were asked about, and can be again.
    func wasAnswered(_ id: String) -> Bool { answered[id] != nil }
    /// The answer stands.
    func settle(_ ids: [String]) { ids.forEach { answered[$0] = nil } }
    /// The answer is taken back, and they wait for another one. What was made of them goes off the line.
    func askAgain(_ id: String, _ how: Going?) throws {
        guard let (some, timing) = answered[id] else { return }
        let known = how?.known.compactMap(\.asset) ?? [], again = some.filter { !known.contains($0.one.asset) }
        let batch = Batch(left: again.map(\.one), timing: timing)
        try keeper.store.takeBack(id, how?.entries ?? [], again: batch)
        answered[id] = nil
        if !again.isEmpty { undated[batch.id] = again }
        onChange()
    }
    /// They are not wanted on the line. Until that is sure (leave), it can be taken back.
    func putAside(_ asked: Asked) {
        for (id, some) in asked {
            drop(some, of: id)
            aside[id, default: []] += some
        }
        onChange()
    }
    func takeBackIn(_ asked: Asked) {
        for (id, some) in asked where aside[id] != nil {
            aside[id] = nil
            undated[id, default: []] += some
        }
        onChange()
    }
    func leave(_ asked: Asked) {
        for (id, some) in asked {
            do { try keeper.store.leave(some.map(\.one), of: id) } catch { NSLog("What is not wanted is still waited for: \(error)") }
            drop(some, of: id)
            aside[id] = nil
            some.forEach { handed[$0.one.asset] = nil }
        }
        onChange()
    }
}
