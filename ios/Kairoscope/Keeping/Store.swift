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
    /// The account has it. What is changed of it here is sent, once they agreed to that (sends).
    var isFromAccount = false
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
    var isFromAccount = false
}

/// What someone had before them when they said or did something about a moment. It may be more by now, since what comes from the account
/// comes at any time.
struct Seen: Equatable {
    var entry: Entry
    var photos: Set<String>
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
///
/// What could not be read is never taken for what is not there. Nothing is erased unless the store was read and says so.
///
/// What comes from the person's account is written by Theirs.swift beside this, and what goes there by Ours.swift. A row with a
/// `version` is on the account, and one without was caught here and the account has not answered for it yet. A photo that gets its
/// `version` has its small copy marked then (Backup.swift).
final class Store: Sendable {
    let database: Database
    private let folder: URL
    /// For the checks: called between two steps, and what it throws ends it there, as when the phone stops the app.
    let between: @Sendable (String) throws -> Void
    /// The file could not be read at all, so this began anew beside it. They have to be told, and until they were (wasTold) each
    /// start says so again.
    let hasBegunAnew: Bool
    /// Moments with a photo that the account has as well, where joining the two failed just now. They get no ID of their own before that
    /// worked, or the photo would be there twice. Only the main thread joins and gives IDs.
    nonisolated(unsafe) var unjoined: Set<String> = []
    /// There is something to send. Comes from any thread, and before it is written.
    nonisolated(unsafe) var onUnsent: @Sendable () -> Void = {}

    /// Throws when what is there cannot be read, and leaves it as it is. `before` is the folder of the small test, which is taken over once.
    init(_ folder: URL, before: URL? = nil, between: @escaping @Sendable (String) throws -> Void = { _ in }) throws {
        (self.folder, self.between) = (folder, between)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        database = try Store.open(folder, between)
        hasBegunAnew = try Store.isThere(Store.untold(folder))
        for one in ["Copies", "Waiting"] { try FileManager.default.createDirectory(at: folder.appending(path: one), withIntermediateDirectories: true) }
        try bringUpToDate()
        // A file can be damaged in the middle. Better found here than as a line with nothing on it.
        _ = (try entries(), try photos())
        if let before { try takeOver(before) }
        try sweep()
    }

    /// What cannot be read is never written over. It is put aside, with the small copies that belong to it. Shots stay where they
    /// are, and go into the library (sweep).
    private static func open(_ folder: URL, _ between: (String) throws -> Void) throws -> Database {
        let (file, aside) = (folder.appending(path: "line.sqlite"), folder.appending(path: "unread"))
        // As long as this folder is there, putting aside is not done, and no database is opened: what is left here may be half of one.
        if try !isThere(aside) {
            do { return try Database(file) } catch let problem as Database.Problem where problem.isUnreadable {
                try FileManager.default.createDirectory(at: aside, withIntermediateDirectories: false)
            }
        }
        for one in ["Copies", "line.sqlite-wal", "line.sqlite-shm", "line.sqlite"] {
            try between("while it is put aside")
            let (from, to) = (folder.appending(path: one), aside.appending(path: one))
            if try isThere(from), try !isThere(to) { try FileManager.default.moveItem(at: from, to: to) }
        }
        try between("while it is put aside")
        try Data().write(to: untold(folder))
        try between("while it is put aside")
        // A name of its own, so that another one later does not get in its way.
        var n = 1
        while try isThere(folder.appending(path: "unread-\(n)")) { n += 1 }
        try FileManager.default.moveItem(at: aside, to: folder.appending(path: "unread-\(n)"))
        try between("while it is put aside")
        return try Database(file)
    }
    /// What could not be read at some time, and was put aside.
    var putAside: [URL] { Store.files(in: folder).filter { $0.lastPathComponent.hasPrefix("unread-") } }
    private static func untold(_ folder: URL) -> URL { folder.appending(path: "untold") }
    /// They know that it began anew.
    func wasTold() { try? FileManager.default.removeItem(at: Store.untold(folder)) }

    // MARK: how it is laid out

    /// One after another, and each only once. One that has been on a phone never changes: what comes next is a new one.
    static let steps = ["""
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
        """, """
        -- Its file here may go. The row goes after the file, so that a file with no row is always one that is still needed.
        ALTER TABLE shots ADD COLUMN is_done INTEGER NOT NULL DEFAULT 0;
        -- When the library was last asked for a name that it did not know.
        ALTER TABLE links ADD COLUMN asked_at REAL;
        """, """
        -- Whose it is (user.id): of whoever is signed in, or was last. Nobody's only on a phone where nobody ever was.
        ALTER TABLE entries ADD COLUMN owner TEXT;
        -- Whose it was, so that its end is told to no one else.
        ALTER TABLE gone ADD COLUMN owner TEXT;
        -- 0 while everything is read again, until it has come back.
        ALTER TABLE entries ADD COLUMN seen INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE photos ADD COLUMN seen INTEGER NOT NULL DEFAULT 1;
        -- The photo of the account that is the same file as this one from here.
        ALTER TABLE photos ADD COLUMN twin TEXT;
        CREATE INDEX photos_by_twin ON photos(twin);
        -- Photos of the account that were on the line only as their twins from here, and were taken off it with them. They stay
        -- unseen, and sending is to delete them on the account too.
        CREATE TABLE taken_off (photo_id TEXT NOT NULL, owner TEXT NOT NULL, PRIMARY KEY (photo_id, owner));
        CREATE INDEX photos_by_bytes ON photos(bytes);
        -- The server said so, and it is the account's to know.
        ALTER TABLE gone ADD COLUMN is_told INTEGER NOT NULL DEFAULT 0;
        -- Who is signed in here, or was last. What the phone signs in with is not here (Keys).
        CREATE TABLE account (
          only INTEGER PRIMARY KEY CHECK (only = 1), person TEXT NOT NULL, email TEXT NOT NULL, is_in INTEGER NOT NULL,
          asked_at REAL NOT NULL DEFAULT 0,             -- when the server last said that they are
          entries_next TEXT, photos_next TEXT,          -- how far each was read
          entries_again INTEGER NOT NULL DEFAULT 0, photos_again INTEGER NOT NULL DEFAULT 0,
          has_read INTEGER NOT NULL DEFAULT 0           -- all of it, once
        );
        """, """
        -- It has the ID that the account is to know it by, and may be sent (Ours.swift).
        ALTER TABLE entries ADD COLUMN is_ready INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE photos ADD COLUMN is_ready INTEGER NOT NULL DEFAULT 0;
        -- What the account says of it, while something else is said here (Content, as JSON).
        ALTER TABLE entries ADD COLUMN base TEXT;
        -- Everything that was sent of it and not answered (several of them). The account may have any of these.
        ALTER TABLE entries ADD COLUMN tried TEXT;
        -- 1 once the account was asked to take it, and 2 once its small copy is there, so that it may be on the line there.
        ALTER TABLE photos ADD COLUMN sent INTEGER NOT NULL DEFAULT 0;
        -- There is no original that could be read, and what is known of it is what its small copy says.
        ALTER TABLE photos ADD COLUMN is_copy INTEGER NOT NULL DEFAULT 0;
        -- The entry that it went with, for a photo that was not taken off by itself.
        ALTER TABLE gone ADD COLUMN entry TEXT;
        -- What its words were when it was taken off (their hashes), until the account has heard of that.
        ALTER TABLE gone ADD COLUMN seen TEXT;
        -- It was only its photos, and goes only if it still says nothing.
        ALTER TABLE gone ADD COLUMN if_empty INTEGER NOT NULL DEFAULT 0;
        -- Nothing was ever sent before this, so the account cannot have what was taken off.
        DELETE FROM unsent WHERE id IN (SELECT id FROM gone);
        """, """
        -- The account's version of an entry when it was taken off, or a later one that says nothing they had not seen.
        ALTER TABLE gone ADD COLUMN version INTEGER;
        """, """
        -- Photos that were taken off before the account was ever asked to take them, under an ID that every device makes of them. The mark
        -- kept the same photo from another device off this line, so it goes, and what was passed over is read again.
        CREATE TEMP TABLE passed_over AS SELECT kind, id, owner FROM gone g WHERE is_told = 0 AND substr(id, 15, 1) = '8'
          AND NOT EXISTS (SELECT 1 FROM unsent u WHERE u.kind = g.kind AND u.id = g.id OR u.kind = 'entry' AND u.id = g.entry);
        UPDATE entries SET seen = 0 WHERE version IS NOT NULL AND owner = (SELECT person FROM account) AND EXISTS (SELECT 1 FROM passed_over);
        UPDATE photos SET seen = 0 WHERE version IS NOT NULL AND entry_id IN (SELECT id FROM entries WHERE owner = (SELECT person FROM account)) AND EXISTS (SELECT 1 FROM passed_over);
        UPDATE account SET entries_next = NULL, photos_next = NULL, entries_again = 1, photos_again = 1 WHERE EXISTS (SELECT 1 FROM passed_over);
        DELETE FROM gone WHERE EXISTS (SELECT 1 FROM passed_over p WHERE p.kind = gone.kind AND p.id = gone.id);
        DROP TABLE passed_over;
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

    private static let photo = "SELECT p.id, p.entry_id, p.place, p.taken, p.ratio, l.asset, l.library_id, p.full_kept, p.version FROM photos p LEFT JOIN links l ON l.photo_id = p.id"
    private static func photo(_ row: Database.Row) -> Photo {
        Photo(id: row.text(0)!, entry: row.text(1)!, place: row.number(2), taken: row.text(3), ratio: row.number(4), asset: row.text(5), libraryId: row.text(6), fullKept: row.whole(7) == 1, isFromAccount: !row.isNull(8))
    }
    private static func entry(_ row: Database.Row) -> Entry { Entry(id: row.text(0)!, name: row.text(1)!, words: row.text(2), timing: row.text(3)!, isFromAccount: !row.isNull(4)) }

    /// What is on the line now.
    func entries() throws -> [Entry] { try database.rows("SELECT id, name, words, timing, version FROM entries e WHERE \(Store.isShown) ORDER BY id", each: Store.entry) }
    func photos() throws -> [Photo] { try database.rows(Store.photo + " WHERE p.entry_id IN (SELECT e.id FROM entries e WHERE \(Store.isShown)) ORDER BY p.entry_id, p.place, p.id", each: Store.photo) }
    func isOnLine(_ entry: String) throws -> Bool { try !database.rows("SELECT 1 FROM entries e WHERE e.id = ? AND \(Store.isShown)", .text(entry)) { _ in }.isEmpty }
    func entry(_ id: String) -> Entry? { said { try read(entry: id) } ?? nil }
    /// Nil only when there is none.
    func read(entry id: String) throws -> Entry? { try database.rows("SELECT id, name, words, timing, version FROM entries WHERE id = ?", .text(id), each: Store.entry).first }
    func photo(_ id: String) -> Photo? { said { try database.rows(Store.photo + " WHERE p.id = ?", .text(id), each: Store.photo) }?.first }
    func photos(of entry: String) throws -> [Photo] { try database.rows(Store.photo + " WHERE p.entry_id = ? ORDER BY p.place, p.id", .text(entry), each: Store.photo) }
    /// What is on the line already of this one, by either of its names in the library. It may be on several moments.
    func photos(inLibrary asset: String, _ libraryId: String?) throws -> [Photo] {
        try database.rows(Store.photo + " WHERE (l.asset = ? OR l.library_id = ?) AND p.entry_id IN (SELECT e.id FROM entries e WHERE \(Store.isShown)) ORDER BY p.id", .text(asset), .init(libraryId), each: Store.photo)
    }

    /// For showing only. Reading hardly ever fails, and then there is nothing to show. That is not the same as nothing being there,
    /// so it is logged, and nothing may be erased or overwritten for it.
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
            try refuse("entry", entry.id)
            // What the account says stays beside what is said here, until that was sent.
            try database.run("UPDATE entries SET base = json_object('name', name, 'words', words, 'timing', timing) WHERE id = ? AND version IS NOT NULL AND base IS NULL", .text(entry.id))
            try database.run("INSERT INTO entries (id, name, words, timing, owner) VALUES (?, ?, ?, ?, (SELECT person FROM account)) ON CONFLICT (id) DO UPDATE SET name = excluded.name, words = excluded.words, timing = excluded.timing",
                             .text(entry.id), .text(entry.name), .init(entry.words), .text(entry.timing))
            try unsent("entry", entry.id)
        }
    }
    func put(_ photo: Photo) throws {
        try database.change {
            try refuse("photo", photo.id)
            if try read(entry: photo.entry)?.isFromAccount == true, try !sends() { throw Store.notHere }
            try database.run("INSERT INTO photos (id, entry_id, place, taken, ratio, full_kept) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET place = excluded.place, taken = excluded.taken, ratio = excluded.ratio, full_kept = excluded.full_kept",
                             .text(photo.id), .text(photo.entry), .number(photo.place), .init(photo.taken), .number(photo.ratio), .whole(photo.fullKept ? 1 : 0))
            if photo.asset != nil || photo.libraryId != nil { try link(photo.id, asset: photo.asset, libraryId: photo.libraryId) }
            try unsent("photo", photo.id)
        }
    }
    /// What was deleted stays so. Whoever puts it read it before that.
    private func refuse(_ kind: String, _ id: String) throws {
        if try !database.rows("SELECT 1 FROM gone WHERE kind = ? AND id = ?", .text(kind), .text(id), each: { _ in }).isEmpty { throw Database.Problem(code: -1, description: "This \(kind) was deleted.") }
        if try !database.rows("SELECT 1 FROM \(kind == "entry" ? "entries" : "photos") WHERE id = ? AND version IS NOT NULL", .text(id), each: { _ in }).isEmpty, try kind == "photo" || !sends() { throw Store.notHere }
    }
    /// The account would not hear of it, and the next reading would undo it.
    private static let notHere = Database.Problem(code: -1, description: "What the account has is not changed here while nothing may go there.")
    /// `note` is where its words were until now. They leave there only when they are here.
    func put(_ entry: Entry, _ photo: Photo?, from note: String? = nil) throws {
        try database.change {
            try put(entry)
            if let photo { try put(photo) }
            if let note { try self.note(note, nil) }
        }
    }
    /// The same for one out of the library, unless it was put there meanwhile, such as with several others. Then it gives that one.
    func putOnce(_ entry: Entry, _ photo: Photo, asset: String, on moment: String?, from note: String? = nil) throws -> Photo? {
        try database.change {
            if let there = try self.photo(asset, on: moment) { return there }
            try put(entry, photo, from: note)
            return nil
        }
    }
    /// What the library calls it now.
    func put(asset: String, of photo: String) throws { try link(photo, asset: asset, libraryId: nil) }
    func link(_ photo: String, asset: String?, libraryId: String?) throws {
        try database.run("INSERT INTO links (photo_id, asset, library_id) VALUES (?, ?, ?) ON CONFLICT (photo_id) DO UPDATE SET asset = coalesce(excluded.asset, asset), library_id = coalesce(excluded.library_id, library_id)",
                         .text(photo), .init(asset), .init(libraryId))
    }
    func unsent(_ kind: String, _ id: String) throws {
        try database.run("INSERT OR REPLACE INTO unsent (kind, id) VALUES (?, ?)", .text(kind), .text(id))
        onUnsent()
    }

    /// Off the line, for good. Only the IDs and the time stay. A shot the library does not have yet stays too, until it does.
    /// `seen` is what they had before them when they said so. If it says something else by now, or has another photo, all of it stays, and
    /// this is false. `note` is where its words go back to, if they do.
    @discardableResult
    func remove(entry id: String, seen: Seen? = nil, into note: (name: String, text: String)? = nil) throws -> Bool {
        let photos = try database.change {
            let photos = try takeOff(id, seen: seen)
            if photos != nil, let note { try self.note(note.name, note.text) }
            return photos
        }
        guard let photos else { return false }
        photos.forEach(erase(copyOf:))
        erased()
        return true
    }
    /// The same inside a change. Gives its photos, whose small copies are to be erased once that is done, and nil when it stays.
    func takeOff(_ id: String, seen: Seen? = nil) throws -> [String]? {
        let now = try read(entry: id)
        if now?.isFromAccount == true, try !sends() { throw Store.notHere }
        let photos = try self.photos(of: id).map(\.id)
        if let now, let seen, !Content(now).saysTheSame(as: Content(seen.entry)) || !seen.photos.isSuperset(of: photos) { return nil }
        try letGo(of: id)
        // An upload of this phone's that is not finished would hold up the end of its entry (API.md).
        let begun = Set(try database.rows("SELECT id FROM photos WHERE entry_id = ? AND version IS NULL AND sent > 0", .text(id)) { $0.text(0)! })
        let known = try known(of: id)
        // One that was only its photos may have got words elsewhere by now. So its photos are deleted, and it goes if it is empty then.
        let isOnlyPhotos = known.allSatisfy(\.isBare)
        for photo in photos { try forget("photo", photo, with: id) }
        // The server deletes an entry's photos with it, so nothing has to be said of them.
        if !isOnlyPhotos { for photo in photos where !begun.contains(photo) { try database.run("DELETE FROM unsent WHERE kind = 'photo' AND id = ?", .text(photo)) } }
        try forget("entry", id)
        try database.run("UPDATE gone SET seen = ?, if_empty = ? WHERE kind = 'entry' AND id = ?", .text(Content.hashes(of: known)), .whole(isOnlyPhotos ? 1 : 0), .text(id))
        return photos
    }
    /// The photo, and with it an entry that has nothing else to say.
    func remove(photo id: String) throws {
        guard let photo = try read(photo: id) else { return }
        if photo.isFromAccount, try !sends() { throw Store.notHere }
        if try read(entry: photo.entry)?.isBare == true, try photos(of: photo.entry).count == 1 {
            try remove(entry: photo.entry)
            return
        }
        try database.change { try forget("photo", id) }
        erase(copyOf: id)
        erased()
    }
    /// Nil only when there is none.
    func read(photo id: String) throws -> Photo? { try database.rows(Store.photo + " WHERE p.id = ?", .text(id), each: Store.photo).first }
    func forget(_ kind: String, _ id: String, with entry: String? = nil) throws {
        if kind == "photo" { try takeOffTwin(of: id) }
        // What it never was asked to take, the account need not be told of.
        let isKnown = try !database.rows(kind == "entry" ? "SELECT 1 FROM entries WHERE id = ? AND (version IS NOT NULL OR tried IS NOT NULL)" : "SELECT 1 FROM photos WHERE id = ? AND (version IS NOT NULL OR sent > 0)", .text(id)) { _ in }.isEmpty
        let owner = kind == "entry" ? "SELECT owner FROM entries WHERE id = ?2" : "SELECT e.owner FROM entries e JOIN photos p ON p.entry_id = e.id WHERE p.id = ?2"
        // Every device makes the same ID of that photo. So what the account was never asked to take leaves no mark, or the same photo from
        // another device would count as deleted here.
        if !isKnown, PhotoID.isWorkedOut(id) {
            try database.run("DELETE FROM \(kind == "entry" ? "entries" : "photos") WHERE id = ?", .text(id))
            try database.run("DELETE FROM unsent WHERE kind = ? AND id = ?", .text(kind), .text(id))
            return
        }
        try database.run("INSERT OR IGNORE INTO gone (kind, id, at, owner, version) VALUES (?1, ?2, ?3, (\(owner)), (SELECT coalesce(version, 0) FROM \(kind == "entry" ? "entries" : "photos") WHERE id = ?2))", .text(kind), .text(id), .text(Date().formatted(Date.ISO8601FormatStyle(includingFractionalSeconds: true))))
        try database.run(kind == "entry" ? "DELETE FROM entries WHERE id = ?" : "DELETE FROM photos WHERE id = ?", .text(id))
        if let entry { try database.run("UPDATE gone SET entry = ? WHERE kind = 'photo' AND id = ?", .text(entry), .text(id)) }
        if isKnown { try unsent(kind, id) } else { try database.run("DELETE FROM unsent WHERE kind = ? AND id = ?", .text(kind), .text(id)) }
    }
    /// What was said stands in the log beside the file until that is emptied.
    func erased() { _ = said { try database.rows("PRAGMA wal_checkpoint(TRUNCATE)") { _ in } } }

    struct Unsent: Equatable {
        let kind: String
        let id: String
        let turn: Int
        let isGone: Bool
    }
    /// In the order it happened, of everyone who was ever signed in here. What goes next, and to whom, is in Ours.swift.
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
        /// False only when it is known that there is none.
        let hasFile: Bool
    }
    private func file(_ photo: String) -> URL { folder.appending(path: "Waiting/\(photo).photo") }

    /// The shutter went. What belongs to the photo is written down at once, and its file as soon as the camera gives it.
    /// Without an entry it goes to the library and not on the line.
    func began(_ id: String, at: Date, _ entry: Entry?, _ photo: Photo?, from note: String? = nil) throws {
        try database.change {
            try database.run("INSERT INTO shots (photo_id, at) VALUES (?, ?)", .text(id), .number(at.timeIntervalSince1970))
            if let entry { try put(entry, photo, from: note) }
        }
    }
    /// The camera gave it. Before anything is asked of the library, or of the person.
    func came(_ id: String, _ shot: Shot) throws {
        try database.run("UPDATE shots SET is_proxy = ? WHERE photo_id = ?", .whole(shot.isProxy ? 1 : 0), .text(id))
        try between("before its file is written")
        try shot.data.write(to: file(id), options: .atomic)
        try writeDown(id, at: shot.at, isProxy: shot.isProxy)
    }
    /// A file that no row knows, since there was no room for one, or what knew it could not be read. Its own time is when it was
    /// taken, and where that cannot be read it throws, and is tried again: any other time would be wrong in the library for good.
    private func writeDown(_ id: String, at: Date? = nil, isProxy: Bool = false) throws {
        if at == nil, try !database.rows("SELECT 1 FROM shots WHERE photo_id = ?", .text(id), each: { _ in }).isEmpty { return }
        guard let at = try at ?? timeOf(file(id)) else { throw CocoaError(.fileReadUnknown) }
        try database.run("INSERT OR IGNORE INTO shots (photo_id, at, is_proxy) VALUES (?, ?, ?)", .text(id), .number(at.timeIntervalSince1970), .whole(isProxy ? 1 : 0))
    }
    private func timeOf(_ file: URL) throws -> Date? { try file.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate }
    /// What the library is about to call it, written down before the library has it: if the app is gone in between, the next
    /// start can ask.
    func named(_ id: String, _ asset: String) throws { try database.run("UPDATE shots SET asset = ? WHERE photo_id = ?", .text(asset), .text(id)) }
    /// The library has it, and it is no shot any more.
    func kept(_ id: String, as asset: String) throws {
        try database.change {
            if let photo = try read(photo: id) {
                try link(id, asset: asset, libraryId: nil)
                if !photo.isFromAccount { try unsent("photo", id) }
            }
            try database.run("UPDATE shots SET is_done = 1 WHERE photo_id = ?", .text(id))
        }
        try between("before its file is erased")
        finish(id)
    }
    /// There is nothing to have, or they said that it can go.
    func drop(shot id: String) throws {
        try database.run("UPDATE shots SET is_done = 1 WHERE photo_id = ?", .text(id))
        finish(id)
    }
    /// The file, and then the row. Where that does not work, the next start does it.
    private func finish(_ id: String) {
        do {
            if try Store.isThere(file(id)) { try FileManager.default.removeItem(at: file(id)) }
            try database.run("DELETE FROM shots WHERE photo_id = ? AND is_done = 1", .text(id))
        } catch { NSLog("A file that is not needed any more is still here: \(error)") }
    }
    func waiting() -> [Waiting] { said { try waiting("SELECT photo_id, at, is_proxy, asset FROM shots WHERE is_done = 0 ORDER BY at") } ?? [] }
    func waiting(_ id: String) -> Waiting? { said { try readWaiting(id) } ?? nil }
    private func readWaiting(_ id: String) throws -> Waiting? { try waiting("SELECT photo_id, at, is_proxy, asset FROM shots WHERE is_done = 0 AND photo_id = ?", .text(id)).first }
    /// Throws when that cannot be told.
    private static func isThere(_ file: URL) throws -> Bool {
        var about = stat()
        if lstat(file.path, &about) == 0 { return true }
        guard errno == ENOENT else { throw CocoaError(.fileReadUnknown) }
        return false
    }
    private func waiting(_ sql: String, _ id: Database.Value...) throws -> [Waiting] {
        let read = { (row: Database.Row) in
            let id = row.text(0)!
            return Waiting(photo: id, at: Date(timeIntervalSince1970: row.number(1)), isProxy: row.whole(2) == 1, asset: row.text(3), hasFile: (try? Store.isThere(self.file(id))) ?? true)
        }
        return if let id = id.first { try database.rows(sql, id, each: read) } else { try database.rows(sql, each: read) }
    }
    /// Nil only when there is no file. Throws when it is there, or may be, and could not be read just now.
    func shot(_ id: String) throws -> Shot? {
        guard try Store.isThere(file(id)) else { return nil }
        try writeDown(id)
        guard let one = try waiting("SELECT photo_id, at, is_proxy, asset FROM shots WHERE photo_id = ?", .text(id)).first else { throw CocoaError(.fileReadUnknown) }
        return Shot(data: try Data(contentsOf: file(id)), isProxy: one.isProxy, at: one.at)
    }

    // MARK: the small copies

    func copy(_ photo: String) -> URL { folder.appending(path: "Copies/\(photo).jpg") }

    /// Written for a photo that is there, and for no other.
    func put(copy image: CGImage, of id: String) throws {
        guard let data = PhotoFile.jpeg(image) else { return }
        try data.write(to: copy(id), options: .atomic)
        try database.run("UPDATE photos SET small = ? WHERE id = ?", .whole(max(image.width, image.height)), .text(id))
        if try read(photo: id) == nil { erase(copyOf: id) }
        mark(copyOf: id)
    }
    func erase(copyOf id: String) { try? FileManager.default.removeItem(at: copy(id)) }
    /// Throws when that cannot be told.
    func hasCopy(of id: String) throws -> Bool { try Store.isThere(copy(id)) }
    /// Whether it is known to be missing. Then the photo counts as never read, and its copy is made again from the original (unread).
    func lacksCopy(_ id: String) throws -> Bool {
        guard try !hasCopy(of: id) else { return false }
        try database.run("UPDATE photos SET small = 0 WHERE id = ?", .text(id))
        return true
    }
    /// Nil only when there is none. Throws when it is there, or may be, and could not be read. `longest` is in px, and nil for all of it.
    func copy(of id: String, longest: Int? = nil) throws -> CGImage? {
        guard try hasCopy(of: id) else { return nil }
        guard let image = PhotoFile.image(try Data(contentsOf: copy(id)), longest: longest) else { throw CocoaError(.fileReadCorruptFile) }
        return image
    }

    // MARK: what is found out later

    /// Its shape as it is shown, where that is not what its file says. Only of one that is still there.
    func put(ratio: Double, of photo: String) throws {
        try database.change {
            guard try read(photo: photo) != nil else { return }
            // The account is not told: it has the shape of the file.
            try database.run("UPDATE photos SET ratio = ? WHERE id = ?", .number(ratio), .text(photo))
        }
    }
    /// Its file was read here.
    func put(_ file: PhotoFile, of photo: String) throws {
        try database.run("UPDATE photos SET type = ?, bytes = ?, width = ?, height = ?, ratio = ?, hash = ?, print = ? WHERE id = ? AND is_ready = 0 AND version IS NULL",
                         .init(file.type), .whole(file.bytes), .whole(file.width), .whole(file.height), .number(Double(file.width) / Double(max(1, file.height))), .text(file.hash), .text(file.print), .text(photo))
    }
    /// Photos the library has whose file was never read here, or not yet as it will stay.
    func unread() -> [Photo] { said { try database.rows(Store.photo + " WHERE (p.bytes IS NULL OR p.small = 0 AND p.version IS NULL) AND l.asset IS NOT NULL ORDER BY p.id", each: Store.photo) } ?? [] }
    /// Photos the library has whose name on the person's other devices is not known. Where there was none, it is asked again a day later.
    func withoutLibraryId(at now: Date = Date()) -> [Photo] {
        said { try database.rows(Store.photo + " WHERE l.asset IS NOT NULL AND l.library_id IS NULL AND coalesce(l.asked_at, 0) < ? ORDER BY p.id", .number(now.timeIntervalSince1970 - 86_400), each: Store.photo) } ?? []
    }
    func asked(_ photos: [String], at now: Date = Date()) throws {
        try database.change { for photo in photos { try database.run("UPDATE links SET asked_at = ? WHERE photo_id = ?", .number(now.timeIntervalSince1970), .text(photo)) } }
    }
    func put(libraryIds names: [String: String]) throws {
        try database.change {
            for (photo, name) in names where self.photo(photo) != nil {
                try link(photo, asset: nil, libraryId: name)
                try unsent("photo", photo)
            }
        }
    }

    // MARK: notes

    func note(_ name: String) throws -> String? { try database.rows("SELECT text FROM notes WHERE name = ?", .text(name)) { $0.text(0)! }.first }
    func note(_ name: String, _ text: String?) throws {
        if let text { try database.run("INSERT OR REPLACE INTO notes (name, text) VALUES (?, ?)", .text(name), .text(text)) }
        else { try database.run("DELETE FROM notes WHERE name = ?", .text(name)) }
    }

    // MARK: cleaning up

    /// What was left between two steps when the app was gone. A small copy that no row knows is erased, and it can be made again from
    /// its photo. A shot is never erased for that: one that no row knows is off the line, and goes into the library.
    func sweep() throws {
        for id in try database.rows("SELECT photo_id FROM shots WHERE is_done = 1", each: { $0.text(0)! }) { finish(id) }
        let name = { (file: URL) in file.deletingPathExtension().lastPathComponent }
        // In a change, or a copy whose row is just being written would count as nobody's (bring).
        try database.change {
            let photos = try Set(database.rows("SELECT id FROM photos") { $0.text(0)! })
            for file in Store.files(in: folder.appending(path: "Copies")) where !photos.contains(name(file)) { try? FileManager.default.removeItem(at: file) }
        }
        let shots = try Set(database.rows("SELECT photo_id FROM shots") { $0.text(0)! })
        for file in Store.files(in: folder.appending(path: "Waiting")) where file.pathExtension == "photo" && !shots.contains(name(file)) {
            do { try writeDown(name(file)) } catch { NSLog("When a shot was taken could not be read just now: \(error)") }
        }
    }
    /// Those that can be listed.
    static func files(in folder: URL) -> [URL] { (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? [] }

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
    /// The test kept all it had in one folder: line.json, a copy of each photo, and the shots on their way. What can be read is written
    /// here in one change, with a note of what that was. Only then does it go from the folder, so a word that is deleted here
    /// later lives on nowhere. What cannot be read or copied stays there, and the next start tries again. Nothing is there twice.
    private func takeOver(_ before: URL) throws {
        let files = FileManager.default
        guard files.fileExists(atPath: before.path) else { return }
        let (line, shots) = (before.appending(path: "line.json"), before.appending(path: "Waiting"))
        let all = (try? Data(contentsOf: line)).flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [Any]
        let old = (all ?? []).map { one in (try? JSONSerialization.data(withJSONObject: one, options: .fragmentsAllowed)).flatMap { try? JSONDecoder().decode(Old.self, from: $0) } }
        let inLibrary = Set(old.compactMap { $0?.asset == nil ? nil : $0?.id })
        /// Its entry keeps its ID, and the photo gets one of its own, the same one each time.
        let photo = PhotoID.ofTest
        var done = Set(try note("taken over").flatMap { try? JSONDecoder().decode([String].self, from: Data($0.utf8)) } ?? [])

        func bring(_ one: Old, asset: String?) throws {
            try put(Entry(id: one.id, name: one.name, timing: one.timing), Photo(id: photo(one.id), entry: one.id, taken: one.taken == "null" ? nil : one.taken, ratio: one.ratio, asset: asset))
        }
        try database.change {
            for case let one? in old where !done.contains("line " + one.id) {
                try between("before one is taken over")
                try bring(one, asset: one.asset)
                done.insert("line " + one.id)
            }
            for from in Store.files(in: shots).sorted(by: { $0.path < $1.path }) where from.pathExtension == "json" {
                try between("before a shot is taken over")
                let id = from.deletingPathExtension().lastPathComponent
                guard !done.contains("shot " + id) else { continue }
                // The library has it, and only this was left to erase.
                if !inLibrary.contains(id) {
                    guard let one = (try? Data(contentsOf: from)).flatMap({ try? JSONDecoder().decode(OldWaiting.self, from: $0) }),
                          let asset = try? read(shots.appending(path: id + ".asset")), (try? copyOver(shots.appending(path: id + ".photo"), to: file(photo(id)))) != nil else { continue }
                    if let entry = one.entry, !done.contains("line " + id) { try bring(entry, asset: nil) }
                    // Without its file or a name it is found to be lost, as any other (Keeper).
                    try database.run("INSERT OR REPLACE INTO shots (photo_id, at, is_proxy, asset) VALUES (?, ?, ?, ?)", .text(photo(id)), .number(one.at.timeIntervalSince1970), .whole(one.isProxy ? 1 : 0), .init(asset.isEmpty ? nil : asset))
                }
                done.formUnion(["shot " + id, "line " + id])
            }
            for from in Store.files(in: before) where from.pathExtension == "jpg" {
                let id = from.deletingPathExtension().lastPathComponent
                guard done.contains("line " + id), !done.contains("copy " + id) else { continue }
                if try read(photo: photo(id)) != nil {
                    guard (try? copyOver(from, to: copy(photo(id)))) != nil else { continue }
                    try database.run("UPDATE photos SET small = ? WHERE id = ?", .whole((try? copy(of: photo(id))).map { max($0.width, $0.height) } ?? 0), .text(photo(id)))
                }
                done.insert("copy " + id)
            }
            try between("before it is all written")
            try note("taken over", String(data: JSONEncoder().encode(done.sorted()), encoding: .utf8))
        }
        try between("before the test's folder is erased")

        do {
            for from in Store.files(in: shots) where done.contains("shot " + from.deletingPathExtension().lastPathComponent) { try files.removeItem(at: from) }
            for from in Store.files(in: before) where from.pathExtension == "jpg" && done.contains("copy " + from.deletingPathExtension().lastPathComponent) { try files.removeItem(at: from) }
            if let all {
                let left = zip(all, old).filter { $0.1 == nil }.map(\.0)
                if left.isEmpty { try files.removeItem(at: line) } else { try JSONSerialization.data(withJSONObject: left).write(to: line, options: .atomic) }
            }
            guard try files.contentsOfDirectory(atPath: before.path).allSatisfy({ $0 == "Waiting" }) else { return }
            if files.fileExists(atPath: shots.path), try !files.contentsOfDirectory(atPath: shots.path).isEmpty { return }
            try files.removeItem(at: before)
            try note("taken over", nil)
        } catch { NSLog("What was taken over from the test is still there as well: \(error)") }
    }
    /// What stands in a file, and nothing where there is none. Throws when it cannot be read.
    private func read(_ file: URL) throws -> String { try Store.isThere(file) ? String(contentsOf: file, encoding: .utf8) : "" }
    /// A copy, if there is anything to copy. In place of what an earlier try left there.
    private func copyOver(_ from: URL, to: URL) throws {
        guard try Store.isThere(from) else { return }
        try Data(contentsOf: from).write(to: to, options: .atomic)
    }
}
