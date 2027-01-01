import CoreGraphics
import Foundation

/// Photos that the server has: the small copies, as the line comes near them, and a full one when it is opened. There is a monthly
/// limit on what the server can send to everyone, and past it the whole app stops. So nothing is fetched ahead of time, and a small
/// copy that was fetched stays here as a file.
@MainActor
final class Fetching {
    private let account: Account
    private var store: Store { account.store }
    private let server: Server
    private let keys: Keys
    /// What the line wants now and has not got.
    var wanted: () -> [String] = { [] }
    var onCopy: (_ photo: String, _ copy: CGImage) -> Void = { _, _ in }
    var onGiveUp: (_ photos: [String]) -> Void = { _ in }

    /// How much room they may take, in bytes: about 4,000 of them.
    nonisolated static let most = 150_000_000
    private static let together = 24
    private let waits: [Double]
    private var fetched = 0

    init(account: Account, keys: Keys, waits: [Double] = [2, 5, 15, 60]) { (self.account, server, self.keys, self.waits) = (account, account.server, keys, waits) }

    private var isFetching = false
    private var failures = 0
    /// Those on their way, each of which is asked for once.
    private var onTheWay: [String: Task<CGImage?, Error>] = [:]

    /// The line wants one that is not here. It waits a moment, so that what only goes by is not fetched, and many are asked for at once.
    func wake() {
        guard !isFetching, account.member != nil else { return }
        isFetching = true
        Task {
            defer { isFetching = false }
            var pause = 0.3
            while account.member != nil {
                try? await Task.sleep(for: .seconds(pause))
                let ids = Array(wanted().prefix(Fetching.together))
                guard !ids.isEmpty else { return }
                // One from here without its copy is not the server's to give.
                let theirs = ids.filter { store.photo($0)?.isFromAccount == true }
                let missing = Set(ids).subtracting(theirs)
                if !missing.isEmpty { onGiveUp(Array(missing)) }
                do {
                    try await fetch(theirs)
                    (failures, pause) = (0, 0.05)
                } catch {
                    pause = waits[min(failures, waits.count - 1)]
                    failures += 1
                }
            }
        }
    }
    private func token() throws -> String {
        guard let person = account.member?.id, let token = try keys.token(of: person) else { throw ServerProblem.signedOut }
        return token
    }

    private func fetch(_ ids: [String]) async throws {
        let new = ids.filter { onTheWay[$0] == nil }
        guard !new.isEmpty else { return }
        let links = try await server.links(new, full: false, token())
        // Deleted just now, and the next reading says so.
        let gone = new.filter { links[$0] == nil }
        if !gone.isEmpty { onGiveUp(gone) }
        var problem: Error?
        for some in stride(from: 0, to: new.count, by: 6).map({ new[$0..<min($0 + 6, new.count)] }) {
            let tasks = some.compactMap { id in links[id].map { start(id, $0) } }
            for task in tasks { do { _ = try await task.value } catch { problem = error } }
            if let problem { throw problem }
        }
    }
    private func start(_ id: String, _ link: URL) -> Task<CGImage?, Error> {
        if let task = onTheWay[id] { return task }
        let task = Task<CGImage?, Error> { [server, store] in
            defer { onTheWay[id] = nil }
            let image = try await Task.detached(priority: .userInitiated) { () -> CGImage? in
                let data = try await server.file(link)
                // They may have signed out, or deleted it, since it was asked for.
                try store.put(small: data, of: id)
                return try store.copy(of: id)
            }.value
            if let image { onCopy(id, image) }
            fetched += 1
            if fetched % 200 == 0 { thin() }
            return image
        }
        onTheWay[id] = task
        return task
    }
    /// Those that were looked at longest ago make room.
    func thin() {
        Task.detached(priority: .utility) { [store] in do { try store.thinCopies(to: Fetching.most) } catch { NSLog("Small copies could not make room") } }
    }

    /// The small copy of one that is being looked at.
    func small(_ id: String) async throws -> CGImage? {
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
