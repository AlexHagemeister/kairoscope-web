import CoreGraphics
import Foundation

// Several photos at once, with everything that can come in between (Keeping/Bringing.swift, Keeping/Batch.swift): signing in and out,
// another ID for the moment they go on, the same photo twice, and a question that is about some of those that wait.

/// A phone and its library, with what brings the photos there, and what the line heard of that.
@MainActor private final class Hands {
    let phone: Phone, shelf = FakeShelf()
    private(set) var keeper: Keeper, bringing: Bringing
    var came: [Landed] = [], over: [String: Bringing.Going] = [:]
    init(_ phone: Phone) {
        self.phone = phone
        keeper = Keeper(store: phone.store, shelf: shelf)
        bringing = Bringing(keeper: keeper, when: when)
        listen()
    }
    private func listen() {
        bringing.onCame = { [weak self] _, some, _ in self?.came += some }
        bringing.onOver = { [weak self] in self?.over[$0] = $1 }
    }
    var store: Store { phone.store }
    /// The app is opened anew.
    func restart(diesAt: String? = nil, times: Int = 1) throws {
        bringing.stopAll()
        try phone.restart(diesAt: diesAt, times: times)
        keeper = Keeper(store: phone.store, shelf: shelf)
        bringing = Bringing(keeper: keeper, when: when)
        (came, over) = ([], [:])
        listen()
    }
    func rest() async throws { try await wait { self.bringing.going.isEmpty } }
    func all(_ batch: Batch) async throws {
        try store.chose(batch)
        bringing.start(batch)
        try await rest()
    }
    func goOn(onlyEarly: Bool = false) async throws {
        bringing.goOn(onlyEarly: onlyEarly)
        try await rest()
    }
    /// What Screen does when someone is about to be someone else, and after it.
    func signOut() async throws {
        bringing.stopAll()
        await phone.account.signOut()
        // The server of the checks ends the session with it.
        (phone.server.sessions["a"], phone.server.sessions["b"]) = (ada, ben)
        bringing.goOn()
    }
    func assets() throws -> [String] { try store.photos().compactMap(\.asset).sorted() }
}
private func joining(_ moment: String, _ assets: [String], from: Double = 2) -> Batch {
    var all = batch(assets, from: from)
    (all.moment, all.isJoining, all.isSaid, all.hasPlace, all.timing) = (moment, true, true, true, at(2019))
    return all
}
private func worded(_ assets: [String], _ name: String = "By the lake", _ words: String? = "All day") -> Batch {
    var all = batch(assets)
    (all.moment, all.name, all.words) = (newID(), name, words)
    return all
}
/// Takes a while, or for ever.
private func slowly(_ seconds: Double, _ data: Data?) -> Bringing.File { { (try? await Task.sleep(for: .seconds(seconds))) == nil ? nil : data } }

@MainActor
func bringingChecks() async throws {
    try await ownTimes()
    try await sameTime()
    try await wordsAlone()
    try await ofTheFirst()
    try await renamed()
    try await outAndIn()
    try await twiceAtOnce()
    try await notAllowed()
    try await putAway()
    try await closedEarly()
    try await triedAgain()
    try await landedOnce()
    try await asked()
    try await sweptMidway()
    try await copyMissing()
    try await signInMidway()
    try await askedTwice()
    try await takenBackWhileItLands()
    try await bringingByChance()
}

@MainActor private func ownTimes() async throws {
    let one = Hands(try Phone())
    one.shelf.has = ["a": shot(1, taken: "2014:02:01 10:00:00"), "b": shot(2, taken: "2019:07:03 10:00:00"), "c": shot(3)]
    // A tap in 2009, and nothing said.
    var all = batch(["a", "b", "c"])
    (all.timing, all.hasPlace) = (at(2009), true)
    try await one.all(all)
    expect(try one.store.entries().map(\.timing).sorted() == [at(2009), at(2014), at(2019)], "after a tap in the past each photo still goes to its own time, and only one without goes there")
}

/// The time of a photo is read the same way, whichever way it came.
@MainActor private func sameTime() async throws {
    let one = Hands(try Phone())
    one.shelf.has = ["none": shot(1), "saved": shot(2), "own": shot(3, taken: "2014:02:01 10:00:00"), "ahead": shot(4), "after": shot(5)]
    let in2018 = Date(timeIntervalSince1970: 1_530_000_000)
    one.shelf.dates = ["saved": in2018, "own": in2018, "after": in2018, "ahead": Date(timeIntervalSince1970: 6_000_000_000)]
    // The picker writes the library's date into what it hands over, if that was ever set, and after a new start it hands over nothing.
    let picked = { (n: Int) in slowly(0, shot(n, taken: "2018:06:26 08:00:00")) }
    for how in ["picked just now", "picked, and its date was set in the library", "read from the library"] {
        let all = batch(["none", "saved", "own", "ahead"])
        if how.hasPrefix("picked just") { one.bringing.hand(one.shelf.has.mapValues { slowly(0, $0) }) }
        if how.hasPrefix("picked, ") { one.bringing.hand(["saved": picked(2), "own": picked(3)]) }
        try await one.all(all)
        let times = try Dictionary(uniqueKeysWithValues: one.store.photos().map { photo in (photo.asset!, try one.store.read(entry: photo.entry)!.timing) })
        expect(times == ["saved": at(2018), "own": at(2014)], "\(how): a time in the original goes first, and without one it is the library's date")
        let waits = one.bringing.undated[all.id] ?? []
        expect(Set(waits.map(\.one.asset)) == ["none", "ahead"] && waits.allSatisfy { $0.isAhead == ($0.one.asset == "ahead") }, "\(how): one with neither is asked about, and one whose date is still to come")
        for entry in try one.store.entries() { try one.store.remove(entry: entry.id) }
        one.bringing.leave(one.bringing.undated)
        try one.restart()
    }
    // What was said goes before both.
    var said = batch(["saved", "own"])
    (said.timing, said.isSaid, said.hasPlace) = (at(2001), true, true)
    try await one.all(said)
    expect(try one.store.entries().map(\.timing) == [at(2001), at(2001)], "a date that was said goes before both")
    // A place that was only tapped is for those without any.
    var tapped = batch(["none", "after"])
    (tapped.timing, tapped.hasPlace) = (at(2002), true)
    for entry in try one.store.entries() { try one.store.remove(entry: entry.id) }
    try await one.all(tapped)
    expect(try one.store.entries().map(\.timing).sorted() == [at(2002), at(2018)], "and one that was only tapped does not")
    for entry in try one.store.entries() { try one.store.remove(entry: entry.id) }
    // Its original is out of reach, and the picker handed a file over.
    one.shelf.unreached = ["own"]
    for (isSaid, count) in [(true, 1), (false, 0)] {
        var far = batch(["own"])
        (far.timing, far.isSaid, far.hasPlace) = (at(2001), isSaid, isSaid)
        one.bringing.hand(["own": picked(3)])
        try await one.all(far)
        let times = try one.store.entries().map(\.timing)
        expect(try times == Array(repeating: at(2001), count: count) && one.store.batches().count == 1 - count, isSaid ? "where they said when, it lands all the same" : "and else it waits, and is at no wrong time")
        for entry in try one.store.entries() { try one.store.remove(entry: entry.id) }
    }
    one.shelf.unreached = []
    for left in try one.store.batches() { try one.store.leave(left.left, of: left.id) }
    // Where the library may not be asked, what was handed over is all there is.
    one.shelf.isAllowed = false
    one.bringing.hand(["after": slowly(0, shot(5, taken: "2012:06:26 08:00:00")), "saved": slowly(0, shot(2))])
    try await one.all(batch(["after", "saved"]))
    expect(try one.store.entries().map(\.timing) == [at(2012)] && one.bringing.undated.values.flatMap { $0 }.map(\.one.asset) == ["saved"], "without access the file that was handed over says when, and one that says nothing is asked about")

    let zone = TimeZone(secondsFromGMT: 20_700)!, late = PhotoFile.Said(Date(timeIntervalSince1970: 1_530_000_000.9996), in: zone)
    expect(late.when == "2018:06:26 13:45:01" && late.fraction == "000" && late.offset == "+05:45", "the library's date is written as a camera would")
    let early = PhotoFile.Said(Date(timeIntervalSince1970: -0.25), in: TimeZone(secondsFromGMT: -12_600)!)
    expect(early.when == "1969:12:31 20:29:59" && early.fraction == "750" && early.offset == "-03:30", "also from before 1970")
}

@MainActor private func wordsAlone() async throws {
    for why in ["it was closed, and nothing may be asked", "none is a picture"] {
        let one = Hands(try Phone())
        if why.hasPrefix("none") { one.shelf.has = ["a": Data("x".utf8), "b": Data("y".utf8)] } else { one.shelf.isAllowed = false }
        try one.store.note(Store.draft, "what they wrote")
        let all = worded(["a", "b"])
        try one.store.chose(all, from: Store.draft)
        try one.restart()
        try await one.goOn()
        let there = try one.store.entries()
        expect(there.map(\.name) == ["By the lake"] && there.first?.words == "All day", "where no photo can be had their words go up without: \(why)")
        expect(try one.came.map(\.entry) == there && one.store.batches().isEmpty && one.over[all.id]?.entries == [all.moment!], "the line hears of it, and one undo takes them too")
    }
    let one = Hands(try Phone())
    one.shelf.has = ["a": shot(1)]
    try await one.all(worded(["b", "a", "c"]))
    expect(try one.store.entries().count == 1 && one.store.photos().count == 1, "where one came they are with that one")
}

@MainActor private func ofTheFirst() async throws {
    let one = Hands(try Phone())
    one.phone.server.sessions["b"] = ben
    one.shelf.has = ["a": shot(1), "b": shot(2, taken: "2015:06:13 10:00:00")]
    try await one.all(batch(["a", "b"]))
    try await one.phone.signIn()
    try await one.signOut()
    try await signIn(one.phone.account, "b")
    expect(try one.store.batches().isEmpty && one.store.photos().isEmpty, "what was chosen before anyone signed in is of the first who does, and not of the second")
    try await one.signOut()
    try await one.phone.signIn()
    expect(try one.store.batches().first?.left.map(\.asset) == ["a"], "who finds it again")
}

@MainActor private func renamed() async throws {
    // It gets its own ID before it goes, or is joined with the same one from the web.
    for isThere in [false, true] {
        let one = Hands(try Phone())
        one.shelf.has = ["x": shot(0, taken: "2019:06:13 10:00:00"), "a": shot(1), "b": shot(2)]
        one.shelf.unreached = ["a", "b"]
        if isThere {
            let file = PhotoFile(one.shelf.has["x"]!)!, entry = PhotoID.alone(of: "ada", print: file.print, nth: 0)
            _ = one.phone.server.put("ada", entry, timing: at(2019))
            _ = one.phone.server.photo("ada", PhotoID.photo(of: "ada", on: entry, hash: file.hash, nth: 0), on: entry) { ($0.type, $0.bytes, $0.width, $0.height) = (file.type!, file.bytes, file.width, file.height) }
        }
        try await one.all(batch(["x"]))
        let moment = try one.store.entries()[0].id
        try await one.all(joining(moment, ["a", "b"]))
        expect(one.over.values.contains { $0.away == 2 }, "two could not be reached")
        try await one.phone.signIn()
        try await one.phone.sync()
        let now = try one.store.entries()
        expect(now.count == 1 && now[0].id != moment, "the moment has another ID now")
        one.shelf.unreached = []
        try await one.goOn()
        expect(try one.assets() == ["a", "b", "x"] && one.store.entries().map(\.id) == [now[0].id] && one.store.batches().isEmpty, "and those that waited still go onto it")
    }
    // Someone deleted it on the web while words were written in it here, so those go on as a moment of their own.
    let one = Hands(try Phone())
    try await one.phone.signIn()
    _ = one.phone.server.put("ada", newID(), name: "A day", timing: at(2019))
    try await one.phone.sync()
    let moment = try one.store.entries()[0]
    one.shelf.has = ["a": shot(1)]
    one.shelf.unreached = ["a"]
    try await one.all(joining(moment.id, ["a"]))
    try one.store.say("A day", "and what I wrote", of: moment)
    one.phone.server.delete("ada", .entry, moment.id)
    try await one.phone.read()
    one.shelf.unreached = []
    try await one.goOn()
    expect(try one.store.entries().count == 1 && one.store.entries()[0].id != moment.id && one.assets() == ["a"], "what goes on under a new ID after a deletion has those that waited, too")
}

@MainActor private func outAndIn() async throws {
    let one = Hands(try Phone())
    try await one.phone.signIn()
    let moment = newID(), other = newID()
    for id in [moment, other] { _ = one.phone.server.put("ada", id, name: "A day", timing: at(2019)) }
    try await one.phone.sync()
    one.shelf.has = ["a": shot(1), "b": shot(2), "c": shot(3)]
    one.shelf.unreached = ["b", "c"]
    try await one.all(joining(moment, ["a", "b"]))
    try await one.all(joining(other, ["c"]))
    try await one.phone.sync()
    try await one.signOut()
    one.shelf.unreached = []
    try await one.goOn()
    expect(try one.store.entry(moment) == nil && one.store.batches().count == 2, "signed out, the moment is not here, and what was to go on it waits")
    // One of the two is deleted elsewhere meanwhile.
    one.phone.server.delete("ada", .entry, other)
    one.phone.server.readProblem = .unreached
    try await signIn(one.phone.account, "a")
    try await one.goOn()
    expect(try one.store.batches().count == 2, "also when they are back and nothing was read yet")
    one.phone.server.readProblem = nil
    try await one.phone.read()
    try await one.goOn(onlyEarly: true)
    expect(try one.store.photos(of: moment).count == 2 && one.store.batches().isEmpty && one.store.photos().count == 2, "once it was read they are there, and those of the deleted one are let go")

    // The account lost one that nobody deleted.
    let lost = newID()
    try await one.all(batch([]))
    one.shelf.unreached = ["c"]
    _ = one.phone.server.put("ada", lost, name: "", words: "lost", timing: at(2019))
    try await one.phone.sync()
    try await one.all(joining(lost, ["c"]))
    one.phone.server.lives["ada"]!.entries[lost] = nil
    one.phone.server.hasLostPlace = true
    try await one.phone.read()
    one.phone.server.hasLostPlace = false
    expect(try one.store.entry(lost) == nil && !one.store.isGone(.entry, lost), "one can be gone from the account with nobody having deleted it")
    one.shelf.unreached = []
    try await one.goOn()
    expect(try one.store.photos(of: lost).count == 1 && one.store.entry(lost)?.timing == at(2019) && one.store.batches().isEmpty, "then those that waited are a moment with its date")

    // Taken off here before the account ever heard of it, which leaves no mark.
    one.shelf.has["d"] = shot(4, taken: "2018:06:13 10:00:00")
    one.shelf.has["e"] = shot(5)
    one.shelf.unreached = ["e"]
    try await one.all(batch(["d"]))
    try one.phone.ready()
    let bare = try one.store.photos(inLibrary: "d", nil)[0].entry
    try await one.all(joining(bare, ["e"]))
    try one.store.remove(entry: bare)
    expect(try !one.store.isGone(.entry, bare) && one.store.batches().isEmpty, "taken off by them, it takes along what was still to come, also where no mark of it is left")
}

@MainActor private func twiceAtOnce() async throws {
    let one = Hands(try Phone())
    one.shelf.has = ["a": shot(1, taken: "2009:06:13 10:00:00"), "u": shot(7)]
    one.shelf.inCloud = ["a"]
    one.shelf.fetches = 0.05
    let (first, second) = (batch(["a"]), batch(["a"]))
    for all in [first, second] { try one.store.chose(all) }
    for all in [first, second] { one.bringing.start(all) }
    try await one.rest()
    expect(try one.assets() == ["a"] && one.over.values.filter { $0.known.count == 1 }.count == 1, "the same photo in two batches that come at once is there once, and the other one knows it")
    // And one that is picked by itself, as a batch brings it.
    try await one.all(batch(["u"]))
    let entry = Entry(id: newID(), timing: at(2001)), photo = Photo(id: newID(), entry: entry.id, ratio: 1, asset: "a")
    if case .known = one.keeper.add(entry, photo, asset: "a", on: nil) {} else { expect(false, "one that is picked by itself is looked for once more as it goes up") }
    let new = Photo(id: newID(), entry: entry.id, ratio: 1, asset: "u")
    if case .put = one.keeper.add(entry, new, asset: "u", on: nil) {} else { expect(false, "one that is not there goes up") }
    expect(try one.assets() == ["a", "u"], "and is there once")
    expect(one.bringing.toAsk().isEmpty, "it is not asked about any more, since it is on the line")
    expect(try one.store.batches().isEmpty, "nor waited for")
    // Nobody knows when this one was, and it was picked twice.
    one.shelf.has["v"] = shot(8)
    try await one.all(batch(["v"]))
    try await one.all(batch(["v"]))
    let asked = one.bringing.toAsk()
    expect(asked.values.flatMap { $0 }.count == 1, "one that was picked twice is asked about once")
    _ = try one.bringing.answer(at(2002), for: asked)
    try await one.rest()
    expect(try one.assets() == ["a", "u", "v"] && one.store.batches().isEmpty, "and is there once")
}

@MainActor private func notAllowed() async throws {
    let one = Hands(try Phone())
    try await one.phone.signIn(agrees: nil)
    let moment = newID()
    _ = one.phone.server.put("ada", moment, name: "A day", timing: at(2019))
    try await one.phone.read()
    one.shelf.has = ["a": shot(1), "b": shot(2)]
    try await one.all(joining(moment, ["a"]))
    expect(try one.over.values.first?.early == 1 && one.store.batches().count == 1, "before they were asked whether things may go to the account, it waits")
    try one.store.agree("ada", true)
    try await one.goOn(onlyEarly: true)
    expect(try one.assets() == ["a"] && one.store.batches().isEmpty, "and goes up when they say yes")
    let more = joining(moment, ["b"], from: 3)
    one.shelf.unreached = ["b"]
    try await one.all(more)
    try one.store.agree("ada", false)
    one.shelf.unreached = []
    try await one.goOn()
    let how = one.over[more.id]
    expect(how?.refused == 1 && how?.isFull == false, "after a no it is said to be for that, and not for want of room")
    expect(try one.store.batches().isEmpty && one.assets() == ["a"], "and it comes to an end")
}

@MainActor private func putAway() async throws {
    let one = Hands(try Phone())
    try await one.phone.signIn()
    // Nothing but what the picker handed over, and that is on its way.
    one.shelf.isAllowed = false
    let all = batch(["a", "b", "c"])
    one.bringing.hand(["a": slowly(0, shot(1, taken: "2009:06:13 10:00:00")), "b": slowly(5, nil), "c": slowly(5, nil)])
    try one.store.chose(all)
    one.bringing.start(all)
    try await wait { try one.store.photos().count == 1 }
    one.bringing.stopAll()
    try await Task.sleep(for: .milliseconds(60))
    expect(try one.store.batches().first?.left.map(\.asset) == ["b", "c"], "what was on its way as they signed out waits for them")
    one.bringing.hand(["b": slowly(0, shot(2, taken: "2010:06:13 10:00:00")), "c": slowly(0, shot(3, taken: "2011:06:13 10:00:00"))])
    try await one.goOn()
    expect(try one.assets() == ["a", "b", "c"] && one.store.batches().isEmpty, "and comes when they are back")
}

@MainActor private func closedEarly() async throws {
    let one = Hands(try Phone()), moment = Entry(id: newID(), name: "A day", timing: at(2019))
    try one.store.put(moment, Photo(id: newID(), entry: moment.id, ratio: 1, asset: "x"))
    one.shelf.has = ["a": shot(1), "b": shot(2), "c": shot(3)]
    let all = joining(moment.id, ["a", "b", "c"])
    one.bringing.hand(["c": slowly(0.3, one.shelf.has["c"])])
    try one.store.chose(all)
    one.bringing.start(all)
    try await wait { one.bringing.going[all.id]?.photos.count == 2 }
    expect(one.came.isEmpty, "two are there, and the line has not heard of them")
    let how = one.bringing.stop(all.id, isJoining: true)
    try one.store.takeBack(all.id, [], photos: how?.photos ?? [])
    try await Task.sleep(for: .milliseconds(400))
    expect(try one.assets() == ["x"] && one.store.entry(moment.id) == moment && one.store.batches().isEmpty && contents(one.phone.place.folder, "Copies").isEmpty, "closed before one was seen, none of them stays, and the moment does")
    expect(one.came.isEmpty, "and none lands later")
}

@MainActor private func triedAgain() async throws {
    let one = Hands(try Phone())
    one.shelf.has = ["a": shot(1), "b": shot(2, taken: "2015:06:13 10:00:00")]
    one.shelf.unreached = ["b"]
    let all = batch(["a", "b"])
    try await one.all(all)
    expect(one.bringing.undated[all.id]?.count == 1 && one.over[all.id]?.away == 1, "one waits for a date, and one could not be reached")
    one.shelf.unreached = []
    try await one.goOn()
    expect(try one.assets() == ["b"] && one.bringing.undated[all.id]?.map(\.one.asset) == ["a"], "which is tried again, while the other one goes on waiting")
}

@MainActor private func landedOnce() async throws {
    let one = Hands(try Phone())
    try await one.phone.signIn()
    try await one.phone.read()
    one.shelf.has = ["a": shot(1, taken: "2009:06:13 10:00:00"), "b": shot(2, taken: "2010:06:13 10:00:00")]
    let all = batch(["a", "b"])
    one.bringing.hand(["b": slowly(0.1, one.shelf.has["b"])])
    try one.store.chose(all)
    one.bringing.start(all, isResumed: true)
    try await wait { one.bringing.going[all.id]?.photos.count == 1 }
    try one.phone.ready()
    // The line is drawn anew with that.
    var shown = Set(try one.store.entries().map(\.id))
    try await one.rest()
    shown.formUnion(one.came.map(\.entry.id))
    expect(try shown == Set(one.store.entries().map(\.id)) && shown.count == 2, "one that got its ID before it landed is on the line once")
}

@MainActor private func asked() async throws {
    let one = Hands(try Phone())
    for (i, asset) in ["a", "b", "c", "d"].enumerated() { one.shelf.has[asset] = shot(i) }
    let (first, second) = (batch(["a"]), batch(["b", "c", "d"]))
    try await one.all(first)
    let question = one.bringing.toAsk()
    // More come to wait while it is asked.
    try await one.all(second)
    let said = try one.bringing.answer(at(2009), for: question)
    try await one.rest()
    expect(try one.assets() == ["a"] && one.store.entries()[0].timing == at(2009), "an answer is for those that were asked about")
    expect(one.bringing.undated[second.id]?.count == 3 && one.bringing.undated.count == 1, "and the others still wait")
    // Taken back.
    let how = one.over[said[0].id]
    _ = one.bringing.stop(said[0].id)
    try one.bringing.askAgain(said[0].id, how)
    expect(try one.assets().isEmpty && one.bringing.undated.values.flatMap { $0 }.count == 4, "an answer that is taken back leaves them waiting for another one")
    try one.restart()
    try await one.goOn()
    expect(try one.assets().isEmpty && one.bringing.undated.values.flatMap { $0 }.count == 4, "also after a new start")
    // Left out, and for a while that can be taken back.
    let all = one.bringing.toAsk()
    one.bringing.putAside(all)
    try await one.goOn()
    expect(one.bringing.undated.isEmpty && one.over.values.allSatisfy { $0.undated.count < 4 }, "left out, they are not asked about")
    one.bringing.takeBackIn(all)
    expect(one.bringing.undated.values.flatMap { $0 }.count == 4, "which can be taken back")
    one.bringing.putAside(all)
    one.bringing.leave(all)
    expect(try one.bringing.undated.isEmpty && one.store.batches().isEmpty && one.assets().isEmpty && one.shelf.has.count == 4, "and then they are not waited for. The library keeps them")
}

@MainActor private func sweptMidway() async throws {
    for isOut in [false, true] {
        let place = Place(), once = Left(1), ada = Member(id: "ada", email: "ada@example.com")
        nonisolated(unsafe) var other: Store?
        let done = DispatchSemaphore(value: 0)
        // Someone signs in, or out, right as one is written down, on another thread, and has as long as it takes to sweep.
        let store = try Store(place.folder) { at in
            guard at == "before one of several is on the line", let store = other, once.next() else { return }
            DispatchQueue.global().async {
                do { if isOut { try store.signedOut() } else { try store.signedIn(ada) } } catch { print("      ", error) }
                done.signal()
            }
            Thread.sleep(forTimeInterval: 0.08)
        }
        other = store
        if isOut {
            try store.signedIn(ada)
            try store.signedIn(ada)
        }
        let shelf = FakeShelf(), keeper = Keeper(store: store, shelf: shelf), all = batch(["a"])
        shelf.has = ["a": shot(1, taken: "2009:06:13 10:00:00")]
        try store.chose(all)
        try await keeper.bringAll(all.id)
        await withCheckedContinuation { went in DispatchQueue.global().async { done.wait(); went.resume() } }
        let photos = try store.photos()
        expect(try photos.count == 1 && store.hasCopy(of: photos[0].id), "signing \(isOut ? "out" : "in") while one lands takes no small copy away")
        other = nil
    }
}

@MainActor private func copyMissing() async throws {
    let one = Hands(try Phone())
    for (i, asset) in ["a", "b", "c", "d"].enumerated() { one.shelf.has[asset] = shot(i, taken: "\(2009 + i):06:13 10:00:00") }
    try await one.all(batch(["a", "b", "c", "d"]))
    await one.keeper.lookUp()
    try await one.phone.signIn()
    try await one.phone.read()
    func erase(_ asset: String) throws { one.store.erase(copyOf: try one.store.photos(inLibrary: asset, nil)[0].id) }
    try erase("b")
    try await one.phone.sync()
    let there = { one.phone.server.lives["ada"]!.photos.count }
    expect(there() == 3, "one small copy that is missing stops no other on its way to the account")
    await one.keeper.lookUp()
    try await one.phone.sync()
    expect(there() == 4, "and it goes too, once it was made again from the original")
    // It had its ID already.
    one.shelf.has["e"] = shot(5, taken: "2015:06:13 10:00:00")
    one.shelf.has["f"] = shot(6, taken: "2016:06:13 10:00:00")
    try await one.all(batch(["e", "f"]))
    await one.keeper.lookUp()
    try one.phone.ready()
    try erase("e")
    try await one.phone.send()
    expect(there() == 5, "also where it was ready to be sent")
    await one.keeper.lookUp()
    try one.phone.restart()
    try await one.phone.sync()
    expect(there() == 6, "and that one goes then")
    // Something else about one cannot be done.
    for (i, asset) in ["g", "h"].enumerated() { one.shelf.has[asset] = shot(7 + i, taken: "\(2017 + i):06:13 10:00:00") }
    try one.restart()
    try await one.all(batch(["g", "h"]))
    await one.keeper.lookUp()
    let bad = try one.store.photos(inLibrary: "g", nil)[0].id
    try one.store.database.script("CREATE TRIGGER stuck BEFORE UPDATE OF is_ready ON photos WHEN old.ratio = 77 BEGIN SELECT RAISE(ABORT, 'stuck'); END")
    try one.store.put(ratio: 77, of: bad)
    try await one.phone.sync()
    expect(there() == 7, "one that cannot be got ready stops no other")
}

@MainActor private func signInMidway() async throws {
    let one = Hands(try Phone()), assets = ["u0", "u1", "u2", "u3"]
    for (i, asset) in assets.enumerated() { one.shelf.has[asset] = shot(40 + i) }
    // Those of the first run come after the second has begun, and say the same once more.
    one.shelf.inCloud = Set(assets)
    one.shelf.fetches = 0.1
    let all = batch(assets)
    try one.store.chose(all)
    one.bringing.start(all)
    try await Task.sleep(for: .milliseconds(50))
    one.bringing.stopAll()
    _ = try one.store.signedIn(ada)
    one.bringing.goOn()
    try await one.rest()
    _ = one.bringing.toAsk()
    try await Task.sleep(for: .milliseconds(150))
    expect(one.bringing.undated.values.flatMap { $0 }.map(\.one.asset).sorted() == assets, "signing in while photos without a date are read: each waits once in the corner")
    expect(try one.store.batches().flatMap(\.left).count == 4 && one.over[all.id]?.settled == 4, "and none was let go")
    // At any moment, as the reading happens to go.
    var lost = 0
    for n in 0..<40 {
        let one = Hands(try Phone())
        for (i, asset) in assets.enumerated() { one.shelf.has[asset] = shot(40 + i) }
        let all = batch(assets)
        try one.store.chose(all)
        one.bringing.start(all)
        try await Task.sleep(for: .microseconds(n * 200))
        one.bringing.stopAll()
        _ = try one.store.signedIn(ada)
        one.bringing.goOn()
        try await one.rest()
        try await Task.sleep(for: .milliseconds(15))
        if try one.store.batches().flatMap(\.left).count != 4 || one.bringing.toAsk().values.flatMap({ $0 }).count != 4 { lost += 1 }
    }
    expect(lost == 0, "at any moment of that\(lost == 0 ? "" : " (not \(lost) times of 40)")")

    // One that was written down just before, and heard of after.
    let two = Hands(try Phone())
    two.shelf.has = ["a": shot(1, taken: "2009:06:13 10:00:00")]
    let some = batch(["a"])
    try two.store.chose(some)
    two.bringing.start(some)
    while try two.store.photos().isEmpty { await Task.yield() }
    two.bringing.stopAll()
    two.bringing.goOn()
    try await Task.sleep(for: .milliseconds(300))
    expect(two.came.count == 1, "one that landed as they signed in is on the line")
}

@MainActor private func askedTwice() async throws {
    // By chance one or the other batch comes first, so more than once.
    for leavesOut in [false, true] {
        var missed = 0
        for _ in 0..<12 {
            let one = Hands(try Phone())
            for (i, asset) in ["a", "b"].enumerated() { one.shelf.has[asset] = shot(60 + i) }
            try await one.all(batch(["a"]))
            let question = one.bringing.toAsk()
            // While it is asked, the same one comes with another.
            try await one.all(batch(["a", "b"]))
            if leavesOut {
                let all = one.bringing.standing(question)
                one.bringing.putAside(all)
                one.bringing.leave(all)
            } else {
                _ = try one.bringing.answer(at(2009), for: question)
                try await one.rest()
            }
            let isThere = try one.assets() == (leavesOut ? [] : ["a"])
            if !isThere || one.bringing.toAsk().values.flatMap({ $0 }).map(\.one.asset) != ["b"] { missed += 1 }
        }
        expect(missed == 0, "\(leavesOut ? "leaving one out" : "an answer") holds also when that one has come with others meanwhile\(missed == 0 ? "" : " (not \(missed) times of 12)")")
    }
}

/// It waits for a date, and is chosen again with one, and that is taken back at once: for a moment it is on the line, and then it is not.
@MainActor private func takenBackWhileItLands() async throws {
    var missed = 0
    for n in 0..<40 {
        let one = Hands(try Phone())
        one.shelf.has["a"] = shot(70)
        try await one.all(batch(["a"]))
        var said = batch(["a"])
        (said.timing, said.isSaid, said.hasPlace) = (at(2001), true, true)
        try one.store.chose(said)
        one.bringing.start(said)
        try await Task.sleep(for: .microseconds(n * 50))
        if let how = one.bringing.stop(said.id) { try one.store.takeBack(said.id, how.entries) } else { continue }
        // What the screen asks each time that something changes.
        for _ in 0..<400 {
            _ = one.bringing.toAsk()
            try await Task.sleep(for: .microseconds(20))
        }
        try await one.rest()
        if try one.assets() != [] || one.bringing.toAsk().values.flatMap({ $0 }).map(\.one.asset) != ["a"] { missed += 1 }
    }
    expect(missed == 0, "one that was taken back while it landed still waits for its date\(missed == 0 ? "" : " (not \(missed) times of 40)")")
}

// MARK: everything at once

/// 25 of them take a few seconds. For more, as with manyAtOnce: KAIROSCOPE_RUNS and KAIROSCOPE_SEED.
@MainActor private func bringingByChance() async throws {
    let asked = { ProcessInfo.processInfo.environment[$0].flatMap(Int.init) }
    let (count, from) = (asked("KAIROSCOPE_RUNS") ?? 25, asked("KAIROSCOPE_SEED") ?? 0)
    let files = Dictionary(uniqueKeysWithValues: (0..<8).map { ("p\($0)", shot(5000 + $0, taken: $0 % 2 == 1 ? nil : "\(2000 + $0):06:13 10:00:00")) })
    did = [:]
    var bad: [String] = []
    let clock = ContinuousClock(), began = clock.now
    for seed in from..<from + count { do { if let what = try await run(seed, files, trace: count == 1) { bad.append("seed \(seed): \(what)") } } catch { bad.append("seed \(seed) threw \(error)") } }
    for one in bad.prefix(8) { print("      ", one) }
    print("       that took \(clock.now - began), with \(did.sorted { $0.key < $1.key }.map { "\($0.value) \($0.key)" }.joined(separator: ", "))")
    expect(bad.isEmpty, "several photos with everything by chance, \(count) times: none is lost, doubled, or given to another person\(bad.isEmpty ? "" : " (not \(bad.count) times)")")
}
/// How often what was done, in all of them.
@MainActor private var did: [String: Int] = [:]
@MainActor private func run(_ seed: Int, _ files: [String: Data], trace: Bool) async throws -> String? {
    var r = Chance(state: UInt64(seed) &* 7919 &+ 17)
    let server = FakeServer()
    server.sessions["b"] = ben
    let one = Hands(try Phone(server))
    one.shelf.has = files
    one.shelf.clouds = Dictionary(uniqueKeysWithValues: files.keys.map { ($0, "cloud \($0)") })
    let assets = files.keys.sorted(), hashes = files.mapValues(PhotoID.hash)
    /// What each of them chose and did not take back. Nobody's is the first one's who signs in.
    struct Chosen { let id: String, name: String?, assets: [String], owner: String? }
    var chosen: [Chosen] = [], owner: String?, isIn = false, log: [String] = [], n = 0
    /// Of these it cannot be said whether they are to be there: another batch that had them was taken back.
    var open: [String: Set<String>] = [:]
    func note(_ text: String) { log.append(text); if trace { print("   ", text) } }
    func some() -> [String] { Array(assets.shuffled(using: &r).prefix(Int.random(in: 1...4, using: &r))) }
    /// As many as come before the app is gone, in two rows at once.
    func bring() async throws {
        one.bringing.goOn()
        try await one.rest()
        // What iCloud calls them, by which they are known when they come back from the account.
        await one.keeper.lookUp()
    }
    /// Until all is read, or a moment, or not at all: what comes next comes in the middle of it.
    func pause() async throws {
        switch Int.random(in: 0..<3, using: &r) {
        case 0: try await one.rest()
        case 1: try await Task.sleep(for: .microseconds(Int.random(in: 0...4000, using: &r)))
        default: break
        }
    }
    func counts(_ what: String) { did[what + (one.bringing.going.isEmpty ? "" : " in the middle"), default: 0] += 1 }
    one.shelf.fetches = 0.002
    for _ in 0..<Int.random(in: 8...22, using: &r) {
        one.shelf.inCloud = Set(assets.filter { _ in Bool.random(using: &r) })
        one.shelf.unreached = Set(assets.filter { _ in Int.random(in: 0..<4, using: &r) == 0 })
        switch Int.random(in: 0..<18, using: &r) {
        case 0, 1, 2:
            let all = batch(some()), more = batch(some())
            for each in [all, more] {
                try one.store.chose(each)
                chosen.append(Chosen(id: each.id, name: nil, assets: each.left.map(\.asset), owner: owner))
            }
            note("two batches \(all.left.map(\.asset)) \(more.left.map(\.asset))")
            for each in [all, more] { one.bringing.start(each) }
            try await pause()
        case 3:
            n += 1
            let all = worded(some(), "Words \(n)", nil)
            try one.store.chose(all)
            chosen.append(Chosen(id: all.id, name: "Words \(n)", assets: all.left.map(\.asset), owner: owner))
            note("with words \(n) \(all.left.map(\.asset))")
            one.bringing.start(all)
            try await pause()
        case 4:
            // Onto one of those with words.
            guard let moment = try one.store.entries().filter({ !$0.name.isEmpty }).sorted(by: { $0.name < $1.name }).randomElement(using: &r) else { break }
            let all = joining(moment.id, some(), from: 50)
            try one.store.chose(all)
            chosen.append(Chosen(id: all.id, name: moment.name, assets: all.left.map(\.asset), owner: owner))
            note("onto \(moment.name) \(all.left.map(\.asset))")
            one.bringing.start(all)
            try await pause()
        case 5, 6:
            let at = ["before one of several is on the line", "while it gets its ID", "before it has its ID", "before the copy under its old ID is erased"].randomElement(using: &r)!, times = Int.random(in: 1...3, using: &r)
            note("gone \(at), \(times)")
            try one.restart(diesAt: at, times: times)
            try await bring()
            do { try one.phone.ready() } catch {}
            try one.restart()
        case 7:
            note("out")
            guard isIn else { break }
            one.bringing.goOn()
            try await Task.sleep(for: .microseconds(Int.random(in: 0...4000, using: &r)))
            counts("sign-outs")
            try await one.signOut()
            isIn = false
            try await pause()
        case 8, 9:
            let who = isIn ? nil : ["a", "b"].randomElement(using: &r)
            guard let who else { break }
            note("in \(who)")
            counts("sign-ins")
            one.bringing.stopAll()
            try await signIn(one.phone.account, who)
            owner = who == "a" ? "ada" : "ben"
            chosen = chosen.map { Chosen(id: $0.id, name: $0.name, assets: $0.assets, owner: $0.owner ?? owner) }
            if let nobodys = open.removeValue(forKey: "") { open[owner!, default: []].formUnion(nobodys) }
            try one.store.agree(owner!, true)
            isIn = true
            one.bringing.goOn()
            try await pause()
        case 10:
            note("sent")
            guard isIn else { break }
            await one.keeper.lookUp()
            try await one.phone.sync()
        case 11:
            // The newest that is still under way or just over is taken back.
            guard let last = chosen.last, last.owner == owner, let how = one.bringing.going[last.id] ?? one.over[last.id], !chosen.dropLast().contains(where: { $0.name != nil && $0.name == last.name }) else { break }
            // Only as long as nothing has another ID, as on the screen.
            guard try how.entries.allSatisfy({ try one.store.read(entry: $0) != nil }), how.photos.allSatisfy({ one.store.photo($0) != nil }) else { break }
            note("undo \(last.assets)")
            counts("undos")
            _ = one.bringing.stop(last.id)
            try one.store.takeBack(last.id, how.entries)
            chosen.removeLast()
            open[owner ?? "", default: []].formUnion(last.assets)
        case 12, 13, 14, 15, 16:
            let all = one.bringing.toAsk()
            guard !all.isEmpty else { break }
            note("answer \(all.values.flatMap { $0 }.map(\.one.asset).sorted())")
            counts("answers")
            let said = try one.bringing.answer(at(1990), for: all)
            try await pause()
            if Bool.random(using: &r) {
                note("and back")
                counts("answers taken back")
                for each in said where try one.over[each.id]?.entries.allSatisfy({ try one.store.read(entry: $0) != nil }) != false {
                    let how = one.bringing.stop(each.id) ?? one.over[each.id]
                    try one.bringing.askAgain(each.id, how)
                }
            } else { one.bringing.settle(said.map(\.id)) }
        default:
            note("on")
            try await bring()
        }
    }
    // Everyone comes back once, everything can be reached, and every question is answered.
    one.shelf.unreached = []
    var bad: [String] = []
    for (token, person) in [("a", "ada"), ("b", "ben")] {
        try one.restart()
        if isIn { try await one.signOut() }
        one.bringing.stopAll()
        try await signIn(one.phone.account, token)
        isIn = true
        if owner == nil { chosen = chosen.map { Chosen(id: $0.id, name: $0.name, assets: $0.assets, owner: $0.owner ?? person) } }
        if let nobodys = open.removeValue(forKey: "") { open[person, default: []].formUnion(nobodys) }
        owner = person
        try one.store.agree(person, true)
        for _ in 0..<3 {
            try await bring()
            _ = try one.bringing.answer(at(1990), for: one.bringing.toAsk())
            try await one.rest()
            await one.keeper.lookUp()
            try await one.phone.sync()
        }
        let (entries, photos) = try (one.store.entries(), one.store.photos())
        let theirs = chosen.filter { $0.owner == person }, want = Set(theirs.flatMap(\.assets))
        let maybe = open[person] ?? []
        for asset in assets {
            // Or by its file: one that went to the account before the library had told its name, and that came back with them.
            let there = photos.filter { one in one.asset == asset || one.libraryId == "cloud \(asset)" || (0..<4).contains { one.id == PhotoID.photo(of: person, on: one.entry, hash: hashes[asset]!, nth: $0) } }
            let named = Set(theirs.filter { $0.assets.contains(asset) }.compactMap(\.name))
            if there.isEmpty, want.contains(asset), !maybe.contains(asset) { bad.append("\(person) LOST \(asset)") }
            if !there.isEmpty, !want.contains(asset), !maybe.contains(asset) { bad.append("\(person) has \(asset), which they never chose") }
            if there.filter({ one in entries.first { $0.id == one.entry }?.isBare == true }).count > 1 { bad.append("\(person) has \(asset) TWICE") }
            for name in named {
                let on = entries.filter { $0.name == name }.map(\.id)
                let count = there.filter { on.contains($0.entry) }.count
                if on.count != 1 || count != 1 { bad.append("\(person) has \(asset) \(count) times on \(name), which is there \(on.count) times") }
            }
            // By itself it is when it was taken, and one without a date when they said.
            let when = files[asset].map { PhotoFile.said(by: $0) }.flatMap { kairoscope_when($0) } ?? at(1990)
            for photo in there { if let entry = entries.first(where: { $0.id == photo.entry }), entry.isBare, !Given.isSame(entry.timing, when) { bad.append("\(asset) is at \(entry.timing)") } }
        }
        if try !one.store.batches().isEmpty { bad.append("\(person) still waits for \(try one.store.batches().map { $0.left.map(\.asset) })") }
        if try !one.phone.place.hasCopies(of: photos.filter { !$0.isFromAccount }.map(\.id)) { bad.append("\(person): the small copies are not those of the photos") }
    }
    return bad.isEmpty ? nil : bad.joined(separator: "\n      ") + (trace ? "" : "\n      " + log.joined(separator: ", "))
}
private func kairoscope_when(_ said: PhotoFile.Said) -> String? { when(said).timing }
private extension Place {
    func hasCopies(of photos: [String]) -> Bool { Set(contents(folder, "Copies")).isSuperset(of: photos.map { "\($0).jpg" }) }
}
