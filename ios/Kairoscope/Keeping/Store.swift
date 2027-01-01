import CoreGraphics
import Foundation
import ImageIO

/// Something that was put on the line: what was said about it, and when it was. Its photos are beside it (Photo), since it may
/// have none, or several. Its date is the core's, kept as the core wrote it, and nothing in Swift reads one.
struct Entry: Equatable {
    let id: String
    var name = ""
    var words: String?
    /// JSON, an EntryTiming of src/core/time.
    var timing: String
    var isBare: Bool { name.isEmpty && words == nil }
}

/// A photo of an entry. The photo itself is in the person's own library, and here is what the library knows it by.
struct Photo: Equatable {
    let id: String
    let entry: String
    /// Where it goes among the entry's photos, lowest first.
    var place = 1.0
    /// JSON, a GivenDate. Nil when the photo does not say.
    var taken: String?
    /// Width over height.
    var ratio: Double
    /// What the library on this phone calls it. Nil until it is in there.
    var asset: String?
    /// What the library calls it on every device of the person (PHCloudIdentifier). Nil until that is known.
    var libraryId: String?
    /// Whether the server keeps the full photo, as it does for one added on the web. One from this phone is a link: it stays in
    /// the library, and the server only ever gets the small copy.
    var fullKept = false
}

/// A photo as it came from the camera: the file, untouched, and what the phone has to do with it.
struct Shot: Sendable {
    let data: Data
    /// The phone goes on working on it in the library (deferred photo delivery).
    let isProxy: Bool
    /// From the shutter.
    let at: Date
}

/// Everything that is kept on this phone: one SQLite file, a small copy of each photo, and the file of each shot that the
/// library does not have yet. The fields are those of the API (src/app/api/v1/API.md), so that syncing only has to send them.
/// Every change is whole or did not happen, and with it goes the note that it has not been sent. Any thread may come in.
final class Store: Sendable {
    private let database: Database
    private let folder: URL
    /// For the checks: called between two steps, and what it throws ends it there, as when the phone stops the app.
    private let between: @Sendable (String) throws -> Void

    /// `before` is the folder of the small test, which is taken over once.
    init(_ folder: URL, before: URL? = nil, between: @escaping @Sendable (String) throws -> Void = { _ in }) throws {
        (self.folder, self.between) = (folder, between)
        for one in [folder, folder.appending(path: "Copies"), folder.appending(path: "Waiting")] { try FileManager.default.createDirectory(at: one, withIntermediateDirectories: true) }
        database = try Store.open(folder)
        try bringUpToDate()
        if let before { try takeOver(before) }
        try sweep()
    }

    private static func open(_ folder: URL) throws -> Database {
        let file = folder.appending(path: "line.sqlite")
        do { return try Database(file) } catch let problem as Database.Problem where problem.isUnreadable {
            // Never written over: what cannot be read is put aside.
            let aside = folder.appending(path: "unread-\(Int(Date().timeIntervalSince1970))")
            try FileManager.default.createDirectory(at: aside, withIntermediateDirectories: true)
            for end in ["", "-wal", "-shm"] where FileManager.default.fileExists(atPath: file.path + end) {
                try FileManager.default.moveItem(atPath: file.path + end, toPath: aside.appending(path: "line.sqlite" + end).path)
            }
            return try Database(file)
        }
    }

    // MARK: how it is laid out

    /// One after another, and each only once. One that has been on a phone never changes: what comes next is a new one.
    private static let steps = ["""
        CREATE TABLE entries (
          id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, words TEXT, timing TEXT NOT NULL,
          version INTEGER, changed_at TEXT            -- the server's, once it has it
        );
        CREATE TABLE photos (
          id TEXT PRIMARY KEY NOT NULL, entry_id TEXT NOT NULL REFERENCES entries(id), place REAL NOT NULL, taken TEXT, ratio REAL NOT NULL,
          type TEXT, bytes INTEGER, width INTEGER, height INTEGER,   -- of the full photo, once its file was read here
          full_kept INTEGER NOT NULL,                 -- 0 for a link, whose full photo only the library has
          hash TEXT, print TEXT,                      -- what IDs are made from (PhotoID)
          small INTEGER NOT NULL DEFAULT 0,           -- the longest side of the small copy, in px, or 0 for none
          version INTEGER, changed_at TEXT
        );
        CREATE INDEX photos_of_entry ON photos(entry_id);
        CREATE TABLE links (photo_id TEXT PRIMARY KEY NOT NULL REFERENCES photos(id) ON DELETE CASCADE, asset TEXT, library_id TEXT);
        -- All that is left of what was deleted.
        CREATE TABLE gone (kind TEXT NOT NULL, id TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (kind, id));
        -- What the server has not heard of: an entry or a photo that is new, changed, or gone. A change takes a new turn, so an
        -- answer to an older one does not count for it. Turns are never used again.
        CREATE TABLE unsent (turn INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, id TEXT NOT NULL, UNIQUE (kind, id));
        -- From the shutter until the library has it. The photo may be off the line by then, and the library gets it all the same.
        CREATE TABLE shots (photo_id TEXT PRIMARY KEY NOT NULL, at REAL NOT NULL, is_proxy INTEGER NOT NULL DEFAULT 0, asset TEXT);
        CREATE TABLE notes (name TEXT PRIMARY KEY NOT NULL, text TEXT NOT NULL);
        """]

    private func bringUpToDate() throws {
        let has = try database.rows("PRAGMA user_version") { $0.whole(0) ?? 0 }.first ?? 0
        guard has <= Store.steps.count else { throw Database.Problem(code: -1, description: "A newer Kairoscope wrote this.") }
        for next in has..<Store.steps.count {
            try database.change {
                try database.script(Store.steps[next])
                try database.script("PRAGMA user_version = \(next + 1)")
            }
        }
    }

    // MARK: what there is

    private static let photo = "SELECT p.id, p.entry_id, p.place, p.taken, p.ratio, l.asset, l.library_id, p.full_kept FROM photos p LEFT JOIN links l ON l.photo_id = p.id"
    private static func photo(_ row: Database.Row) -> Photo {
        Photo(id: row.text(0)!, entry: row.text(1)!, place: row.number(2), taken: row.text(3), ratio: row.number(4), asset: row.text(5), libraryId: row.text(6), fullKept: row.whole(7) == 1)
    }
    private static func entry(_ row: Database.Row) -> Entry { Entry(id: row.text(0)!, name: row.text(1)!, words: row.text(2), timing: row.text(3)!) }

    func entries() -> [Entry] { said { try database.rows("SELECT id, name, words, timing FROM entries ORDER BY id", each: Store.entry) } ?? [] }
    func photos() -> [Photo] { said { try database.rows(Store.photo + " ORDER BY p.entry_id, p.place, p.id", each: Store.photo) } ?? [] }
    func entry(_ id: String) -> Entry? { said { try database.rows("SELECT id, name, words, timing FROM entries WHERE id = ?", .text(id), each: Store.entry) }?.first }
    func photo(_ id: String) -> Photo? { said { try database.rows(Store.photo + " WHERE p.id = ?", .text(id), each: Store.photo) }?.first }
    func photos(of entry: String) -> [Photo] { said { try database.rows(Store.photo + " WHERE p.entry_id = ? ORDER BY p.place, p.id", .text(entry), each: Store.photo) } ?? [] }

    /// Reading hardly ever fails, and then there is nothing to show. That is not the same as nothing being there, so it is logged.
    private func said<T>(_ read: () throws -> T) -> T? {
        do { return try read() } catch {
            NSLog("The store: \(error)")
            return nil
        }
    }

    // MARK: changing it

    /// New, or changed. Its photos are put by themselves.
    func put(_ entry: Entry) throws {
        try database.change {
            try database.run("INSERT INTO entries (id, name, words, timing) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, words = excluded.words, timing = excluded.timing",
                             .text(entry.id), .text(entry.name), .init(entry.words), .text(entry.timing))
            try unsent("entry", entry.id)
        }
    }
    func put(_ photo: Photo) throws {
        try database.change {
            try database.run("INSERT INTO photos (id, entry_id, place, taken, ratio, full_kept) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET place = excluded.place, taken = excluded.taken, ratio = excluded.ratio, full_kept = excluded.full_kept",
                             .text(photo.id), .text(photo.entry), .number(photo.place), .init(photo.taken), .number(photo.ratio), .whole(photo.fullKept ? 1 : 0))
            if photo.asset != nil || photo.libraryId != nil { try link(photo.id, asset: photo.asset, libraryId: photo.libraryId) }
            try unsent("photo", photo.id)
        }
    }
    func put(_ entry: Entry, _ photo: Photo?) throws {
        try database.change {
            try put(entry)
            if let photo { try put(photo) }
        }
    }
    private func link(_ photo: String, asset: String?, libraryId: String?) throws {
        try database.run("INSERT INTO links (photo_id, asset, library_id) VALUES (?, ?, ?) ON CONFLICT (photo_id) DO UPDATE SET asset = coalesce(excluded.asset, asset), library_id = coalesce(excluded.library_id, library_id)",
                         .text(photo), .init(asset), .init(libraryId))
    }
    private func unsent(_ kind: String, _ id: String) throws { try database.run("INSERT OR REPLACE INTO unsent (kind, id) VALUES (?, ?)", .text(kind), .text(id)) }

    /// Off the line, for good. Only the IDs and the time stay. A shot the library does not have yet stays too, until it does.
    func remove(entry id: String) throws {
        let photos = photos(of: id).map(\.id)
        try database.change {
            for photo in photos { try forget("photo", photo) }
            // The server deletes an entry's photos with it, so nothing has to be said of them.
            for photo in photos { try database.run("DELETE FROM unsent WHERE kind = 'photo' AND id = ?", .text(photo)) }
            try forget("entry", id)
        }
        photos.forEach(erase(copyOf:))
        erased()
    }
    /// The photo, and with it an entry that has nothing else to say.
    func remove(photo id: String) throws {
        guard let photo = photo(id) else { return }
        if entry(photo.entry)?.isBare == true, photos(of: photo.entry).count == 1 { return try remove(entry: photo.entry) }
        try database.change { try forget("photo", id) }
        erase(copyOf: id)
        erased()
    }
    private func forget(_ kind: String, _ id: String) throws {
        try database.run(kind == "entry" ? "DELETE FROM entries WHERE id = ?" : "DELETE FROM photos WHERE id = ?", .text(id))
        try database.run("INSERT OR IGNORE INTO gone (kind, id, at) VALUES (?, ?, ?)", .text(kind), .text(id), .text(Date().formatted(Date.ISO8601FormatStyle(includingFractionalSeconds: true))))
        try unsent(kind, id)
    }
    /// What was said stands in the log beside the file until that is emptied.
    private func erased() { _ = said { try database.rows("PRAGMA wal_checkpoint(TRUNCATE)") { _ in } } }

    struct Unsent: Equatable {
        let kind: String
        let id: String
        let turn: Int
        let isGone: Bool
    }
    /// In the order it happened. A photo that is still among the shots cannot be sent yet. For the syncing to come: when the server
    /// answers `full_expected`, another device is sending the whole photo. Then it keeps its turn here and the same PUT goes out
    /// again later. An upload that another device began is never ended from here.
    func unsent() -> [Unsent] {
        said {
            try database.rows("SELECT u.kind, u.id, u.turn, g.id FROM unsent u LEFT JOIN gone g ON g.kind = u.kind AND g.id = u.id ORDER BY u.turn") {
                Unsent(kind: $0.text(0)!, id: $0.text(1)!, turn: $0.whole(2)!, isGone: !$0.isNull(3))
            }
        } ?? []
    }

    // MARK: from the shutter to the library

    /// A shot that the library does not have yet.
    struct Waiting: Equatable {
        let photo: String
        let at: Date
        let isProxy: Bool
        /// What the library was about to call it. It may have it, and only the library can say.
        let asset: String?
        let hasFile: Bool
    }
    private func file(_ photo: String) -> URL { folder.appending(path: "Waiting/\(photo).photo") }

    /// The shutter went. What belongs to the photo is written down at once, and its file as soon as the camera gives it.
    /// Without an entry it goes to the library and not on the line.
    func began(_ id: String, at: Date, _ entry: Entry?, _ photo: Photo?) throws {
        try database.change {
            try database.run("INSERT INTO shots (photo_id, at) VALUES (?, ?)", .text(id), .number(at.timeIntervalSince1970))
            if let entry { try put(entry, photo) }
        }
    }
    /// The camera gave it. Before anything is asked of the library, or of the person.
    func came(_ id: String, _ shot: Shot) throws {
        try database.run("UPDATE shots SET is_proxy = ? WHERE photo_id = ?", .whole(shot.isProxy ? 1 : 0), .text(id))
        try between("before its file is written")
        try shot.data.write(to: file(id), options: .atomic)
    }
    /// What the library is about to call it, written down before the library has it: if the app is gone in between, the next
    /// start can ask.
    func named(_ id: String, _ asset: String) throws { try database.run("UPDATE shots SET asset = ? WHERE photo_id = ?", .text(asset), .text(id)) }
    /// The library has it, and it is no shot any more.
    func kept(_ id: String, as asset: String) throws {
        try database.change {
            if photo(id) != nil {
                try link(id, asset: asset, libraryId: nil)
                try unsent("photo", id)
            }
            try database.run("DELETE FROM shots WHERE photo_id = ?", .text(id))
        }
        try between("before its file is erased")
        try? FileManager.default.removeItem(at: file(id))
    }
    /// There is nothing to have, or they said that it can go.
    func drop(shot id: String) throws {
        try database.run("DELETE FROM shots WHERE photo_id = ?", .text(id))
        try? FileManager.default.removeItem(at: file(id))
    }
    func waiting() -> [Waiting] { said { try waiting("SELECT photo_id, at, is_proxy, asset FROM shots ORDER BY at") } ?? [] }
    func waiting(_ id: String) -> Waiting? { said { try waiting("SELECT photo_id, at, is_proxy, asset FROM shots WHERE photo_id = ?", .text(id)) }?.first }
    private func waiting(_ sql: String, _ id: Database.Value...) throws -> [Waiting] {
        let read = { (row: Database.Row) in
            let id = row.text(0)!
            return Waiting(photo: id, at: Date(timeIntervalSince1970: row.number(1)), isProxy: row.whole(2) == 1, asset: row.text(3), hasFile: FileManager.default.fileExists(atPath: self.file(id).path))
        }
        return if let id = id.first { try database.rows(sql, id, each: read) } else { try database.rows(sql, each: read) }
    }
    func shot(_ id: String) -> Shot? {
        guard let one = waiting(id), let data = try? Data(contentsOf: file(id)) else { return nil }
        return Shot(data: data, isProxy: one.isProxy, at: one.at)
    }

    // MARK: the small copies

    private func copy(_ photo: String) -> URL { folder.appending(path: "Copies/\(photo).jpg") }

    /// Written for a photo that is there, and for no other.
    func put(copy image: CGImage, of id: String) throws {
        guard let data = PhotoFile.jpeg(image) else { return }
        try data.write(to: copy(id), options: .atomic)
        try database.run("UPDATE photos SET small = ? WHERE id = ?", .whole(max(image.width, image.height)), .text(id))
        if photo(id) == nil { erase(copyOf: id) }
    }
    private func erase(copyOf id: String) { try? FileManager.default.removeItem(at: copy(id)) }
    /// Nil when there is none. `longest` is in px, and nil for all of it.
    func copy(of id: String, longest: Int? = nil) -> CGImage? {
        guard let source = CGImageSourceCreateWithURL(copy(id) as CFURL, nil) else { return nil }
        guard let longest else { return CGImageSourceCreateImageAtIndex(source, 0, nil) }
        return CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceShouldCacheImmediately: true, kCGImageSourceThumbnailMaxPixelSize: longest,
        ] as CFDictionary)
    }

    // MARK: what is found out later

    /// Its file was read here.
    func put(_ file: PhotoFile, of photo: String) throws {
        try database.run("UPDATE photos SET type = ?, bytes = ?, width = ?, height = ?, ratio = ?, hash = ?, print = ? WHERE id = ?",
                         .init(file.type), .whole(file.bytes), .whole(file.width), .whole(file.height), .number(Double(file.width) / Double(max(1, file.height))), .text(file.hash), .text(file.print), .text(photo))
    }
    /// Photos the library has whose file was never read here, or not yet as it will stay.
    func unread() -> [Photo] { said { try database.rows(Store.photo + " WHERE p.bytes IS NULL AND l.asset IS NOT NULL ORDER BY p.id", each: Store.photo) } ?? [] }
    /// Photos the library has whose name on the person's other devices is not known.
    func withoutLibraryId() -> [Photo] { said { try database.rows(Store.photo + " WHERE l.asset IS NOT NULL AND l.library_id IS NULL ORDER BY p.id", each: Store.photo) } ?? [] }
    func put(libraryIds names: [String: String]) throws {
        try database.change {
            for (photo, name) in names where self.photo(photo) != nil {
                try link(photo, asset: nil, libraryId: name)
                try unsent("photo", photo)
            }
        }
    }

    // MARK: notes

    func note(_ name: String) -> String? { said { try database.rows("SELECT text FROM notes WHERE name = ?", .text(name)) { $0.text(0)! } }?.first }
    func note(_ name: String, _ text: String?) throws {
        if let text { try database.run("INSERT OR REPLACE INTO notes (name, text) VALUES (?, ?)", .text(name), .text(text)) }
        else { try database.run("DELETE FROM notes WHERE name = ?", .text(name)) }
    }

    // MARK: cleaning up

    /// Files that no row knows any more: the app was gone between the one and the other. A row is always written before its file
    /// and taken away only when the file is not needed, so nothing is lost by this.
    private func sweep() throws {
        let (photos, shots) = try (Set(database.rows("SELECT id FROM photos") { $0.text(0)! }), Set(database.rows("SELECT photo_id FROM shots") { $0.text(0)! }))
        for (name, known) in [("Copies", photos), ("Waiting", shots)] {
            for file in try FileManager.default.contentsOfDirectory(at: folder.appending(path: name), includingPropertiesForKeys: nil) where !known.contains(file.deletingPathExtension().lastPathComponent) {
                try? FileManager.default.removeItem(at: file)
            }
        }
    }

    // MARK: from the small test

    private struct Old: Decodable {
        let id: String
        let name: String
        let timing: String
        let taken: String
        let ratio: Double
        let asset: String?
    }
    private struct OldWaiting: Decodable {
        let entry: Old?
        let at: Date
        let isProxy: Bool
    }
    /// One that cannot be read does not take the others along.
    private struct Maybe<T: Decodable>: Decodable {
        let value: T?
        init(from decoder: Decoder) { value = try? T(from: decoder) }
    }

    /// The test kept all it had in one folder: line.json, a copy of each photo, and the shots on their way. Files are copied first.
    /// Then all the rows are written at once, with the word that it is done. Only then is the folder erased, and it is not when
    /// anything in it could not be read. Stopped anywhere, it begins again, and nothing is there twice.
    private func takeOver(_ before: URL) throws {
        let files = FileManager.default
        guard files.fileExists(atPath: before.path) else { return }
        if let done = note("taken over") {
            if done == "all" { try? files.removeItem(at: before) }
            return
        }
        let (old, shots) = (before, before.appending(path: "Waiting"))
        let names = try files.contentsOfDirectory(atPath: old.path)
        var isAll = !names.contains { $0.hasPrefix("unread-") }
        var line: [Old] = []
        if names.contains("line.json") {
            let read = try? JSONDecoder().decode([Maybe<Old>].self, from: Data(contentsOf: old.appending(path: "line.json")))
            line = read?.compactMap(\.value) ?? []
            isAll = isAll && read != nil && line.count == read!.count
        }
        let inLibrary = Set(line.filter { $0.asset != nil }.map(\.id))

        var ids: [String: String] = [:]
        func bring(_ one: Old, asset: String?) throws {
            // The entry keeps its ID, and its photo gets one of its own.
            let photo = ids[one.id] ?? UUID().uuidString.lowercased()
            ids[one.id] = photo
            try put(Entry(id: one.id, name: one.name, timing: one.timing), Photo(id: photo, entry: one.id, taken: one.taken == "null" ? nil : one.taken, ratio: one.ratio, asset: asset))
            let from = old.appending(path: one.id + ".jpg")
            guard files.fileExists(atPath: from.path) else { return }
            try files.copyItem(at: from, to: copy(photo))
            let longest = copy(of: photo).map { max($0.width, $0.height) } ?? 0
            try database.run("UPDATE photos SET small = ? WHERE id = ?", .whole(longest), .text(photo))
        }
        try database.change {
            for one in line {
                try between("before one is taken over")
                try bring(one, asset: one.asset)
            }
            for name in ((try? files.contentsOfDirectory(atPath: shots.path)) ?? []).sorted() where name.hasSuffix(".json") {
                try between("before a shot is taken over")
                let id = String(name.dropLast(5))
                // The library has it, and only this was left to erase.
                guard !inLibrary.contains(id) else { continue }
                guard let one = try? JSONDecoder().decode(OldWaiting.self, from: Data(contentsOf: shots.appending(path: name))) else {
                    isAll = false
                    continue
                }
                if let entry = one.entry, ids[id] == nil { try bring(entry, asset: nil) }
                let photo = ids[id] ?? UUID().uuidString.lowercased()
                let asset = try? String(contentsOf: shots.appending(path: id + ".asset"), encoding: .utf8)
                try database.run("INSERT INTO shots (photo_id, at, is_proxy, asset) VALUES (?, ?, ?, ?)", .text(photo), .number(one.at.timeIntervalSince1970), .whole(one.isProxy ? 1 : 0), .init(asset))
                let from = shots.appending(path: id + ".photo")
                // Without its file or a name it is found to be lost, as any other (Keeper).
                if files.fileExists(atPath: from.path) { try files.copyItem(at: from, to: file(photo)) }
            }
            try between("before it is all written")
            try note("taken over", isAll ? "all" : "what could be read")
        }
        try between("before the test's folder is erased")
        if isAll { try? files.removeItem(at: before) }
    }
}
