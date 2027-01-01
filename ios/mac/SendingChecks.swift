import Foundation

// What was caught or changed on the phone goes to the account: once, whole, to the right person, and after they agreed. Killed between
// any two steps, with answers that get lost, and with changes on both sides. The server is the made-up one of AccountChecks.swift.

let taken = #"{"about":false,"from":{"day":14,"hour":15,"minute":32,"month":6,"second":10,"year":2009},"v":1}"#
let then = #"{"end":null,"start":{"about":false,"from":{"day":14,"hour":15,"minute":32,"month":6,"year":2009},"v":1}}"#
private let other = #"{"end":null,"start":{"about":true,"from":{"year":1999},"said":"the last summer","v":1}}"#

/// A phone with the app on it. `restart` is the next start of the app.
@MainActor final class Phone {
    let place = Place(), server: FakeServer, keys = FakeKeys()
    var store: Store, account: Account, sending: Sending
    let waits: [Double], waitsOfOne: [Double]
    init(_ server: FakeServer = FakeServer(), diesAt: String? = nil, times: Int = 1, waits: [Double] = [0.01], waitsOfOne: [Double] = [3600]) throws {
        (self.server, self.waits, self.waitsOfOne) = (server, waits, waitsOfOne)
        if server.sessions["a"] == nil { server.sessions["a"] = ada }
        server.page = 1000
        store = try place.open(diesAt: diesAt, times: times)
        account = Account(store: store, server: server, keys: keys, waits: [3600])
        sending = Sending(account: account, keys: keys, waits: waits, waitsOfOne: waitsOfOne)
    }
    func restart(diesAt: String? = nil, times: Int = 1) throws {
        sending.forget()
        store = try place.open(diesAt: diesAt, times: times)
        account = Account(store: store, server: server, keys: keys, waits: [3600])
        sending = Sending(account: account, keys: keys, waits: waits, waitsOfOne: waitsOfOne)
    }
    func signIn(agrees: Bool? = true) async throws {
        try await kairoscope_signIn(account, "a")
        if let agrees { try store.agree("ada", agrees) }
    }
    func ready() throws {
        _ = try store.joinTwins()
        while try store.getReady().hasMore {}
    }
    func send() async throws {
        sending.wake()
        try await wait { [self] in sending.isQuiet }
    }
    func read() async throws {
        account.refresh()
        try await settle(account)
    }
    /// What Screen does when the app opens, or something is new.
    func sync() async throws {
        try await read()
        try ready()
        try await send()
    }
    /// A photo from this phone's library, with what is said about it.
    @discardableResult
    func shoot(_ words: String? = nil, name: String = "", size: Int = 900, at when: String = then, on entry: String? = nil, libraryId: String? = "cloud") throws -> (entry: String, photo: String, file: PhotoFile) {
        let data = jpeg(size, 1200), file = PhotoFile(data)!, photo = newID(), id = entry ?? newID()
        let put = Photo(id: photo, entry: id, place: Double(try store.photos(of: id).count + 1), taken: taken, ratio: 0.75, asset: "asset \(size)", libraryId: libraryId)
        if entry == nil { try store.put(Entry(id: id, name: name, words: words, timing: when), put) } else { try store.put(put) }
        try store.put(copy: PhotoFile.small(data)!, of: photo)
        try store.put(file, of: photo)
        return (id, photo, file)
    }
    var life: Life { server.lives["ada"] ?? Life() }
    /// The phone and the account say the same, and nothing is left to send or to erase.
    func isOne() throws -> Bool {
        let (entries, photos) = try (store.entries(), store.photos())
        let shown = life.entries.values.filter { one in !Content(one).isBare || life.photos.values.contains { $0.entry == one.id } }
        let bare = entries.filter { one in !one.isBare || photos.contains { $0.entry == one.id } }
        return Set(bare.map(\.id)) == Set(shown.map(\.id)) && bare.allSatisfy { life.entries[$0.id].map(Content.init) == Content($0) && $0.isFromAccount }
            && Set(photos.map(\.id)) == Set(life.photos.keys) && photos.allSatisfy { life.photos[$0.id]?.entry == $0.entry && $0.isFromAccount }
            && store.unsent().isEmpty && Set(contents(place.folder, "Copies")).isSubset(of: photos.map { "\($0.id).jpg" })
    }
}
@MainActor private func kairoscope_signIn(_ account: Account, _ token: String) async throws { try await signIn(account, token) }

@MainActor
func sendingChecks() async throws {
    merging()
    try await agreeing()
    try await once()
    try await killedOnTheWay()
    try await lostAnswers()
    try await changing()
    try await changedOnBothSides()
    try await takingOff()
    try await deletedOnOneSide()
    try await takenOffTwins()
    try await whose()
    try await wholeElsewhere()
    try await noOriginal()
    try await onlyInCloud()
    try await inTrouble()
    try await stepFour()
    try await stepFive()
    try await outOfBackup()
    try await waitingWhenOut()
    try await crossedChecks()
}

private func merging() {
    let base = Content(name: "River", words: "Cold.", timing: then)
    func both(_ mine: (inout Content) -> Void, _ theirs: (inout Content) -> Void) -> Content {
        var (a, b) = (base, base)
        mine(&a)
        theirs(&b)
        return Content.merged(a, b, since: base).all
    }
    let rows: [(String, Content, Content)] = [
        ("only here", both({ $0.words = "Warm." }, { _ in }), Content(name: "River", words: "Warm.", timing: then)),
        ("only there", both({ _ in }, { $0.words = "Warm." }), Content(name: "River", words: "Warm.", timing: then)),
        ("each another part", both({ $0.name = "Lake" }, { $0.words = "Warm." }), Content(name: "Lake", words: "Warm.", timing: then)),
        ("the words on both", both({ $0.words = "Mine." }, { $0.words = "Theirs." }), Content(name: "River", words: "Theirs.\n\nMine.", timing: then)),
        ("the same on both", both({ $0.words = "Warm." }, { $0.words = "Warm." }), Content(name: "River", words: "Warm.", timing: then)),
        ("one went on from the other", both({ $0.words = "Warm." }, { $0.words = "Warm. And wide." }), Content(name: "River", words: "Warm. And wide.", timing: then)),
        ("the title on both", both({ $0.name = "Lake" }, { $0.name = "Sea" }), Content(name: "Lake", words: "Sea\n\nCold.", timing: then)),
        ("a title that is a part of another word", both({ $0.name = "Lake" }, { $0.name = "Col" }), Content(name: "Lake", words: "Col\n\nCold.", timing: then)),
        ("erased here and written there", both({ $0.words = nil }, { $0.words = "Warm." }), Content(name: "River", words: "Warm.", timing: then)),
        ("written here and erased there", both({ $0.words = "Warm." }, { $0.words = nil }), Content(name: "River", words: "Warm.", timing: then)),
        ("erased here only", both({ $0.words = nil }, { _ in }), Content(name: "River", timing: then)),
        ("the title erased here only", both({ $0.name = "" }, { _ in }), Content(words: "Cold.", timing: then)),
        ("the date here only", both({ $0.timing = timing }, { $0.words = "Warm." }), Content(name: "River", words: "Warm.", timing: timing)),
        ("the date there only", both({ $0.words = "Warm." }, { $0.timing = timing }), Content(name: "River", words: "Warm.", timing: timing)),
        ("the date on both", both({ $0.timing = timing }, { $0.timing = other }), Content(name: "River", words: "the last summer\n\nCold.", timing: timing)),
    ]
    for (what, got, wanted) in rows { expect(got == wanted, "changed on both sides, \(what)") }
    let long = { (letter: Character) in String(repeating: letter, count: 30_000) }
    let (all, left) = Content.merged(Content(words: long("a"), timing: then), Content(words: long("b"), timing: then), since: base)
    expect(all.words == long("b") && left?.words == long("a"), "what does not fit together stands by itself")
    expect(Content(timing: then) == Content(timing: #"{"start":{"v":1,"from":{"minute":32,"hour":15,"day":14,"month":6,"year":2009},"about":false},"end":null}"#), "the same date in another order is the same")
}

@MainActor
private func agreeing() async throws {
    let phone = try Phone()
    let theirs = phone.server.put("ada", name: "Theirs")
    try phone.shoot("So cold.")
    try await phone.signIn(agrees: nil)
    try await phone.sync()
    expect(try phone.server.changes.isEmpty && phone.store.mayGo(for: "ada") == nil, "before they were asked nothing goes")
    try phone.store.agree("ada", false)
    try await phone.sync()
    expect(try phone.server.changes.isEmpty && phone.store.unsent().count == 2, "nor after a no")
    expect((try? phone.store.put(Entry(id: theirs, name: "Other", timing: then))) == nil, "and what the account has is not changed then")
    try phone.store.agree("ada", true)
    try await phone.sync()
    expect(try phone.isOne() && phone.life.entries.count == 2, "after a yes it goes")
    try phone.store.put(Entry(id: theirs, name: "Mine", timing: then))
    try phone.store.agree("ada", false)
    let before = phone.server.changes.count
    try await phone.sync()
    expect(try phone.server.changes.count == before && phone.store.entry(theirs)?.name == "Mine", "and after another no nothing more")
    await phone.account.signOut()
    phone.server.sessions["a"] = ada
    try await phone.signIn(agrees: nil)
    expect(try phone.store.mayGo(for: "ada") == false && phone.store.entry(theirs)?.name == "Mine", "what they said is still known after signing out, and so is what was not sent")
}

@MainActor
private func once() async throws {
    let phone = try Phone()
    try await phone.signIn()
    let words = newID()
    try phone.store.put(Entry(id: words, name: "Only words", timing: then))
    let said = try phone.shoot("So cold."), bare = try phone.shoot(size: 901), two = try phone.shoot(size: 902)
    try phone.shoot(size: 903, on: two.entry)
    try await phone.sync()
    let (life, server) = (phone.life, phone.server)
    expect(try phone.isOne() && life.entries.count == 4 && life.photos.count == 4, "what was caught here is on the account, once")
    expect(life.entries[words] != nil && life.entries[said.entry]?.words == "So cold." && life.entries[two.entry] != nil, "what says something keeps its ID")
    expect(life.photos[PhotoID.photo(of: "ada", on: said.entry, hash: said.file.hash, nth: 0)]?.libraryId == "cloud", "its photo has the ID that the web gives it, and the name in iCloud")
    let alone = PhotoID.alone(of: "ada", print: bare.file.print, nth: 0)
    expect(life.entries[alone] != nil && life.photos[PhotoID.photo(of: "ada", on: alone, hash: bare.file.hash, nth: 0)]?.entry == alone, "and a photo by itself has both")
    expect(life.photos.values.allSatisfy { !$0.fullKept } && server.uploads.values.allSatisfy { PhotoFile($0).map { max($0.width, $0.height) } == 640 }, "only small copies were sent")
    expect(try phone.store.photos().allSatisfy { try $0.asset != nil && phone.store.copy(of: $0.id) != nil }, "each photo is still found in the library, and has its copy")
    let (asked, entries) = (server.changes.count, server.count("entry"))
    for _ in 0..<3 { try await phone.sync() }
    expect(server.changes.count == asked && server.count("entry") == entries + 3, "after that nothing more goes, however often it is read back")
    let fetching = Fetching(account: phone.account, keys: phone.keys, waits: [0.01])
    fetching.isFree = true
    fetching.all = { Array(phone.life.photos.keys) }
    fetching.fetchAhead()
    try await Task.sleep(for: .milliseconds(400))
    expect(server.count("links") == 0, "and nothing that was sent is fetched back")

    // Another phone of theirs, and the same photo again.
    let second = try Phone(server)
    try await second.signIn()
    try second.shoot(size: 901)
    try await second.sync()
    expect(try second.isOne() && second.life.entries.count == 4 && server.changes.count == asked, "the same photo on another phone is the same moment")

    // Two phones that did not hear of each other.
    let (left, right) = (try Phone(server), try Phone(server))
    for one in [left, right] {
        try await one.signIn()
        try one.shoot(size: 905)
        try one.ready()
    }
    try await left.send()
    try await right.send()
    expect(try left.isOne() && right.isOne() && left.life.photos.count == 5, "also when both send it at once")

    // A name in iCloud that is found out later.
    let late = try phone.shoot("Late.", size: 906, libraryId: nil)
    try await phone.sync()
    let id = try phone.store.photos(of: late.entry)[0].id
    try phone.store.put(libraryIds: [id: "cloud 906"])
    try await phone.sync()
    expect(try phone.life.photos[id]?.libraryId == "cloud 906" && phone.isOne() && server.changes.last == "name \(id)", "what the library calls it can follow later")

    // Deleted there once, and put on the line again.
    let gone = PhotoID.alone(of: "ada", print: PhotoFile(jpeg(907, 1200))!.print, nth: 0)
    _ = server.put("ada", gone)
    server.delete("ada", .entry, gone)
    try phone.shoot(size: 907)
    try await phone.sync()
    expect(try phone.isOne() && phone.life.entries[PhotoID.alone(of: "ada", print: PhotoFile(jpeg(907, 1200))!.print, nth: 1)] != nil, "what was deleted there and is caught anew gets the next ID")
}

/// What a phone has after everything that can be done on it, for the kills: new, changed, and taken off.
@MainActor private func busy(_ phone: Phone) throws -> (changed: String, erased: String) {
    let changed = phone.server.put("ada", name: "Changed", timing: then), erased = phone.server.put("ada", name: "Erased", timing: then)
    _ = phone.server.photo("ada", on: erased)
    return (changed, erased)
}
@MainActor private func isAllThere(_ phone: Phone, _ of: (changed: String, erased: String)) throws -> Bool {
    let life = phone.life
    return try phone.isOne() && life.entries.count == 4 && life.photos.count == 2 && life.entries[of.changed]?.name == "Changed here" && life.entries[of.erased] == nil
        && Set(life.entries.values.map { $0.words ?? $0.name }) == ["Changed here", "So cold.", "Only words", ""] && phone.store.photos().allSatisfy { try phone.store.copy(of: $0.id) != nil && $0.asset != nil }
}
@MainActor private func act(_ phone: Phone, _ of: (changed: String, erased: String)) throws {
    try phone.store.put(Entry(id: newID(), words: "Only words", timing: then))
    try phone.shoot("So cold.")
    try phone.shoot(size: 901)
    try phone.store.put(Entry(id: of.changed, name: "Changed here", timing: then))
    try phone.store.remove(entry: of.erased)
}

@MainActor
private func killedOnTheWay() async throws {
    var (all, count) = (true, 0)
    for step in ["while it gets its ID", "before it has its ID", "before the copy under its old ID is erased", "before the answer is written down"] {
        for times in 1...7 {
            let phone = try Phone()
            let of = try busy(phone)
            try await phone.signIn()
            try act(phone, of)
            try phone.restart(diesAt: step, times: times)
            phone.account.refresh()
            try await settle(phone.account)
            do {
                try phone.ready()
                // It dies there, and nothing after it is done.
                phone.sending.wake()
                try await Task.sleep(for: .milliseconds(30))
            } catch is Killed {}
            try phone.restart()
            try await phone.sync()
            try await phone.sync()
            let isRight = try isAllThere(phone, of)
            if !isRight { print("       killed \(step), \(times):", try phone.store.entries().map { "\($0.id.prefix(4)) \($0.name)|\($0.words ?? "")" }, phone.life.entries.values.map { "\($0.id.prefix(4)) \($0.name)|\($0.words ?? "")" }, phone.store.unsent()) }
            (all, count) = (all && isRight, count + 1)
        }
    }
    expect(all, "killed at any of \(count) points, all of it is on both sides in the end, once")
}

@MainActor
private func lostAnswers() async throws {
    var (all, count) = (true, 0)
    for what in ["save", "add", "upload", "delete entry"] {
        for isDone in [false, true] {
            for problem in [ServerProblem.unreached, .unavailable] {
                for times in 1...3 {
                    let phone = try Phone(waitsOfOne: [0.05, 3600])
                    let of = try busy(phone)
                    try await phone.signIn()
                    try act(phone, of)
                    phone.server.fails = (0..<times).map { _ in (what, isDone, problem) }
                    try phone.ready()
                    phone.sending.wake()
                    try await wait { phone.server.fails.isEmpty && phone.store.unsent().isEmpty || phone.server.changes.count > 60 }
                    try await phone.sync()
                    let isRight = try isAllThere(phone, of)
                    if !isRight { print("       \(what) \(isDone ? "done" : "not done"), \(problem), \(times):", phone.server.changes, phone.store.unsent()) }
                    (all, count) = (all && isRight, count + 1)
                }
            }
        }
    }
    expect(all, "whatever is lost on the way, in \(count) ways, it goes again and is there once")

    // The answer is lost, and it is changed again before the next try.
    for hasRead in [false, true] {
        let phone = try Phone(waits: [3600])
        try await phone.signIn()
        let id = newID()
        try phone.store.put(Entry(id: id, words: "First.", timing: then))
        for words in ["Second.", "Third."] {
            phone.server.fails = [("save", true, .unreached)]
            try phone.ready()
            try await phone.send()
            try phone.restart()
            try phone.store.put(Entry(id: id, words: words, timing: then))
        }
        if hasRead {
            phone.account.refresh()
            try await settle(phone.account)
            expect(try phone.store.entry(id)?.words == "Third.", "read back, an older one of their own is not taken for somebody else's")
        }
        try await phone.sync()
        expect(try phone.isOne() && phone.life.entries[id]?.words == "Third.", "changed again after two lost answers, the last words hold, and none are there twice")
    }
}

@MainActor
private func changing() async throws {
    let phone = try Phone()
    let (server, span) = (phone.server, phone.server.put("ada", name: "School", timing: #"{"end":"ongoing","start":{"about":true,"from":{"year":2009},"v":1}}"#))
    let whole = server.photo("ada", on: span) { $0.fullKept = true }
    try await phone.signIn()
    try phone.store.put(Entry(id: span, name: "School", words: "Long days.", timing: phone.store.entry(span)!.timing))
    let added = try phone.shoot(size: 910, on: span)
    try await phone.sync()
    expect(try phone.isOne() && phone.life.entries[span]?.words == "Long days." && phone.life.photos.count == 2 && phone.life.photos[PhotoID.photo(of: "ada", on: span, hash: added.file.hash, nth: 0)] != nil, "what came from the account gets words and a photo from here")
    try phone.store.put(Entry(id: span, name: "School", words: "Long days.", timing: then))
    try await phone.sync()
    expect(try Given.isSame(phone.life.entries[span]!.timing, then) && phone.isOne(), "and another date")
    try phone.store.remove(photo: whole)
    try await phone.sync()
    expect(try phone.isOne() && phone.life.photos[whole] == nil && phone.life.entries[span] != nil, "and loses a photo")

    // Changed while the answer to the last change is on its way.
    var hasChanged = false
    server.beforeChange = { what in
        guard what.hasPrefix("save"), !hasChanged else { return }
        hasChanged = true
        try! phone.store.put(Entry(id: span, name: "School", words: "Longer days.", timing: then))
    }
    try phone.store.put(Entry(id: span, name: "School", words: "Short days.", timing: then))
    try await phone.sync()
    server.beforeChange = { _ in }
    expect(try phone.isOne() && phone.life.entries[span]?.words == "Longer days.", "changed while it is being sent, it goes again")

    // Its words go, and a photo comes in their place: the photo has to be there first.
    let bare = server.put("ada", name: "Old words", timing: then)
    try await phone.sync()
    try phone.store.put(Entry(id: bare, timing: then))
    try phone.shoot(size: 911, on: bare)
    try await phone.sync()
    expect(try phone.isOne() && phone.life.entries[bare]?.name == "" && phone.life.photos.values.contains { $0.entry == bare }, "where a photo takes the place of the words, it goes first")

    // What they look at is changed elsewhere meanwhile.
    let open = server.put("ada", name: "Open", words: "As it was.", timing: then)
    try await phone.sync()
    let was = phone.store.entry(open)!
    _ = server.put("ada", open, name: "Open", words: "From the web.", timing: then)
    try await phone.sync()
    try phone.store.say("Open", "From here.", of: was)
    expect(try phone.store.entry(open)?.words == "From the web.\n\nFrom here.", "words that came while they wrote are not written over")
    try phone.store.say("Open", "As it was.", of: was)
    expect(try phone.store.entry(open)?.words == "From the web.\n\nFrom here.", "and nothing changes where they wrote nothing")
    server.delete("ada", .entry, open)
    try await phone.sync()
    let late = try phone.store.say("Open", "Too late.", of: was)
    try await phone.sync()
    expect(try late.id != open && phone.life.entries[late.id]?.words == "Too late." && phone.isOne(), "written on one that was deleted meanwhile, they stand by themselves")
}

@MainActor
private func changedOnBothSides() async throws {
    let phone = try Phone()
    let (server, store) = (phone.server, phone.store)
    let id = server.put("ada", name: "River", words: "Cold.", timing: then)
    try await phone.signIn()
    // Known from the refusal alone, since it changes right before it arrives.
    try store.put(Entry(id: id, name: "River", words: "From here.", timing: then))
    var isFirst = true
    server.beforeChange = { what in
        guard what.hasPrefix("save"), isFirst else { return }
        isFirst = false
        _ = server.put("ada", id, name: "The river", words: "From the web.", timing: then)
    }
    try await phone.sync()
    server.beforeChange = { _ in }
    expect(try phone.isOne() && phone.life.entries[id].map(Content.init) == Content(name: "The river", words: "From the web.\n\nFrom here.", timing: then), "changed on both at once, both words are there, on both")
    // And from reading.
    try store.put(Entry(id: id, name: "The river", words: "New here.", timing: timing))
    _ = server.put("ada", id, name: "The river", words: "New there.", timing: then)
    try await phone.sync()
    expect(try phone.isOne() && phone.life.entries[id].map(Content.init) == Content(name: "The river", words: "New there.\n\nNew here.", timing: timing), "also when it is read first")

    // The same photo by itself on both, with words on each side by the time they meet.
    let mine = try phone.shoot(size: 920)
    try phone.ready()
    let alone = PhotoID.alone(of: "ada", print: mine.file.print, nth: 0)
    try store.put(Entry(id: alone, words: "Said here.", timing: then))
    _ = server.put("ada", alone, words: "Said there.", timing: then)
    try await phone.sync()
    expect(try phone.isOne() && phone.life.entries[alone]?.words == "Said there.\n\nSaid here.", "begun in two places, both words are there")
}

@MainActor
private func takingOff() async throws {
    let phone = try Phone()
    let (server, store) = (phone.server, phone.store)
    let said = server.put("ada", name: "Said", timing: then), bare = server.put("ada", timing: then)
    let (one, two) = (server.photo("ada", on: said), server.photo("ada", on: bare))
    try await phone.signIn()
    try store.remove(entry: said)
    try store.remove(photo: two)
    expect(try store.entries().isEmpty && store.photos().isEmpty, "what came from the account can be taken off")
    try await phone.sync()
    expect(try phone.isOne() && phone.life.entries.isEmpty && phone.life.photos.isEmpty && store.isGone(.photo, one), "and is off the account too")
    expect(server.changes == ["delete entry \(said)", "delete photo \(two)", "if-empty \(bare)"], "one with words goes whole, and one that was a photo only if it is empty: \(server.changes)")
    let count = server.changes.count
    for _ in 0..<2 { try await phone.sync() }
    expect(server.changes.count == count, "once")

    let never = try phone.shoot("Never sent.")
    try store.remove(entry: never.entry)
    try await phone.sync()
    expect(server.changes.count == count, "the account is not told of what it never had")

    // On its way when it is taken off.
    let half = try phone.shoot("Half.", size: 930)
    server.fails = [("upload", true, .unreached), ("add", false, .unreached)]
    try phone.ready()
    phone.sending.wake()
    try await wait { server.uploads.count == 1 }
    try store.remove(entry: half.entry)
    try await wait { store.unsent().isEmpty }
    try await phone.sync()
    expect(try phone.isOne() && phone.life.entries.isEmpty && phone.life.photos.isEmpty && server.uploading.isEmpty, "taken off while it is on its way, it does not stay on the account")
}

@MainActor
private func deletedOnOneSide() async throws {
    // Deleted there, changed here.
    var phone = try Phone()
    var server = phone.server
    let ids = (0..<5).map { server.put("ada", name: "Entry \($0)", timing: then) }
    let theirs = server.photo("ada", on: ids[2])
    try await phone.signIn()
    try phone.store.put(Entry(id: ids[0], name: "Entry 0", words: "New words.", timing: then))
    try phone.store.put(Entry(id: ids[1], name: "Entry 1", timing: timing))
    try phone.shoot(size: 940, on: ids[2])
    for id in ids.prefix(4) { server.delete("ada", .entry, id) }
    try await phone.sync()
    expect(try phone.isOne() && phone.life.entries.values.contains { $0.words == "New words." } && ids.prefix(4).allSatisfy { phone.life.entries[$0] == nil }, "deleted there, words that were written here since go on as a moment of their own")
    expect(!phone.life.entries.values.contains { $0.name == "Entry 1" || $0.name == "Entry 3" } && phone.life.photos[theirs] == nil, "another date alone does not bring it back, nor what was there")
    expect(phone.life.photos.count == 1 && phone.life.entries[phone.life.photos.values.first!.entry]?.name == "", "and a photo that was put on it here goes on by itself")
    // The same, heard from the refusal.
    try phone.store.put(Entry(id: ids[4], name: "Entry 4", words: "Just now.", timing: then))
    var isFirst = true
    server.beforeChange = { [server] what in
        guard what.hasPrefix("save"), isFirst else { return }
        isFirst = false
        server.delete("ada", .entry, ids[4])
    }
    try await phone.sync()
    server.beforeChange = { _ in }
    try await phone.sync()
    expect(try phone.isOne() && phone.life.entries.values.filter { $0.words == "Just now." }.count == 1, "also when it is deleted right before the change arrives")

    // It arrived, no answer came, and it was deleted there.
    phone = try Phone()
    server = phone.server
    try await phone.signIn()
    try phone.shoot("Arrived.", size: 941)
    server.fails = [("save", true, .unreached)]
    try phone.ready()
    phone.sending.wake()
    try await wait { phone.life.photos.count == 1 }
    try phone.restart()
    server.delete("ada", .entry, phone.life.entries.keys.first!)
    try await phone.sync()
    expect(try phone.isOne() && phone.life.entries.isEmpty, "what was deleted after it had arrived stays so")

    // Deleted here, changed there.
    phone = try Phone()
    server = phone.server
    let said = server.put("ada", name: "Said", timing: then), dated = server.put("ada", name: "Dated", timing: then), pictured = server.put("ada", name: "Pictured", timing: then)
    let old = server.photo("ada", on: said), bare = server.photo("ada", on: server.put("ada", timing: then))
    let home = server.lives["ada"]!.photos[bare]!.entry
    try await phone.signIn()
    for id in [said, dated, pictured, home] { try phone.store.remove(entry: id) }
    _ = server.put("ada", said, name: "Said", words: "More.", timing: then)
    _ = server.put("ada", dated, name: "Dated", timing: timing)
    let new = server.photo("ada", on: pictured)
    _ = server.put("ada", home, words: "Now it says something.", timing: then)
    try await phone.sync()
    try await phone.sync()
    expect(try phone.isOne() && phone.life.entries[said]?.words == "More." && phone.life.photos[old] != nil && phone.store.photo(old) != nil, "taken off here, one that got words elsewhere comes back with its photo")
    expect(try phone.life.entries[dated] == nil && phone.life.entries[pictured] != nil && phone.store.photo(new) != nil && phone.life.entries[home] != nil, "so does one that got a photo, and not one that got another date")
    // Words come between the reading and the deletion of the photo that was all of it.
    let last = server.photo("ada", on: server.put("ada", timing: then)), its = server.lives["ada"]!.photos[last]!.entry
    try await phone.sync()
    try phone.store.remove(entry: its)
    server.beforeChange = { [server] what in if what.hasPrefix("if-empty") { _ = server.put("ada", its, words: "In time.", timing: then) } }
    try await phone.sync()
    server.beforeChange = { _ in }
    try await phone.sync()
    expect(try phone.isOne() && phone.store.entry(its)?.words == "In time.", "and words that come right before the end are kept")

    // The same for one that had words already, which goes whole.
    let other = server.put("ada", name: "Other", timing: then), dull = server.put("ada", name: "Dull", timing: then), kept = server.photo("ada", on: other)
    try await phone.sync()
    for id in [other, dull] { try phone.store.remove(entry: id) }
    server.beforeChange = { [server] what in
        if what == "delete entry \(other)", server.lives["ada"]!.entries[other]!.words == nil { _ = server.put("ada", other, name: "Other", words: "Also in time.", timing: then) }
        if what == "delete entry \(dull)", let one = server.lives["ada"]!.entries[dull], Given.isSame(one.timing, then) { _ = server.put("ada", dull, name: "Dull", timing: timing) }
    }
    try await phone.sync()
    server.beforeChange = { _ in }
    try await phone.sync()
    expect(try phone.isOne() && phone.store.entry(other)?.words == "Also in time." && phone.life.photos[kept] != nil && phone.store.photo(kept) != nil && !phone.sending.isStuck, "also those that come right before it is deleted whole, with its photo")
    expect(phone.life.entries[dull] == nil && phone.store.entry(dull) == nil && server.changes.filter { $0 == "delete entry \(dull)" }.count == 2, "and where that was only another date, it goes all the same")

    // The server lost the place, and what is here was not all sent.
    let (a, b) = (server.put("ada", name: "A", timing: then), server.put("ada", name: "B", timing: then))
    try await phone.sync()
    try phone.store.put(Entry(id: a, name: "A", words: "Not sent.", timing: then))
    (server.lives["ada"]!.entries[a], server.lives["ada"]!.entries[b]) = (nil, nil)
    server.hasLostPlace = true
    phone.account.refresh()
    try await settle(phone.account)
    server.hasLostPlace = false
    try await phone.sync()
    expect(try phone.isOne() && phone.life.entries[a]?.words == "Not sent." && phone.life.entries[b] == nil, "read from the beginning, what was not sent goes again under its ID")
}

@MainActor
private func takenOffTwins() async throws {
    for (what, since, stays) in [("as it was", { _, _, _ in }, false),
                                 ("with words since", { phone, entry, _ in _ = phone.server.put("ada", entry, words: "New.", timing: then) }, true),
                                 ("with another photo since", { phone, entry, _ in _ = phone.server.photo("ada", on: entry) }, true),
                                 ("put on the line again", { phone, _, _ in try phone.shoot("Again.") }, true)] as [(String, @MainActor (Phone, String, String) throws -> Void, Bool)] {
        let phone = try Phone(), file = PhotoFile(jpeg(900, 1200))!
        let entry = phone.server.put("ada", timing: then)
        let photo = phone.server.photo("ada", PhotoID.photo(of: "ada", on: entry, hash: file.hash, nth: 0), on: entry) { ($0.type, $0.bytes, $0.width, $0.height, $0.taken) = (file.type!, file.bytes, file.width, file.height, taken) }
        let mine = try phone.shoot("So cold.")
        try await phone.signIn(agrees: nil)
        _ = try phone.store.joinTwins()
        try phone.store.remove(entry: mine.entry)
        expect(try phone.store.entries().isEmpty, "a twin is taken off for both")
        try since(phone, entry, photo)
        try phone.store.agree("ada", true)
        try await phone.sync()
        try await phone.sync()
        expect(try phone.isOne() && (phone.life.photos[photo] != nil) == stays, "on the account it \(stays ? "stays" : "goes"), \(what)")
    }
    // With words here and none there, they go to the one that is there.
    let phone = try Phone(), file = PhotoFile(jpeg(900, 1200))!
    let entry = phone.server.put("ada", timing: then)
    _ = phone.server.photo("ada", PhotoID.photo(of: "ada", on: entry, hash: file.hash, nth: 0), on: entry) { ($0.type, $0.bytes, $0.width, $0.height, $0.taken) = (file.type!, file.bytes, file.width, file.height, taken) }
    try phone.shoot("So cold.")
    try await phone.signIn()
    try await phone.sync()
    expect(try phone.isOne() && phone.life.entries.count == 1 && phone.life.entries[entry]?.words == "So cold." && phone.server.uploads.isEmpty, "what is said here about a photo that the account has goes there, and the photo is not sent again")
}

@MainActor
private func whose() async throws {
    let phone = try Phone()
    phone.server.sessions["b"] = ben
    try await phone.signIn()
    try phone.shoot("Ada's.")
    // Someone else signs in while it is on its way.
    try phone.ready()
    var hasLeft = false
    let store = phone.store
    phone.server.beforeChange = { what in
        guard what.hasPrefix("upload"), !hasLeft else { return }
        hasLeft = true
        try! store.signedOut()
        _ = try! store.signedIn(ben)
    }
    phone.sending.wake()
    try await wait { hasLeft }
    try await Task.sleep(for: .milliseconds(50))
    phone.server.beforeChange = { _ in }
    expect(try phone.server.lives["ben"] == nil && store.entries().isEmpty, "when the person changes in the middle, nothing goes to the other one")

    try phone.restart()
    phone.keys.all["ben"] = "b"
    try phone.store.agree("ben", true)
    try phone.store.put(Entry(id: newID(), name: "Ben's", timing: then))
    try await phone.sync()
    expect(try phone.server.lives["ben"]?.entries.values.map(\.name) == ["Ben's"] && phone.server.lives["ben"]?.photos.isEmpty == true && phone.store.entries().count == 1, "each one's goes to their own account")
    await phone.account.signOut()
    try await phone.signIn(agrees: nil)
    try await phone.sync()
    expect(try phone.isOne() && phone.life.entries.values.map(\.words) == ["Ada's."] && phone.life.photos.count == 1, "and when the first is back, the rest of theirs goes, once")
    // A token that is someone else's.
    phone.keys.all["ada"] = "b"
    phone.server.sessions["b"] = ben
    try phone.store.put(Entry(id: newID(), name: "Mixed up", timing: then))
    try phone.ready()
    try await phone.send()
    expect(try phone.server.lives["ben"]?.entries.count == 1 && phone.store.unsent().count == 1, "with the wrong token nothing is taken")
}

@MainActor
private func wholeElsewhere() async throws {
    let phone = try Phone(waitsOfOne: [0.2, 3600])
    let server = phone.server
    try await phone.signIn()
    let mine = try phone.shoot("Mine."), bare = try phone.shoot(size: 950)
    let id = PhotoID.photo(of: "ada", on: mine.entry, hash: mine.file.hash, nth: 0)
    server.uploading[id] = (TheirPhoto(id: id, entry: mine.entry, version: 0), true, false)
    try phone.ready()
    try await phone.send()
    try await wait { phone.life.photos.count == 1 }
    expect(server.changes.filter { $0 == "add \(id)" }.count == 1 && phone.life.photos.values.first?.bytes == bare.file.bytes, "while another device sends the whole photo this one waits, and the others go")
    try await wait { server.changes.filter { $0 == "add \(id)" }.count == 2 }
    try await Task.sleep(for: .milliseconds(300))
    expect(server.changes.filter { $0 == "add \(id)" }.count == 2 && server.uploading[id] != nil && !server.changes.contains { $0.hasPrefix("delete") }, "it asks again later, each time later still, and ends nothing")
    server.uploading[id] = nil
    _ = server.photo("ada", id, on: mine.entry) { $0.fullKept = true }
    try phone.restart()
    try await phone.sync()
    expect(try phone.store.photo(id)?.fullKept == true && phone.store.photo(id)?.asset != nil && server.uploads[id] == nil && phone.store.unsent().isEmpty && phone.life.photos[id]?.libraryId == "cloud", "once it is there it is that one, whole")
}

@MainActor
private func noOriginal() async throws {
    let phone = try Phone()
    try await phone.signIn()
    let (lost, entry) = (newID(), newID())
    try phone.store.put(Entry(id: entry, timing: then), Photo(id: lost, entry: entry, taken: taken, ratio: 0.75))
    try phone.store.put(copy: PhotoFile.small(jpeg())!, of: lost)
    // In the library, and not read yet.
    let (waiting, second) = (newID(), newID())
    try phone.store.put(Entry(id: second, timing: then), Photo(id: waiting, entry: second, taken: taken, ratio: 0.75, asset: "in iCloud"))
    try phone.store.put(copy: PhotoFile.small(jpeg())!, of: waiting)
    try await phone.sync()
    let theirs = phone.life.photos[lost]
    expect(theirs?.type == "image/jpeg" && theirs?.width == 480 && theirs?.height == 640 && !PhotoID.isWorkedOut(lost) && phone.life.entries.count == 1, "one that is only its small copy goes as that, and has an ID that says nothing")
    expect(try phone.store.photo(waiting) != nil && phone.store.entry(second)?.isFromAccount == false, "and one whose original could not be read yet waits for it")
}

/// The library has it, or had it, and its original was not read yet.
@MainActor
private func onlyInCloud() async throws {
    let data = jpeg(700, 1200), file = PhotoFile(data)!
    func begin(_ libraryId: String? = nil) async throws -> (phone: Phone, shelf: FakeShelf, photo: String, look: () async throws -> Void) {
        let (phone, shelf, photo, entry) = (try Phone(), FakeShelf(), newID(), newID())
        try await phone.signIn()
        shelf.has["A"] = data
        if let libraryId { shelf.clouds["A"] = libraryId }
        try phone.store.put(Entry(id: entry, timing: then), Photo(id: photo, entry: entry, taken: taken, ratio: 0.75, asset: "A", libraryId: libraryId))
        try phone.store.put(copy: PhotoFile.small(data)!, of: photo)
        // Each time another start of the app.
        return (phone, shelf, photo, {
            try phone.restart()
            let keeper = Keeper(store: phone.store, shelf: shelf)
            keeper.isFree = !shelf.inCloud.contains("free is off")
            await keeper.lookUp()
            try await phone.sync()
        })
    }
    func waits(_ phone: Phone, _ photo: String) throws -> Bool { try phone.life.photos.isEmpty && phone.life.entries.isEmpty && phone.store.photo(photo) != nil && phone.store.entries().count == 1 && !phone.sending.isStuck }
    func isWhole(_ phone: Phone) throws -> Bool { try phone.isOne() && phone.life.photos.count == 1 && phone.life.photos.allSatisfy { PhotoID.isWorkedOut($0.key) && $0.value.bytes == file.bytes && $0.value.width == 700 } }
    func isCopy(_ phone: Phone) throws -> Bool { try phone.isOne() && phone.life.photos.count == 1 && phone.life.photos.allSatisfy { !PhotoID.isWorkedOut($0.key) && $0.value.height == 640 } }

    var (phone, shelf, photo, look) = try await begin()
    shelf.inCloud = ["A", "free is off"]
    for _ in 0..<3 { try await look() }
    expect(try waits(phone, photo), "an original that is only in iCloud is waited for, start after start")
    shelf.inCloud = ["A"]
    try await look()
    expect(try isWhole(phone), "and goes once it could be read")

    (phone, shelf, photo, look) = try await begin()
    shelf.has["A"] = nil
    try await look()
    expect(try isCopy(phone), "of one that was deleted from the library the small copy goes")
    (phone, shelf, photo, look) = try await begin("cloud")
    shelf.has["A"] = nil
    try await look()
    expect(try isCopy(phone), "also when it had a name in iCloud, and that is not there either")

    (phone, shelf, photo, look) = try await begin("cloud")
    (shelf.has["A"], shelf.isDumb) = (nil, true)
    for _ in 0..<2 { try await look() }
    expect(try waits(phone, photo), "where the library could not say, it is not gone")
    (shelf.isDumb, shelf.has["B"], shelf.clouds) = (false, data, ["B": "cloud"])
    for _ in 0..<2 { try await look() }
    expect(try isWhole(phone) && phone.store.photos().first?.asset == "B", "and under its name on a new phone it is found and read")

    (phone, shelf, photo, look) = try await begin()
    (shelf.has["A"], shelf.isLimited) = (nil, true)
    for _ in 0..<2 { try await look() }
    expect(try waits(phone, photo), "one that they do not let Kairoscope see is not gone either")
}

@MainActor
private func inTrouble() async throws {
    // A server that is too busy.
    var phone = try Phone(waits: [0.1, 0.4, 3600])
    try await phone.signIn()
    for i in 0..<5 { try phone.store.put(Entry(id: newID(), name: "Entry \(i)", timing: then)) }
    try phone.ready()
    phone.server.fails = (0..<50).map { _ in ("save", false, .unavailable) }
    phone.sending.wake()
    try await Task.sleep(for: .milliseconds(800))
    for _ in 0..<5 { phone.sending.wake(); phone.sending.wakeAnew() }
    try await Task.sleep(for: .milliseconds(50))
    expect(phone.server.changes.count == 3, "a busy server is asked less and less often, and coming back to the app changes nothing: \(phone.server.changes.count)")

    // No connection, and then there is one.
    phone = try Phone(waits: [3600])
    try await phone.signIn()
    try phone.store.put(Entry(id: newID(), name: "Entry", timing: then))
    try phone.ready()
    phone.server.fails = [("save", false, .unreached)]
    try await phone.send()
    phone.sending.wake()
    try await Task.sleep(for: .milliseconds(30))
    expect(phone.server.changes.count == 1, "without a connection it waits")
    phone.sending.wakeAnew()
    try await wait { phone.store.unsent().isEmpty }
    expect(try phone.isOne(), "and goes as soon as there is one")

    // Something that the account refuses.
    let (bad, good) = (newID(), newID())
    try phone.store.put(Entry(id: bad, name: "refuse this", timing: then))
    try phone.store.put(Entry(id: good, name: "Good", timing: then))
    let before = phone.server.changes.count
    for _ in 0..<3 { try await phone.sync() }
    expect(phone.sending.isStuck && phone.life.entries[good] != nil && phone.server.changes.count == before + 2, "one that is refused stays here, holds up no other, and is not sent over and over")
    try phone.store.put(Entry(id: bad, name: "Fine now", timing: then))
    try await phone.sync()
    expect(try !phone.sending.isStuck && phone.isOne(), "changed, it goes")

    // Without reading first nothing is deleted.
    let gone = phone.life.entries.keys.first!
    try phone.store.remove(entry: gone)
    try phone.restart()
    phone.server.readProblem = .unavailable
    try await phone.send()
    expect(phone.life.entries[gone] != nil, "nothing is deleted there before it was looked at")
    phone.server.readProblem = nil
    try await phone.sync()
    expect(phone.life.entries[gone] == nil, "and then it is")

    // Signed out with something left.
    let left = phone.life.entries.keys.first!
    try phone.store.put(Entry(id: left, name: "Changed", timing: then))
    try phone.store.put(Photo(id: newID(), entry: phone.life.entries.keys.sorted().last!, taken: taken, ratio: 1))
    try phone.store.signedOut()
    expect(try phone.store.entry(left)?.name == "Changed" && phone.store.photos().count == 1, "signed out before it was sent, a change stays here, and so does a photo")
    _ = try phone.store.signedIn(ada)
    try phone.restart()
    phone.keys.all["ada"] = "a"
    try await phone.sync()
    expect(phone.life.entries[left]?.name == "Changed", "and goes the next time they are signed in")
}

/// A phone from before, with everything in it that there can be.
@MainActor
private func stepFour() async throws {
    let server = FakeServer()
    let (said, bare) = (server.put("ada", name: "Theirs", timing: then), server.put("ada", timing: then))
    let file = PhotoFile(jpeg(900, 1200))!
    let theirs = server.photo("ada", PhotoID.photo(of: "ada", on: bare, hash: file.hash, nth: 0), on: bare) { ($0.type, $0.bytes, $0.width, $0.height, $0.taken) = (file.type!, file.bytes, file.width, file.height, taken) }
    let place = Place(), (mine, photo, gone) = (newID(), newID(), newID())
    try files.createDirectory(at: place.folder.appending(path: "Copies"), withIntermediateDirectories: true)
    do {
        let old = try Database(place.folder.appending(path: "line.sqlite"))
        for step in Store.steps.prefix(3) { try old.script(step) }
        try old.script("""
            PRAGMA user_version = 3;
            INSERT INTO account (only, person, email, is_in, asked_at, entries_next, photos_next, has_read) VALUES (1, 'ada', 'ada@example.com', 1, \(Date().timeIntervalSince1970), '\(server.version)', '\(server.version)', 1);
            INSERT INTO entries (id, name, words, timing, version, changed_at, owner) VALUES ('\(said)', 'Theirs', NULL, '\(then)', \(server.lives["ada"]!.entries[said]!.version), '', 'ada'), ('\(bare)', '', NULL, '\(then)', \(server.lives["ada"]!.entries[bare]!.version), '', 'ada'), ('\(mine)', '', 'From before.', '\(then)', NULL, NULL, 'ada');
            INSERT INTO photos (id, entry_id, place, taken, ratio, type, bytes, width, height, full_kept, hash, print, small, version) VALUES
              ('\(theirs)', '\(bare)', 1, '\(taken)', 0.75, '\(file.type!)', \(file.bytes), \(file.width), \(file.height), 1, NULL, NULL, 0, \(server.version)),
              ('\(photo)', '\(mine)', 1, '\(taken)', 0.75, '\(file.type!)', \(file.bytes), \(file.width), \(file.height), 0, '\(file.hash)', '\(file.print)', 640, NULL);
            UPDATE photos SET twin = '\(theirs)' WHERE id = '\(photo)';
            INSERT INTO links VALUES ('\(photo)', 'asset', 'cloud', NULL);
            INSERT INTO gone (kind, id, at, owner) VALUES ('entry', '\(gone)', '2027-01-01T00:00:00.000Z', 'ada');
            INSERT INTO unsent (kind, id) VALUES ('entry', '\(mine)'), ('photo', '\(photo)'), ('entry', '\(gone)');
            """)
    }
    try PhotoFile.jpeg(PhotoFile.small(jpeg(900, 1200))!)!.write(to: place.folder.appending(path: "Copies/\(photo).jpg"))

    let (keys, store) = (FakeKeys(), try place.open())
    (keys.all, server.sessions, server.page) = (["ada": "a"], ["a": ada], 1000)
    expect(try store.entries().map { $0.words ?? $0.name }.sorted() == ["From before.", "Theirs"] && store.unsent().map(\.id) == [mine, photo] && store.isGone(.entry, gone) && store.mayGo(for: "ada") == nil,
           "a phone from before has all it had, and was not asked yet")
    let account = Account(store: store, server: server, keys: keys), sending = Sending(account: account, keys: keys)
    try store.agree("ada", true)
    account.refresh()
    try await settle(account)
    _ = try store.joinTwins()
    _ = try store.getReady()
    sending.wake()
    try await wait { sending.isQuiet && store.unsent().isEmpty }
    expect(try server.lives["ada"]!.entries.count == 2 && server.lives["ada"]!.entries[bare]?.words == "From before." && store.photos().map(\.id) == [theirs] && store.photo(theirs)?.asset == "asset" && !server.changes.contains { $0.contains(gone) },
           "and what it had goes, once")
}

/// One that was taken off before its version was written down with that.
@MainActor
private func stepFive() async throws {
    let server = FakeServer(), place = Place(), id = server.put("ada", name: "Off", timing: then), said = server.put("ada", name: "Off too", words: "Since.", timing: then)
    try files.createDirectory(at: place.folder.appending(path: "Copies"), withIntermediateDirectories: true)
    do {
        let old = try Database(place.folder.appending(path: "line.sqlite"))
        for step in Store.steps.prefix(4) { try old.script(step) }
        try old.script("""
            PRAGMA user_version = 4;
            INSERT INTO account (only, person, email, is_in, asked_at, entries_next, photos_next, has_read) VALUES (1, 'ada', 'ada@example.com', 1, \(Date().timeIntervalSince1970), '\(server.version)', '\(server.version)', 1);
            INSERT INTO gone (kind, id, at, owner, seen) VALUES ('entry', '\(id)', '2027-01-01T00:00:00.000Z', 'ada', '\(Content.hashes(of: [Content(name: "Off", timing: then)]))'), ('entry', '\(said)', '2027-01-01T00:00:00.000Z', 'ada', '\(Content.hashes(of: [Content(name: "Off too", timing: then)]))');
            INSERT INTO unsent (kind, id) VALUES ('entry', '\(id)'), ('entry', '\(said)');
            """)
    }
    let (keys, store) = (FakeKeys(), try place.open())
    (keys.all, server.sessions, server.page) = (["ada": "a"], ["a": ada], 1000)
    let account = Account(store: store, server: server, keys: keys), sending = Sending(account: account, keys: keys)
    try store.agree("ada", true)
    sending.wake()
    try await wait { sending.isQuiet && store.unsent().isEmpty }
    account.refresh()
    try await settle(account)
    expect(try server.lives["ada"]!.entries[id] == nil && server.lives["ada"]!.entries[said] != nil && store.entries().map(\.words) == ["Since."], "taken off on a phone from before, it goes, and what was written since comes back")
}

/// What the account has can be fetched again, so it is not in the phone's backup, from the moment it arrives.
@MainActor
private func outOfBackup() async throws {
    // A Mac takes a moment to set the mark (BackupChecks.swift).
    func isOut(_ phone: Phone, _ should: Bool) async throws -> Bool {
        let photo = try phone.store.photos().first!.id
        for _ in 0..<30 where try phone.store.isLeftOut(copyOf: photo) != should { try await Task.sleep(for: .milliseconds(100)) }
        return try phone.store.isLeftOut(copyOf: photo) == should
    }
    let phone = try Phone()
    try await phone.signIn()
    try phone.shoot("x", size: 951)
    try phone.ready()
    let isIn = try await isOut(phone, false)
    try await phone.send()
    let isLeftOut = try await isOut(phone, true)
    expect(isIn && isLeftOut, "a small copy is in the phone's backup until the account has it")
    // Another phone was faster, and it is read before anything goes.
    let other = try Phone()
    try await other.signIn()
    try other.shoot("y", size: 952)
    try other.ready()
    let mine = try other.store.photos().first!
    _ = other.server.photo("ada", mine.id, on: other.server.put("ada", mine.entry, words: "y", timing: then))
    other.account.refresh()
    try await settle(other.account)
    let isRead = try await isOut(other, true)
    expect(isRead && other.server.changes.isEmpty, "also when that is known only from reading")
}

/// What they are told when they sign out.
@MainActor
private func waitingWhenOut() async throws {
    for (what, agrees, sends, says) in [("with something that did not go yet", true, false, .signedOutEarly), ("when all of it went", true, true, .signedOut), ("when they wanted nothing to go", false, false, .signedOut)] as [(String, Bool, Bool, Account.Says)] {
        let phone = try Phone()
        try await phone.signIn(agrees: agrees)
        try phone.shoot("Waits.", size: 960)
        if sends { try await phone.sync() }
        await phone.account.signOut()
        expect(try phone.account.says == says && phone.store.entries().count == (sends ? 0 : 1), "signed out \(what), they are told so")
    }
}
