import Foundation

// What comes from a person's account: page by page, killed in between, of two people, deleted, and here already. The server is made up,
// and keeps to what API.md says of it.

struct Life {
    var entries: [String: TheirEntry] = [:]
    var photos: [String: TheirPhoto] = [:]
    var gone: [(kind: Store.Kind, id: String, version: Int)] = []
}
final class FakeServer: Server, @unchecked Sendable {
    var lives: [String: Life] = [:]
    /// By token.
    var sessions: [String: Member] = [:]
    var page = 3
    var version = 0
    var problem: ServerProblem?
    /// Only of reading.
    var readProblem: ServerProblem?
    var whoProblem: ServerProblem?
    var hasLostPlace = false
    private(set) var asked: [String] = []
    /// Files come several at once.
    private let lock = NSLock()
    /// Something happens just before the photos are read.
    var beforePhotos: () -> Void = {}
    var small = jpeg(480, 640)
    /// Photos whose small copy is no picture.
    var damaged: Set<String> = []
    /// Photos whose file does not come.
    var broken: [String: ServerProblem] = [:]

    private func answer(_ what: String) throws {
        lock.withLock { asked.append(what) }
        if let problem { throw problem }
    }
    func count(_ what: String) -> Int { lock.withLock { asked }.filter { $0 == what }.count }
    func trade(code: String, verifier: String) async throws -> (token: String, member: Member) {
        try answer("trade")
        guard let member = sessions[code] else { throw ServerProblem.refused("invalid_code") }
        return (code, member)
    }
    func who(_ token: String) async throws -> Member? { try answer("who"); if let whoProblem { throw whoProblem }; return sessions[token] }
    func signOut(_ token: String) async throws { try answer("sign out"); sessions[token] = nil }

    private func news<Item>(_ since: String?, _ token: String, _ kind: Store.Kind, _ items: (Life) -> [Item], _ version: (Item) -> Int) throws -> News<Item> {
        try answer(kind.rawValue)
        if let readProblem { throw readProblem }
        guard let member = sessions[token] else { throw ServerProblem.signedOut }
        if hasLostPlace, since != nil { throw ServerProblem.badSince }
        let life = lives[member.id] ?? Life()
        let from = Int(since ?? "0")!
        let all = (items(life).map { (version($0), $0 as Item?, "") } + life.gone.filter { $0.kind == kind }.map { ($0.version, nil, $0.id) }).filter { $0.0 > from }.sorted { $0.0 < $1.0 }
        let some = all.prefix(page)
        return News(items: some.compactMap(\.1), gone: some.filter { $0.1 == nil }.map { ($0.2, "2027-01-01T00:00:00.000Z") }, next: String(some.last?.0 ?? from), hasMore: all.count > page)
    }
    func entries(since: String?, _ token: String) async throws -> News<TheirEntry> { try news(since, token, .entry, { Array($0.entries.values) }, \.version) }
    func photos(since: String?, _ token: String) async throws -> News<TheirPhoto> {
        beforePhotos()
        return try news(since, token, .photo, { Array($0.photos.values) }, \.version)
    }
    func links(_ ids: [String], full: Bool, _ token: String) async throws -> [String: URL] {
        try answer(full ? "full links" : "links")
        guard let member = sessions[token] else { throw ServerProblem.signedOut }
        return Dictionary(uniqueKeysWithValues: ids.filter { lives[member.id]?.photos[$0].map { !full || $0.fullKept } == true }.map { ($0, URL(string: "https://files.test/\($0)")!) })
    }
    func file(_ link: URL) async throws -> Data { try answer("file \(link.lastPathComponent)"); if let problem = broken[link.lastPathComponent] { throw problem }; return damaged.contains(link.lastPathComponent) ? Data("no picture".utf8) : small }
    func largeFile(_ link: URL) async throws -> URL {
        try answer("large file")
        let file = files.temporaryDirectory.appending(path: UUID().uuidString)
        try small.write(to: file)
        return file
    }

    // What comes from the phone, held to API.md as the real one is (src/server).

    /// Uploads that are not finished: the photo, and whether it is to be whole.
    var uploading: [String: (photo: TheirPhoto, isWhole: Bool, hasSmall: Bool)] = [:]
    /// In seconds. As long after it was last asked for, a photo is not expected any more, and its entry may go (an hour there: expectsPhoto).
    var expects = 3600.0
    private var askedFor: [String: ContinuousClock.Instant] = [:]
    private func isExpected(_ photo: String) -> Bool { askedFor[photo].map { $0 + .seconds(expects) > .now } ?? true }
    /// Every change that was asked for, and by whom, and what was uploaded.
    private(set) var changes: [String] = []
    private(set) var uploads: [String: Data] = [:]
    /// What goes wrong with the next ones, by what is asked: before the server did it, or only the answer is lost.
    var fails: [(what: String, isDone: Bool, problem: ServerProblem)] = []
    /// Called just before a change is done, such as for what someone else does at that moment.
    var beforeChange: (_ what: String) -> Void = { _ in }
    private func change<T>(_ what: String, _ who: Sender?, _ does: () throws -> T) throws -> T {
        beforeChange(what)
        lock.withLock { changes.append(what) }
        try answer("change")
        if let who {
            guard let member = sessions[who.token] else { throw ServerProblem.signedOut }
            guard member.id == who.person else { throw ServerProblem.refused("another_person") }
        }
        let i = fails.firstIndex { what.hasPrefix($0.what) }, fail = i.map { fails.remove(at: $0) }
        if let fail, !fail.isDone { throw fail.problem }
        let result = try does()
        if let fail { throw fail.problem }
        return result
    }
    private func isGone(_ person: String, _ kind: Store.Kind, _ id: String) -> Bool { lives[person]?.gone.contains { $0.kind == kind && $0.id == id } == true }
    private func hasPhotos(_ person: String, _ entry: String) -> Bool { lives[person]?.photos.values.contains { $0.entry == entry } == true || uploading.values.contains { $0.photo.entry == entry } }
    /// A date comes back with its parts in another order.
    private func turned(_ text: String) -> String {
        let all = try! JSONSerialization.jsonObject(with: Data(text.utf8)) as! [String: Any]
        return "{" + all.keys.sorted(by: >).map { key in "\"\(key)\": " + String(data: try! JSONSerialization.data(withJSONObject: all[key]!, options: [.fragmentsAllowed, .sortedKeys]), encoding: .utf8)! }.joined(separator: ", ") + "}"
    }
    func save(_ id: String, _ content: Content, version: Int?, _ who: Sender) async throws -> Saved {
        try change("save \(id)", who) {
            if isGone(who.person, .entry, id) { return .deleted }
            if content.name.contains("refuse") { throw ServerProblem.refused("date_in_future") }
            if let old = lives[who.person]?.entries[id] {
                if old.version != version { return Content(old) == content ? .saved(old) : .elsewhere(old) }
                if content.isBare, !Content(old).isBare, !hasPhotos(who.person, id) { throw ServerProblem.refused("name_missing") }
            }
            _ = put(who.person, id, name: content.name, words: content.words, timing: turned(content.timing))
            return .saved(lives[who.person]!.entries[id]!)
        }
    }
    func delete(entry: String, version: Int, _ who: Sender) async throws -> Ended {
        try change("delete entry \(entry)", who) {
            if isGone(who.person, .entry, entry) { return .deleted }
            if let one = lives[who.person]?.entries[entry], one.version != version { return .elsewhere(one) }
            if uploading.contains(where: { $0.value.photo.entry == entry && isExpected($0.key) }) { return .awaitsPhoto }
            delete(who.person, .entry, entry)
            return .deleted
        }
    }
    func delete(photo: String, _ who: Sender) async throws { try change("delete photo \(photo)", who) { if !isGone(who.person, .photo, photo) { delete(who.person, .photo, photo) } } }
    func deleteIfEmpty(entry: String, _ who: Sender) async throws -> TheirEntry? {
        try change("if-empty \(entry)", who) {
            if let one = lives[who.person]?.entries[entry], !Content(one).isBare || hasPhotos(who.person, entry) { return one }
            if !isGone(who.person, .entry, entry) { delete(who.person, .entry, entry) }
            return nil
        }
    }
    func add(_ photo: PhotoToSend, smallBytes: Int, _ who: Sender) async throws -> Placed {
        try change("add \(photo.id)", who) {
            if let one = lives[who.person]?.photos[photo.id] { return .kept(one) }
            if isGone(who.person, .photo, photo.id) { return .deleted(photo.id) }
            if isGone(who.person, .entry, photo.entry) { return .deleted(photo.entry) }
            guard lives[who.person]?.entries[photo.entry] != nil else { throw ServerProblem.refused("no_entry") }
            if uploading[photo.id]?.isWhole == true { return .awaitsWhole }
            let new = TheirPhoto(id: photo.id, entry: photo.entry, place: photo.place, taken: photo.taken, type: photo.type, bytes: photo.bytes, width: photo.width, height: photo.height, fullKept: false, libraryId: photo.libraryId, version: 0)
            askedFor[photo.id] = .now
            guard uploading[photo.id]?.hasSmall == true else {
                uploading[photo.id] = (new, false, false)
                return .waits(Upload(url: URL(string: "https://files.test/\(photo.id)")!))
            }
            uploading[photo.id] = nil
            _ = self.photo(who.person, photo.id, on: photo.entry) { let version = $0.version; $0 = new; $0.version = version }
            return .kept(lives[who.person]!.photos[photo.id]!)
        }
    }
    func upload(_ small: Data, to place: Upload) async throws {
        let id = place.url.lastPathComponent
        try change("upload \(id)", nil) { uploads[id] = small; uploading[id]?.hasSmall = true }
    }
    func name(photo: String, libraryId: String, version: Int, _ who: Sender) async throws -> Named {
        try change("name \(photo)", who) {
            guard let one = lives[who.person]?.photos[photo] else { return .gone }
            guard one.version == version else { return .elsewhere(one) }
            self.version += 1
            lives[who.person]!.photos[photo]!.libraryId = libraryId
            lives[who.person]!.photos[photo]!.version = self.version
            return .saved(lives[who.person]!.photos[photo]!)
        }
    }

    // What someone does on the web.
    func put(_ person: String, _ id: String = newID(), name: String = "", words: String? = nil, timing given: String = timing) -> String {
        version += 1
        lives[person, default: Life()].entries[id] = TheirEntry(id: id, name: name, words: words, timing: given, version: version)
        return id
    }
    func photo(_ person: String, _ id: String = newID(), on entry: String, _ change: (inout TheirPhoto) -> Void = { _ in }) -> String {
        version += 1
        var photo = TheirPhoto(id: id, entry: entry, version: version)
        change(&photo)
        lives[person, default: Life()].photos[id] = photo
        return id
    }
    func delete(_ person: String, _ kind: Store.Kind, _ id: String) {
        version += 1
        lives[person, default: Life()].entries[""] = nil
        if kind == .entry {
            lives[person]!.entries[id] = nil
            uploading = uploading.filter { $0.value.photo.entry != id }
            for photo in lives[person]!.photos.values where photo.entry == id { delete(person, .photo, photo.id) }
            version += 1
        } else { (lives[person]!.photos[id], uploading[id]) = (nil, nil) }
        lives[person]!.gone.append((kind, id, version))
    }
}
final class FakeKeys: Keys, @unchecked Sendable {
    var all: [String: String] = [:]
    var isLocked = false
    func token(of person: String) throws -> String? { if isLocked { throw Killed() }; return all[person] }
    func keep(_ token: String, of person: String) throws { all[person] = token }
    func drop(but person: String?) { all = all.filter { $0.key == person } }
}

let ada = Member(id: "ada", email: "ada@example.com"), ben = Member(id: "ben", email: "ben@example.com")

@MainActor func settle(_ account: Account) async throws {
    for _ in 0..<400 where !account.isQuiet { try await Task.sleep(for: .milliseconds(5)) }
    if !account.isQuiet { expect(false, "reading comes to an end") }
}
@MainActor func wait(_ until: () throws -> Bool) async throws { for _ in 0..<400 where try !until() { try await Task.sleep(for: .milliseconds(5)) } }
@MainActor func signIn(_ account: Account, _ token: String) async throws {
    let trying = SigningIn()!
    await account.signIn(.code(token), of: trying)
    try await settle(account)
}

@MainActor
func accountChecks() async throws {
    theWayIn()
    try await reading()
    try await killed()
    try await twoPeople()
    try await twins()
    try await whenItFails()
    try await fetching()
    try await fetchingInTrouble()
    try quick()
}

/// How long a whole life takes to write down and to read.
private func quick() throws {
    let place = Place()
    defer { withExtendedLifetime(place) {} }
    let store = try place.open()
    try store.signedIn(ada)
    let long = String(repeating: "The light stayed long, and nobody wanted to go in. ", count: 900)
    let entries = (0..<1000).map { TheirEntry(id: newID(), name: "Entry \($0)", words: $0 % 10 == 0 ? long : nil, timing: timing, version: $0 + 1) }
    let photos = entries.enumerated().map { TheirPhoto(id: newID(), entry: $1.id, version: $0 + 1) }
    let began = Date()
    _ = try store.takeIn(News(items: entries, next: "1000"), of: "ada")
    _ = try store.takeIn(News(items: photos, next: "1000"), of: "ada")
    let written = Date()
    let all = try (store.entries().count, store.photos().count)
    let read = Date()
    _ = try store.joinTwins()
    print(String(format: "       1,000 moments and photos: written in %.0f ms, read in %.0f ms, looked through for what is there twice in %.0f ms",
                 written.timeIntervalSince(began) * 1000, read.timeIntervalSince(written) * 1000, Date().timeIntervalSince(read) * 1000))
    expect(all == (1000, 1000) && read.timeIntervalSince(began) < 3, "that is quick enough")
}

private func theWayIn() {
    // The pair in API.md.
    let trying = SigningIn(verifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk", state: "s")
    expect(trying.challenge == "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM", "the challenge is the one that the server expects")
    let new = SigningIn()!, other = SigningIn()!
    expect(new.verifier.count == 43 && new.state.count == 43 && new.verifier != new.state && new.verifier != other.verifier, "each try has secrets of its own")
    let base = URL(string: "https://kairoscope.test")!
    expect(trying.address(at: base).absoluteString == "https://kairoscope.test/api/auth/native/start?challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&state=s", "the sheet opens the right address, without the verifier")
    let back = { (text: String) in trying.read(URL(string: text)!) }
    expect(back("dev.alexhagemeister.kairoscope:/signed-in?code=abc&state=s") == .code("abc"), "the code is read")
    expect(back("dev.alexhagemeister.kairoscope:/signed-in?error=not_invited&state=s") == .error("not_invited"), "and an error")
    expect(back("dev.alexhagemeister.kairoscope:/signed-in?code=abc&state=t") == .notOurs && back("dev.alexhagemeister.kairoscope:/signed-in?code=abc") == .notOurs
           && back("dev.alexhagemeister.kairoscope:/other?code=abc&state=s") == .notOurs, "an answer to something else is dropped")
}

@MainActor
private func reading() async throws {
    let (place, server, keys) = (Place(), FakeServer(), FakeKeys())
    server.sessions["token"] = ada
    let entries = (0..<8).map { server.put("ada", name: "Entry \($0)") }
    let span = server.put("ada", name: "School", timing: #"{"end":"ongoing","start":{"about":true,"from":{"year":2009},"v":1}}"#)
    let photos = entries.prefix(5).map { entry in server.photo("ada", on: entry) { $0.libraryId = "cloud \(entry)"; $0.fullKept = false } }
    let store = try place.open()
    let mine = newID()
    try store.put(Entry(id: mine, words: "Before I signed in.", timing: timing))
    var account = Account(store: store, server: server, keys: keys)
    account.refresh()
    expect(account.member == nil && account.isQuiet && server.asked.isEmpty, "with nobody signed in nothing is asked")
    try await signIn(account, "token")
    expect(account.member == ada && account.says == nil && keys.all == ["ada": "token"], "they are signed in")
    expect(try store.entries().count == 10 && store.photos().count == 5 && server.count("entry") == 3 && server.count("photo") == 2, "all there is comes, page after page")
    expect(store.entry(span)?.timing == #"{"end":"ongoing","start":{"about":true,"from":{"year":2009},"v":1}}"#, "a loose date stays as it was given")
    expect(store.entry(entries[0])?.isFromAccount == true && store.entry(mine)?.isFromAccount == false && store.photo(photos[0])?.libraryId == "cloud \(entries[0])", "and it is known what is the account's")
    expect(store.unsent().map(\.id) == [mine], "only what was caught here waits to be sent")
    for change in [{ try store.put(Entry(id: span, name: "Other", timing: timing)) }, { try store.remove(entry: span) }, { try store.remove(photo: photos[0]) },
                   { try store.put(Photo(id: newID(), entry: span, ratio: 1)) }] as [() throws -> Void] { do { try change(); expect(false, "what the account has is not changed here") } catch {} }
    expect(store.entry(span)?.name == "School" && store.photo(photos[0]) != nil && store.unsent().count == 1, "what the account has is not changed here")

    // What is there at once the next time, also without a connection.
    server.problem = .unreached
    account = Account(store: try place.open(), server: server, keys: keys, waits: [60])
    expect(try account.member == ada && account.store.entries().count == 10, "all of it is there without a connection")
    account.refresh()
    try await settle(account)
    expect(account.says == nil && account.member == ada, "and then nothing is said")
    server.problem = nil

    // Changed, deleted, and nothing new.
    let who = server.count("who")
    _ = server.put("ada", entries[1], name: "Changed")
    server.delete("ada", .entry, entries[0])
    server.delete("ada", .photo, photos[1])
    account.refresh()
    try await settle(account)
    expect(account.store.entry(entries[1])?.name == "Changed" && account.store.entry(entries[0]) == nil && account.store.photo(photos[0]) == nil && account.store.photo(photos[1]) == nil, "changes and deletions come")
    expect(try account.store.isGone(.entry, entries[0]) && account.store.unsent().map(\.id) == [mine], "and are not told back")
    var news = 0
    account.onLine = { news += 1 }
    account.refresh()
    try await settle(account)
    expect(news == 0 && server.count("who") == who, "with nothing new the line is left alone, and who they are is asked once a day")
    try account.store.asked("ada", at: Date().addingTimeInterval(-90_000))
    account.refresh()
    try await settle(account)
    expect(server.count("who") == who + 1, "and again the next day")

    // An old answer, and one of something deleted.
    _ = try account.store.takeIn(News(items: [TheirEntry(id: entries[1], name: "Old", timing: timing, version: 1), TheirEntry(id: entries[0], timing: timing, version: 1)], next: account.store.next(.entry)!), of: "ada")
    expect(account.store.entry(entries[1])?.name == "Changed" && account.store.entry(entries[0]) == nil, "an older copy counts for nothing, and what is deleted stays so")

    // The server lost the place, and something was deleted that it does not tell of any more.
    server.lives["ada"]!.entries[entries[2]] = nil
    server.lives["ada"]!.photos = server.lives["ada"]!.photos.filter { $0.value.entry != entries[2] }
    server.hasLostPlace = true
    server.page = 1000
    account.refresh()
    try await settle(account)
    server.hasLostPlace = false
    expect(try account.store.entry(entries[2]) == nil && account.store.entries().count == 8 && account.store.entry(mine) != nil && account.store.photos().count == 2, "read from the beginning, what does not come back goes, and what is from here stays")

    // A photo of an entry that was put up since the entries were read.
    server.beforePhotos = {
        server.beforePhotos = {}
        _ = server.photo("ada", on: server.put("ada", name: "Just now"))
    }
    account.refresh()
    try await settle(account)
    expect(try account.store.entries().contains { $0.name == "Just now" } && account.store.photos().count == 3, "a photo that comes before its entry waits for it")
}

/// Killed between any two steps, and begun again: all of it is there, once.
@MainActor
private func killed() async throws {
    let steps = ["before they are signed in", "before what was another's is swept", "in the middle of a page", "before the place is written down", "after a page"]
    var all = true
    for step in steps {
        for times in 1...4 {
            let (place, server, keys) = (Place(), FakeServer(), FakeKeys())
            server.sessions["token"] = ada
            let entries = (0..<7).map { server.put("ada", name: "Entry \($0)") }
            for entry in entries { _ = server.photo("ada", on: entry) }
            let mine = newID()
            try place.open().put(Entry(id: mine, words: "Mine.", timing: timing))
            let first = Account(store: try place.open(diesAt: step, times: times), server: server, keys: keys, waits: [3600])
            try await signIn(first, "token")
            let again = Account(store: try place.open(), server: server, keys: keys)
            if again.member == nil { try await signIn(again, "token") } else {
                again.refresh()
                try await settle(again)
            }
            all = try all && again.store.entries().count == 8 && again.store.photos().count == 7 && again.store.entry(mine) != nil && again.store.unsent().map(\.id) == [mine] && again.store.hasRead()
        }
    }
    expect(all, "killed anywhere while it comes, all of it is there in the end, and once")

    all = true
    for step in ["before they are signed out", "before what was the account's is swept"] {
        let (place, server, keys) = (Place(), FakeServer(), FakeKeys())
        server.sessions["token"] = ada
        let photo = server.photo("ada", on: server.put("ada", name: "Theirs"))
        let first = Account(store: try place.open(diesAt: step), server: server, keys: keys)
        try await signIn(first, "token")
        try first.store.put(small: server.small, of: photo)
        await first.signOut()
        let again = Account(store: try place.open(), server: server, keys: keys)
        again.refresh()
        try await settle(again)
        all = try all && again.member == nil && again.store.entries().isEmpty && contents(place.folder, "Copies").isEmpty && keys.all.isEmpty
    }
    expect(all, "killed while they sign out, they are out at the next start, and nothing of the account is left")
}

@MainActor
private func twoPeople() async throws {
    let (place, server, keys) = (Place(), FakeServer(), FakeKeys())
    (server.sessions["a"], server.sessions["b"]) = (ada, ben)
    let secret = server.photo("ada", on: server.put("ada", name: "Ada's"))
    _ = server.put("ben", name: "Ben's")
    let account = Account(store: try place.open(), server: server, keys: keys)
    let store = account.store
    let caught = { (words: String) throws -> String in
        let id = newID()
        try store.put(Entry(id: id, words: words, timing: timing), Photo(id: newID(), entry: id, ratio: 1, asset: "asset \(words)"))
        return id
    }
    let names = { try Set(store.entries().map { $0.words ?? $0.name }) }
    _ = try caught("before")
    try await signIn(account, "a")
    _ = try caught("as Ada")
    try store.put(small: server.small, of: secret)
    try store.note(Store.draft, "Ada writes")
    expect(try names() == ["Ada's", "before", "as Ada"], "someone signed in sees the account and what was caught here")
    let aside = place.folder.appending(path: "unread-1")
    try FileManager.default.createDirectory(at: aside, withIntermediateDirectories: true)
    for name in ["line.sqlite", "line.sqlite-wal", "Copies"] { try FileManager.default.copyItem(at: place.folder.appending(path: name), to: aside.appending(path: name)) }
    await account.signOut()
    let old = try Database(aside.appending(path: "line.sqlite"))
    expect(try old.rows("SELECT coalesce(words, name) FROM entries") { $0.text(0)! }.sorted() == ["as Ada", "before"] && contents(aside, "Copies").isEmpty, "what was put aside loses the account's too, and nothing else")
    expect(try account.says == .signedOut && names() == ["before", "as Ada"] && store.photos().count == 2 && contents(place.folder, "Copies").isEmpty && keys.all.isEmpty && server.sessions["a"] == nil,
           "signed out, only what was caught here is left")
    let file = try String(decoding: Data(contentsOf: place.folder.appending(path: "line.sqlite")), as: UTF8.self)
    expect(!file.contains("Ada's"), "and the account's words are not in the file any more")
    try await signIn(account, "b")
    expect(try names() == ["Ben's"] && store.photos().isEmpty && account.says == .waits && store.photos(inLibrary: "asset as Ada", nil).isEmpty && store.note(Store.draft) == nil, "someone else sees nothing of theirs, and is told that it waits")
    _ = try caught("as Ben")
    await account.signOut()
    _ = try caught("as nobody")
    expect(try names() == ["as Ben", "as nobody"], "nor after they sign out")
    try store.note(Store.draft, "Ben writes")
    server.sessions["a"] = ada
    try await signIn(account, "a")
    expect(try names() == ["Ada's", "before", "as Ada"] && store.note(Store.draft) == "Ada writes", "when the first is back all of it is there again, and what was caught after the other signed out is not theirs")
    let owners = { (id: String) in try store.database.rows("SELECT owner FROM gone WHERE id = ?", .text(id)) { $0.text(0) } }
    let erased = try store.entries().first { $0.words == "as Ada" }!.id, photo = try store.photos(of: erased)[0].id
    try store.remove(entry: erased)
    expect(try owners(erased) == ["ada"] && owners(photo) == ["ada"], "what was erased has its owner too")
    await account.signOut()
    server.sessions["b"] = ben
    try await signIn(account, "b")
    expect(try names() == ["Ben's", "as Ben", "as nobody"] && store.note(Store.draft) == "Ben writes" && owners(erased) == ["ada"], "and the other has what was caught after they signed out")
    server.sessions["a"] = ada
    await account.signOut()
    try await signIn(account, "a")
    // Nothing that was on its way for one is let in for the other.
    var isRefused = false
    do { _ = try store.takeIn(News(items: [TheirEntry(id: newID(), name: "Late", timing: timing, version: 999)], next: "999"), of: "ben") } catch Store.AccountProblem.notTheirs { isRefused = true }
    expect(try isRefused && !names().contains("Late"), "an answer for someone else is dropped")
}

@MainActor
private func twins() async throws {
    let taken = #"{"about":false,"from":{"day":14,"hour":15,"minute":32,"month":6,"second":10,"year":2009},"v":1}"#
    let then = #"{"end":null,"start":{"about":false,"from":{"day":14,"hour":15,"minute":32,"month":6,"year":2009},"v":1}}"#
    let data = jpeg(900, 1200), file = PhotoFile(jpeg(900, 1200))!
    let alike = { (photo: inout TheirPhoto) in (photo.type, photo.bytes, photo.width, photo.height, photo.taken) = (file.type!, file.bytes, file.width, file.height, taken) }
    /// A photo on the phone, and the same on the web, and what there is in the end.
    func both(_ mine: (inout Entry) -> Void = { _ in }, name: String = "", isRandom: Bool = false, nth: Int = 0, hasTaken: Bool = true, diesAt: String? = nil) async throws -> (store: Store, mine: Entry, photo: String, theirs: String, theirEntry: String, place: Place) {
        let (place, server, keys) = (Place(), FakeServer(), FakeKeys())
        server.sessions["a"] = ada
        var entry = Entry(id: newID(), timing: then)
        mine(&entry)
        let photo = newID()
        var store = try place.open(diesAt: diesAt)
        try store.put(entry, Photo(id: photo, entry: entry.id, taken: hasTaken ? taken : nil, ratio: 0.75, asset: "asset", libraryId: "cloud"))
        try store.put(file, of: photo)
        try store.put(copy: PhotoFile.small(data)!, of: photo)
        let theirEntry = server.put("ada", name: name, timing: then)
        for n in 0..<nth {
            let gone = server.photo("ada", PhotoID.photo(of: "ada", on: theirEntry, hash: file.hash, nth: n), on: theirEntry, alike)
            server.delete("ada", .photo, gone)
        }
        let theirs = server.photo("ada", isRandom ? newID() : PhotoID.photo(of: "ada", on: theirEntry, hash: file.hash, nth: nth), on: theirEntry, alike)
        let account = Account(store: store, server: server, keys: keys)
        expect(try !store.joinTwins().isNew, "nothing is joined before the account was read")
        try await signIn(account, "a")
        _ = try store.joinTwins()
        if diesAt != nil { store = try place.open() }
        _ = try store.joinTwins()
        return (store, entry, photo, theirs, theirEntry, place)
    }
    for (what, one) in [("by its ID", try await both()), ("by a later ID", try await both(nth: 2)), ("with a random ID", try await both(isRandom: true)), ("named there", try await both(name: "The river"))] {
        let isOne = try one.store.entries().map(\.id) == [one.theirEntry] && one.store.photos().map(\.id) == [one.theirs]
        expect(try isOne && one.store.photo(one.theirs)?.asset == "asset" && contents(one.place.folder, "Copies") == ["\(one.theirs).jpg"] && one.store.copy(of: one.theirs) != nil,
               "a photo that is on both shows once, and opens from the library: \(what)")
    }
    for step in ["before one becomes the account's", "while one becomes the account's", "before the copy under its old name is erased"] {
        let one = try await both(diesAt: step)
        expect(try one.store.entries().count == 1 && one.store.photos().map(\.id) == [one.theirs] && contents(one.place.folder, "Copies") == ["\(one.theirs).jpg"] && one.store.copy(of: one.theirs) != nil, "also when killed \(step)")
    }
    let said = try await both { $0.words = "So cold." }
    expect(try said.store.entries().map(\.id) == [said.mine.id] && said.store.photos().map(\.id) == [said.photo] && said.store.read(entry: said.theirEntry) != nil, "with words here and none there, the one with words shows")
    let two = try await both({ $0.words = "So cold." }, name: "The river")
    expect(try Set(two.store.entries().map(\.id)) == [two.mine.id, two.theirEntry], "with other words on each, both are there")
    let moved = try await both { $0.timing = timing }
    expect(try moved.store.entries().map(\.id) == [moved.mine.id], "a date that was given here is not lost")
    let unsure = try await both(isRandom: true, hasTaken: false)
    expect(try unsure.store.entries().count == 2, "what only looks alike is not taken for the same")
    // Gone on the web, the one with words from here shows its photo still.
    let other = try await both { $0.words = "So cold." }
    try other.store.remove(entry: other.mine.id)
    expect(try other.store.entries().isEmpty && other.store.photos().isEmpty && other.store.read(entry: other.theirEntry) != nil, "taken off the line, it does not come back as the account's")
    let again = try other.place.open()
    try again.readAgain(.photo, of: "ada")
    expect(try again.entries().isEmpty, "nor after the next start")
    let back = Entry(id: newID(), timing: then), backs = newID()
    try again.put(back, Photo(id: backs, entry: back.id, taken: taken, ratio: 0.75, asset: "asset"))
    try again.put(file, of: backs)
    _ = try again.joinTwins()
    expect(try again.entries().map(\.id) == [other.theirEntry], "put on the line again, it is there")
    let part = try await both({ $0.words = "So cold." }, name: "The river")
    try part.store.remove(entry: part.mine.id)
    expect(try part.store.entries().map(\.id) == [part.theirEntry], "one with words of its own on the account stays")

    // Its name in iCloud is known here, and the account has none.
    let named = try await both()
    expect(try named.store.unsent().map(\.id) == [named.theirs] && named.store.read(photo: named.theirs)?.libraryId == "cloud", "what it is called in iCloud is to be sent")

    // Two of them, and the first cannot be written.
    let (place, server) = (Place(), FakeServer())
    server.sessions["a"] = ada
    let store = try place.open(), files = [jpeg(900, 1200), jpeg(600, 800)].map { PhotoFile($0)! }
    var pairs: [(mine: String, theirs: String)] = []
    for one in files {
        let (entry, photo) = (Entry(id: newID(), timing: then), newID())
        try store.put(entry, Photo(id: photo, entry: entry.id, taken: taken, ratio: 0.75))
        try store.put(one, of: photo)
        try store.put(copy: PhotoFile.small(data)!, of: photo)
        let on = server.put("ada", timing: then)
        let theirs = server.photo("ada", PhotoID.photo(of: "ada", on: on, hash: one.hash, nth: 0), on: on) { ($0.type, $0.bytes, $0.width, $0.height, $0.taken) = (one.type!, one.bytes, one.width, one.height, taken) }
        pairs.append((photo, theirs))
    }
    pairs.sort { $0.mine < $1.mine }
    try await signIn(Account(store: store, server: server, keys: FakeKeys()), "a")
    try FileManager.default.setAttributes([.posixPermissions: 0], ofItemAtPath: store.copy(pairs[0].mine).path)
    expect(try store.joinTwins().isNew && store.read(photo: pairs[1].mine) == nil && store.read(photo: pairs[0].mine) != nil, "one that cannot be joined does not hold up the others")
    try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: store.copy(pairs[0].mine).path)
    expect(try store.joinTwins().isNew && store.read(photo: pairs[0].mine) == nil, "and is joined the next time")

    try said.store.signedOut()
    expect(try said.store.entries().map(\.id) == [said.mine.id] && said.store.photos().count == 1, "and signing out leaves it")
}

@MainActor
private func whenItFails() async throws {
    let (place, server, keys) = (Place(), FakeServer(), FakeKeys())
    (server.sessions["a"], server.sessions["b"]) = (ada, ben)
    let id = server.put("ada", name: "Theirs")
    let account = Account(store: try place.open(), server: server, keys: keys, waits: [0.02])
    for (back, says) in [(.error("cancelled"), nil), (.notOurs, nil), (.error("not_invited"), .notInvited), (.error("different_google_account"), .notInvited), (.error("unavailable"), .notWorking),
                         (.error("new"), .notFinished), (.code("used"), .notFinished)] as [(SigningIn.Back, Account.Says?)] {
        await account.signIn(back, of: SigningIn()!)
        expect(account.says == says && account.member == nil && keys.all.isEmpty, "\(back) says \(says?.rawValue ?? "nothing")")
    }
    server.problem = .unreached
    await account.signIn(.code("a"), of: SigningIn()!)
    expect(account.says == .notReached, "and with no connection, that")
    server.problem = nil
    server.readProblem = .unavailable
    await account.signIn(.code("a"), of: SigningIn()!)
    try await wait { account.says == .entriesNotReached }
    expect(account.says == .entriesNotReached && account.member == ada, "while nothing has come it says so")
    server.readProblem = nil
    try await wait { account.says == nil && account.store.entry(id) != nil }
    expect(account.store.entry(id) != nil && account.says == nil, "and tries again by itself")

    // Busy, broken, and a 401 that get-session does not bear out.
    for problem in [ServerProblem.unavailable, .unreached] {
        server.problem = problem
        account.refresh()
        try await Task.sleep(for: .milliseconds(60))
        expect(account.member == ada && account.says == nil && account.store.entry(id) != nil && !keys.all.isEmpty, "\(problem) signs nobody out, and is not worth a word")
    }
    server.problem = nil
    try account.store.asked("ada", at: .distantPast)
    let new = server.put("ada", name: "New")
    server.whoProblem = .unavailable
    account.refresh()
    try await wait { account.store.entry(new) != nil }
    expect(account.store.entry(new) != nil && account.member == ada, "asking once a day who it is may fail, and what is new comes all the same")
    server.whoProblem = nil
    server.readProblem = .signedOut
    account.refresh()
    try await Task.sleep(for: .milliseconds(60))
    expect(account.member == ada && account.store.entry(id) != nil, "nor does a 401 that is not so")
    server.readProblem = nil
    keys.isLocked = true
    account.refresh()
    try await Task.sleep(for: .milliseconds(60))
    expect(account.member == ada && account.store.entry(id) != nil, "nor does a Keychain that cannot be read")
    keys.isLocked = false
    server.problem = .unavailable
    await account.signOut()
    expect(account.says == .stillSignedIn && account.member == ada && !keys.all.isEmpty, "signing out that did not work says so")
    server.problem = .unreached
    await account.signOut()
    expect(account.says == .notReached && account.member == ada, "also with no connection")
    server.problem = nil
    server.sessions["a"] = nil
    account.refresh()
    try await wait { account.member == nil }
    expect(try account.says == .wereSignedOut && account.store.entries().isEmpty && keys.all.isEmpty, "ended elsewhere, they are signed out, and told")
    account.saidEnough()
    expect(account.says == nil, "which leaves by itself")
    keys.all = ["someone": "left from an app that was erased"]
    _ = Account(store: account.store, server: server, keys: keys)
    expect(keys.all.isEmpty, "what an app that was erased left in the Keychain is dropped")
}

@MainActor
private func fetching() async throws {
    let (place, server, keys) = (Place(), FakeServer(), FakeKeys())
    server.sessions["a"] = ada
    let photos = (0..<30).map { _ in server.photo("ada", on: server.put("ada", name: "One")) }
    server.page = 1000
    let account = Account(store: try place.open(), server: server, keys: keys)
    try await signIn(account, "a")
    let store = account.store
    let mine = newID()
    try store.put(Entry(id: newID(), timing: timing), nil)
    let entry = try store.entries().first { !$0.isFromAccount }!.id
    try store.put(Photo(id: mine, entry: entry, ratio: 1))
    let fetching = Fetching(account: account, keys: keys, waits: [0.05])
    var wanted = photos + [mine], gaveUp: [String] = []
    fetching.wanted = { wanted }
    fetching.onCopy = { id, _ in wanted.removeAll { $0 == id } }
    fetching.onGiveUp = { ids in
        gaveUp += ids
        wanted.removeAll { ids.contains($0) }
    }
    server.problem = .unavailable
    fetching.wake()
    try await Task.sleep(for: .milliseconds(500))
    server.problem = nil
    try await wait { wanted.isEmpty }
    expect(wanted.isEmpty && gaveUp == [mine] && photos.allSatisfy { server.count("file \($0)") == 1 } && contents(place.folder, "Copies").count == 30, "each small copy is fetched once, also after a failure, and none for a photo from here")
    expect(server.count("full links") == 0, "and no full photo by itself")
    fetching.isFree = true
    fetching.all = { photos }
    fetching.fetchAhead()
    try await Task.sleep(for: .milliseconds(400))
    expect(photos.allSatisfy { server.count("file \($0)") == 1 }, "nor one again ahead of time")
    let full = try await fetching.full(photos[0], longest: 300)
    expect(full?.height == 300 && server.count("large file") == 1, "a full one comes when it is opened")
    try store.put(copy: PhotoFile.small(jpeg())!, of: mine)
    store.touch(copyOf: photos[3])
    try store.thinCopies(to: server.small.count * 3 / 2)
    expect(contents(place.folder, "Copies") == ["\(photos[3]).jpg", "\(mine).jpg"].sorted(), "what was not looked at for longest makes room, and never what is only here")
    fetching.fetchAhead()
    try await Task.sleep(for: .milliseconds(400))
    expect(photos.allSatisfy { server.count("file \($0)") == 1 }, "and is not fetched again before it is looked at")
}

/// Small copies that do not come, or cannot be kept, and those that nobody looks at yet.
@MainActor
private func fetchingInTrouble() async throws {
    @MainActor final class Try {
        let (place, server, keys) = (Place(), FakeServer(), FakeKeys())
        var photos: [String] = [], wanted: [String] = [], got: [String] = []
        let account: Account, fetching: Fetching
        init(_ count: Int, waits: [Double], most: Int = Fetching.most) throws {
            server.sessions["a"] = ada
            server.page = 1000
            account = Account(store: try place.open(), server: server, keys: keys)
            fetching = Fetching(account: account, keys: keys, waits: waits, most: most)
            photos = (0..<count).map { _ in server.photo("ada", on: server.put("ada", name: "One")) }.sorted()
            fetching.wanted = { [unowned self] in wanted }
            fetching.all = { [unowned self] in photos }
            fetching.onCopy = { [unowned self] id, _ in got.append(id); wanted.removeAll { $0 == id } }
            fetching.onGiveUp = { [unowned self] ids in wanted.removeAll { ids.contains($0) } }
        }
        func count(_ i: Int) -> Int { server.count("file \(photos[i])") }
    }
    let one = try Try(20, waits: [0.3, 60])
    try await signIn(one.account, "a")
    one.server.broken[one.photos[0]] = .unavailable
    one.wanted = one.photos
    one.fetching.wake()
    try await wait { one.got.count == 19 }
    expect(one.got.count == 19 && one.count(0) == 1, "one that does not come does not hold up the others")
    try await wait { one.count(0) == 2 }
    try await Task.sleep(for: .milliseconds(400))
    expect(one.count(0) == 2 && (1..<20).allSatisfy { one.count($0) == 1 }, "it is tried again by itself, and waits longer each time")
    one.server.broken = [:]
    one.fetching.wakeAnew()
    try await wait { one.wanted.isEmpty }
    expect(one.wanted.isEmpty && one.count(0) == 3, "and at once when the app or the connection is back")

    let out = try Try(20, waits: [60])
    try await signIn(out.account, "a")
    out.server.broken = Dictionary(uniqueKeysWithValues: out.photos.map { ($0, .unreached) })
    out.wanted = out.photos
    out.fetching.wake()
    try await Task.sleep(for: .milliseconds(600))
    out.fetching.wake()
    try await Task.sleep(for: .milliseconds(400))
    expect(out.server.asked.filter { $0.hasPrefix("file") }.count == 6, "without a connection it stops after the first few")
    out.server.broken = [:]
    out.fetching.wakeAnew()
    try await wait { out.wanted.isEmpty }
    expect(out.wanted.isEmpty, "and goes on as soon as there is one")

    let full = try Try(3, waits: [0.02])
    try await signIn(full.account, "a")
    let copies = full.place.folder.appending(path: "Copies").path
    try FileManager.default.setAttributes([.posixPermissions: 0o500], ofItemAtPath: copies)
    for _ in 0..<3 {
        full.wanted = full.photos
        full.fetching.wake()
        try await wait { full.wanted.isEmpty }
    }
    full.fetching.isFree = true
    full.fetching.fetchAhead()
    try await Task.sleep(for: .milliseconds(400))
    try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: copies)
    let small = try await full.fetching.small(full.photos[0])
    expect(full.got.count == 9 && small != nil && (0..<3).allSatisfy { full.count($0) == 1 }, "what cannot be written shows all the same, and is not fetched again")

    let crammed = try Try(40, waits: [0.02])
    try await signIn(crammed.account, "a")
    let place = crammed.place.folder.appending(path: "Copies").path
    try FileManager.default.setAttributes([.posixPermissions: 0o500], ofItemAtPath: place)
    crammed.fetching.isFree = true
    for _ in 0..<2 {
        crammed.fetching.fetchAhead()
        try await Task.sleep(for: .milliseconds(700))
    }
    try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: place)
    let came = crammed.server.asked.filter { $0.hasPrefix("file") }.count
    expect((1...6).contains(came), "and where nothing can be written, nothing more comes ahead of time: \(came)")

    let damaged = try Try(20, waits: [0.02])
    try await signIn(damaged.account, "a")
    damaged.server.damaged = [damaged.photos[2]]
    damaged.fetching.isFree = true
    damaged.fetching.fetchAhead()
    try await wait { damaged.got.count == 19 }
    expect(damaged.got.count == 19 && damaged.count(2) == 1, "a damaged one stops no other, and is asked for once")

    let ahead = try Try(30, waits: [0.02], most: jpeg(480, 640).count * 20)
    try await signIn(ahead.account, "a")
    ahead.fetching.fetchAhead()
    try await Task.sleep(for: .milliseconds(400))
    expect(ahead.server.count("links") == 0, "nothing comes ahead of time where the connection costs")
    ahead.fetching.isFree = true
    ahead.wanted = [ahead.photos[29]]
    ahead.fetching.fetchAhead()
    try await Task.sleep(for: .milliseconds(1200))
    expect(ahead.got.first == ahead.photos[29] && Set(ahead.got.dropFirst()) == Set(ahead.photos.prefix(ahead.got.count - 1)), "what is in view comes first, and then the others, newest first")
    expect((20...26).contains(ahead.got.count) && Set(ahead.got).count == ahead.got.count, "until there is no more room, and none twice: \(ahead.got.count)")
}
