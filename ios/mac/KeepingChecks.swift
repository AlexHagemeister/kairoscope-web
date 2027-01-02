import CoreGraphics
import Foundation
import ImageIO

// The store, the way from the shutter to the library, and what is taken over from the small test. "Killed" is an error thrown
// between two steps: nothing after it is done, and the store is opened anew from what is on the disk.

struct Killed: Error {}
let files = FileManager.default

/// A library that is made up: what it has, and what goes wrong in it.
/// Changed by the checks while photos are still being read on other threads.
@propertyWrapper final class Locked<Value>: @unchecked Sendable {
    private let lock = NSLock()
    private var value: Value
    init(wrappedValue: Value) { value = wrappedValue }
    var wrappedValue: Value {
        get { lock.withLock { value } }
        set { lock.withLock { value = newValue } }
    }
}
final class FakeShelf: Shelf, @unchecked Sendable {
    var isAllowed = true
    var isLimited = false, isDumb = false
    var seesAll: Bool { isAllowed && !isLimited }
    /// Their originals are not on this phone.
    @Locked var inCloud: Set<String> = []
    var wasAsked = true
    @Locked var has: [String: Data] = [:]
    var clouds: [String: String] = [:]
    var fails = 0
    /// Gone right after it was named, or right after the library had it.
    var diesAfterNaming = false, diesAfterKeeping = false
    private var count = 0
    func ask() async -> Bool { isAllowed }
    func has(_ asset: String) -> Bool { has[asset] != nil }
    func keep(_ shot: Shot, named: @escaping @Sendable (String) -> Void) async throws -> String {
        if fails > 0 {
            fails -= 1
            throw ShelfProblem.failed
        }
        if takes > 0 { try await Task.sleep(for: .seconds(takes)) }
        count += 1
        let asset = "asset-\(count)"
        named(asset)
        if diesAfterNaming { try await forever() }
        has[asset] = shot.data
        if diesAfterKeeping { try await forever() }
        return asset
    }
    /// How long it takes to keep one, in seconds.
    var takes = 0.0
    private func forever() async throws { try await Task.sleep(for: .seconds(3600)) }
    var edited: [String: Data] = [:]
    /// What the library has as its date.
    var dates: [String: Date] = [:]
    func created(_ asset: String) -> Date? { dates[asset] }
    /// How long one takes to come from iCloud, in seconds.
    var fetches = 0.0
    /// They are there, and cannot be had just now.
    @Locked var unreached: Set<String> = []
    func file(_ asset: String, mayFetch: Bool) async -> InLibrary? {
        if unreached.contains(asset) { return nil }
        if inCloud.contains(asset) {
            guard mayFetch else { return nil }
            if fetches > 0 { try? await Task.sleep(for: .seconds(fetches)) }
        }
        return has[asset].map { InLibrary(original: $0, edited: edited[asset]) }
    }
    func asset(of libraryId: String) async throws -> String? {
        if isDumb { throw ShelfProblem.failed }
        return clouds.first { $0.value == libraryId && has[$0.key] != nil }?.key
    }
    func libraryIds(_ assets: [String]) async -> [String: String] { clouds.filter { assets.contains($0.key) } }
}

final class Place {
    let root = files.temporaryDirectory.appending(path: "kairoscope-checks-\(UUID().uuidString)")
    var folder: URL { root.appending(path: "Kairoscope") }
    var old: URL { root.appending(path: "Line") }
    func open(diesAt: String? = nil, times: Int = 1) throws -> Store {
        let left = Left(times)
        return try Store(folder, before: old) { if $0 == diesAt, left.next() { throw Killed() } }
    }
    deinit { try? files.removeItem(at: root) }
}
/// Counts down, and says when it is there.
final class Left: @unchecked Sendable {
    private var n: Int
    init(_ n: Int) { self.n = n }
    func next() -> Bool { n -= 1; return n == 0 }
}

let timing = #"{"end":null,"start":{"about":false,"from":{"day":1,"hour":2,"minute":56,"month":1,"year":2027},"v":1}}"#
func jpeg(_ width: Int = 1200, _ height: Int = 1600, turned: Bool = false) -> Data {
    let drawing = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
    drawing.setFillColor(CGColor(srgbRed: 0.4, green: 0.5, blue: 0.3, alpha: 1))
    drawing.fill(CGRect(x: 0, y: 0, width: width, height: height))
    let data = NSMutableData()
    let out = CGImageDestinationCreateWithData(data, "public.jpeg" as CFString, 1, nil)!
    CGImageDestinationAddImage(out, drawing.makeImage()!, (turned ? [kCGImagePropertyOrientation: 6] : [:]) as CFDictionary)
    CGImageDestinationFinalize(out)
    return data as Data
}
func newID() -> String { UUID().uuidString.lowercased() }
func contents(_ folder: URL, _ name: String) -> [String] { ((try? files.contentsOfDirectory(atPath: folder.appending(path: name).path)) ?? []).sorted() }

@MainActor
func keepingChecks() async throws {
    try ids()
    try store()
    try puttingAside()
    try await notRead()
    try await racing()
    try await shots()
    try await takingOver()
    try await unfinished()
}

private func ids() throws {
    let entry = "0b8f4c1e-5a53-4d0c-9d3e-2f6f3a8f1c11"
    for (size, photo, fourth, alone) in [ // identity.test.ts
        (5, "f5a56f77-c5ef-8443-9aac-720239da6023", "1c2d8cda-07c4-8c9c-80bb-f7a972f90130", "133691b9-1890-81ba-8a05-08743c31b871"),
        (98304, "238224a7-803b-888d-9886-50898c13df1a", "439eda41-8ceb-8db3-b5fe-c8c7a9e8d6f2", "5d73fb0f-4205-8dba-b6cf-87d20b4e62d9"),
        (98305, "5fe81577-6e4d-82d4-beda-0be41c31b1bf", "2346cb40-b9fb-87d9-ac14-50269c8dbd1c", "2ad0b4b8-d6e0-88ac-b8f5-95de87937137"),
        (4_000_000, "a949bffd-e4f7-87f4-897f-48704396b8ee", "fa225ed1-5c5e-804e-8ca2-c2e47e4188c2", "dc80dcd2-d08b-8277-9997-f7b2cbfd648e"),
        (9_000_001, "db1e8cd5-a10c-8772-a1fc-6a0ef77fb81c", "1820aee3-62c7-8bc4-afbf-855b6e8d3220", "a74afb8b-4ad7-8205-ac95-6e4cb258b1df"),
    ] {
        let file = Data((0..<size).map { UInt8(truncatingIfNeeded: ($0 * 31 + ($0 >> 8)) & 255) })
        let hash = PhotoID.hash(file)
        expect(PhotoID.photo(of: "ada", on: entry, hash: hash, nth: 0) == photo && PhotoID.photo(of: "ada", on: entry, hash: hash, nth: 3) == fourth
               && PhotoID.alone(of: "ada", print: PhotoID.print(file), nth: 0) == alone, "a file of \(size) bytes has the IDs that the web gives it")
    }
    let file = PhotoFile(jpeg(1600, 1200, turned: true))
    expect(file?.width == 1200 && file?.height == 1600 && file?.type == "image/jpeg", "a photo that lies on its side is measured the right way up")
    let small = PhotoFile.small(jpeg())!
    expect(max(small.width, small.height) == 640 && small.width == 480, "its small copy is 640 px on the longest side")
    expect(PhotoFile.small(jpeg(300, 200)).map { max($0.width, $0.height) } == 300, "and never larger than the photo")
}

private func store() throws {
    let place = Place()
    var store = try place.open()
    expect(try store.entries().isEmpty && store.photos().isEmpty && store.unsent().isEmpty, "a fresh store is empty")
    let (both, said) = (newID(), newID())
    let photos = [2.0, 1.0].map { Photo(id: newID(), entry: both, place: $0, ratio: 0.75, asset: "in the library") }
    try store.put(Entry(id: both, name: "By the lake", words: "Cold.\n“So cold”", timing: timing), photos[0])
    try store.put(photos[1])
    try store.put(Entry(id: said, words: "It rained.", timing: timing))
    try store.put(copy: PhotoFile.small(jpeg())!, of: photos[0].id)
    store = try place.open()
    expect(try store.entries().count == 2 && store.entry(both)?.words == "Cold.\n“So cold”" && store.entry(both)?.timing == timing, "what was put is there after closing")
    expect(try store.photos(of: both).map(\.id) == [photos[1].id, photos[0].id], "an entry's photos come in their order")
    expect(try store.photos(of: said).isEmpty, "and words need none")
    expect(store.unsent().map(\.id) == [both, photos[0].id, photos[1].id, said], "all of it waits to be sent, in the order it was made")

    let turn = store.unsent()[0].turn
    try store.put(Entry(id: both, name: "By the river", timing: timing))
    let again = store.unsent().last!
    expect(again.id == both && again.turn > turn && store.unsent().count == 4, "a change waits with a turn of its own")
    expect(try store.photos(of: both).count == 2 && store.photo(photos[0].id)?.asset == "in the library", "and leaves the photos alone")

    try store.put(libraryIds: [photos[0].id: "cloud", "nobody": "x"])
    expect(store.photo(photos[0].id)?.libraryId == "cloud" && store.photo(photos[0].id)?.asset == "in the library" && store.withoutLibraryId().map(\.id) == [photos[1].id], "its name on other devices stands beside its name here")
    expect(store.photo(photos[0].id)?.fullKept == false, "a photo from this phone is a link")

    try store.remove(entry: both)
    expect(try store.entry(both) == nil && store.photos().isEmpty && contents(place.folder, "Copies").isEmpty, "deleting an entry takes its photos and their copies along")
    expect(!store.unsent().contains { $0.isGone } && store.unsent().count == 1, "the account never had it, so there is nothing to tell")
    let bytes = ["line.sqlite", "line.sqlite-wal"].compactMap { try? Data(contentsOf: place.folder.appending(path: $0)) }.reduce(Data(), +)
    expect(bytes.range(of: Data("By the river".utf8)) == nil && bytes.range(of: Data("So cold".utf8)) == nil && bytes.range(of: Data("It rained.".utf8)) != nil, "and nothing it said is left in the file")

    do {
        try store.put(Entry(id: newID(), name: "half", timing: timing), Photo(id: newID(), entry: "no such entry", ratio: 1))
        expect(false, "a photo of no entry is refused")
    } catch { expect(try !store.entries().contains { $0.name == "half" }, "a change that fails half way did not happen") }

    try store.note("draft", "a few")
    expect(try store.note("draft") == "a few", "a note is kept")
    try store.note("draft", nil)
    expect(try store.note("draft") == nil, "and let go of")

    // Not ours to read.
    let broken = Place()
    _ = try broken.open()
    for end in ["-wal", "-shm"] { try? files.removeItem(atPath: broken.folder.path + "/line.sqlite" + end) }
    try Data(repeating: 7, count: 9000).write(to: broken.folder.appending(path: "line.sqlite"))
    expect(try broken.open().entries().isEmpty && contents(broken.folder, "").contains { $0.hasPrefix("unread-") }, "a file that cannot be read is put aside, and never written over")

    // With all that belongs to it, and the shots go on to the library.
    let damaged = Place()
    do {
        let store = try damaged.open()
        let (entry, photo, shot) = (newID(), newID(), newID())
        try store.put(Entry(id: entry, name: "x", timing: timing), Photo(id: photo, entry: entry, ratio: 1, asset: "A"))
        try store.put(copy: PhotoFile.small(jpeg())!, of: photo)
        try store.began(shot, at: Date(), nil, nil)
        try store.came(shot, Shot(data: jpeg(), isProxy: false, at: Date()))
    }
    for end in ["-wal", "-shm"] { try? files.removeItem(atPath: damaged.folder.path + "/line.sqlite" + end) }
    try Data(repeating: 7, count: 9000).write(to: damaged.folder.appending(path: "line.sqlite"))
    let anew = try damaged.open()
    let aside = contents(damaged.folder, "").first { $0.hasPrefix("unread-") } ?? "none"
    expect(anew.hasBegunAnew && contents(damaged.folder, aside + "/Copies").count == 1 && anew.waiting().filter(\.hasFile).count == 1, "its small copies go aside with it, and a shot on its way stays one")

    // Damage in the middle: it says so, or shows all there is. Never less, and nothing is erased.
    let torn = Place()
    do {
        let store = try torn.open()
        for i in 0..<400 { try store.put(Entry(id: newID(), name: "n\(i)", words: String(repeating: "w", count: 500), timing: timing)) }
        try store.put(copy: PhotoFile.small(jpeg())!, of: "nobody")
    }
    let file = torn.folder.appending(path: "line.sqlite")
    let good = try Data(contentsOf: file)
    var (less, refused) = (0, 0)
    for page in 1..<(good.count / 4096) {
        var bad = good
        bad.replaceSubrange(page * 4096..<(page + 1) * 4096, with: Data(repeating: 9, count: 4096))
        for end in ["-wal", "-shm"] { try? files.removeItem(atPath: file.path + end) }
        try bad.write(to: file)
        do { if try torn.open().entries().count != 400 { less += 1 } } catch { refused += 1 }
    }
    expect(less == 0 && refused > 50, "a line that is damaged in the middle is never shown with less on it (\(refused) of \(good.count / 4096 - 1) were refused)")
}

/// A file that cannot be read goes aside with all that belongs to it, wherever the phone stops the app in between.
/// "Could not be read" is never "is not there".
private func notRead() async throws {
    let place = Place()
    var store = try place.open()
    let (entry, id, shot) = (newID(), newID(), newID())
    try store.put(Entry(id: entry, timing: timing), Photo(id: id, entry: entry, ratio: 1, asset: "in the library"))
    expect(try store.copy(of: id) == nil, "a photo with no small copy has none")
    try Data("half a file".utf8).write(to: place.folder.appending(path: "Copies/\(id).jpg"))
    let isRead = (try? store.copy(of: id)) != nil
    expect(try !isRead && store.hasCopy(of: id), "one that cannot be read is said to be there, and not that there is none")

    let waiting = place.folder.appending(path: "Waiting")
    let file = waiting.appending(path: "\(shot).photo")
    try jpeg().write(to: file)
    let taken = Date(timeIntervalSince1970: 1_700_000_000)
    try files.setAttributes([.modificationDate: taken], ofItemAtPath: file.path)
    // Its name can be read, and nothing else about it.
    try files.setAttributes([.posixPermissions: 0o400], ofItemAtPath: waiting.path)
    store = try place.open()
    let before = store.waiting()
    try files.setAttributes([.posixPermissions: 0o700], ofItemAtPath: waiting.path)
    store = try place.open()
    expect(before.isEmpty && store.waiting().first?.at == taken, "a shot whose time cannot be read gets no other, and its own once it can")

    let other = try Database(place.folder.appending(path: "line.sqlite"))
    try other.script("ALTER TABLE links RENAME TO away")
    let shelf = FakeShelf()
    shelf.has["in the library"] = jpeg()
    let keeper = await Keeper(store: store, shelf: shelf)
    var isTold = false
    do { _ = try await keeper.known("in the library") } catch { isTold = true }
    try other.script("ALTER TABLE away RENAME TO links")
    let known = try await keeper.known("in the library")
    expect(isTold && known?.id == id, "whether a photo is on the line already is never guessed")

    // The app has it twice for a moment, and both write.
    try other.script("BEGIN IMMEDIATE; INSERT INTO notes (name, text) VALUES ('from the other', '')")
    let over = Task.detached {
        try await Task.sleep(for: .milliseconds(300))
        try other.script("COMMIT")
    }
    let writing = Task.detached { [store] in try store.note("from this one", "") }
    let wrote = await writing.result
    try await over.value
    let hasBoth = try store.note("from the other") == "" && store.note("from this one") == ""
    if case .failure(let problem) = wrote { print("      ", problem) }
    expect(hasBoth, "two that write at once wait for each other")
}

private func puttingAside() throws {
    /// A line with one photo, its small copy, and a shot on its way, and then its file is damaged. Gives the photo.
    func fill(_ place: Place, _ damage: UInt8) throws -> String {
        let (entry, photo, shot) = (newID(), newID(), newID())
        do {
            let store = try place.open()
            try store.put(Entry(id: entry, name: "x", timing: timing), Photo(id: photo, entry: entry, ratio: 1, asset: "A"))
            try store.put(copy: PhotoFile.small(jpeg())!, of: photo)
            try store.began(shot, at: Date(), nil, nil)
            try store.came(shot, Shot(data: jpeg(), isProxy: false, at: Date()))
        }
        for (end, data) in [("", Data(repeating: damage, count: 9000)), ("-wal", Data("the log".utf8)), ("-shm", Data())] { try data.write(to: place.folder.appending(path: "line.sqlite" + end)) }
        return photo
    }
    func aside(_ place: Place) -> [String] { contents(place.folder, "").filter { $0.hasPrefix("unread") } }
    func isWhole(_ place: Place, _ name: String, _ photo: String, _ damage: UInt8) -> Bool {
        let read = { (file: String) in try? Data(contentsOf: place.folder.appending(path: name + "/" + file)) }
        return read("line.sqlite") == Data(repeating: damage, count: 9000) && read("line.sqlite-wal") != nil && read("line.sqlite-shm") != nil && contents(place.folder, name + "/Copies") == [photo + ".jpg"]
    }

    var kills = 0
    while true {
        let place = Place()
        let photo = try fill(place, 7)
        guard (try? place.open(diesAt: "while it is put aside", times: kills + 1)) == nil else { break }
        kills += 1
        // And once more on the second try, as soon as that goes on.
        _ = try? place.open(diesAt: "while it is put aside")
        let store = try place.open()
        let names = aside(place)
        expect(try names.count == 1 && isWhole(place, names[0], photo, 7) && store.entries().isEmpty && contents(place.folder, "Copies").isEmpty && store.waiting().filter(\.hasFile).count == 1, "stopped at step \(kills) of putting it aside, it goes on there, and nothing is missing")
        expect(try store.hasBegunAnew && place.open().hasBegunAnew, "and they are told, on each start until they were")
        store.wasTold()
        expect(try !place.open().hasBegunAnew, "and then no more")
    }
    expect(kills == 7, "it was stopped between each two steps (\(kills))")

    // And once more, in the same second.
    let twice = Place()
    let first = try fill(twice, 7)
    try twice.open().wasTold()
    let second = try fill(twice, 8)
    let store = try? twice.open()
    let names = aside(twice)
    expect(names.count == 2 && isWhole(twice, names[0], first, 7) && isWhole(twice, names[1], second, 8) && store?.hasBegunAnew == true, "a second one goes beside the first, and they are told again")
}

/// Something is taken off the line while something else is still at work on it.
@MainActor
private func racing() async throws {
    let place = Place()
    let store = try place.open()
    let keeper = Keeper(store: store, shelf: FakeShelf())
    let (entry, photo) = (Entry(id: newID(), name: "x", timing: timing), newID())
    try store.put(entry, Photo(id: photo, entry: entry.id, ratio: 1, asset: "A"))
    let before = store.photo(photo)!
    try store.remove(photo: photo)
    expect((try? store.put(before)) == nil && store.photo(photo) == nil && store.unsent().map(\.id) == [entry.id], "a photo that was taken off is not put back by what was read before")
    try store.put(ratio: 2, of: photo)
    expect(store.photo(photo) == nil, "nor by what its file says")
    try store.remove(entry: entry.id)
    expect((try? store.put(entry)) == nil && store.entry(entry.id) == nil, "and a moment neither")

    let taken = Entry(id: newID(), name: "z", timing: timing)
    try store.put(taken)
    try store.remove(entry: taken.id, into: ("draft", "z"))
    expect(try store.entry(taken.id) == nil && store.note("draft") == "z", "words that are taken back are in the draft again")

    let other = Entry(id: newID(), name: "y", timing: timing)
    try store.put(other)
    let data = jpeg(64, 48)
    var back = 0
    for i in 0..<1000 {
        let id = newID()
        try store.put(Photo(id: id, entry: other.id, ratio: 1, asset: "B"))
        let reading = Task { await keeper.read(data, of: id, asItStays: false) }
        try await Task.sleep(for: .microseconds(300 + i % 40 * 25))
        try store.remove(photo: id)
        await reading.value
        if store.photo(id) != nil { back += 1 }
    }
    expect(back == 0 && contents(place.folder, "Copies").isEmpty, "one that is taken off while its file is read stays off (\(back) of 1000 came back)")

    let id = newID()
    try store.put(Photo(id: id, entry: other.id, ratio: 1, asset: "B"))
    await keeper.read(data, of: id, asItStays: false)
    expect(store.photo(id).map { $0.ratio > 1.3 && $0.ratio < 1.4 && $0.asset == "B" } == true && store.unsent().last?.id == id, "and of one that is there, its shape is kept, and sent")
}

@MainActor
private func shots() async throws {
    let data = jpeg()
    let began = Date(timeIntervalSince1970: 1_798_800_000)
    /// The shutter goes, and each step is done until the one where the app is gone. Then it starts again.
    func shoot(_ what: String, name: String = "", diesAt: String? = nil, shelf: FakeShelf = FakeShelf(), offTheLine: Bool = false, steps: Int = 3) async throws -> (Store, Keeper, FakeShelf, String, Keeper.Went?) {
        let place = Place()
        places.append(place)
        let keeper = Keeper(store: try place.open(diesAt: diesAt), shelf: shelf)
        let (entry, photo) = (newID(), newID())
        var went: Keeper.Went?
        _ = keeper.began(photo, at: began, Entry(id: entry, name: name, timing: timing), Photo(id: photo, entry: entry, ratio: 0.75))
        if steps > 1 { await keeper.came(photo, Shot(data: data, isProxy: false, at: began)) }
        if offTheLine { try keeper.store.remove(entry: entry) }
        if steps > 2 {
            if shelf.diesAfterNaming || shelf.diesAfterKeeping {
                let task = Task { await keeper.keep(photo) }
                try await Task.sleep(for: .milliseconds(150))
                _ = task
            } else { went = await keeper.keep(photo) }
        }
        (shelf.diesAfterNaming, shelf.diesAfterKeeping) = (false, false)
        let after = Keeper(store: try place.open(), shelf: shelf)
        return (after.store, after, shelf, photo, went)
    }
    func isWhole(_ store: Store, _ shelf: FakeShelf, _ photo: String) -> Bool {
        store.waiting().isEmpty && shelf.has.count == 1 && store.photo(photo)?.asset == shelf.has.keys.first && (try? store.copy(of: photo)) != nil && contents(places.last!.folder, "Waiting").isEmpty
    }

    var (store, keeper, shelf, photo, went) = try await shoot("")
    expect(went == .kept && isWhole(store, shelf, photo) && shelf.has.values.first == data, "a shot goes to the library untouched, and on the line")
    expect(store.unread().count == 1, "what it is known by is not taken from the camera's file, since the library may write into it")
    shelf.clouds = [store.photo(photo)!.asset!: "cloud"]
    await keeper.lookUp()
    expect(store.unread().isEmpty, "and is read from the library")
    expect(store.photo(photo)?.libraryId == "cloud", "its name in iCloud is found out later")

    (store, keeper, shelf, photo, _) = try await shoot("", steps: 1)
    expect(try keeper.findLost() == .init(whole: 1) && store.entries().isEmpty && store.photos().isEmpty && store.waiting().isEmpty, "gone before the camera gave it: it is said to be lost, and is not on the line")
    (store, keeper, shelf, photo, _) = try await shoot("", name: "A swim", steps: 1)
    expect(try keeper.findLost() == .init(whole: 1) && store.entries().map(\.name) == ["A swim"] && store.photos().isEmpty, "but what was written with it stays")
    (store, keeper, shelf, photo, went) = try await shoot("", diesAt: "before its file is written")
    expect(went == .kept && isWhole(store, shelf, photo), "with no room for its file it still goes to the library")

    (store, keeper, shelf, photo, _) = try await shoot("", steps: 2)
    expect(keeper.findLost() == .init() && store.photo(photo) != nil && store.waiting(photo)?.hasFile == true, "gone before the library was asked: it is on the line")
    var brought = await keeper.bringIn()
    expect(brought == .init() && isWhole(store, shelf, photo), "and goes to the library on the next start")

    shelf = FakeShelf()
    shelf.diesAfterNaming = true
    (store, keeper, shelf, photo, _) = try await shoot("", shelf: shelf)
    expect(shelf.has.isEmpty && store.waiting(photo)?.asset != nil, "gone after it was named, before the library had it")
    brought = await keeper.bringIn()
    expect(brought == .init() && isWhole(store, shelf, photo), "it is put there once")

    shelf = FakeShelf()
    shelf.diesAfterKeeping = true
    (store, keeper, shelf, photo, _) = try await shoot("", shelf: shelf)
    expect(shelf.has.count == 1 && store.photo(photo)?.asset == nil, "gone after the library had it, before that was written down")
    brought = await keeper.bringIn()
    expect(brought == .init() && isWhole(store, shelf, photo), "it is found there, and not put there twice")

    (store, keeper, shelf, photo, _) = try await shoot("", diesAt: "before its file is erased")
    expect(store.waiting().isEmpty && shelf.has.count == 1 && contents(places.last!.folder, "Waiting").isEmpty, "gone before its file was erased: the next start erases it")

    shelf = FakeShelf()
    shelf.fails = 1
    (store, keeper, shelf, photo, went) = try await shoot("", shelf: shelf)
    expect(went == .later(isForbidden: false) && store.photo(photo) != nil, "what the library could not take is on the line and waits")
    brought = await keeper.bringIn()
    expect(isWhole(store, shelf, photo), "and is tried again")

    shelf = FakeShelf()
    shelf.isAllowed = false
    (store, keeper, shelf, photo, went) = try await shoot("", shelf: shelf)
    brought = await keeper.bringIn()
    expect(went == .later(isForbidden: true) && brought.later == 0 && !brought.isRefused && store.waiting(photo)?.hasFile == true, "with no access to the library it waits, and nobody is asked twice")
    shelf.isAllowed = true
    _ = await keeper.bringIn()
    expect(isWhole(store, shelf, photo), "until it may")

    (store, keeper, shelf, photo, _) = try await shoot("", offTheLine: true, steps: 2)
    expect(try store.photos().isEmpty && store.waiting().count == 1, "taken off the line on its way")
    _ = await keeper.bringIn()
    expect(try shelf.has.count == 1 && store.waiting().isEmpty && store.photos().isEmpty && contents(places.last!.folder, "Copies").isEmpty, "the library gets it all the same, and the line does not")
    (store, keeper, shelf, photo, _) = try await shoot("", offTheLine: true, steps: 2)
    expect(keeper.erase(photo) && store.waiting().isEmpty && contents(places.last!.folder, "Waiting").isEmpty, "or it is erased, if they say so")

    // It was lost, and its small copy was there already.
    (store, keeper, shelf, photo, _) = try await shoot("", steps: 1)
    try store.put(copy: PhotoFile.small(data)!, of: photo)
    expect(try keeper.findLost() == .init(butCopies: 1) && store.photos().map(\.id) == [photo] && store.entries().count == 1 && store.waiting().isEmpty, "gone before the camera gave it, with its small copy on the line: the moment stays with that")

    // Whether there is one cannot be told just now: not for its file, and not for what is written down of it.
    (store, keeper, shelf, photo, _) = try await shoot("", steps: 1)
    try store.put(copy: PhotoFile.small(data)!, of: photo)
    let copies = places.last!.folder.appending(path: "Copies")
    try files.setAttributes([.posixPermissions: 0], ofItemAtPath: copies.path)
    var lost = keeper.findLost()
    went = await keeper.keep(photo)
    try files.setAttributes([.posixPermissions: 0o755], ofItemAtPath: copies.path)
    expect(try lost == .init() && went == .later(isForbidden: false) && store.photos().map(\.id) == [photo] && store.waiting().count == 1, "a small copy that cannot be looked for just now is not taken for none, and nothing goes")
    let beside = try Database(places.last!.folder.appending(path: "line.sqlite"))
    try beside.script("ALTER TABLE photos RENAME TO away")
    lost = keeper.findLost()
    try beside.script("ALTER TABLE away RENAME TO photos")
    expect(try lost == .init() && store.photos().map(\.id) == [photo] && store.waiting().count == 1, "nor is a photo that cannot be read")
    expect(try keeper.findLost() == .init(butCopies: 1) && store.photos().map(\.id) == [photo] && store.waiting().isEmpty, "and when it can be told again, the moment stays with its small copy")

    // It is there, and cannot be read just now.
    (store, keeper, shelf, photo, _) = try await shoot("", steps: 2)
    let file = places.last!.folder.appending(path: "Waiting/\(photo).photo")
    try files.setAttributes([.posixPermissions: 0], ofItemAtPath: file.path)
    brought = await keeper.bringIn()
    expect(try keeper.findLost() == .init() && brought == .init(later: 1) && files.fileExists(atPath: file.path) && store.photos().count == 1 && keeper.working.isEmpty, "a file that cannot be read just now is not lost")
    try files.setAttributes([.posixPermissions: 0o644], ofItemAtPath: file.path)
    brought = await keeper.bringIn()
    expect(brought == .init() && isWhole(store, shelf, photo), "and goes to the library when it can")

    // One that was edited since, and one that has another name on a new phone.
    let asset = store.photo(photo)!.asset!
    let id = newID()
    try store.put(Entry(id: id, timing: timing), Photo(id: id, entry: id, ratio: 1, asset: asset))
    shelf.edited[asset] = jpeg(800, 800)
    await keeper.lookUp()
    expect((try? store.copy(of: id)).map { $0.width == $0.height } == true && store.photo(id)?.ratio == 1, "an edited photo is shown as it looks now")
    shelf.clouds[asset] = "cloud"
    expect(store.withoutLibraryId().isEmpty && store.withoutLibraryId(at: Date().addingTimeInterval(90_000)).count == 2, "a name in iCloud that was not there is asked for again a day later")
    try store.put(libraryIds: [id: "cloud"])
    shelf.has["new"] = shelf.has.removeValue(forKey: asset)
    shelf.clouds = ["new": "cloud"]
    let known = try await keeper.known("new")
    let other = newID()
    try store.put(Entry(id: other, name: "other", timing: timing), Photo(id: other, entry: other, ratio: 1, asset: "new"))
    // One from the account: this library knows it by its name in iCloud only.
    let (theirs, server) = (Photo(id: newID(), entry: id, ratio: 1, libraryId: "elsewhere"), shelf)
    server.has["here"] = jpeg()
    server.clouds["here"] = "elsewhere"
    try store.put(theirs)
    let itsName = await keeper.find(theirs)
    let missing = await keeper.find(Photo(id: theirs.id, entry: id, ratio: 1, libraryId: "nowhere"))
    expect(itsName == "here" && store.photo(theirs.id)?.asset == "here" && missing == nil, "a link from the account is found in this library by its name in iCloud, or is not there")
    try store.remove(photo: theirs.id)
    let (here, there, nowhere) = (try await keeper.known("new", on: id), try await keeper.known("new", on: other), try await keeper.known("new", on: "a third"))
    expect(here?.id == id && there?.id == other && nowhere == nil, "one that is on two moments is known on each, and may go on a third")
    let found = await keeper.find(store.photo(id)!)
    expect(known?.id == id && found == "new" && store.photo(id)?.asset == "new", "on another phone it is found by its name in iCloud")

    // It could not be written down, and its file could.
    let unwritten = Place()
    store = try unwritten.open()
    shelf = FakeShelf()
    shelf.isAllowed = false
    keeper = Keeper(store: store, shelf: shelf)
    photo = newID()
    await keeper.came(photo, Shot(data: data, isProxy: true, at: began))
    expect(store.waiting() == [.init(photo: photo, at: began, isProxy: true, asset: nil, hasFile: true)], "a shot that could not be written down before is written down when its file is")
    // There was no room for that either.
    try Database(unwritten.folder.appending(path: "line.sqlite")).script("DELETE FROM shots")
    went = await keeper.keep(photo)
    expect(went == .later(isForbidden: true) && store.waiting(photo)?.hasFile == true && contents(unwritten.folder, "Waiting").count == 1, "a file that nothing was written down of is not lost when the library refuses it")
    shelf.isAllowed = true
    brought = await keeper.bringIn()
    expect(brought == .init() && shelf.has.count == 1 && store.waiting().isEmpty && contents(unwritten.folder, "Waiting").isEmpty, "and goes there once, when it may")
    places = []
}
private nonisolated(unsafe) var places: [Place] = []

@MainActor
private func takingOver() async throws {
    struct Old: Encodable { let id, name, timing, taken: String; let ratio: Double; let asset: String? }
    struct Waiting: Encodable { let entry: Old?; let at: Date; let isProxy: Bool }
    let at = Date(timeIntervalSince1970: 1_798_800_000)
    /// Two in the library, and five on their way, each in a state of its own.
    func old(_ place: Place, line: Bool = true) throws -> [String: String] {
        let (folder, shots) = (place.old, place.old.appending(path: "Waiting"))
        try files.createDirectory(at: shots, withIntermediateDirectories: true)
        let small = PhotoFile.jpeg(PhotoFile.small(jpeg(), longest: 360)!)!
        let ids = Dictionary(uniqueKeysWithValues: ["named", "silent", "file", "noted", "off", "lost", "erased"].map { ($0, newID()) })
        let one = { (what: String, asset: String?) in Old(id: ids[what]!, name: what == "named" ? "First light" : "", timing: timing, taken: what == "silent" ? "null" : #"{"v":1}"#, ratio: 0.75, asset: asset) }
        if line { try JSONEncoder().encode([one("named", "A"), one("silent", "B"), one("erased", "C")]).write(to: folder.appending(path: "line.json")) }
        func wait(_ what: String, entry: Bool = true, file: Bool, note: String? = nil) throws {
            try JSONEncoder().encode(Waiting(entry: entry ? one(what, nil) : nil, at: at, isProxy: what == "file")).write(to: shots.appending(path: ids[what]! + ".json"))
            if file { try jpeg().write(to: shots.appending(path: ids[what]! + ".photo")) }
            if let note { try note.write(to: shots.appending(path: ids[what]! + ".asset"), atomically: true, encoding: .utf8) }
        }
        try wait("file", file: true)
        try wait("noted", file: false, note: "D")
        try wait("off", entry: false, file: true)
        try wait("lost", file: false)
        try wait("erased", file: true, note: "C")
        for what in ["named", "silent", "noted", "erased"] { try small.write(to: folder.appending(path: ids[what]! + ".jpg")) }
        return ids
    }
    func isAll(_ store: Store, _ ids: [String: String], _ place: Place) throws -> Bool {
        let names = Set(try store.entries().map(\.id))
        let waiting = store.waiting()
        return try names == Set(["named", "silent", "erased", "file", "noted", "lost"].map { ids[$0]! }) && store.photos().count == 6
            && store.entry(ids["named"]!)?.name == "First light" && store.photos(of: ids["named"]!).first?.asset == "A" && store.photos(of: ids["silent"]!).first?.taken == nil
            && contents(place.folder, "Copies").count == 4 && waiting.count == 4 && waiting.filter(\.hasFile).count == 2 && waiting.filter(\.isProxy).count == 1
            && waiting.allSatisfy { $0.at == at } && waiting.contains { $0.asset == "D" && !$0.hasFile } && contents(place.folder, "Waiting").count == 2 && store.unsent().count == 12
    }

    let fresh = Place()
    expect(try fresh.open().entries().isEmpty && fresh.open().note("taken over") == nil, "with no test on the phone there is nothing to take over")
    let empty = Place()
    try files.createDirectory(at: empty.old.appending(path: "Waiting"), withIntermediateDirectories: true)
    expect(try empty.open().entries().isEmpty && !files.fileExists(atPath: empty.old.path), "a test that was never used leaves nothing")

    let place = Place()
    let ids = try old(place)
    var store = try place.open()
    expect((try isAll(store, ids, place)) && !files.fileExists(atPath: place.old.path), "all that the test had is taken over, and its folder is gone")
    expect(try store.photos().allSatisfy { photo in !ids.values.contains(photo.id) }, "each photo has an ID of its own")
    let shelf = FakeShelf()
    shelf.has["D"] = jpeg()
    let keeper = Keeper(store: store, shelf: shelf)
    let lost = keeper.findLost()
    let brought = await keeper.bringIn()
    expect(try lost == .init(whole: 1) && brought == .init() && store.waiting().isEmpty && store.entries().count == 5 && shelf.has.count == 3, "what was on its way gets to the library, and the lost one is said to be lost")
    shelf.has["A"] = jpeg()
    expect(store.unread().count == 5, "it is known that the files of the test's photos were not read, and that one is not finished")
    await keeper.lookUp()
    let named = try store.photos(of: ids["named"]!)[0].id
    expect((try? store.copy(of: named)).map { max($0.width, $0.height) } == 640 && !store.unread().contains { $0.id == named }, "and are made anew from the library")
    store = try place.open()
    expect(try store.entries().count == 5, "and it is taken over only once")

    for (step, times) in [("before one is taken over", 1), ("before one is taken over", 3), ("before a shot is taken over", 2), ("before a shot is taken over", 5), ("before it is all written", 1), ("before the test's folder is erased", 1)] {
        let place = Place()
        let ids = try old(place)
        let isStopped = (try? place.open(diesAt: step, times: times)) == nil
        let isThere = files.fileExists(atPath: place.old.appending(path: "line.json").path)
        let store = try place.open()
        expect(try isStopped && isThere && isAll(store, ids, place) && !files.fileExists(atPath: place.old.path), "stopped \(step) (\(times)), it begins again and nothing is missing or there twice")
    }

    // One small copy and one shot that cannot be read just now.
    let stuck = Place()
    let stuckIds = try old(stuck)
    let (copy, shot) = (stuck.old.appending(path: stuckIds["named"]! + ".jpg"), stuck.old.appending(path: "Waiting/" + stuckIds["file"]! + ".photo"))
    for file in [copy, shot] { try files.setAttributes([.posixPermissions: 0], ofItemAtPath: file.path) }
    store = try stuck.open()
    let has = store.entry(stuckIds["named"]!) != nil && store.entry(stuckIds["file"]!) == nil
    expect(has && contents(stuck.old, "").sorted() == [stuckIds["named"]! + ".jpg", "Waiting"].sorted() && contents(stuck.old, "Waiting").count == 2, "what cannot be copied does not stop the rest, and only that stays behind")
    for file in [copy, shot] { try files.setAttributes([.posixPermissions: 0o644], ofItemAtPath: file.path) }
    store = try stuck.open()
    expect(try isAll(store, stuckIds, stuck) && !files.fileExists(atPath: stuck.old.path), "and the next start brings it")

    let half = Place()
    try files.createDirectory(at: half.old, withIntermediateDirectories: true)
    let secret = newID()
    try Data("[{\"id\":\"\(secret)\",\"name\":\"SECRET\",\"timing\":\"{}\",\"taken\":\"null\",\"ratio\":1,\"asset\":\"A\"},{\"odd\":1}]".utf8).write(to: half.old.appending(path: "line.json"))
    store = try half.open()
    try store.remove(entry: secret)
    let left = try String(contentsOf: half.old.appending(path: "line.json"), encoding: .utf8)
    expect(try half.open().entries().isEmpty && !left.contains("SECRET") && left.contains("odd"), "only what could not be read is left behind, so nothing that is deleted lives on there")

    let bad = Place()
    let some = try old(bad, line: false)
    try Data("no".utf8).write(to: bad.old.appending(path: "line.json"))
    store = try bad.open()
    expect(store.waiting().count == 4 + 1 && store.entry(some["file"]!) != nil && files.fileExists(atPath: bad.old.appending(path: "line.json").path), "where something cannot be read, the rest is taken over and the folder stays")
    expect(try bad.open().waiting().count == 5, "and is not taken over again")
}

// MARK: words that are still being written

@MainActor private func unfinished() async throws {
    // As fast as anyone types, and then the app is gone.
    var text = "", kept: [String] = []
    let typing = WhileTyping(every: 0.1) { kept.append(text) }
    for letter in 0..<30 {
        text += "\(letter % 10)"
        typing.typed()
        try await Task.sleep(for: .milliseconds(15))
    }
    expect(kept.count >= 2 && kept.count <= 8 && kept.allSatisfy { text.hasPrefix($0) }, "what is typed is written down meanwhile, and not with each letter: \(kept.count) times for 30")
    try await Task.sleep(for: .milliseconds(200))
    expect(kept.last == text, "and the last letters too, without anything more being done")
    let count = kept.count
    typing.now()
    typing.typed()
    typing.drop()
    try await Task.sleep(for: .milliseconds(200))
    expect(kept.count == count, "nothing is written twice, or after it was kept another way")

    let phone = try Phone()
    let moment = Entry(id: newID(), name: "A day", timing: timing)
    try phone.store.put(moment)
    try await phone.signIn()
    try await phone.sync()
    let sent = phone.server.lives["ada"]!.entries
    try phone.store.write("A day by the", "sea and", for: moment.id, was: phone.store.entry(moment.id))
    try await phone.sync()
    expect(try phone.store.entry(moment.id)?.name == "A day" && phone.store.unsent().isEmpty && phone.server.lives["ada"]!.entries == sent, "words that are still being written are not on the line and do not go to the account")
    try phone.restart()
    expect(try phone.store.unfinished(moment.id)?.more == "sea and", "and they are there when the app is opened again")
    // The account says something else meanwhile.
    _ = phone.server.put("ada", moment.id, name: "A day", words: "From the web", timing: timing)
    try await phone.sync()
    let left = try phone.store.unfinished(moment.id)!
    let now = try phone.store.say("A day by the sea", "and the wind", of: left.was(moment.id))
    try phone.store.finished(moment.id)
    expect(now.name == "A day by the sea" && now.words?.contains("From the web") == true && now.words?.contains("and the wind") == true, "finished later, they are put together with what came meanwhile")
    expect(try phone.store.unfinished(moment.id) == nil, "and then nothing is left beside it")

    try await phone.sync()
    try phone.store.write("more", "", for: moment.id, was: nil)
    try phone.store.follow(moment.id, to: "another")
    expect(try phone.store.unfinished(moment.id) == nil && phone.store.unfinished("another")?.name == "more", "they go along when it gets another ID")
    try phone.store.follow("another", to: moment.id)
    let reads = { (name: String, more: String) in (name: name, words: more.isEmpty ? nil : more) }
    expect(try phone.store.freeUnfinished(reads: reads) == 0, "as long as the moment is there they wait beside it")
    phone.server.delete("ada", .entry, moment.id)
    try await phone.sync()
    expect(try phone.store.freeUnfinished(reads: reads) == 1 && phone.store.entries().map(\.name) == ["more"] && phone.store.freeUnfinished(reads: reads) == 0, "deleted elsewhere, they stand by themselves, once")
    let last = try phone.store.entries()[0]
    try phone.store.write("gone", "", for: last.id, was: nil)
    try phone.store.remove(entry: last.id)
    try phone.store.write("gone", "", for: last.id, was: nil)
    expect(try phone.store.freeUnfinished(reads: reads) == 0 && phone.store.entries().isEmpty && phone.store.unfinished(last.id) == nil, "taken off here, they go with it")

    // Begun before anyone was ever signed in, they are of whoever signs in first, as the moment is.
    for isEarly in [true, false] {
        let place = Place(), store = try place.open(), moment = Entry(id: newID(), name: "A day", timing: timing)
        if !isEarly { try store.signedIn(Member(id: "ada", email: "")) }
        try store.put(moment)
        try store.write("Nobody else reads this", "", for: moment.id, was: nil)
        if isEarly { try store.signedIn(Member(id: "ada", email: "")) }
        try store.signedOut()
        try store.signedIn(Member(id: "bo", email: ""))
        try store.database.run("DELETE FROM entries WHERE id = ?", .text(moment.id))
        try store.database.run("UPDATE account SET has_read = 1")
        expect(try store.freeUnfinished(reads: reads) == 0 && store.entries().isEmpty && store.unfinished(moment.id) != nil, "words begun \(isEarly ? "before anyone was signed in" : "while signed in") are never on another person's line")
    }
    let clock = ContinuousClock(), took = try clock.measure { for n in 0..<100 { try phone.store.note(Store.draft, "\(n)") } }
    print("       writing down what is typed takes \(took / 100)")
}
