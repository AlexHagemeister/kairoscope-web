import Foundation

// The same, against the real server: two made-up phones of one made-up person, and `next dev` on the development database.
//
//     bunx next dev -p 3165
//     KAIROSCOPE_TRY=http://localhost:3165 mac/check.sh <folder>
//
// What it puts there it takes off again.

/// Hands over the address that the sheet would close with.
private final class Sheet: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest) async -> URLRequest? { nil }
}

@MainActor
func liveChecks(at base: URL) async throws {
    guard base.host() == "localhost" else { return expect(false, "only a server on this Mac is tried") }
    let server = Kairoscope(base: base)
    @MainActor final class Real {
        let place = Place(), keys = FakeKeys(), store: Store, account: Account, sending: Sending
        init(_ server: Kairoscope) throws {
            store = try place.open()
            account = Account(store: store, server: server, keys: keys, waits: [3600])
            sending = Sending(account: account, keys: keys, waits: [3600])
        }
        func sync() async throws {
            account.refresh()
            for _ in 0..<3000 where !account.isQuiet { try await Task.sleep(for: .milliseconds(10)) }
            _ = try store.joinTwins()
            while try store.getReady().hasMore {}
            sending.wake()
            for _ in 0..<3000 where !sending.isQuiet { try await Task.sleep(for: .milliseconds(10)) }
        }
        func says() throws -> Set<String> { Set(try store.entries().map { "\($0.name)|\($0.words ?? "")|\((try? store.photos(of: $0.id).count) ?? -1)" }) }
    }
    let (a, b) = (try Real(server), try Real(server))
    for one in [a, b] {
        let trying = SigningIn()!
        var request = URLRequest(url: trying.address(at: base, as: "iphone-send-check"))
        request.setValue("none", forHTTPHeaderField: "Sec-Fetch-Site")
        let (_, response) = try await URLSession(configuration: .ephemeral).data(for: request, delegate: Sheet())
        let back = (response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Location").flatMap(URL.init(string:))
        await one.account.signIn(back.map(trying.read) ?? .notOurs, of: trying)
        guard let member = one.account.member else { return expect(false, "the made-up person is signed in") }
        try one.store.agree(member.id, true)
        try await one.sync()
    }
    func clear() async throws {
        for entry in try a.store.entries() { try a.store.remove(entry: entry.id) }
        try await a.sync()
        try await b.sync()
    }
    try await clear()
    let then = #"{"start":{"v":1,"from":{"year":2009,"month":6,"day":14,"hour":15,"minute":32},"about":false},"end":null}"#, taken = #"{"v":1,"from":{"year":2009,"month":6,"day":14,"hour":15,"minute":32,"second":10},"about":false}"#
    func shoot(_ phone: Real, _ words: String?, _ size: Int) throws -> String {
        let data = jpeg(size, 1200), (id, photo) = (newID(), newID())
        try phone.store.put(Entry(id: id, words: words, timing: then), Photo(id: photo, entry: id, taken: taken, ratio: 0.75, asset: "asset", libraryId: "made up"))
        try phone.store.put(copy: PhotoFile.small(data)!, of: photo)
        try phone.store.put(PhotoFile(data)!, of: photo)
        return id
    }
    // A picture of its own each time, since what was deleted before keeps its ID.
    let size = Int.random(in: 700...4000)
    let said = try shoot(a, "So cold.", size)
    _ = try shoot(a, nil, size + 1)
    try a.store.put(Entry(id: newID(), name: "Only words", timing: then))
    try await a.sync()
    try await b.sync()
    expect(try a.store.unsent().isEmpty && a.says() == ["|So cold.|1", "||1", "Only words||0"] && b.says() == a.says(), "what one phone caught is on the other: \(try b.says())")
    let token = try b.keys.token(of: b.account.member!.id)!, photos = try b.store.photos()
    let links = try await server.links(photos.map(\.id), full: false, token)
    var copies: [Data] = []
    for link in links.values { copies.append(try await server.file(link)) }
    expect(copies.count == 2 && copies.allSatisfy { PhotoFile($0).map { max($0.width, $0.height) } == 640 } && photos.allSatisfy { !$0.fullKept && $0.libraryId == "made up" && PhotoID.isWorkedOut($0.id) }, "with its small copies, its links, and nothing whole")
    let version = { (phone: Real) in try phone.store.database.rows("SELECT sum(version) FROM entries") { $0.whole(0) }.first ?? nil }
    let before = try version(a)
    for _ in 0..<2 { try await a.sync() }
    expect(try version(a) == before && a.store.unsent().isEmpty, "read back, it is the same, and nothing goes again")

    // Both change it, and neither has heard of the other.
    try a.store.put(Entry(id: said, name: "River", words: "So cold.", timing: then))
    try b.store.put(Entry(id: said, words: "Cold, and clear.", timing: then))
    try await a.sync()
    try await b.sync()
    try await a.sync()
    expect(try a.says() == b.says() && a.says().contains("River|Cold, and clear.|1"), "a title from one and words from the other come together")
    try a.store.put(Entry(id: said, name: "River", words: "From A.", timing: then))
    try b.store.put(Entry(id: said, name: "River", words: "From B.", timing: then))
    try await a.sync()
    try await b.sync()
    try await a.sync()
    expect(try a.says() == b.says() && a.says().contains("River|From A.\n\nFrom B.|1"), "and two different words are both there")

    // What the made-up server of the other checks says too.
    let asker = Sender(person: a.account.member!.id, token: try a.keys.token(of: a.account.member!.id)!)
    for old in [0, 1] {
        let now = try await server.delete(entry: said, version: old, asker)
        guard case .elsewhere(let it) = now else { return expect(false, "an entry is not deleted as version \(old)") }
        expect(Content(it) == (try a.store.read(entry: said)).map(Content.init), "an entry is not deleted as version \(old), which it does not have")
    }
    try await a.sync()
    expect(try a.says().contains("River|From A.\n\nFrom B.|1"), "and its photo is still there")

    // Taken off on one, and changed on the other.
    let only = try a.store.entries().first { $0.name == "Only words" }!.id, bare = try a.store.entries().first { $0.isBare }!.id
    try a.store.remove(entry: only)
    try b.store.put(Entry(id: only, name: "Only words", words: "And more.", timing: then))
    try a.store.remove(entry: bare)
    try await a.sync()
    try await b.sync()
    try await a.sync()
    expect(try a.says() == b.says() && a.says() == ["River|From A.\n\nFrom B.|1", "Only words|And more.|0"], "taken off on one, it goes from the other, and words that were written meanwhile stay: \(try a.says())")
    expect(!a.sending.isStuck && !b.sending.isStuck, "and the server refused nothing")
    try await clear()
    expect(try a.says().isEmpty && b.says().isEmpty, "in the end all of it is taken off again")
}
