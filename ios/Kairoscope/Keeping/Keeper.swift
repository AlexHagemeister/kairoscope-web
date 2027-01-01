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
    /// The file as it is there now. Nil while the phone is still working on it, or when it is not on this phone.
    func file(_ asset: String) async -> Data?
    /// What iCloud calls them, for those where it is known.
    func cloudNames(_ assets: [String]) async -> [String: String]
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
        /// There is no photo.
        case lost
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
    func began(_ id: String, at: Date, _ entry: Entry?, _ photo: Photo?) -> Bool {
        working.insert(id)
        do {
            try store.began(id, at: at, entry, photo)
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
        guard let shot = held[id] ?? store.shot(id) else {
            lose(id)
            return .lost
        }
        do {
            guard shelf.isAllowed else { throw ShelfProblem.notAllowed }
            kept(id, try await shelf.keep(shot) { [store] asset in try? store.named(id, asset) })
        } catch {
            // With its file here it is not lost.
            guard store.waiting(id)?.hasFile == true else {
                lose(id)
                return .lost
            }
            return .later(isForbidden: (error as? ShelfProblem) == .notAllowed)
        }
        await read(shot.data, of: id, asItStays: !shot.isProxy)
        return .kept
    }
    private func kept(_ id: String, _ asset: String) {
        // If this cannot be written, the next start finds its name there and asks the library.
        do { try store.kept(id, as: asset) } catch { NSLog("What the library has could not be written down: \(error)") }
    }
    private func lose(_ id: String) {
        do {
            try store.remove(photo: id)
            try store.drop(shot: id)
        } catch { NSLog("What was lost could not be taken off the line: \(error)") }
    }

    /// They want it nowhere. False while it is on its way into the library, which cannot be stopped.
    func erase(_ id: String) -> Bool {
        guard !working.contains(id) else { return false }
        do { try store.drop(shot: id) } catch { return false }
        return true
    }

    // MARK: what was left from the last time

    /// Shots whose file never came, since the app was gone before the camera gave it. Gives how many.
    func findLost() -> Int {
        let lost = store.waiting().filter { !working.contains($0.photo) && !$0.hasFile && $0.asset == nil }
        for one in lost { lose(one.photo) }
        return lost.count
    }

    struct Brought: Equatable {
        var lost = 0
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
        defer { working.subtract(waiting.map(\.photo)) }
        // Asked here only if the app was gone while they were being asked.
        let isNew = !shelf.wasAsked
        guard await shelf.ask() else {
            brought.isRefused = isNew
            return brought
        }
        for one in waiting {
            // It may have got there, with only this left to do.
            if let asset = one.asset, shelf.has(asset) {
                let shot = store.shot(one.photo)
                kept(one.photo, asset)
                if let shot { await read(shot.data, of: one.photo, asItStays: !shot.isProxy) }
                continue
            }
            switch await keep(one.photo) {
            case .kept: break
            case .later: brought.later += 1
            case .lost: brought.lost += 1
            }
        }
        return brought
    }

    // MARK: what its file says

    /// One that was chosen out of the library.
    func add(_ entry: Entry, _ photo: Photo, _ data: Data) async -> Bool {
        do { try store.put(entry, photo) } catch { return false }
        await read(data, of: photo.id, asItStays: true)
        return true
    }

    /// Makes the small copy, and writes down what the photo's ID is made from while the file is at hand. What the phone is still
    /// working on will be another file, and is read again when it is done (lookUp).
    private func read(_ data: Data, of id: String, asItStays: Bool) async {
        let copy = await Task.detached(priority: .userInitiated) { [store] () -> CGImage? in
            let small = PhotoFile.small(data)
            do {
                if let small { try store.put(copy: small, of: id) }
                if asItStays, let file = PhotoFile(data) { try store.put(file, of: id) }
                else if let small, var photo = store.photo(id) {
                    photo.ratio = Double(small.width) / Double(small.height)
                    try store.put(photo)
                }
            } catch { NSLog("A photo's small copy could not be written: \(error)") }
            return small
        }.value
        if let copy, store.photo(id) != nil { onCopy(id, copy) }
    }

    private var isLooking = false
    /// Quietly, beside everything else: what is not known yet of photos that the library has.
    func lookUp() async {
        guard shelf.isAllowed, !isLooking else { return }
        isLooking = true
        defer { isLooking = false }
        for photo in store.unread() where !working.contains(photo.id) {
            if let asset = photo.asset, let data = await shelf.file(asset) { await read(data, of: photo.id, asItStays: true) }
        }
        let photos = store.withoutCloud()
        // Looking many up is slow (PHCloudIdentifier.h), so a few at a time, and each only until it is known.
        for from in stride(from: 0, to: photos.count, by: 100) {
            let some = photos[from..<min(from + 100, photos.count)]
            let names = await shelf.cloudNames(some.compactMap(\.asset))
            let known = Dictionary(some.compactMap { photo in photo.asset.flatMap { names[$0] }.map { (photo.id, $0) } }) { first, _ in first }
            if !known.isEmpty { try? store.put(cloud: known) }
        }
    }
}
