import CoreGraphics
import Foundation
import ImageIO

// Several photos that were chosen together (Keeping/Batch.swift): each to its own time, all of them gone with one undo, and none
// lost or there twice, wherever the app is stopped.

/// A photo that no other is like. It says when it was taken, as a camera writes it, or says nothing.
private func shot(_ n: Int, taken: String? = nil) -> Data {
    let data = NSMutableData()
    let out = CGImageDestinationCreateWithData(data, "public.jpeg" as CFString, 1, nil)!
    let source = CGImageSourceCreateWithData(jpeg(400, 300) as CFData, nil)!
    var exif: [CFString: Any] = [kCGImagePropertyExifUserComment: "\(n)"]
    exif[kCGImagePropertyExifDateTimeOriginal] = taken
    CGImageDestinationAddImage(out, CGImageSourceCreateImageAtIndex(source, 0, nil)!, [kCGImagePropertyExifDictionary: exif] as CFDictionary)
    CGImageDestinationFinalize(out)
    return data as Data
}
private func at(_ year: Int) -> String { #"{"end":null,"start":{"about":false,"from":{"year":\#(year)},"v":1}}"# }
/// As the core does, as far as it matters here.
private func when(_ said: PhotoFile.Said) -> Keeper.Dated {
    guard let year = Int(said.when.prefix(4)) else { return (nil, nil, false) }
    return year > 2100 ? (nil, nil, true) : (at(year), #"{"about":false,"from":{"year":\#(year)},"v":1}"#, false)
}
private func batch(_ assets: [String], from: Double = 1) -> Batch { Batch(left: assets.enumerated().map { .init(asset: $1, place: from + Double($0)) }, timing: timing) }

private extension Keeper {
    /// All of it, as the app does. What was picked is there only until the app ends.
    @discardableResult @MainActor
    func bringAll(_ id: String, picked: [String: Data] = [:]) async throws -> [Came] {
        var all: [Came] = []
        for one in try store.batch(id)?.left ?? [] { all.append(await bring(one, of: id, picked: { picked[one.asset] }, when: when)) }
        return all
    }
}

@MainActor
func batchChecks() async throws {
    try await alone()
    try await stopped()
    try await together()
    try await withoutDate()
    try await takenBack()
    try await onceOnly()
    try await manyOfThem()
}

@MainActor private func alone() async throws {
    let place = Place(), shelf = FakeShelf()
    shelf.has = ["a": shot(1, taken: "2009:07:03 10:00:00"), "b": shot(2, taken: "2015:06:13 10:00:00"), "c": Data("no picture".utf8)]
    let store = try place.open(), keeper = Keeper(store: store, shelf: shelf)
    let all = batch(["b", "a", "c"])
    try store.chose(all)
    let came = try await keeper.bringAll(all.id)
    expect(try store.entries().map(\.timing).sorted() == [at(2009), at(2015)].sorted() && store.photos().count == 2, "each of several stands by itself, when it was taken")
    expect(try store.photos().allSatisfy { try store.hasCopy(of: $0.id) && store.photo($0.id)?.taken != nil }, "with its small copy and its own date")
    if case .unread = came[2] {} else { expect(false, "what is no picture is said to be none") }
    expect(try store.batches().isEmpty, "and nothing is waited for any more")
    expect(store.unread().isEmpty, "what was read out of the library itself is not read again")
}

@MainActor private func stopped() async throws {
    let files = ["a": shot(1, taken: "2009:07:03 10:00:00"), "b": shot(2, taken: "2015:06:13 10:00:00"), "c": shot(3, taken: "2018:06:13 10:00:00")]
    for mayRead in [true, false] {
        let place = Place(), shelf = FakeShelf()
        if mayRead { shelf.has = files } else { shelf.isLimited = true }
        let all = batch(["a", "b", "c"])
        do {
            let store = try place.open(diesAt: "before one of several is on the line", times: 2)
            try store.chose(all)
            let keeper = Keeper(store: store, shelf: shelf), left = all.left
            _ = await keeper.bring(left[0], of: all.id, picked: { files["a"] }, when: when)
            _ = await keeper.bring(left[1], of: all.id, picked: { files["b"] }, when: when)
        }
        let store = try place.open(), keeper = Keeper(store: store, shelf: shelf)
        expect(try store.photos().map(\.asset) == ["a"] && contents(place.folder, "Copies").count == 1, "stopped in the middle, one is there and nothing of the next is")
        expect(try store.batches().first?.left.map(\.asset) == ["b", "c"], "and it is known which are missing")
        let came = try await keeper.bringAll(all.id)
        if mayRead { expect(try store.photos().compactMap(\.asset).sorted() == ["a", "b", "c"], "the next start goes on, and none is there twice") }
        else {
            expect(came.allSatisfy { if case .unreached(false) = $0 { true } else { false } } && came.count == 2, "where the library may not be asked, it says how many are missing")
            expect(try store.batches().isEmpty && store.photos().count == 1, "and lets them go")
        }
    }
    // In iCloud, and there is no connection.
    let place = Place(), shelf = FakeShelf()
    shelf.has = files
    let store = try place.open(), keeper = Keeper(store: store, shelf: shelf), all = batch(["a"])
    try store.chose(all)
    final class Cut: Shelf, @unchecked Sendable {
        let isAllowed = true, wasAsked = true, seesAll = true
        func ask() async -> Bool { true }
        func has(_ asset: String) -> Bool { true }
        func keep(_ shot: Shot, named: @escaping @Sendable (String) -> Void) async throws -> String { throw ShelfProblem.failed }
        func file(_ asset: String, mayFetch: Bool) async -> InLibrary? { nil }
        func libraryIds(_ assets: [String]) async -> [String: String] { [:] }
        func asset(of libraryId: String) async throws -> String? { nil }
    }
    _ = try await Keeper(store: store, shelf: Cut()).bringAll(all.id)
    expect(try store.batches().count == 1, "one that could not be reached is still waited for")
    try await keeper.bringAll(all.id)
    expect(try store.batches().isEmpty && store.photos().count == 1, "and comes the next time")
}

@MainActor private func together() async throws {
    for order in [[0, 1, 2], [2, 1, 0], [1, 2, 0]] {
        let place = Place(), shelf = FakeShelf()
        shelf.has = ["a": shot(1), "b": shot(2, taken: "2015:06:13 10:00:00"), "c": shot(3, taken: "2018:06:13 10:00:00")]
        let store = try place.open(), keeper = Keeper(store: store, shelf: shelf)
        try store.note(Store.draft, "what they wrote")
        var all = batch(["a", "b", "c"])
        (all.moment, all.name, all.words) = (newID(), "By the lake", "All day")
        try store.chose(all, from: Store.draft)
        expect(try store.note(Store.draft) == nil, "their words go with them")
        for i in order { _ = await keeper.bring(all.left[i], of: all.id, picked: { nil }, when: when) }
        let entry = try store.entries().first
        expect(try store.entries().count == 1 && entry?.name == "By the lake" && entry?.words == "All day", "with words they are one moment")
        expect(entry?.timing == at(2015), "from when the first that was chosen and has a date was taken, whichever comes first")
        expect(try store.photos(of: all.moment!).map(\.asset) == ["a", "b", "c"], "in the order they were chosen")
    }
    // Onto a moment that is there.
    let place = Place(), shelf = FakeShelf()
    shelf.has = ["a": shot(1, taken: "2015:06:13 10:00:00"), "b": shot(2)]
    let store = try place.open(), keeper = Keeper(store: store, shelf: shelf), moment = Entry(id: newID(), name: "A day", timing: at(2019))
    try store.put(moment, Photo(id: newID(), entry: moment.id, ratio: 1, asset: "a"))
    var all = batch(["a", "b"], from: 2)
    (all.moment, all.isJoining) = (moment.id, true)
    try store.chose(all)
    let came = try await keeper.bringAll(all.id)
    if case .known = came[0] {} else { expect(false, "one that is on the moment is not put there twice") }
    expect(try store.entry(moment.id) == moment && store.photos(of: moment.id).map(\.asset) == ["a", "b"], "onto a moment they go after those that are there, and its date stays")
    var more = batch(["c", "d"], from: 3)
    shelf.has["c"] = shot(3)
    shelf.has["d"] = shot(4)
    (more.moment, more.isJoining) = (moment.id, true)
    try store.chose(more)
    try store.remove(entry: moment.id)
    _ = try await keeper.bringAll(more.id)
    expect(try store.entries().isEmpty && store.photos().isEmpty && store.batches().isEmpty, "taken off meanwhile, it does not come back with them")
}

@MainActor private func withoutDate() async throws {
    let place = Place(), shelf = FakeShelf()
    shelf.has = ["a": shot(1), "b": shot(2, taken: "2015:06:13 10:00:00"), "c": shot(3, taken: "2150:01:01 10:00:00")]
    let store = try place.open(), keeper = Keeper(store: store, shelf: shelf)
    let all = batch(["a", "b", "c"])
    try store.chose(all)
    let came = try await keeper.bringAll(all.id)
    if case .undated(_, false) = came[0], case .undated(_, true) = came[2] {} else { expect(false, "one without a date, and one from a time to come, are told") }
    expect(try store.entries().map(\.timing) == [at(2015)], "the others do not wait for them")
    expect(try store.batches().first?.left.map(\.asset) == ["a", "c"], "and they are not forgotten")
    let said = try store.answer(all.left.filter { $0.asset != "b" }, of: all.id, timing: at(2009))!
    _ = try await keeper.bringAll(said.id)
    expect(try store.entries().map(\.timing).sorted() == [at(2009), at(2009), at(2015)].sorted() && store.batches().isEmpty, "the answer is for those without a date only")

    var pointed = batch(["d", "e"])
    (pointed.timing, pointed.hasPlace) = (at(1999), true)
    shelf.has["d"] = shot(4)
    shelf.has["e"] = shot(5, taken: "2016:06:13 10:00:00")
    try store.chose(pointed)
    _ = try await keeper.bringAll(pointed.id)
    expect(try store.entries().contains { $0.timing == at(1999) } && store.entries().contains { $0.timing == at(2016) }, "where a place on the line was touched, it is for those without a date")
    pointed = batch(["f"])
    (pointed.timing, pointed.hasPlace, pointed.isSaid) = (at(2001), true, true)
    shelf.has["f"] = shot(6, taken: "2017:06:13 10:00:00")
    try store.chose(pointed)
    _ = try await keeper.bringAll(pointed.id)
    expect(try store.photos(inLibrary: "f", nil).first.flatMap { store.entry($0.entry)?.timing } == at(2001), "what was said is for all of them")
}

@MainActor private func takenBack() async throws {
    let place = Place(), shelf = FakeShelf()
    shelf.has = ["a": shot(1, taken: "2009:07:03 10:00:00"), "b": shot(2, taken: "2015:06:13 10:00:00"), "c": shot(3, taken: "2018:06:13 10:00:00")]
    let store = try place.open(), keeper = Keeper(store: store, shelf: shelf), all = batch(["a", "b", "c"])
    let before = Entry(id: newID(), name: "Before", timing: at(2000))
    try store.put(before)
    try store.chose(all)
    for one in all.left.prefix(2) { _ = await keeper.bring(one, of: all.id, picked: { nil }, when: when) }
    try store.takeBack(all.id, store.entries().map(\.id).filter { $0 != before.id }, into: (Store.draft, "words"))
    expect(try store.entries() == [before] && store.photos().isEmpty && contents(place.folder, "Copies").isEmpty, "one undo takes back all that came")
    if case .over = await keeper.bring(all.left[2], of: all.id, picked: { shelf.has["c"] }, when: when) {} else { expect(false, "and what was still coming does not") }
    expect(try store.photos().isEmpty && contents(place.folder, "Copies").isEmpty && store.note(Store.draft) == "words", "nothing of it is left, and the words are back")
    expect(shelf.has.count == 3, "the library keeps its photos")

    // Someone else is here now.
    try store.signedIn(Member(id: "one", email: "one@example.com"))
    let theirs = batch(["a"])
    try store.chose(theirs)
    try store.signedIn(Member(id: "two", email: "two@example.com"))
    if case .over = await keeper.bring(theirs.left[0], of: theirs.id, picked: { shelf.has["a"] }, when: when) {} else { expect(false, "what one person chose does not go to another") }
    expect(try store.batches().isEmpty && store.entries().isEmpty, "who sees nothing of it")
    try store.signedIn(Member(id: "one", email: "one@example.com"))
    _ = try await keeper.bringAll(theirs.id)
    expect(try store.photos().map(\.asset) == ["a"], "and it goes on when they are back")
}

@MainActor private func onceOnly() async throws {
    let place = Place(), shelf = FakeShelf(), me = Member(id: "me", email: "me@example.com")
    shelf.has = ["a": shot(1, taken: "2009:07:03 10:00:00"), "b": shot(2, taken: "2015:06:13 10:00:00"), "c": shot(3, taken: "2018:06:13 10:00:00")]
    shelf.clouds = ["b": "cloud-b"]
    let store = try place.open(), keeper = Keeper(store: store, shelf: shelf)
    try store.signedIn(me)
    // "a" was added on the web, and "b" on another phone.
    func theirs(_ asset: String, _ year: Int, libraryId: String?) throws -> (TheirEntry, TheirPhoto) {
        let file = PhotoFile(shelf.has[asset]!)!, entry = PhotoID.alone(of: me.id, print: file.print, nth: 0)
        return (TheirEntry(id: entry, timing: at(year), version: 1),
                TheirPhoto(id: PhotoID.photo(of: me.id, on: entry, hash: file.hash, nth: 0), entry: entry, type: file.type!, bytes: file.bytes, width: file.width, height: file.height, fullKept: libraryId == nil, libraryId: libraryId, version: 1))
    }
    let there = try [theirs("a", 2009, libraryId: nil), theirs("b", 2015, libraryId: "cloud-b")]
    _ = try store.takeIn(News(items: there.map(\.0), next: "1"), of: me.id)
    _ = try store.takeIn(News(items: there.map(\.1), next: "1"), of: me.id)
    let all = batch(["a", "b", "c"])
    try store.chose(all)
    let came = try await keeper.bringAll(all.id)
    if case .known(let photo) = came[1] { expect(photo.id == there[1].1.id, "one from another phone is known by its name in iCloud") } else { expect(false, "one from another phone is known") }
    _ = try store.joinTwins()
    expect(try store.photos().count == 3 && store.entries().count == 3 && store.photo(there[0].1.id)?.asset == "a", "one that was added on the web is joined with it, and is there once")
    let again = batch(["a", "b", "c"])
    try store.chose(again)
    let second = try await keeper.bringAll(again.id)
    expect(try second.allSatisfy { if case .known = $0 { true } else { false } } && store.photos().count == 3 && store.batches().isEmpty, "chosen once more, none is there twice")
}

@MainActor private func manyOfThem() async throws {
    let place = Place(), shelf = FakeShelf()
    let assets = (0..<300).map { "many-\($0)" }
    for (i, asset) in assets.enumerated() { shelf.has[asset] = shot(1000 + i, taken: "\(2000 + i % 25):07:03 10:00:00") }
    let store = try place.open(), keeper = Keeper(store: store, shelf: shelf), all = batch(assets)
    let clock = ContinuousClock()
    let write = try clock.measure { try store.chose(all) }
    let bring = try await clock.measure { try await keeper.bringAll(all.id) }
    expect(try store.photos().count == 300 && store.batches().isEmpty, "300 are all there")
    let back = try clock.measure { try store.takeBack(all.id, store.entries().map(\.id)) }
    expect(try store.photos().isEmpty && contents(place.folder, "Copies").isEmpty, "and all gone again")
    print("300 at once: written down in \(write), brought in \(bring), taken back in \(back)")
}
