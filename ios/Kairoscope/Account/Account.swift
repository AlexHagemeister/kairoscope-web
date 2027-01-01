import Foundation

/// Who is signed in on this phone, and what of theirs comes from the server. What is here already is shown at once and without it,
/// and catching a moment never waits for any of this.
@MainActor
final class Account {
    /// What there is to say, as on the web (account.tsx, person.ts).
    enum Says: String {
        case notInvited = "Kairoscope is not open to this account yet."
        case notFinished = "Signing in did not finish. You can try again."
        case notWorking = "Signing in is not working right now."
        case signingOut = "Signing out."
        case signedOut = "Signed out."
        /// It is on the line still, unless someone else signs in.
        case signedOutEarly = "Signed out. Some of what you caught has not gone to your account yet. It waits here until you sign in again."
        case stillSignedIn = "Signing out did not work. You can try again."
        case notReached = "Could not reach Kairoscope. You can try again."
        case wereSignedOut = "You were signed out."
        case finding = "Finding your entries."
        case entriesNotReached = "Could not reach your entries. Trying again."
        /// Of someone who was signed in here before.
        case waits = "What the other account caught on this phone waits here, unseen, until it signs in again."
        /// What is still true stays. What happened, and is over, leaves by itself.
        var stays: Bool { [.finding, .entriesNotReached, .signingOut].contains(self) }
    }

    private(set) var member: Member?
    private(set) var isBusy = false { didSet { if isBusy != oldValue { onChange() } } }
    private(set) var says: Says? { didSet { if says != oldValue { onChange() } } }
    /// Something else is to be said, or someone else is here.
    var onChange: () -> Void = {}
    /// Something on the line is different.
    var onLine: () -> Void = {}
    /// Someone else is about to be here, or nobody. What is open is put away and written down while it is still theirs.
    var onLeaving: () -> Void = {}
    /// And now they are. Nothing of the one before may be seen after this.
    var onPerson: () -> Void = {}
    /// They are about to sign out. What waits to be sent can go first.
    var onBeforeOut: () async -> Void = {}
    /// All there is was read.
    var onRead: () -> Void = {}

    let store: Store
    let server: Server
    private let keys: Keys
    /// Goes up with everyone who comes or goes. What was asked before that counts for nothing any more.
    private(set) var turn = 0
    /// In seconds, after a failure. The last one repeats.
    private let waits: [Double]
    private static let day = 86_400.0
    /// A wait longer than this is explained, in seconds.
    private static let slow = 1.5

    init(store: Store, server: Server, keys: Keys, waits: [Double] = [2, 5, 15, 60]) {
        (self.store, self.server, self.keys, self.waits) = (store, server, keys, waits)
        // Where it cannot be told, nobody is, and nothing is dropped for it.
        do {
            member = try store.member()
            keys.drop(but: member?.id)
        } catch { NSLog("Who is signed in could not be read: \(type(of: error))") }
    }

    /// It was said long enough.
    func saidEnough() { if says?.stays == false { says = nil } }

    // MARK: in and out

    /// The sheet closed with this.
    func signIn(_ back: SigningIn.Back, of trying: SigningIn) async {
        guard member == nil, !isBusy else { return }
        switch back {
        // Not an answer to what was asked, or they pressed Cancel. They know.
        case .notOurs, .error("cancelled"): says = nil
        case .error(let code): says = Account.says(of: code)
        case .code(let code):
            (isBusy, says) = (true, nil)
            defer { isBusy = false }
            do {
                let (token, new) = try await server.trade(code: code, verifier: trying.verifier)
                // First what they sign in with, and then that they are: without it nobody could tell them apart from someone signed out.
                try keys.keep(token, of: new.id)
                onLeaving()
                let waiting = try store.signedIn(new)
                keys.drop(but: new.id)
                (member, turn, failures, readAt) = (new, turn + 1, 0, nil)
                if waiting > 0 { says = .waits }
                onPerson()
                onChange()
                refresh()
            } catch let problem as ServerProblem {
                says = switch problem {
                case .refused(let code): Account.says(of: code)
                case .unreached: .notReached
                default: .notWorking
                }
            } catch {
                NSLog("Signing in could not be written down: \(error)")
                says = .notFinished
            }
        }
    }
    /// The sheet did not open, or the phone could not make a secret.
    func couldNotBegin() { says = .notWorking }
    private static func says(of code: String) -> Says {
        switch code {
        case "not_invited", "different_google_account": .notInvited
        case "unavailable": .notWorking
        default: .notFinished
        }
    }

    func signOut() async {
        guard let member, !isBusy else { return }
        isBusy = true
        defer { isBusy = false }
        says = nil
        let slow = Task {
            try await Task.sleep(for: .seconds(1))
            if isBusy { says = .signingOut }
        }
        defer { slow.cancel() }
        await onBeforeOut()
        do {
            // Without one there is nothing to end.
            if let token = try keys.token(of: member.id) { try await server.signOut(token) }
            try goOut(store.isWaiting(member.id) ? .signedOutEarly : .signedOut)
        } catch { says = (error as? ServerProblem) == .unreached ? .notReached : .stillSignedIn }
    }
    private func goOut(_ why: Says) throws {
        onLeaving()
        try store.signedOut()
        keys.drop(but: nil)
        (member, turn) = (nil, turn + 1)
        again?.cancel()
        says = why
        onPerson()
        onChange()
    }

    // MARK: reading

    private var isReading = false
    /// When all that was new was last read, in this run of the app.
    private var readAt: ContinuousClock.Instant?
    /// Reads what is new, unless that was done just now. False when it could not be. What is taken off is told only after that, since
    /// something may have been added to it.
    func catchUp(within seconds: Double = 60) async -> Bool {
        // Not by the phone's own time, which can be set back, and then nothing would be read for as long.
        let began = ContinuousClock.now
        func isFresh() -> Bool { readAt.map { $0 + .seconds(seconds) >= began } ?? false }
        if isReading || !isFresh() {
            if !isReading { refresh() }
            while isReading { try? await Task.sleep(for: .seconds(0.02)) }
        }
        return member != nil && isFresh()
    }
    /// When it was last asked for, however that went.
    private var beganAt: ContinuousClock.Instant?
    /// They opened a moment, and it may say more elsewhere by now. Not when that was asked just now, as by going from one to the next.
    func lookAgain(after seconds: Double = 5) {
        guard !isReading, beganAt.map({ $0 + .seconds(seconds) <= .now }) ?? true else { return }
        refresh()
    }
    private var isWanted = false
    private var failures = 0
    private var again: Task<Void, Never>?

    /// Reads what is new. Call it when the app opens or comes back, and when there is a connection again.
    func refresh() {
        guard member != nil else { return }
        again?.cancel()
        isWanted = true
        guard !isReading else { return }
        isReading = true
        Task {
            while isWanted {
                isWanted = false
                await readOnce()
            }
            isReading = false
        }
    }
    /// For the checks.
    var isQuiet: Bool { !isReading }

    private func readOnce() async {
        guard let member else { return }
        beganAt = .now
        let mine = turn
        let slow = Task {
            try await Task.sleep(for: .seconds(Account.slow))
            if mine == turn, says == nil, !hasRead { says = .finding }
        }
        defer { slow.cancel() }
        do {
            guard let token = try keys.token(of: member.id) else { return try goOut(.wereSignedOut) }
            if try abs(Date().timeIntervalSince(store.askedAt())) >= Account.day {
                // Where it does not answer, nothing is known, and what is new may come all the same.
                do { try await ask(token, mine) } catch is ServerProblem {}
            }
            do { try await read(token, mine) } catch ServerProblem.signedOut {
                // Only get-session knows that. When it says that they are signed in, it is tried again later.
                try await ask(token, mine)
                if mine == turn { throw ServerProblem.unavailable }
            }
            guard mine == turn else { return }
            (failures, readAt) = (0, .now)
            if says == .finding || says == .entriesNotReached { says = nil }
            onRead()
        } catch {
            guard mine == turn else { return }
            if !(error is ServerProblem) { NSLog("What is new could not be written down: \(error)") }
            // Later on that is not worth a word: what was read is on the line.
            if !hasRead, says != .waits { says = .entriesNotReached }
            let wait = waits[min(failures, waits.count - 1)]
            failures += 1
            again?.cancel()
            again = Task {
                try? await Task.sleep(for: .seconds(wait))
                if !Task.isCancelled { refresh() }
            }
        }
    }
    private var hasRead: Bool { (try? store.hasRead()) ?? true }
    private func ask(_ token: String, _ mine: Int) async throws {
        let who = try await server.who(token)
        guard mine == turn, let member else { return }
        guard who != nil else { return try goOut(.wereSignedOut) }
        try store.asked(member.id)
    }

    /// Entries, and then photos, page after page. Each is written down before the next is asked for.
    private func read(_ token: String, _ mine: Int) async throws {
        while true {
            do { return try await readThrough(token, mine) } catch Store.AccountProblem.hasMore(let entry) {
                // Each time one that was taken off here is not any more, so this comes to an end.
                guard mine == turn, let person = member?.id else { return }
                try store.comesBack(entry, of: person)
            }
        }
    }
    private func readThrough(_ token: String, _ mine: Int) async throws {
        guard mine == turn, let person = member?.id else { return }
        let entries = { [server, store] in try await self.pages(.entry, of: person, mine) { try await server.entries(since: $0, token) } take: { try store.takeIn($0, of: person) } }
        let photos = { [server, store] in try await self.pages(.photo, of: person, mine) { try await server.photos(since: $0, token) } take: { try store.takeIn($0, of: person) } }
        try await entries()
        do { try await photos() } catch Store.AccountProblem.entryMissing {
            // It was put up since the entries were read.
            try await entries()
            try await photos()
        }
    }
    private func pages<Item>(_ kind: Store.Kind, of person: String, _ mine: Int, fetch: (String?) async throws -> News<Item>, take: @escaping @Sendable (News<Item>) throws -> Bool) async throws {
        var hasMore = true
        while hasMore, mine == turn {
            let since = try store.next(kind)
            do {
                let news = try await fetch(since)
                guard mine == turn else { return }
                // The line goes on meanwhile.
                let isNew = try await Task.detached(priority: .userInitiated) { try take(news) }.value
                if isNew, mine == turn { onLine() }
                hasMore = news.hasMore && news.next != since
            } catch ServerProblem.badSince where since != nil { try store.readAgain(kind, of: person) }
        }
    }
}
