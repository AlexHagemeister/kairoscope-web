import CoreText
import Foundation

// Where the phone and the web cross each other: what one does in the middle of what the other does. Each of these once lost something,
// doubled it, or left the two apart. After them come long runs of everything at once, by chance, with the same seeds each time.

private func year(_ n: Int) -> String { #"{"end":null,"start":{"about":false,"from":{"year":\#(1900 + n)},"v":1}}"# }
@MainActor private func said(_ phone: Phone) -> [String] { phone.life.entries.values.compactMap { $0.words ?? ($0.name.isEmpty ? nil : $0.name) }.sorted() }

@MainActor
func crossedChecks() async throws {
    try await theSamePhotoCameAndWent()
    try await neverConfirmed()
    try await takenOffBeforeItWent()
    try await asTheySawIt()
    try await writingOn()
    try await someoneElsesRows()
    try await olderAnswer()
    try await wordsForAPhoto()
    try await aPhotoOnItsWayThere()
    try await aPhotoThatCameAfterTheLastReading()
    try await joinedLater()
    try await halfSent()
    try await stopped()
    try await neverEmptyForLong()
    try await waitingForOne()
    try await unanswered()
    try await whereItIs()
    try await putAway()
    try await putAwayBesideICloud()
    try await opened()
    try await manyAtOnce()
}

@MainActor
private func theSamePhotoCameAndWent() async throws {
    for isLost in [false, true] {
        let phone = try Phone(waits: [3600]), server = phone.server
        try await phone.signIn()
        let bare = try phone.shoot(size: 901)
        try phone.ready()
        let id = PhotoID.alone(of: "ada", print: bare.file.print, nth: 0)
        try phone.store.say("", "So cold, and she laughed.", of: phone.store.entry(id)!)
        func comeAndGo() {
            _ = server.put("ada", id, timing: then)
            server.delete("ada", .entry, id)
        }
        if isLost {
            server.fails = [("save", false, .unreached)]
            try await phone.send()
            comeAndGo()
            try phone.restart()
        } else {
            var isFirst = true
            server.beforeChange = { what in
                guard isFirst, what.hasPrefix("save") else { return }
                isFirst = false
                comeAndGo()
            }
        }
        try await phone.sync()
        server.beforeChange = { _ in }
        try await phone.sync()
        expect(try phone.isOne() && said(phone) == ["So cold, and she laughed."] && phone.life.photos.count == 1, "words stay when another device put the same photo there and took it off, \(isLost ? "and no answer came" : "right before they arrive")")
    }
}

@MainActor
private func neverConfirmed() async throws {
    for isOnlyCopy in [false, true] {
        for isAtOnce in [false, true] {
            let phone = try Phone(waits: [3600]), server = phone.server
            try await phone.signIn()
            let mine = try phone.shoot("Words.", size: 901)
            if isOnlyCopy { try phone.store.database.script("UPDATE photos SET type = NULL, bytes = NULL, hash = NULL, print = NULL; DELETE FROM links;") }
            try phone.ready()
            var count = 0
            server.beforeChange = { [server] what in
                guard what.hasPrefix("add") else { return }
                count += 1
                guard count == 2 else { return }
                if isAtOnce { server.delete("ada", .entry, mine.entry) } else { server.fails = [("add", false, .unreached)] }
            }
            try await phone.send()
            server.beforeChange = { _ in }
            if !isAtOnce { server.delete("ada", .entry, mine.entry) }
            try phone.restart()
            for _ in 0..<2 { try await phone.sync() }
            expect(try phone.isOne() && phone.life.photos.count == 1 && phone.store.hasCopy(of: phone.life.photos.keys.first!),
                   "a photo that the account never confirmed goes on by itself when its moment was deleted \(isAtOnce ? "before the last answer" : "there")\(isOnlyCopy ? ", also where its small copy is all there is" : "")")
        }
    }
}

@MainActor
private func takenOffBeforeItWent() async throws {
    let server = FakeServer(), phone = try Phone(server), file = PhotoFile(jpeg(901, 1200))!
    try await phone.signIn()
    try phone.shoot(size: 901)
    try phone.ready()
    let id = PhotoID.alone(of: "ada", print: file.print, nth: 0), photo = PhotoID.photo(of: "ada", on: id, hash: file.hash, nth: 0)
    try phone.store.remove(entry: id)
    try await phone.sync()
    expect(server.changes.isEmpty, "a photo that was taken off before it went is not mentioned there")
    let other = try Phone(server)
    try await other.signIn()
    try other.shoot(size: 901)
    try await other.sync()
    try await phone.sync()
    expect(try phone.isOne() && phone.store.photo(photo) != nil, "and comes when another device puts the same one there")

    // A phone where it was left that way.
    let old = try Phone(server)
    try await old.signIn()
    try old.store.database.script("""
        PRAGMA user_version = 5;
        PRAGMA foreign_keys = ON;
        DELETE FROM photos WHERE id = '\(photo)'; DELETE FROM entries WHERE id = '\(id)';
        INSERT INTO gone (kind, id, at, owner, version, is_told) VALUES ('entry', '\(id)', '', 'ada', NULL, 0), ('photo', '\(photo)', '', 'ada', NULL, 0);
        """)
    let (told, waiting, its) = (server.put("ada", name: "Told", timing: then), server.put("ada", name: "Waits", timing: then), newID())
    try await old.read()
    expect(try !old.isOne(), "on a phone from before that one is missing")
    try old.store.remove(entry: told)
    try await old.sync()
    try old.store.remove(entry: waiting)
    try old.store.database.run("INSERT INTO gone (kind, id, at, owner, is_told, entry) VALUES ('photo', ?, '', 'ada', 0, ?)", .text(String(its.prefix(14)) + "8" + its.dropFirst(15)), .text(waiting))
    try old.store.database.script("PRAGMA user_version = 5")
    try old.restart()
    expect(try old.store.isGone(.entry, told) && old.store.isGone(.entry, waiting) && old.store.isGone(.photo, String(its.prefix(14)) + "8" + its.dropFirst(15)) && !old.store.isGone(.photo, photo), "and the next version keeps every end but that one")
    try await old.sync()
    expect(try old.isOne() && old.store.photo(photo) != nil && server.lives["ada"]!.entries[waiting] == nil, "and reads it again")
}

@MainActor
private func asTheySawIt() async throws {
    let phone = try Phone(), (server, store) = (phone.server, phone.store)
    let ids = ["words", "photo", "date", "nothing"].map { server.put("ada", name: $0, timing: then) }
    let photos = ids.map { server.photo("ada", on: $0) }
    try await phone.signIn()
    let seen = try ids.map { id in try Seen(entry: store.entry(id)!, photos: Set(store.photos(of: id).map(\.id))) }
    // It is off the line, and can still be had back.
    _ = server.put("ada", ids[0], name: "words", words: "New.", timing: then)
    let new = server.photo("ada", on: ids[1])
    _ = server.put("ada", ids[2], name: "date", timing: timing)
    try await phone.sync()
    let went = try zip(ids, seen).map { try store.remove(entry: $0, seen: $1) }
    expect(went == [false, false, true, true], "what got words or a photo after they said that it can go stays, and another date is no reason")
    try await phone.sync()
    expect(try phone.isOne() && Set(phone.life.entries.keys) == Set(ids.prefix(2)) && store.entry(ids[0])?.words == "New." && store.photo(new) != nil && store.photo(photos[0]) != nil, "on both sides, and whole")
}

@MainActor
private func writingOn() async throws {
    let phone = try Phone(), id = phone.server.put("ada", name: "Open", words: "Base.", timing: then)
    try await phone.signIn()
    var was = phone.store.entry(id)!
    _ = phone.server.put("ada", id, name: "Open", words: "From the web.", timing: then)
    try await phone.sync()
    // They see only their own words, and leave the field several times.
    for words in ["Base. One.", "Base. One. Two.", "Base. One. Two. Three."] {
        try phone.store.say("Open", words, of: was)
        was.words = words
    }
    expect(phone.store.entry(id)?.words == "From the web. One. Two. Three.", "writing on after words came from the web does not say any of it twice")
    try phone.store.say("Open", nil, of: was)
    expect(phone.store.entry(id)?.words == "From the web.", "and what they erase then is only theirs")
}

@MainActor
private func someoneElsesRows() async throws {
    let phone = try Phone(), server = phone.server
    server.sessions["b"] = ben
    let id = server.put("ada", name: "River", words: "Cold.", timing: then), bare = server.put("ada", timing: then)
    _ = server.photo("ada", on: bare)
    try await phone.signIn()
    try phone.store.put(Entry(id: id, name: "River", words: "Warm.", timing: then))
    try phone.store.put(Entry(id: bare, timing: year(50)))
    await phone.account.signOut()
    try await signIn(phone.account, "b")
    try phone.store.agree("ben", true)
    _ = server.put("ben", name: "Ben's", timing: then)
    server.hasLostPlace = true
    try await phone.read()
    server.hasLostPlace = false
    try await phone.sync()
    expect(server.lives["ben"]!.entries.values.map(\.name) == ["Ben's"], "reading all of it again for one person leaves alone what another has here")
    await phone.account.signOut()
    server.sessions["a"] = ada
    try await phone.signIn(agrees: nil)
    for _ in 0..<2 { try await phone.sync() }
    expect(try phone.isOne() && phone.life.entries.count == 2 && phone.life.entries[id]?.words == "Warm." && Given.isSame(phone.life.entries[bare]!.timing, year(50)), "and that goes, as it was changed, when they are back")
}

@MainActor
private func olderAnswer() async throws {
    let phone = try Phone(), (server, store) = (phone.server, phone.store), id = phone.server.put("ada", name: "N", words: "One.", timing: then), who = Sender(person: "ada", token: "a")
    try await phone.signIn()
    try store.put(Entry(id: id, name: "N", words: "One.\n\nTwo.", timing: then))
    try phone.ready()
    guard let work = try store.nextWork(of: "ada"), case .save(_, let content, let version, let turn) = work, try store.trying(work, of: "ada"), case .saved(let answer) = try await server.save(id, content, version: version, who) else { return expect(false, "a change goes") }
    _ = server.put("ada", id, name: "N", words: "Two.", timing: then)
    try await phone.read()
    try store.wasSaved(content, turn, as: answer, of: "ada")
    for _ in 0..<2 { try await phone.sync() }
    expect(try phone.isOne(), "an answer that comes after a later reading does not end what that left to send")
}

@MainActor
private func wordsForAPhoto() async throws {
    // The words go, and the photo that is to stand there cannot go yet.
    let phone = try Phone(), (server, store) = (phone.server, phone.store), id = phone.server.put("ada", name: "Old words", timing: then)
    try await phone.signIn()
    let (photo, data) = (newID(), jpeg(911, 1200))
    try store.put(Photo(id: photo, entry: id, taken: taken, ratio: 0.75, asset: "in iCloud"))
    try store.put(copy: PhotoFile.small(data)!, of: photo)
    try store.put(Entry(id: id, timing: then))
    try await phone.sync()
    expect(server.changes.isEmpty && !phone.sending.isStuck, "words that went for a photo wait for it")
    try store.put(PhotoFile(data)!, of: photo)
    try await phone.sync()
    expect(try phone.isOne() && phone.life.photos.count == 1 && phone.life.entries[id]?.name == "" && !phone.sending.isStuck, "and go with it")

    // The photo that they went for is deleted there, before they arrive.
    for isDated in [false, true] {
        let id = server.put("ada", name: "Kept", words: "All of it.", timing: then), its = server.photo("ada", on: id)
        try await phone.sync()
        try store.put(Entry(id: id, timing: isDated ? timing : then))
        server.beforeChange = { [server] what in if what.hasPrefix("save"), server.lives["ada"]!.photos[its] != nil { server.delete("ada", .photo, its) } }
        try phone.ready()
        try await phone.send()
        server.beforeChange = { _ in }
        try phone.restart()
        for _ in 0..<2 { try await phone.sync() }
        expect(try phone.isOne() && phone.life.entries[id].map(Content.init) == Content(name: "Kept", words: "All of it.", timing: isDated ? timing : then) && !phone.sending.isStuck, "where nothing would be left of it, what it said there stands again\(isDated ? ", at the date from here" : "")")
    }
}

@MainActor
private func aPhotoOnItsWayThere() async throws {
    let phone = try Phone(waitsOfOne: [0.1, 3600]), server = phone.server, id = phone.server.put("ada", name: "N", words: "One.", timing: then), photo = newID()
    try await phone.signIn()
    server.uploading[photo] = (TheirPhoto(id: photo, entry: id, version: 0), true, false)
    try phone.store.remove(entry: id)
    try await phone.sync()
    expect(server.uploading.count == 1 && phone.life.entries[id] != nil && !phone.sending.isStuck, "an entry does not go while a photo is on its way to it there")
    server.uploading = [:]
    _ = server.photo("ada", photo, on: id)
    try await phone.sync()
    try await phone.sync()
    expect(try phone.isOne() && phone.store.entry(id)?.words == "One." && phone.store.photo(photo) != nil, "and once it is there, they see both again")
    // It never comes.
    let other = server.put("ada", name: "M", timing: then)
    try await phone.sync()
    server.uploading[newID()] = (TheirPhoto(id: newID(), entry: other, version: 0), true, false)
    try phone.store.remove(entry: other)
    try await phone.sync()
    server.uploading = [:]
    try await wait { phone.life.entries[other] == nil }
    try await wait { phone.sending.isQuiet }
    expect(try phone.isOne(), "and if it never comes, the entry goes later")
    // One that another device sends whole is not ended from here.
    let mine = try phone.shoot("Mine.", size: 912)
    let its = PhotoID.photo(of: "ada", on: mine.entry, hash: mine.file.hash, nth: 0)
    server.uploading[its] = (TheirPhoto(id: its, entry: mine.entry, version: 0), true, false)
    try await phone.sync()
    try phone.store.remove(entry: mine.entry)
    try await phone.sync()
    expect(server.uploading[its] != nil && !server.changes.contains("delete photo \(its)"), "nor is an upload that another device began ended from here")
}

/// The phone was told to wait, read meanwhile, and the photo got there after that.
@MainActor
private func aPhotoThatCameAfterTheLastReading() async throws {
    let phone = try Phone(waits: [3600], waitsOfOne: [0.4, 3600]), server = phone.server, id = server.put("ada", name: "N", words: "One.", timing: then), photo = newID()
    try await phone.signIn()
    server.uploading[photo] = (TheirPhoto(id: photo, entry: id, version: 0), true, false)
    try phone.store.remove(entry: id)
    phone.sending.wake()
    try await Task.sleep(for: .milliseconds(100))
    try await phone.read()
    server.uploading = [:]
    _ = server.photo("ada", photo, on: id)
    try await Task.sleep(for: .milliseconds(600))
    try await phone.sync()
    expect(try phone.life.photos[photo] != nil && phone.isOne() && phone.store.photo(photo) != nil, "a photo that got there after the last reading keeps its moment")
}

/// The account has the same photo by itself, and joining the two fails once.
@MainActor
private func joinedLater() async throws {
    let phone = try Phone(waits: [3600]), server = phone.server
    try await phone.signIn()
    let mine = try phone.shoot(size: 907), (file, print) = (mine.file, mine.file.print)
    let bare = server.put("ada", PhotoID.alone(of: "ada", print: print, nth: 0), timing: then)
    _ = server.photo("ada", PhotoID.photo(of: "ada", on: bare, hash: file.hash, nth: 0), on: bare) { ($0.type, $0.bytes, $0.width, $0.height, $0.taken) = (file.type!, file.bytes, file.width, file.height, taken) }
    try phone.restart(diesAt: "before one becomes the account's")
    for _ in 0..<2 { try await phone.sync() }
    expect(try phone.isOne() && phone.life.entries.count == 1 && phone.life.photos.count == 1, "a photo that could not be joined at once is not sent beside the account's")
}

/// This phone began to send a photo, and its moment was taken off here, and got new words elsewhere.
@MainActor
private func halfSent() async throws {
    for hasArrived in [false, true] {
        let server = FakeServer(), phones = [try Phone(server, waits: [3600], waitsOfOne: [0.1, 3600]), try Phone(server, waits: [3600], waitsOfOne: [0.1, 3600])], (one, other) = (phones[0], phones[1])
        let id = server.put("ada", name: "N", words: "One.", timing: then)
        for phone in phones { try await phone.signIn() }
        try one.shoot(size: 903, on: id)
        try one.ready()
        var count = 0
        server.beforeChange = { [server] what in
            count += what.hasPrefix("add") ? 1 : 0
            if what.hasPrefix(hasArrived ? "add" : "upload"), count == (hasArrived ? 2 : 1) { server.fails = [(hasArrived ? "add" : "upload", hasArrived, .unreached)] }
        }
        try await one.send()
        server.beforeChange = { _ in }
        try one.restart()
        try one.store.remove(entry: id)
        _ = server.put("ada", id, name: "N", words: "One. Two.", timing: then)
        for _ in 0..<2 { try await one.sync() }
        expect(try one.isOne() && one.store.entry(id)?.words == "One. Two." && server.uploading.isEmpty && one.life.photos.count == (hasArrived ? 1 : 0),
               hasArrived ? "a moment that is back has the photo that had arrived unheard" : "a moment that is back does not wait for a photo that this phone gave up")
        try await other.sync()
        try other.store.remove(entry: id)
        for _ in 0..<2 { try await other.sync() }
        try await one.sync()
        expect(try one.isOne() && other.isOne() && one.life.entries.isEmpty, "and another device can take it off at once")
    }
    // One that gave up for good, and never says so.
    let phone = try Phone(waitsOfOne: [0.1, 3600]), id = phone.server.put("ada", name: "N", timing: then), its = newID()
    try await phone.signIn()
    _ = try await phone.server.add(PhotoToSend(id: its, entry: id, place: 1, taken: nil, type: "image/jpeg", bytes: 1, width: 3, height: 4, libraryId: nil), smallBytes: 1, Sender(person: "ada", token: "a"))
    phone.server.expects = 0.3
    try phone.store.remove(entry: id)
    try await phone.sync()
    let waited = phone.life.entries[id] != nil
    try await Task.sleep(for: .milliseconds(300))
    try phone.restart()
    try await phone.sync()
    expect(try waited && phone.isOne() && phone.life.entries.isEmpty, "an upload that nobody goes on with holds up the end of its entry for an hour, and no longer")
}

@MainActor
private func stopped() async throws {
    for step in ["add", "upload"] {
        let phone = try Phone()
        try await phone.signIn()
        try phone.shoot("x", size: 901)
        try phone.ready()
        phone.server.beforeChange = { [store = phone.store] what in if what.hasPrefix(step) { try! store.agree("ada", false) } }
        try await phone.send()
        expect(phone.server.changes.last!.hasPrefix(step) && phone.life.photos.isEmpty && !phone.sending.isStuck, "\"stop\" stops what is on its way too, after the \(step)")
        phone.server.beforeChange = { _ in }
        try phone.store.agree("ada", true)
        try await phone.sync()
        expect(try phone.isOne() && phone.life.photos.count == 1, "and it goes on from there after another yes")
    }
}

@MainActor
private func neverEmptyForLong() async throws {
    let phone = try Phone(), server = phone.server
    try await phone.signIn()
    for size in 901...904 { try phone.shoot(size: size) }
    for words in ["One", "Two"] { try phone.store.put(Entry(id: newID(), words: words, timing: then)) }
    let broken = try phone.shoot(size: 905)
    try phone.ready()
    let copy = try phone.store.photos().first { try phone.store.database.rows("SELECT bytes FROM photos WHERE id = ?", .text($0.id)) { $0.whole(0) }.first == broken.file.bytes }!
    phone.store.erase(copyOf: copy.id)
    var most = 0, before = Set<String>()
    server.beforeChange = { [server] what in
        let life = server.lives["ada"] ?? Life()
        let empty = Set(life.entries.values.filter { one in Content(one).isBare && !life.photos.values.contains { $0.entry == one.id } }.map(\.id))
        // Its photo is what comes right after it: the place for it, the file, and then the photo itself.
        if !empty.isEmpty, what.hasPrefix("save") || what.hasPrefix("delete") { most = max(most, empty.count) }
        before = empty
    }
    try await phone.send()
    server.beforeChange = { _ in }
    expect(most == 0 && before.count <= 1 && phone.life.entries.count == 6 && phone.life.photos.count == 4, "a moment that is only a photo goes together with it, and not at all while its small copy cannot be read")
}

@MainActor
private func waitingForOne() async throws {
    // It waits for another device, and is settled by a reading.
    let phone = try Phone(waitsOfOne: [0.2, 3600]), server = phone.server
    try await phone.signIn()
    let mine = try phone.shoot("Mine."), id = PhotoID.photo(of: "ada", on: mine.entry, hash: mine.file.hash, nth: 0)
    server.uploading[id] = (TheirPhoto(id: id, entry: mine.entry, version: 0), true, false)
    try phone.ready()
    phone.sending.wake()
    try await wait { server.changes.contains("add \(id)") }
    server.uploading[id] = nil
    _ = server.photo("ada", id, on: mine.entry) { $0.libraryId = "cloud" }
    try await phone.read()
    expect(phone.store.unsent().isEmpty, "a photo that another device had begun is there")
    try await Task.sleep(for: .milliseconds(400))
    expect(phone.sending.isAsleep, "and then nothing waits for it any more")

    // Refused, and gone in another way.
    let (bad, other) = (newID(), newID())
    for id in [bad, other] { try phone.store.put(Entry(id: id, name: "refuse \(id)", timing: then)) }
    try await phone.sync()
    expect(phone.sending.stuck == [bad, other], "what was refused is known by name")
    try phone.store.remove(entry: bad)
    try await phone.sync()
    expect(phone.sending.stuck == [other], "one that was taken off is not said to be stuck")
    try phone.store.remove(entry: other)
    try await phone.sync()
    expect(!phone.sending.isStuck, "nor is anything when the last one went")
    let dated = server.put("ada", name: "refuse this", timing: then)
    try await phone.sync()
    try phone.store.put(Entry(id: dated, name: "refuse this", timing: timing))
    try await phone.sync()
    let wasStuck = phone.sending.isStuck
    server.delete("ada", .entry, dated)
    try await phone.sync()
    expect(try wasStuck && !phone.sending.isStuck && phone.isOne(), "nor when a reading settled it")
}

@MainActor
private func unanswered() async throws {
    let phone = try Phone(waits: [0.005], waitsOfOne: [0.02, 0.02, 0.02, 3600]), bad = newID()
    try await phone.signIn()
    try phone.store.put(Entry(id: bad, words: "Bad", timing: then))
    for i in 0..<4 { try phone.store.put(Entry(id: newID(), words: "Good \(i)", timing: then)) }
    phone.server.fails = (0..<1000).map { _ in ("save \(bad)", false, .unavailable) }
    try phone.ready()
    phone.sending.wake()
    try await wait { phone.life.entries.count == 4 }
    expect(phone.life.entries.count == 4 && !phone.sending.isStuck, "one that the server never answers for does not hold up the others")
    try await wait { phone.sending.isStuck }
    expect(phone.sending.stuck == [bad] && phone.server.changes.count < 20, "and is said to be stuck after a while: \(phone.server.changes.count)")
    phone.server.fails = []
    try phone.store.put(Entry(id: bad, words: "Better", timing: then))
    try await phone.sync()
    try await wait { try phone.isOne() && !phone.sending.isStuck }
    expect(try phone.isOne() && !phone.sending.isStuck, "until it goes")
}

@MainActor
private func whereItIs() async throws {
    let phone = try Phone(), shelf = FakeShelf(), keeper = Keeper(store: phone.store, shelf: shelf)
    try await phone.signIn()
    let one = { (asset: String?, name: String?, isTheirs: Bool) in Photo(id: newID(), entry: "", ratio: 1, asset: asset, libraryId: name, isFromAccount: isTheirs) }
    shelf.has["A"] = jpeg()
    expect(keeper.whereabouts(of: one("A", "a", true)) == .library && keeper.whereabouts(of: one("A", nil, false)) == .library, "a photo stays in the library when it is there just now")
    expect(keeper.whereabouts(of: one("B", nil, false)) == .nowhereElse && keeper.whereabouts(of: one(nil, nil, false)) == .nowhereElse, "one that they deleted there, or that never got there, is nowhere else")
    expect(keeper.whereabouts(of: one(nil, nil, true)) == .notKnown && keeper.whereabouts(of: one(nil, "b", true)) == .notKnown && keeper.whereabouts(of: one("B", "b", false)) == .notKnown, "a link from the account that was not found here is not said to stay")
    shelf.isLimited = true
    expect(keeper.whereabouts(of: one("B", nil, false)) == .notKnown, "nor is one that they do not let Kairoscope see said to be nowhere")
    (shelf.isLimited, shelf.isAllowed) = (false, false)
    expect(keeper.whereabouts(of: one("A", nil, false)) == .notKnown, "nor is anything said of a library that is closed")
    // Sent as its small copy, since the original is gone.
    shelf.isAllowed = true
    let (photo, entry) = (newID(), newID())
    try phone.store.put(Entry(id: entry, timing: then), Photo(id: photo, entry: entry, taken: taken, ratio: 0.75, asset: "C"))
    try phone.store.put(copy: PhotoFile.small(jpeg())!, of: photo)
    await keeper.lookUp()
    let before = keeper.whereabouts(of: phone.store.photo(photo)!)
    try await phone.sync()
    let after = keeper.whereabouts(of: try phone.store.photos()[0])
    expect(before == .nowhereElse && after == .nowhereElse, "one whose original is gone is nowhere else after it was sent, too")
}

/// A shot, and then the phone is put away at once.
@MainActor
private func putAway() async throws {
    let phone = try Phone(), shelf = FakeShelf(), keeper = Keeper(store: phone.store, shelf: shelf)
    try await phone.signIn()
    shelf.takes = 0.3
    let (photo, entry, data) = (newID(), newID(), jpeg(930, 1200))
    _ = keeper.began(photo, at: Date(), Entry(id: entry, timing: then), Photo(id: photo, entry: entry, taken: taken, ratio: 0.75))
    Task {
        await keeper.came(photo, Shot(data: data, isProxy: false, at: Date()))
        _ = await keeper.keep(photo)
        await keeper.lookUp()
    }
    await phone.sending.finishAll(within: 10, isAtWork: { keeper.isAtWork }) {
        do { try phone.ready() } catch { return false }
        return true
    }
    expect(try phone.isOne() && phone.life.entries.count == 1 && phone.life.photos.values.first?.bytes == data.count, "a shot goes when the phone is put away right after it, though nothing was being sent yet")
    // It was asleep over something, and goes on at once.

    let waits = try phone.shoot("Waits.", size: 931), id = PhotoID.photo(of: "ada", on: waits.entry, hash: waits.file.hash, nth: 0)
    phone.server.uploading[id] = (TheirPhoto(id: id, entry: waits.entry, version: 0), true, false)
    try await phone.sync()
    try phone.store.put(Entry(id: newID(), words: "More.", timing: then))
    try phone.ready()
    await phone.sending.finish(within: 5)
    expect(phone.life.entries.values.contains { $0.words == "More." }, "also when it was asleep over another thing")
}

/// The original of one is only in iCloud, and takes longer than the phone gives.
@MainActor
private func putAwayBesideICloud() async throws {
    for isAtItAlready in [false, true] {
        let phone = try Phone(), shelf = FakeShelf(), keeper = Keeper(store: phone.store, shelf: shelf), away = newID(), start = ContinuousClock.now
        try await phone.signIn()
        (keeper.isFree, shelf.fetches, shelf.inCloud, shelf.has) = (true, 1.5, ["away"], ["away": jpeg(940, 1200), "here": jpeg(941, 1200)])
        for (asset, entry) in [("away", away), ("here", newID())] {
            let photo = newID()
            try phone.store.put(Entry(id: entry, timing: then), Photo(id: photo, entry: entry, taken: taken, ratio: 0.75, asset: asset))
            try phone.store.put(copy: PhotoFile.small(shelf.has[asset]!)!, of: photo)
        }
        if isAtItAlready {
            Task { await keeper.lookUp() }
            try await Task.sleep(for: .milliseconds(200))
        }
        var wentAt: Duration?
        phone.server.beforeChange = { if $0.hasPrefix("save"), wentAt == nil { wentAt = ContinuousClock.now - start } }
        await phone.sending.finishAll(within: 10, isAtWork: { keeper.isAtWork }, getReady: {
            await keeper.lookUp(mayWait: false)
            do { try phone.ready() } catch { return false }
            return true
        }, fetch: { await keeper.lookUp() })
        expect(wentAt.map { $0 < .seconds(1) } == true, "put away, what is ready goes before an original from iCloud is waited for\(isAtItAlready ? ", also when that had begun" : "")")
        if !isAtItAlready { expect(try phone.isOne() && phone.life.photos.count == 2, "and the one from iCloud goes after it, if there is still time") }
    }
}

/// What is new is read when a moment is opened.
@MainActor
private func opened() async throws {
    let phone = try Phone(), (server, account) = (phone.server, phone.account), id = server.put("ada", name: "N", words: "One.", timing: then)
    try await phone.signIn()
    _ = server.put("ada", id, name: "N", words: "Two.", timing: then)
    let before = server.count("entry")
    account.lookAgain()
    try await settle(account)
    expect(server.count("entry") == before && phone.store.entry(id)?.words == "One.", "a moment that is opened right after a reading is not read again")
    try await Task.sleep(for: .milliseconds(250))
    for _ in 0..<5 { account.lookAgain(after: 0.2) }
    try await settle(account)
    expect(server.count("entry") == before + 1 && phone.store.entry(id)?.words == "Two.", "and later it is, once")
    server.problem = .unreached
    try await Task.sleep(for: .milliseconds(250))
    let asked = server.count("entry")
    for _ in 0..<5 {
        account.lookAgain(after: 0.2)
        try await settle(account)
    }
    expect(server.count("entry") == asked + 1, "also without a connection it is asked no more often")
}

/// Both answers to the one question are on the screen, on every phone that the app runs on.
func questionChecks(_ fonts: URL) {
    let faces = Typefaces(folder: fonts)
    for (phone, width, height, foot, isLow) in [("SE", 375, 667, 0, true), ("13 mini", 375, 812, 34, true), ("17e", 390, 844, 34, false), ("18 Pro Max", 440, 956, 34, false)] as [(String, CGFloat, CGFloat, CGFloat, Bool)] {
        let w = Question.width(in: width), lines = { (text: String, size: CGFloat, weight: Int) -> Int in
            let words = CTFramesetterCreateWithAttributedString(NSAttributedString(string: text, attributes: [NSAttributedString.Key(kCTFontAttributeName as String): faces.font("Cormorant", size, weight: weight)]))
            let frame = CTFramesetterCreateFrame(words, CFRange(), CGPath(rect: CGRect(x: 0, y: 0, width: w, height: 1000), transform: nil), nil)
            return CFArrayGetCount(CTFrameGetLines(frame))
        }
        // Where the line ends (LineView.underHome), and what the phone keeps at its foot.
        let room = height / 2 - (7 + min(65, height * 0.087)) - 24 - foot, plan = Question.fitting(room, lines)
        expect(plan.height(lines) <= room && plan.answer >= 44 && (plan.answer == 48) != isLow, "on an iPhone \(phone) both answers are in sight: \(plan.height(lines)) of \(room)")
    }
}

// MARK: everything at once

/// 20 of them take a few seconds. For more: KAIROSCOPE_RUNS=2000 mac/check.sh <folder>, from KAIROSCOPE_SEED on. One by itself is told step by step.
@MainActor
func manyAtOnce() async throws {
    let asked = { ProcessInfo.processInfo.environment[$0].flatMap(Int.init) }
    let (count, from) = (asked("KAIROSCOPE_RUNS") ?? 20, asked("KAIROSCOPE_SEED") ?? 0)
    var bad: [String] = []
    for seed in from..<from + count { do { if let what = try await run(seed, trace: count == 1) { bad.append("seed \(seed): \(what)") } } catch { bad.append("seed \(seed) threw \(error)") } }
    for one in bad.prefix(8) { print("      ", one) }
    expect(bad.isEmpty, "two phones and the web, with everything by chance, \(count) times: nothing is lost or doubled, and all three say the same\(bad.isEmpty ? "" : " (not \(bad.count) times)")")
}

/// IDs are new in each run, so this is what they are picked by.
private func order(_ name: String, _ words: String?, _ timing: String) -> String { "\(name)|\(words ?? "")|\(timing.filter(\.isNumber))" }
/// The same numbers from the same seed each time.
private struct Dice: RandomNumberGenerator {
    var state: UInt64
    mutating func next() -> UInt64 {
        state &+= 0x9E3779B97F4A7C15
        var z = state
        z = (z ^ (z >> 30)) &* 0xBF58476D1CE4E5B9
        z = (z ^ (z >> 27)) &* 0x94D049BB133111EB
        return z ^ (z >> 31)
    }
}
@MainActor private func run(_ seed: Int, trace: Bool = false) async throws -> String? {
    var r = Dice(state: UInt64(seed) &* 7919)
    let server = FakeServer(); let ps = [try Phone(server, waits: [3600]), try Phone(server, waits: [3600])]
    for p in ps { try await p.signIn() }
    var n = 0, alive = Set<String>(), shots = Set<Int>(), log: [String] = []
    func tok() -> String { n += 1; return "t\(n)x" }
    func toks(_ name: String, _ words: String?) -> [String] { (name + " " + (words ?? "")).split { !$0.isLetter && !$0.isNumber }.map(String.init) }
    func bytes(_ size: Int) -> Int { jpeg(size, 1200).count }
    var size: [Int: Int] = [:]; for s in 901...906 { size[s] = s }
    func note(_ s: String) { log.append(s); if trace { print("   ", s) } }
    func sizeOf(_ p: Phone, _ photo: String) throws -> Int? { try p.store.database.rows("SELECT coalesce(width, 0) FROM photos WHERE id = ?", .text(photo)) { $0.whole(0) }.first.flatMap { $0 }.flatMap { size[$0] } }
    let steps = ["while it gets its ID", "before it has its ID", "before the copy under its old ID is erased", "before the answer is written down", "in the middle of a page", "before the place is written down", "after a page", "before one becomes the account's", "while one becomes the account's", "before the copy under its old name is erased"]
    for _ in 0..<Int.random(in: 8...40, using: &r) {
        let i = Int.random(in: 0...1, using: &r), p = ps[i]
        let mine = try p.store.entries().filter { e in try !e.isBare || !p.store.photos(of: e.id).isEmpty }.sorted { order($0.name, $0.words, $0.timing) < order($1.name, $1.words, $1.timing) }
        switch Int.random(in: 0..<18, using: &r) {
        case 0: let t = tok(); alive.insert(t); try p.store.put(Entry(id: newID(), words: t, timing: year(n))); note("p\(i) new \(t)")
        case 1: let s = Int.random(in: 901...906, using: &r)
            if try p.store.photos().contains(where: { try sizeOf(p, $0.id) == s }) { break }
            shots.insert(s)
            try p.shoot(size: s); note("p\(i) bare \(s)")
        case 2: let s = Int.random(in: 901...906, using: &r)
            if try p.store.photos().contains(where: { try sizeOf(p, $0.id) == s }) { break }
            shots.insert(s); let t = tok(); alive.insert(t); try p.shoot(t, size: s); note("p\(i) shot \(s) \(t)")
        case 3, 4: guard let e = mine.randomElement(using: &r) else { break }
            let t = tok(); alive.insert(t); try p.store.say(e.name, (e.words.map { $0 + " " } ?? "") + t, of: e); note("p\(i) words \(e.id.prefix(5)) +\(t)")
        case 5: guard let e = mine.randomElement(using: &r) else { break }
            let t = tok(); alive.insert(t); try p.store.say((e.name.isEmpty ? "" : e.name + " ") + t, e.words, of: e); note("p\(i) title \(e.id.prefix(5)) +\(t)")
        case 6: guard var e = mine.randomElement(using: &r) else { break }
            e.timing = year(Int.random(in: 0...90, using: &r)); try p.store.put(e); note("p\(i) date \(e.id.prefix(5))")
        case 7: guard let e = mine.randomElement(using: &r) else { break }
            for t in toks(e.name, e.words) { alive.remove(t) }
            for ph in try p.store.photos(of: e.id) { if let s = try sizeOf(p, ph.id) { shots.remove(s) } }
            try p.store.remove(entry: e.id); note("p\(i) off \(e.id.prefix(5)) \(e.name)|\(e.words ?? "")")
        case 8: // the web edits
            guard let e = server.lives["ada"]?.entries.values.sorted(by: { order($0.name, $0.words, $0.timing) < order($1.name, $1.words, $1.timing) }).randomElement(using: &r) else { break }
            let t = tok(); alive.insert(t); _ = server.put("ada", e.id, name: e.name, words: (e.words.map { $0 + " " } ?? "") + t, timing: e.timing); note("web words \(e.id.prefix(5)) +\(t)")
        case 9: guard let e = server.lives["ada"]?.entries.values.sorted(by: { order($0.name, $0.words, $0.timing) < order($1.name, $1.words, $1.timing) }).randomElement(using: &r) else { break }
            for t in toks(e.name, e.words) { alive.remove(t) }
            for ph in server.lives["ada"]!.photos.values where ph.entry == e.id { if let s = size[ph.width] { shots.remove(s) } }
            server.delete("ada", .entry, e.id); note("web off \(e.id.prefix(5)) \(e.name)|\(e.words ?? "")")
        case 10: let kind = ["save", "add", "upload", "delete", "if-empty", "name"].randomElement(using: &r)!, done = Bool.random(using: &r)
            server.fails = [(kind, done, .unreached)]; note("p\(i) sync, \(kind) fails done=\(done)")
            try await p.sync(); server.fails = []; try p.restart()
        case 11: let s = steps.randomElement(using: &r)!, k = Int.random(in: 1...4, using: &r); note("p\(i) dies \(s) \(k)")
            try p.restart(diesAt: s, times: k); p.account.refresh(); try await settle(p.account)
            do { try p.ready(); p.sending.wake(); try await Task.sleep(for: .milliseconds(15)) } catch {}
            // It is not really dead here, and may still be in the middle of something.
            try await wait { p.sending.isQuiet && p.account.isQuiet }
            try p.restart()
        case 16: let s = Int.random(in: 901...906, using: &r), f = PhotoFile(jpeg(s, 1200))!, life = server.lives["ada"] ?? Life()
            if life.photos.values.contains(where: { $0.width == s }) { break }
            var k = 0; while life.gone.contains(where: { $0.id == PhotoID.alone(of: "ada", print: f.print, nth: k) }) || life.entries[PhotoID.alone(of: "ada", print: f.print, nth: k)].map({ one in !Content(one).isBare || life.photos.values.contains { $0.entry == one.id } }) == true { k += 1 }
            let e = PhotoID.alone(of: "ada", print: f.print, nth: k); shots.insert(s)
            _ = server.put("ada", e, timing: then); _ = server.photo("ada", PhotoID.photo(of: "ada", on: e, hash: f.hash, nth: 0), on: e) { ($0.type, $0.bytes, $0.width, $0.height, $0.taken) = (f.type!, f.bytes, f.width, f.height, taken) }
            note("web bare \(s) \(e.prefix(5))")
        case 17: note("p\(i) reads"); p.account.refresh(); try await settle(p.account)
        case 12: try p.ready(); note("p\(i) ready")
        default: note("p\(i) sync"); try await p.sync(); try p.restart()
        }
        if !server.fails.isEmpty { server.fails = [] }
    }
    for _ in 0..<5 { for p in ps { try p.restart(); try await p.sync() } }
    let life = server.lives["ada"] ?? Life(); var bad: [String] = []
    let all = life.entries.values.flatMap { toks($0.name, $0.words) }
    let lost = alive.subtracting(all); if !lost.isEmpty { bad.append("LOST words \(lost.sorted())") }
    let have = Set(life.photos.values.compactMap { size[$0.width] }); let gone = shots.subtracting(have); if !gone.isEmpty { bad.append("LOST photos \(gone)") }
    for (i, p) in ps.enumerated() where try !p.isOne() { bad.append("APART p\(i): \(said(p))") }
    for one in life.entries.values where Set(toks(one.name, one.words)).count != toks(one.name, one.words).count { bad.append("DOUBLE in one moment: \(one.name)|\(one.words ?? "")") }
    // Deleted there while both phones wrote in it, it goes on as a moment of each.
    let dup = Dictionary(grouping: all, by: { $0 }).filter { $0.value.count > 3 }.keys; if !dup.isEmpty { bad.append("DOUBLE words \(dup.sorted())") }
    let bare = Dictionary(grouping: life.photos.values.filter { Content(life.entries[$0.entry]!).isBare }, by: \.width).filter { $0.value.count > 1 }; if !bare.isEmpty { bad.append("DOUBLE bare photos \(bare.keys.compactMap { size[$0] })") }
    return bad.isEmpty ? nil : bad.joined(separator: "\n      ") + (trace ? "" : "\n      " + log.joined(separator: ", "))
}
