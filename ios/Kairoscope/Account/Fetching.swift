import CoreGraphics
import Foundation

/// Photos that the server has: the small copies, first those that the line shows and then quietly all others, and a full one when it
/// is opened. There is a monthly limit on what the server can send to everyone, and past it the whole app stops. So no full photo is
/// fetched ahead of time, and a small copy is fetched once: it stays here as a file, or in memory where it cannot be written.
@MainActor
final class Fetching {
    private let account: Account
    private var store: Store { account.store }
    private let server: Server
    private let keys: Keys
    /// What the line wants now and has not got.
    var wanted: () -> [String] = { [] }
    /// Everything on the line, newest first.
    var all: () -> [String] = { [] }
    var onCopy: (_ photo: String, _ copy: CGImage) -> Void = { _, _ in }
    var onGiveUp: (_ photos: [String]) -> Void = { _ in }
    /// The connection costs nothing by how much is sent, so what nobody looks at yet may come too.
    var isFree = false

    /// How much room they may take, in bytes: about 4,000 of them.
    nonisolated static let most = 150_000_000
    private static let together = 24
    private let waits: [Double]
    private let most: Int
    private var fetched = 0

    init(account: Account, keys: Keys, waits: [Double] = [2, 5, 15, 60], most: Int = Fetching.most) { (self.account, server, self.keys, self.waits, self.most) = (account, account.server, keys, waits, most) }

    private var isFetching = false
    /// Of whole rounds: no connection, or no links.
    private var failures = 0
    /// Photos that did not arrive, each with its own wait.
    private var later: [String: (times: Int, until: Date)] = [:]
    /// They arrived and could not be written here, or not be read at all. Until the next start they are not fetched again.
    private var held: [String: Data] = [:]
    /// Those on their way, each of which is asked for once.
    private var onTheWay: [String: Task<CGImage?, Error>] = [:]
    /// What nobody looks at yet, the next one last, and how much room there is for it.
    private var quiet: [String] = []
    private var room = 0
    private var isFull = false
    private var nap: Task<Void, Never>?
    /// It waits for the connection, and another photo would fare no better.
    private var isOut = false

    /// The line wants one that is not here. It waits a moment, so that what only goes by is not fetched, and many are asked for at once.
    func wake() {
        if !isOut { nap?.cancel() }
        guard !isFetching, account.member != nil else { return }
        isFetching = true
        Task { await run() }
    }
    /// The app or the connection is back, so everything is tried again at once.
    func wakeAnew() {
        (failures, later) = (0, [:])
        nap?.cancel()
        wake()
    }
    /// There may be photos that were never here. Call it when the line has changed.
    func fetchAhead() {
        guard isFree, !isFull, account.member != nil else { return }
        do {
            let never = try store.neverHere()
            quiet = never.isEmpty ? [] : all().filter { never.contains($0) && held[$0] == nil }.reversed()
            if !quiet.isEmpty { room = most - store.roomOfCopies() }
        } catch { return NSLog("What is not here yet could not be told: \(type(of: error))") }
        if !quiet.isEmpty { wake() }
    }
    /// Someone else is here, or nobody.
    func forget() {
        (later, held, quiet, failures) = ([:], [:], [], 0)
        stopFull()
        nap?.cancel()
    }

    private func run() async {
        defer { isFetching = false }
        try? await Task.sleep(for: .seconds(0.3))
        while account.member != nil {
            let ids = wanted()
            for id in ids { if let data = held[id] { await give(id, data) } }
            let now = Date()
            let ready = ids.filter { held[$0] == nil && (later[$0]?.until ?? now) <= now }.prefix(Fetching.together)
            // One from here without its copy is not the server's to give.
            var next = ready.filter { store.photo($0)?.isFromAccount == true }
            let missing = Set(ready).subtracting(next)
            if !missing.isEmpty { onGiveUp(Array(missing)) }
            if next.isEmpty { next = ahead() }
            guard !next.isEmpty else {
                if !missing.isEmpty { continue }
                // Also those that are only seen again later are tried then, as the line says that it wants them (Copies).
                guard let until = ids.compactMap({ later[$0]?.until }).min() else { return }
                await rest(until.timeIntervalSinceNow)
                continue
            }
            do {
                try await fetch(next)
                failures = 0
                try? await Task.sleep(for: .seconds(0.05))
            } catch {
                let wait = waits[min(failures, waits.count - 1)]
                failures += 1
                isOut = true
                await rest(wait)
                isOut = false
            }
        }
    }
    private func rest(_ seconds: Double) async {
        let nap = Task { _ = try? await Task.sleep(for: .seconds(max(0.01, seconds))) }
        self.nap = nap
        await nap.value
        self.nap = nil
    }
    /// A few of those nobody looks at yet. Few, so that one that is wanted does not wait long.
    private func ahead() -> [String] {
        guard isFree, room > 0 else { return [] }
        while let last = quiet.last, later[last] != nil || held[last] != nil || (try? store.wasHere(last)) != false { quiet.removeLast() }
        return quiet.suffix(6).reversed()
    }
    private func give(_ id: String, _ data: Data) async {
        let image = await Task.detached(priority: .userInitiated) { PhotoFile.image(data, longest: nil) }.value
        if let image { onCopy(id, image) } else { onGiveUp([id]) }
    }
    private func token() throws -> String {
        guard let person = account.member?.id, let token = try keys.token(of: person) else { throw ServerProblem.signedOut }
        return token
    }

    /// Throws only what stops them all. One that does not come is tried again by itself.
    private func fetch(_ ids: [String]) async throws {
        let new = ids.filter { onTheWay[$0] == nil }
        guard !new.isEmpty else { for id in ids { _ = try? await onTheWay[id]?.value }; return }
        let links = try await server.links(new, full: false, token())
        // Deleted just now, and the next reading says so.
        let gone = new.filter { links[$0] == nil }
        if !gone.isEmpty { onGiveUp(gone) }
        quiet.removeAll { gone.contains($0) }
        for some in stride(from: 0, to: new.count, by: 6).map({ new[$0..<min($0 + 6, new.count)] }) {
            let tasks = some.compactMap { id in links[id].map { (id, start(id, $0)) } }
            var isUnreached = false
            for (id, task) in tasks {
                do {
                    _ = try await task.value
                    later[id] = nil
                } catch ServerProblem.unreached { isUnreached = true } catch {
                    let times = later[id]?.times ?? 0
                    later[id] = (times + 1, Date().addingTimeInterval(waits[min(times, waits.count - 1)]))
                }
            }
            if isUnreached { throw ServerProblem.unreached }
        }
    }
    private func start(_ id: String, _ link: URL) -> Task<CGImage?, Error> {
        if let task = onTheWay[id] { return task }
        let turn = account.turn
        let task = Task<CGImage?, Error> { [server, store] in
            defer { onTheWay[id] = nil }
            let (image, bytes, left) = try await Task.detached(priority: .userInitiated) { () -> (CGImage?, Int, Data?) in
                let data = try await server.file(link)
                do {
                    // They may have signed out, or deleted it, since it was asked for.
                    try store.put(small: data, of: id)
                    return (try store.copy(of: id), data.count, nil)
                } catch {
                    NSLog("A small copy could not be written: \(type(of: error))")
                    return (PhotoFile.image(data, longest: nil), 0, data)
                }
            }.value
            guard turn == account.turn else { return nil }
            if let left {
                held[id] = left
                // It is a picture, so there is no place for it or for more, and nothing comes that nobody looks at. A damaged one stops no other.
                if image != nil { (quiet, isFull) = ([], true) }
            }
            room -= bytes
            if let image { onCopy(id, image) } else if left != nil { onGiveUp([id]) }
            fetched += 1
            if fetched % 200 == 0 { thin() }
            return image
        }
        onTheWay[id] = task
        return task
    }
    /// Those that were looked at longest ago make room.
    func thin(isStart: Bool = false) {
        Task.detached(priority: .utility) { [store, most] in
            if isStart { store.markCopies() }
            do { try store.thinCopies(to: most) } catch { NSLog("Small copies could not make room") }
        }
    }

    /// The small copy of one that is being looked at.
    func small(_ id: String) async throws -> CGImage? {
        if let data = held[id] { return PhotoFile.image(data, longest: nil) }
        if let task = onTheWay[id] { return try await task.value }
        guard let link = try await server.links([id], full: false, token())[id] else { return nil }
        return try await start(id, link).value
    }

    private var large: Task<CGImage?, Error>?
    /// The full photo, for as long as it is looked at. One at a time: the one before is not waited for any more. Nil when the server has none.
    func full(_ id: String, longest: Int) async throws -> CGImage? {
        large?.cancel()
        let task = Task<CGImage?, Error> { [server] in
            // Swiping by is not looking at it.
            try await Task.sleep(for: .seconds(0.4))
            guard let link = try await server.links([id], full: true, token())[id] else { return nil }
            try Task.checkCancellation()
            let file = try await server.largeFile(link)
            return try await Task.detached(priority: .userInitiated) {
                defer { try? FileManager.default.removeItem(at: file) }
                guard let image = PhotoFile.small(at: file, longest: longest) else { throw ServerProblem.unavailable }
                return image
            }.value
        }
        large = task
        return try await task.value
    }
    func stopFull() { large?.cancel() }
}
