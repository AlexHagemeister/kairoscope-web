import Foundation

/// What was caught or changed here goes to the account, quietly and one thing after another. It may stop anywhere: what is not
/// answered is still unsent, and the same again changes nothing (Keeping/Ours.swift). Nothing goes before they agreed to it.
@MainActor
final class Sending {
    private let account: Account
    private var store: Store { account.store }
    private let keys: Keys
    /// Something on the line is different now, such as what was changed elsewhere too.
    var onLine: () -> Void = {}
    /// There is something to say, or not any more (stuck).
    var onChange: () -> Void = {}

    /// In seconds, after a failure. The last one repeats.
    private let waits: [Double]
    /// For one thing that does not go while others do, such as a photo that another device is sending whole.
    private let waitsOfOne: [Double]
    private var failures = 0
    /// Nobody can set this clock, and it goes on while the phone sleeps.
    private typealias Time = ContinuousClock.Instant
    /// `fails` when nothing is being waited for, and it should have gone.
    private struct Later { var turn: Int, times: Int, until: Time, fails: Bool }
    private var later: [String: Later] = [:] { didSet { tellStuck() } }
    /// The account refused these, and will again. They are tried again once they are changed, or the app begins anew. By their turn.
    private var refused: [String: Int] = [:] { didSet { tellStuck() } }
    /// How often the server could not answer for one, while others may go.
    private var unanswered: [String: Int] = [:]
    /// That often in a row, and the others go first.
    private static let most = 3
    /// That often after a wait of its own, which is more than an hour, and it does not look as if it would go.
    private static let tooOften = 4
    /// What stays on this phone, and does not go by itself: entries and photos.
    private(set) var stuck: Set<String> = [] { didSet { if stuck != oldValue { onChange() } } }
    var isStuck: Bool { !stuck.isEmpty }
    private func tellStuck() { stuck = Set(refused.keys).union(later.filter { $0.value.fails && $0.value.times >= Sending.tooOften }.keys) }
    /// What was changed since, or went another way, such as with its moment, is not waited for any more, and nothing is said of it.
    private func letGo() {
        // What cannot be read stays.
        refused = refused.filter { (try? store.isStill($0.value)) ?? true }
        later = later.filter { (try? store.isStill($0.value.turn)) ?? true }
    }

    private var running: Task<Void, Never>?
    private var nap: Task<Void, Never>?
    /// The server could not answer just now, and coming back to the app does not make it any less busy.
    private var isBusy = false
    private var isWanted = false
    var isQuiet: Bool { running == nil || nap != nil }
    /// Nothing is waited for either.
    var isAsleep: Bool { running == nil }

    init(account: Account, keys: Keys, waits: [Double] = [2, 5, 15, 60, 300, 900], waitsOfOne: [Double] = [60, 600, 3600, 14400]) { (self.account, self.keys, self.waits, self.waitsOfOne) = (account, keys, waits, waitsOfOne) }

    /// There may be something to send. What waits after a failure goes on waiting.
    func wake() {
        guard account.member != nil, (try? store.sends()) == true else { return }
        isWanted = true
        guard running == nil else {
            // It sleeps over one thing, and the others need not wait for that.
            if failures == 0 { endNap() }
            return
        }
        running = Task {
            await run()
            running = nil
            if isWanted { wake() }
        }
    }
    /// The app or the connection is back, so it is tried again at once.
    func wakeAnew() {
        if !isBusy {
            failures = 0
            endNap()
        }
        wake()
    }
    /// It is not quiet from here on, and not only once the nap has heard of it.
    private func endNap() {
        nap?.cancel()
        nap = nil
    }
    /// Someone else is here, or nobody, or they do not want it any more.
    func forget() {
        (later, refused, unanswered, failures, isBusy) = ([:], [:], [:], 0, false)
        endNap()
    }
    /// For the checks: the app is gone, and this with it. Otherwise it would go on beside the next start of the app, on the same file.
    func end() {
        isOver = true
        endNap()
    }
    private var isOver = false
    /// Waits for what can go now, and no longer than this.
    func finish(within seconds: Double) async {
        wake()
        let end = Time.now + .seconds(seconds)
        while !isQuiet, Time.now < end { try? await Task.sleep(for: .seconds(0.05)) }
    }

    /// The app is put away, and the phone gives it a little longer. A shot may still be on its way into the library, and only once it was
    /// read there it gets its ID (`getReady`, which is false while something is still to come). So that comes first, and all of it can
    /// be over before this had anything to send. `fetch` is what has to come from elsewhere first, such as an original from iCloud. It may
    /// take longer than there is time, so it comes after all that is ready has gone, and then goes too if it got here.
    func finishAll(within seconds: Double, isAtWork: () -> Bool, getReady: () async -> Bool, fetch: () async -> Void = {}) async {
        let end = Time.now + .seconds(seconds)
        func all() async {
            while Time.now < end {
                if !isAtWork(), await getReady(), !isAtWork() { return await finish(within: Time.now.duration(to: end) / .seconds(1)) }
                try? await Task.sleep(for: .seconds(0.05))
            }
        }
        await all()
        guard Time.now < end else { return }
        await fetch()
        await all()
    }

    private func run() async {
        while !isOver, let person = account.member?.id {
            isWanted = false
            letGo()
            let turn = account.turn
            var (last, times) = ("", 0)
            do {
                while !isOver, let work = try next(for: person) {
                    // Never beside a reading. What was taken off may have got something since, and what was changed may have been changed
                    // there too, which a reading tells for less than a refusal.
                    // A moment goes for good, and a photo may have got there since the last reading, so that is always asked first.
                    guard await account.catchUp(within: work.takesMoment ? 0 : 60), turn == account.turn, !isOver else {
                        // It reads again by itself, and whoever hears of that wakes this.
                        return
                    }
                    // That may have changed what there is to do.
                    guard try next(for: person) == work else { continue }
                    // Each answer leaves less to do. Should one ever not, it does not go round and round.
                    (last, times) = (work.id, last == work.id ? times + 1 : 1)
                    if times > 5 {
                        wait(for: work, fails: true)
                        times = 0
                        continue
                    }
                    await send(work, of: person, turn)
                    guard turn == account.turn else { break }
                    if failures > 0 { await rest(waits[min(failures - 1, waits.count - 1)]) }
                }
            } catch {
                if !(error is Store.AccountProblem) { NSLog("What is to be sent could not be read: \(error)") }
                return
            }
            if isWanted { continue }
            // One whose time is over would have come up just now, so it is no work any more.
            let now = Time.now
            later = later.filter { $0.value.until > now }
            letGo()
            guard turn == account.turn, let until = later.values.map(\.until).min() else { return }
            await rest(now.duration(to: until) / .seconds(1))
        }
    }
    private func next(for person: String) throws -> Store.Work? {
        let now = Time.now
        var skipped = Set(later.filter { $0.value.until > now }.keys)
        while let work = try store.nextWork(of: person, without: skipped) {
            guard refused[work.id] == work.turn else {
                refused[work.id] = nil
                return work
            }
            skipped.insert(work.id)
        }
        return nil
    }
    private func rest(_ seconds: Double) async {
        let nap = Task { _ = try? await Task.sleep(for: .seconds(max(0.01, seconds))) }
        self.nap = nap
        await nap.value
        self.nap = nil
    }

    private enum Went {
        case done, isNews, later
        /// Something that was taken off is there again, and more may have come of it.
        case isBack
    }
    private func send(_ work: Store.Work, of person: String, _ turn: Int) async {
        do {
            // Nobody signs in without one.
            guard let token = try keys.token(of: person) else { throw ServerProblem.signedOut }
            let (store, server) = (store, account.server)
            let went = try await Task.detached(priority: .utility) { try await Sending.send(work, to: server, Sender(person: person, token: token), from: store) }.value
            guard turn == account.turn else { return }
            (failures, isBusy, unanswered[work.id]) = (0, false, nil)
            if went == .later { wait(for: work, fails: false) } else { later[work.id] = nil }
            if went == .isNews || went == .isBack { onLine() }
            if went == .isBack { account.refresh() }
        } catch {
            guard turn == account.turn else { return }
            switch error {
            case ServerProblem.refused(let code):
                // What was written is not in the log.
                NSLog("The account refused something: \(code)")
                refused[work.id] = work.turn
            case is ServerProblem:
                failures += 1
                isBusy = error as? ServerProblem != .unreached
                if error as? ServerProblem == .unavailable {
                    unanswered[work.id, default: 0] += 1
                    // It may be this one alone that it cannot answer for.
                    if unanswered[work.id]! >= Sending.most { wait(for: work, fails: true) }
                }
                // Only get-session knows that.
                if error as? ServerProblem == .signedOut { account.refresh() }
            case is Store.AccountProblem: break
            default:
                // Something here, such as a full phone, or a small copy that cannot be read just now.
                NSLog("Something could not be sent: \(type(of: error))")
                wait(for: work, fails: true)
            }
        }
    }
    private func wait(for work: Store.Work, fails: Bool) {
        let times = later[work.id].map { $0.turn == work.turn && $0.fails == fails ? $0.times : 0 } ?? 0
        later[work.id] = Later(turn: work.turn, times: times + 1, until: Time.now + .seconds(waitsOfOne[min(times, waitsOfOne.count - 1)]), fails: fails)
    }

    /// One that is missing is made again from the original, and until then the others go.
    private nonisolated static func small(of photo: String, _ store: Store) throws -> Data {
        if try store.lacksCopy(photo) { throw CocoaError(.fileNoSuchFile) }
        return try Data(contentsOf: store.copy(photo))
    }
    /// One thing, and its answer written down.
    private nonisolated static func send(_ work: Store.Work, to server: Server, _ who: Sender, from store: Store) async throws -> Went {
        let person = who.person, now = { Date().formatted(Date.ISO8601FormatStyle(includingFractionalSeconds: true)) }
        switch work {
        case .save(let id, let content, let version, let turn):
            // Nobody would see it without its photo, so that has to be there to follow.
            if version == nil, content.isBare, let photo = try store.photos(of: id).first(where: { !$0.isFromAccount }) { _ = try small(of: photo.id, store) }
            guard try store.trying(work, of: person) else { return .done }
            let saved: Saved
            do { saved = try await server.save(id, content, version: version, who) } catch ServerProblem.refused("name_missing") {
                return try store.staysAsItWas(id, turn, of: person) ? .isNews : .later
            }
            switch saved {
            case .saved(let entry): try store.wasSaved(content, turn, as: entry, of: person)
            // It goes again, made from what is there now.
            case .elsewhere(let entry):
                try store.meet(entry, of: person)
                return .isNews
            case .deleted:
                try store.takeOffNow(.entry, id, at: now(), of: person)
                return .isNews
            }
        case .add(let photo, let turn):
            // Read before anything is asked, so that nobody waits for one that cannot come.
            let small = try small(of: photo.id, store)
            guard try store.trying(work, of: person) else { return .done }
            var placed = try await server.add(photo, smallBytes: small.count, who)
            if case .waits(let place) = placed {
                // They may have said "stop" meanwhile, or taken it off. Nothing goes after that.
                guard try store.trying(work, of: person) else { return .done }
                try await server.upload(small, to: place)
                guard try store.trying(work, of: person) else { return .done }
                placed = try await server.add(photo, smallBytes: small.count, who)
            }
            switch placed {
            case .kept(let theirs): try store.hasArrived(theirs, turn, of: person)
            case .waits: return .later
            case .awaitsWhole:
                try store.isAnothers(photo.id)
                return .later
            case .deleted(let id):
                try store.takeOffNow(id == photo.entry ? .entry : .photo, id, at: now(), of: person)
                return .isNews
            }
        case .name(let id, let libraryId, let version, let turn):
            guard try store.trying(work, of: person) else { return .done }
            switch try await server.name(photo: id, libraryId: libraryId, version: version, who) {
            case .saved(let photo), .elsewhere(let photo): try store.hasArrived(photo, turn, of: person)
            case .gone: try store.leave(turn)
            }
        case .deletePhoto(let id, let turn):
            guard try store.trying(work, of: person) else { return .done }
            try await server.delete(photo: id, who)
            try store.wasTold(.photo, id, turn, of: person)
        case .deleteEntry(let id, let ifEmpty, let version, let turn):
            guard try store.trying(work, of: person) else { return .done }
            if !ifEmpty {
                switch try await server.delete(entry: id, version: version, who) {
                case .deleted: break
                // Changed there since it was read. It comes back, or it is asked again.
                case .elsewhere(let now): return try store.metGone(now, turn, of: person) ? .isBack : .done
                case .awaitsPhoto: return .later
                }
            } else if try await server.deleteIfEmpty(entry: id, who) != nil {
                // It got something meanwhile.
                try store.comesBack(id, of: person)
                return .isBack
            }
            try store.wasTold(.entry, id, turn, of: person)
        }
        return .done
    }
}
