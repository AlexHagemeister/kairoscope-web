import UIKit

/// Brings photos that were chosen together (Batch) onto the line, a few at a time, while the line is used. It knows how far each of
/// them is, and says what came and how it ended. What is to be seen of that is for Catching.
@MainActor
final class Bringing {
    /// One that nobody knows the date of.
    struct Undated {
        let one: Batch.One
        let image: UIImage
        let isAhead: Bool
    }
    /// How it went, and how far it is.
    struct Going {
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
        var isFull = false
        var settled: Int { photos.count + known.count + undated.count + unread + missing + away }
    }
    var onCame: (_ id: String, _ some: [(entry: Entry, photo: Photo, copy: CGImage)], _ isFirst: Bool) -> Void = { _, _, _ in }
    var onOver: (_ id: String, _ how: Going) -> Void = { _, _ in }
    var onChange: () -> Void = {}

    private let keeper: Keeper
    private let core: Core
    private(set) var going: [String: Going] = [:]
    /// Those that wait until someone says when they were, by what they were chosen with.
    private(set) var undated: [String: [Undated]] = [:]
    /// What the picker handed over, by what the library calls it. It is not there any more after a new start.
    private var handed: [String: Handed] = [:]
    private var tasks: [String: Task<Void, Never>] = [:]

    init(keeper: Keeper, core: Core) { (self.keeper, self.core) = (keeper, core) }

    func hand(_ some: [String: Handed]) { handed.merge(some) { $1 } }

    /// Two at once: one is read while another comes out of the library, and never many of them are in memory.
    func start(_ batch: Batch, isResumed: Bool = false) {
        guard going[batch.id] == nil, !batch.left.isEmpty else { return }
        let id = batch.id
        going[id] = Going(total: batch.left.count, isResumed: isResumed)
        undated[id] = nil
        onChange()
        let time = MoreTime()
        tasks[id] = Task {
            defer { time.end() }
            var left = batch.left[...]
            await withTaskGroup(of: Void.self) { group in
                for _ in 0..<2 {
                    group.addTask { @MainActor in
                        while !Task.isCancelled, self.going[id]?.isFull == false, let one = left.popFirst() { await self.bring(one, of: id) }
                    }
                }
            }
            guard !Task.isCancelled else { return }
            self.isOver(id)
        }
    }
    private func bring(_ one: Batch.One, of id: String) async {
        let handed = handed[one.asset]
        let came = await keeper.bring(one, of: id, picked: { await handed?.data() }, when: core.dated)
        // They may have taken it all back while it came, and then it was written down just before that.
        guard going[id] != nil else {
            guard case .put(let entry, let photo, _) = came, let isJoining = undone[id] else { return }
            do { if isJoining { try keeper.store.remove(photo: photo.id) } else { _ = try keeper.store.remove(entry: entry.id) } } catch { NSLog("One that was taken back could not be taken off: \(error)") }
            return
        }
        switch came {
        case .put(let entry, let photo, let copy):
            if going[id]?.entries.contains(entry.id) == false { going[id]?.entries.append(entry.id) }
            going[id]?.photos.append(photo.id)
            fresh[id, default: []].append((entry, photo, copy))
            landSoon()
        case .known(let photo): going[id]?.known.append(photo)
        case .undated(let copy, let isAhead): going[id]?.undated.append(Undated(one: one, image: UIImage(cgImage: PhotoFile.scaled(copy, to: 240)), isAhead: isAhead))
        case .unread: going[id]?.unread += 1
        case .unreached(let isWaiting): if isWaiting { going[id]?.away += 1 } else { going[id]?.missing += 1 }
        case .noRoom: going[id]?.isFull = true
        case .over: break
        }
        if case .undated = came {} else { self.handed[one.asset] = nil }
        onChange()
    }
    private func isOver(_ id: String) {
        land()
        tasks[id] = nil
        guard let how = going.removeValue(forKey: id) else { return }
        if !how.undated.isEmpty { undated[id] = how.undated }
        onOver(id, how)
        onChange()
    }

    // MARK: in groups, since the line lays itself out anew for each

    private var fresh: [String: [(entry: Entry, photo: Photo, copy: CGImage)]] = [:]
    private var hasLanded: Set<String> = []
    private var landing: DispatchWorkItem?
    private var lastLanded = 0.0
    private func landSoon() {
        guard landing == nil else { return }
        let landing = DispatchWorkItem { [weak self] in self?.land() }
        self.landing = landing
        DispatchQueue.main.asyncAfter(deadline: .now() + max(0.15, lastLanded + 0.7 - CACurrentMediaTime()), execute: landing)
    }
    private func land() {
        landing?.cancel()
        landing = nil
        lastLanded = CACurrentMediaTime()
        let all = fresh
        fresh = [:]
        for (id, some) in all { onCame(id, some, hasLanded.insert(id).inserted) }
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
        (tasks, fresh, undated, going) = ([:], [:], [:], [:])
        onChange()
    }
    /// What was left when the app was closed, or could not be reached.
    func goOn() {
        do { for batch in try keeper.store.batches() where undated[batch.id] == nil { start(batch, isResumed: true) } } catch { NSLog("What was chosen and is not on the line yet could not be read: \(error)") }
    }
    /// They said when those were that have no date, all of them.
    @discardableResult
    func answer(_ timing: String) throws -> [Batch] {
        var all: [Batch] = []
        for (id, some) in undated {
            let said = try keeper.store.answer(some.map(\.one), of: id, timing: timing)
            undated[id] = nil
            guard let said else { continue }
            all.append(said)
            start(said)
        }
        onChange()
        return all
    }
    /// They are not wanted without one.
    func leaveUndated() {
        for (id, some) in undated {
            try? keeper.store.leave(some.map(\.one), of: id)
            some.forEach { handed[$0.one.asset] = nil }
        }
        undated = [:]
        onChange()
    }
    /// It is known of this one before anything was brought.
    func isUndated(_ one: Undated, of id: String) {
        undated[id] = [one]
        onChange()
    }
}
