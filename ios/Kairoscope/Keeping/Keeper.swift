import CoreGraphics
import Foundation

/// The person's photo library, as much of it as keeping a photo takes (Photos/Library.swift, and a made-up one in the checks).
protocol Shelf: Sendable {
    /// Kairoscope may put photos there, and see those at least.
    var isAllowed: Bool { get }
    var wasAsked: Bool { get }
    /// Asks the person once, the first time, and never again.
    func ask() async -> Bool
    func has(_ asset: String) -> Bool
    /// Gives what it is called there. `named` hears that before the library has it.
    func keep(_ shot: Shot, named: @escaping @Sendable (String) -> Void) async throws -> String
    /// Nil while the phone is still working on it, or when it is not on this phone. Then it comes from iCloud, if `mayFetch`.
    func file(_ asset: String, mayFetch: Bool) async -> InLibrary?
    /// Kairoscope sees all there is, so what it does not find is not there.
    var seesAll: Bool { get }
    /// What they are called on every device of the person, for those where it is known.
    func libraryIds(_ assets: [String]) async -> [String: String]
    /// What this phone calls one that is known by that name. Nil only when it is not there. Throws when that cannot be told.
    func asset(of libraryId: String) async throws -> String?
    /// The one that was taken nearest to then, of those that may be seen. Nobody is asked for more.
    func nearest(to date: Date) -> String?
    /// What its original says about when it was taken, also while the phone is still working on it. Nil when that cannot be read just now.
    func said(by asset: String) async -> PhotoFile.Said?
    /// When the library has it, and whether it is a picture of the screen.
    func record(of asset: String) -> (at: Date, isScreenshot: Bool)?
}
extension Shelf {
    func nearest(to date: Date) -> String? { nil }
    func record(of asset: String) -> (at: Date, isScreenshot: Bool)? { nil }
    func said(by asset: String) async -> PhotoFile.Said? { await file(asset, mayFetch: true).map { PhotoFile.said(by: $0.original) } }
}
/// A photo in the library: the file as it was taken, which is what it is known by, and as it looks now if it was edited since.
struct InLibrary: Sendable {
    let original: Data
    var edited: Data?
}
enum ShelfProblem: Error { case notAllowed, failed }

/// A shot is never lost. Its file is written down here first, then the library gets it, and only when the library has it is the
/// file erased. Wherever the phone stops the app in between, the next start goes on from there.
@MainActor
final class Keeper {
    /// Its small copy is there, or a better one than before.
    var onCopy: (_ photo: String, _ copy: CGImage) -> Void = { _, _ in }

    enum Went: Equatable {
        case kept
        /// The library does not have it, and its file is still here. It is tried again.
        case later(isForbidden: Bool)
        /// There is no photo, or only its small copy, which stays on the line.
        case lost(hasCopy: Bool)
    }

    let store: Store
    private let shelf: Shelf
    /// Photos that are being put into the library right now.
    private(set) var working: Set<String> = []
    /// Those the camera gave, until the library has them: if there was no room to write a file, this is all there is.
    private var held: [String: Shot] = [:]

    init(store: Store, shelf: Shelf) { (self.store, self.shelf) = (store, shelf) }

    // MARK: a shot, one step after another

    /// The shutter went. False when it could not be written down, and then it goes to the library and not on the line.
    /// `note` is where the words of the entry were until now.
    func began(_ id: String, at: Date, _ entry: Entry?, _ photo: Photo?, from note: String? = nil) -> Bool {
        working.insert(id)
        do {
            try store.began(id, at: at, entry, photo, from: note)
            return entry != nil
        } catch {
            NSLog("A shot could not be written down: \(error)")
            return false
        }
    }
    /// The camera gave it, and its file is written before anything else is done with it.
    func came(_ id: String, _ shot: Shot) async {
        held[id] = shot
        await Task.detached(priority: .userInitiated) { [store] in
            do { try store.came(id, shot) } catch { NSLog("There was no room for a photo on its way to the library: \(error)") }
        }.value
    }
    /// Into the library. Call it for each that began, also when the camera gave nothing.
    func keep(_ id: String) async -> Went {
        defer {
            working.remove(id)
            held[id] = nil
        }
        let shot: Shot
        do {
            guard let one = try held[id] ?? store.shot(id) else { return .lost(hasCopy: try lose(id)) }
            shot = one
        } catch {
            NSLog("A shot could not be read just now: \(error)")
            return .later(isForbidden: false)
        }
        do {
            guard shelf.isAllowed else { throw ShelfProblem.notAllowed }
            kept(id, try await shelf.keep(shot) { [store] asset in try? store.named(id, asset) })
        } catch {
            // Only what is known to have no file here is lost.
            do { if try store.shot(id) == nil { return .lost(hasCopy: try lose(id)) } } catch { NSLog("A shot could not be read just now: \(error)") }
            return .later(isForbidden: (error as? ShelfProblem) == .notAllowed)
        }
        // The library may write something into the file, such as when it was taken. What it is known by is read from there (lookUp).
        await read(shot.data, of: id, asItStays: false)
        return .kept
    }
    private func kept(_ id: String, _ asset: String) {
        // If this cannot be written, the next start finds its name there and asks the library.
        do { try store.kept(id, as: asset) } catch { NSLog("What the library has could not be written down: \(error)") }
    }
    /// Call it only for what is known to be lost. True when there is a small copy. Then the moment stays with that.
    /// Throws when that cannot be told just now, and then everything is as it was, for the next time.
    private func lose(_ id: String) throws -> Bool {
        let hasCopy = try store.read(photo: id) != nil && store.hasCopy(of: id)
        if !hasCopy { try store.remove(photo: id) }
        do { try store.drop(shot: id) } catch { NSLog("A shot that is lost is still written down: \(error)") }
        return hasCopy
    }

    /// Where the photo itself is, as far as this phone can tell just now. They are told this before it goes, so it has to be true.
    enum Whereabouts { case library, nowhereElse, notKnown }
    func whereabouts(of photo: Photo) -> Whereabouts {
        // It is being put there, which cannot be stopped.
        if working.contains(photo.id) { return .library }
        let waiting = store.waiting(photo.id)
        guard let asset = waiting == nil ? photo.asset : waiting?.asset else {
            // What only the account knows of may be in a library that this phone does not see, or not yet.
            return waiting == nil && (photo.isFromAccount || photo.libraryId != nil) ? .notKnown : .nowhereElse
        }
        guard shelf.isAllowed else { return .notKnown }
        if shelf.has(asset) { return .library }
        // By its name in iCloud it may be there still, and with only some photos allowed it is not said what the others are.
        return waiting != nil || shelf.seesAll && photo.libraryId == nil ? .nowhereElse : .notKnown
    }
    /// A shot is on its way into the library, or something is being looked up there. Waiting for iCloud is not work of this phone.
    var isAtWork: Bool { !working.isEmpty || isLooking }

    /// They want it nowhere. False while it is on its way into the library, which cannot be stopped.
    func erase(_ id: String) -> Bool {
        guard !working.contains(id) else { return false }
        do { try store.drop(shot: id) } catch { return false }
        return true
    }

    // MARK: what was left from the last time

    struct Lost: Equatable {
        /// Nothing is left of them.
        var whole = 0
        /// Their small copies are on the line.
        var butCopies = 0
        mutating func count(hasCopy: Bool) { if hasCopy { butCopies += 1 } else { whole += 1 } }
    }
    /// Shots whose file never came, since the app was gone before the camera gave it. Gives how many.
    func findLost() -> Lost {
        var lost = Lost()
        for one in store.waiting() where !working.contains(one.photo) && !one.hasFile && one.asset == nil {
            do { lost.count(hasCopy: try lose(one.photo)) } catch { NSLog("Whether a photo is lost could not be told just now: \(error)") }
        }
        return lost
    }

    struct Brought: Equatable {
        var lost = Lost()
        var later = 0
        /// They were asked just now, and said no.
        var isRefused = false
    }
    /// What waits goes into the library now.
    func bringIn() async -> Brought {
        var brought = Brought()
        let waiting = store.waiting().filter { !working.contains($0.photo) }
        guard !waiting.isEmpty else { return brought }
        working.formUnion(waiting.map(\.photo))
        // Asked here only if the app was gone while they were being asked.
        let isNew = !shelf.wasAsked
        guard await shelf.ask() else {
            working.subtract(waiting.map(\.photo))
            brought.isRefused = isNew
            return brought
        }
        for one in waiting {
            // It may have got there, with only this left to do.
            if let asset = one.asset, shelf.has(asset) {
                defer { working.remove(one.photo) }
                let shot = try? store.shot(one.photo)
                kept(one.photo, asset)
                if let shot { await read(shot.data, of: one.photo, asItStays: false) }
                continue
            }
            switch await keep(one.photo) {
            case .kept: break
            case .later: brought.later += 1
            case .lost(let hasCopy): brought.lost.count(hasCopy: hasCopy)
            }
        }
        return brought
    }

    // MARK: what its file says

    /// One that was chosen out of the library. What its file says comes next (read).
    enum Added { case put, known(Photo), noRoom }
    func add(_ entry: Entry, _ photo: Photo, asset: String, on moment: String?, from note: String? = nil) -> Added {
        do { return try store.putOnce(entry, photo, asset: asset, on: moment, from: note).map { .known($0) } ?? .put } catch { return .noRoom }
    }
    /// One of several that were chosen together (Batch), as it came out of the library.
    enum Came {
        case put(Entry, Photo, CGImage)
        /// It was on the line before, or on the moment that was to get it.
        case known(Photo)
        /// Nobody knows when it was. It waits until someone says.
        case undated(CGImage, isAhead: Bool)
        /// It is no picture.
        case unread
        /// It could not be reached just now. It waits where the library can be asked for it again, and else it goes.
        case unreached(isWaiting: Bool)
        /// Its moment cannot get it yet (Store.Brought). It waits.
        case early
        /// Its moment is the account's, and nothing may go there.
        case refused
        /// They do not want it any more.
        case over
        case noRoom
    }
    /// None of those came that were chosen together, and their words are on the line without.
    var onWords: (_ batch: String, _ words: Entry) -> Void = { _, _ in }
    private func leave(_ one: Batch.One, of id: String) {
        do { if let words = try store.leave([one], of: id) { onWords(id, words) } } catch { NSLog("One of several is still waited for: \(error)") }
    }
    /// When one was whose file says nothing, and which is no picture of the screen: whether the library's date is taken, or they are asked.
    /// That date may be when it was, and for what came from somewhere else it is often only when it was saved.
    static let takesDateOfLibrary = false
    /// When one from the library was taken, by the same rule whichever way it came: what its original says. Where that says nothing, a
    /// picture of the screen is from when the library got it. Without either it has no date, and they are asked.
    ///
    /// The file that the picker hands over is not asked where the library can be: once the date in there was set by someone or by an app,
    /// the picker writes that date into the copy it gives (seen on iOS 27.3). Nil when it cannot be told just now.
    func time(of asset: String, picked: Data?, when: (PhotoFile.Said) -> Dated) async -> PhotoFile.Said? {
        let isSeen = shelf.isAllowed && shelf.has(asset)
        let own: PhotoFile.Said? = if isSeen { await shelf.said(by: asset) } else { picked.map { PhotoFile.said(by: $0) } }
        guard let own else { return nil }
        let dated = when(own)
        guard dated.timing == nil, !dated.isAhead, isSeen, let record = shelf.record(of: asset), record.isScreenshot || Keeper.takesDateOfLibrary else { return own }
        return PhotoFile.Said(record.at)
    }
    /// What the core makes of what its file says.
    typealias Dated = (timing: String?, taken: String?, isAhead: Bool)
    /// `picked` is the file as the library handed it over when it was chosen, which needs no access. Without that the library is asked.
    func bring(_ one: Batch.One, of id: String, picked: () async -> Data?, when: (PhotoFile.Said) -> Dated) async -> Came {
        do {
            guard let batch = try store.batch(id) else { return .over }
            if batch.isOnce, let photo = try await known(one.asset, on: batch.moment) {
                try store.leave([one], of: id)
                return .known(photo)
            }
            switch try store.shut(batch) {
            case .early: return .early
            case .refused:
                try store.leave([one], of: id)
                return .refused
            default: break
            }
        } catch { return .unreached(isWaiting: true) }
        var (shown, original) = (await picked(), Data?.none)
        // Where the library may be asked, what it is known by is read from the original later (lookUp).
        if shown != nil { if !shelf.has(one.asset) { original = shown } }
        else if shelf.isAllowed, let file = await shelf.file(one.asset, mayFetch: true) { (shown, original) = (file.edited ?? file.original, file.original) }
        // It was stopped, as when they sign out, and did not fail. What is not to wait was let go by whoever stopped it.
        guard !Task.isCancelled else { return .over }
        guard let data = shown else {
            if shelf.has(one.asset) { return .unreached(isWaiting: true) }
            leave(one, of: id)
            return .unreached(isWaiting: false)
        }
        let (small, file) = await Task.detached(priority: .userInitiated) { [original] in (PhotoFile.small(data), original.flatMap { PhotoFile($0) }) }.value
        guard let small else {
            leave(one, of: id)
            return .unread
        }
        let said = await time(of: one.asset, picked: data, when: when)
        guard !Task.isCancelled else { return .over }
        guard let said else { return .unreached(isWaiting: true) }
        let own = when(said)
        do {
            guard let batch = try store.batch(id) else { return .over }
            if batch.moment == nil, !batch.hasPlace, own.timing == nil { return .undated(small, isAhead: own.isAhead) }
            let put = try await Task.detached(priority: .userInitiated) { [store] in try store.bring(one, of: id, own: own.timing, taken: own.taken, copy: small, file: file) }.value
            return switch put {
            case .put(let entry, let photo): .put(entry, photo, small)
            case .known(let photo): .known(photo)
            case .over: .over
            case .early: .early
            case .refused: .refused
            }
        } catch {
            NSLog("One of several could not be put on the line: \(error)")
            return .noRoom
        }
    }

    /// The one that this is, if it is on the line already, or on that moment. On another phone than before it has another name here, and the same in iCloud.
    /// Throws when that cannot be told just now. Taken for a no, it would be put there twice.
    func known(_ asset: String, on entry: String? = nil) async throws -> Photo? {
        let isIt = { (photo: Photo) in entry == nil || photo.entry == entry }
        if let photo = try store.photos(inLibrary: asset, nil).first(where: isIt) { return photo }
        guard shelf.isAllowed, let name = await shelf.libraryIds([asset])[asset] else { return nil }
        return try store.photos(inLibrary: asset, name).first(where: isIt)
    }
    /// What the library calls it here. That changes with the phone, and its name in iCloud does not.
    func find(_ photo: Photo) async -> String? {
        // One from the account may be in this library too. Whether they let Kairoscope look is asked when they open it.
        if photo.asset == nil, let name = photo.libraryId {
            guard await shelf.ask(), let asset = try? await shelf.asset(of: name) else { return nil }
            do { try store.put(asset: asset, of: photo.id) } catch { NSLog("What the library calls a photo could not be written down: \(error)") }
            return asset
        }
        guard let asset = photo.asset, shelf.isAllowed, !shelf.has(asset), let name = photo.libraryId, let new = try? await shelf.asset(of: name) else { return photo.asset }
        do { try store.put(asset: new, of: photo.id) } catch { NSLog("What the library calls a photo now could not be written down: \(error)") }
        return new
    }

    /// It is under no name in the library, which was asked and answered. What only could not be reached is not gone.
    private func isGone(_ photo: Photo) async -> Bool {
        guard let name = photo.libraryId else { return true }
        do {
            guard let new = try await shelf.asset(of: name) else { return true }
            // On this phone it is called that, and it is read the next time.
            try store.put(asset: new, of: photo.id)
        } catch { NSLog("Whether a photo is still in the library could not be told: \(type(of: error))") }
        return false
    }

    /// Makes the small copy, and writes down what the photo's ID is made from while the file is at hand. What the phone is still
    /// working on will be another file, and is read again when it is done (lookUp).
    /// What is shown is how it looks now, and what it is known by is how it was taken (API.md).
    func read(_ data: Data, of id: String, asItStays: Bool, edited: Data? = nil) async {
        let copy = await Task.detached(priority: .userInitiated) { [store] () -> CGImage? in
            let small = PhotoFile.small(edited ?? data)
            do {
                if let small { try store.put(copy: small, of: id) }
                let file = asItStays ? PhotoFile(data) : nil
                if let file { try store.put(file, of: id) }
                if file == nil || edited != nil, let small { try store.put(ratio: Double(small.width) / Double(small.height), of: id) }
            } catch { NSLog("A photo's small copy could not be written: \(error)") }
            return small
        }.value
        if let copy, store.photo(id) != nil { onCopy(id, copy) }
    }

    /// The connection costs nothing by how much is sent, so an original may come from iCloud to be read.
    var isFree = false
    private var isLooking = false, isFetching = false
    /// Quietly, beside everything else: what is not known yet of photos that the library has. First of all that are on this phone, and
    /// only then of those that iCloud has, which may take any time. Without `mayWait` those are left for later.
    func lookUp(mayWait: Bool = true) async {
        guard shelf.isAllowed, !isLooking else { return }
        let away = await lookUpHere()
        guard mayWait, isFree, !isFetching else { return }
        isFetching = true
        defer { isFetching = false }
        for photo in away where isFree && store.unread().contains(where: { $0.id == photo.id }) {
            guard let asset = photo.asset, let file = await shelf.file(asset, mayFetch: true) else { continue }
            await read(file.original, of: photo.id, asItStays: true, edited: file.edited)
        }
    }
    /// Gives those that are not on this phone.
    private func lookUpHere() async -> [Photo] {
        isLooking = true
        defer { isLooking = false }
        var away: [Photo] = []
        for photo in store.unread() where !working.contains(photo.id) {
            guard let asset = photo.asset else { continue }
            if let file = await shelf.file(asset, mayFetch: false) { await read(file.original, of: photo.id, asItStays: true, edited: file.edited) }
            // They deleted it before it was ever read.
            else if shelf.seesAll, !shelf.has(asset), await isGone(photo) {
                do { try store.isOnlyCopy(photo.id) } catch { NSLog("What is left of a photo could not be written down: \(error)") }
            } else { away.append(photo) }
        }
        let photos = store.withoutLibraryId()
        // Looking many up is slow (PHCloudIdentifier.h), so a few at a time, and each only until it is known.
        for from in stride(from: 0, to: photos.count, by: 100) {
            let some = photos[from..<min(from + 100, photos.count)]
            let names = await shelf.libraryIds(some.compactMap(\.asset))
            let known = Dictionary(some.compactMap { photo in photo.asset.flatMap { names[$0] }.map { (photo.id, $0) } }) { first, _ in first }
            if !known.isEmpty { try? store.put(libraryIds: known) }
            try? store.asked(some.map(\.id).filter { known[$0] == nil })
        }
        return away
    }
}
