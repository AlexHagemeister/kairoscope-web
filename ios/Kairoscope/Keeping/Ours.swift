import Foundation

// What goes from here to the person's account, and how each answer is written down. The server's rules are in src/app/api/v1/API.md.
//
// The way of one moment:
//   caught    It is written down with a random ID. It goes nowhere before the person agreed to that (sends).
//   ready     It has the IDs that the account will know it by (getReady). They are given before anything is sent and never by an
//             answer. So wherever the phone stops the app, whether an answer was lost, and whatever is read in between, it is the
//             same moment under the same ID, and the same request again changes nothing. Given after the answer instead, a stop
//             right before that would leave it here under its old ID, and the next reading would bring it once more.
//   on its way   What is sent is written down first (tried, sent). If no answer comes, it is known later as one's own.
//   answered  It has a version. It is unsent still if it was changed since (its turn is another one).
//   changed   What the account says of it is kept beside it (base), so that a change from elsewhere can be told from one's own.

/// A photo as the account is asked to take it: what its original says of it, and its small copy. The original is never sent.
struct PhotoToSend: Equatable, Sendable {
    let id: String
    let entry: String
    let place: Double
    let taken: String?
    let type: String
    let bytes: Int
    let width: Int
    let height: Int
    let libraryId: String?
}

extension Store {
    // MARK: whether anything goes

    private static func agreement(_ person: String) -> String { "sends for \(person)" }
    /// Whether they said that what is here may go to their account. Nil until they were asked.
    func mayGo(for person: String) throws -> Bool? { try note(Store.agreement(person)).map { $0 == "yes" } }
    func agree(_ person: String, _ mayGo: Bool) throws { try note(Store.agreement(person), mayGo ? "yes" : "no") }
    /// Of whoever is signed in, or was last.
    func sends() throws -> Bool { try database.rows("SELECT 1 FROM account a JOIN notes n ON n.name = 'sends for ' || a.person WHERE n.text = 'yes'") { _ in }.isEmpty == false }

    /// Something of theirs is to go to the account and has not yet. Never so when they do not want that.
    func isWaiting(_ person: String) throws -> Bool {
        guard try mayGo(for: person) == true else { return false }
        return try !database.rows("""
            SELECT 1 FROM unsent u WHERE ?1 IN (
              (SELECT owner FROM gone WHERE kind = u.kind AND id = u.id), (SELECT owner FROM entries WHERE u.kind = 'entry' AND id = u.id),
              (SELECT e.owner FROM photos p JOIN entries e ON e.id = p.entry_id WHERE u.kind = 'photo' AND p.id = u.id)) LIMIT 1
            """, .text(person)) { _ in }.isEmpty
    }

    // MARK: what is known of one

    func isUnsent(_ kind: Kind, _ id: String) throws -> Bool { try !database.rows("SELECT 1 FROM unsent WHERE kind = ? AND id = ?", .text(kind.rawValue), .text(id)) { _ in }.isEmpty }
    /// What was sent of it and not answered.
    func tried(_ entry: String) throws -> [Content] { try database.rows("SELECT tried FROM entries WHERE id = ?", .text(entry)) { $0.text(0) }.first.flatMap { $0 }.map(Content.readAll) ?? [] }
    private func base(_ entry: String) throws -> Content? { try database.rows("SELECT base FROM entries WHERE id = ?", .text(entry)) { $0.text(0) }.first.flatMap { $0 }.map(Content.read) }
    /// Everything that the account may have of it, and what it says here.
    func known(of entry: String) throws -> [Content] { try [base(entry), read(entry: entry).map(Content.init)].compactMap { $0 } + tried(entry) }
    /// Whether the account certainly had these words of an entry that it says was deleted.
    func wasThere(_ said: Content, of entry: Entry) throws -> Bool {
        if try !isUnsent(.entry, entry.id) { return true }
        if entry.isFromAccount { return try base(entry.id)?.saysTheSame(as: said) == true }
        // Nobody else makes a random ID, so one of those that were sent did arrive. One that is worked out may be another device's that
        // came and went there, and never said this.
        let tried = try tried(entry.id)
        return !PhotoID.isWorkedOut(entry.id) && tried.count == 1 && tried[0].saysTheSame(as: said)
    }

    // MARK: getting ready

    /// Nothing can be read of its original, and never will: it is not there, or is none that the server takes. So its small copy is
    /// all there is of it, and says what it is. It keeps its random ID, since a worked-out one says that it was made from the original.
    func isOnlyCopy(_ photo: String) throws {
        guard try !lacksCopy(photo), let file = PhotoFile(try Data(contentsOf: copy(photo))) else { return }
        try database.run("UPDATE photos SET type = ?, bytes = ?, width = ?, height = ?, hash = NULL, print = NULL, is_copy = 1 WHERE id = ? AND is_ready = 0 AND version IS NULL",
                         .init(file.type), .whole(file.bytes), .whole(file.width), .whole(file.height), .text(photo))
    }
    private static let largest = 100_000_000

    /// Gives what was caught here the IDs that the account will know it by, and lets it go there. Call it while nothing on its way or on
    /// the screen goes by the ID of a moment from here, after joinTwins. Gives the photos that have another ID now, and whether there is more to do.
    ///
    /// An entry keeps the ID it has, as it says something. One that is a single photo and nothing else gets the one that every device
    /// makes of that photo. A photo gets the one that is made of it and its entry.
    ///
    /// `renamed` has the entries too.
    func getReady(atMost: Int = 50) throws -> (renamed: [String: String], hasMore: Bool) {
        guard let person = try member()?.id, try hasRead(), try sends() else { return ([:], false) }
        try takeOffTheirs(of: person)
        // Photos of which there is no original to read.
        let lost = try database.rows("SELECT p.id FROM photos p LEFT JOIN links l ON l.photo_id = p.id WHERE p.version IS NULL AND p.is_ready = 0 AND p.is_copy = 0 AND p.small > 0 AND p.id NOT IN (SELECT photo_id FROM shots) AND (p.bytes IS NULL AND l.asset IS NULL OR p.bytes IS NOT NULL AND (p.type IS NULL OR p.bytes > ?))", .whole(Store.largest)) { $0.text(0)! }
        each(lost) { try isOnlyCopy($0) }

        struct One { let id, entry: String; let hash, print: String? }
        let canGo = "p.version IS NULL AND p.is_ready = 0 AND p.small > 0 AND p.type IS NOT NULL AND (p.hash IS NOT NULL OR p.is_copy = 1) AND p.id NOT IN (SELECT photo_id FROM shots)"
        var renamed: [String: String] = [:], old: [String] = []
        let hasMore = try database.change {
            let waiting = try database.rows("SELECT e.id FROM entries e WHERE e.owner = ? AND (e.version IS NULL AND e.is_ready = 0 AND (e.name <> '' OR e.words IS NOT NULL) OR EXISTS (SELECT 1 FROM photos p WHERE p.entry_id = e.id AND \(canGo))) ORDER BY e.id", .text(person)) { $0.text(0)! }.filter { !unjoined.contains($0) }
            try database.run("PRAGMA defer_foreign_keys = ON")
            func ready(_ id: String) throws -> (names: [String: String], gone: [String]) {
                var names: [String: String] = [:], gone: [String] = []
                guard let entry = try read(entry: id) else { return (names, gone) }
                let photos = try database.rows("SELECT p.id, p.entry_id, p.hash, p.print FROM photos p WHERE p.entry_id = ? AND \(canGo) ORDER BY p.place, p.id", .text(id)) { One(id: $0.text(0)!, entry: $0.text(1)!, hash: $0.text(2), print: $0.text(3)) }.filter { try !lacksCopy($0.id) }
                // Nothing of it can go, and it is read again.
                guard !entry.isBare || !photos.isEmpty else { return (names, gone) }
                var home = id
                if try !entry.isFromAccount && !isReady(.entry, id) {
                    if entry.isBare, let print = photos.first?.print, try self.photos(of: id).count == 1 { home = try alone(of: person, print: print, butNot: id) }
                    else if try isGone(.entry, id) { home = UUID().uuidString.lowercased() }
                    if home != id, let empty = try read(entry: home) {
                        // What an earlier try left: it says nothing and has no photo. It is this one, with the date that it has here.
                        if !Given.isSame(empty.timing, entry.timing) { try put(Entry(id: home, timing: entry.timing)) }
                        try database.run("UPDATE photos SET entry_id = ? WHERE entry_id = ?", .text(home), .text(id))
                        try database.run("DELETE FROM entries WHERE id = ?", .text(id))
                        try database.run("DELETE FROM unsent WHERE kind = 'entry' AND id = ?", .text(id))
                    } else if home != id {
                        try database.run("UPDATE entries SET id = ? WHERE id = ?", .text(home), .text(id))
                        try database.run("UPDATE photos SET entry_id = ? WHERE entry_id = ?", .text(home), .text(id))
                        try database.run("UPDATE unsent SET id = ? WHERE kind = 'entry' AND id = ?", .text(home), .text(id))
                    }
                    try database.run("UPDATE entries SET is_ready = 1 WHERE id = ?", .text(home))
                    if home != id {
                        names[id] = home
                        try follow(id, to: home)
                    }
                }
                for photo in photos {
                    var new = photo.id
                    if let hash = photo.hash {
                        for nth in 0... {
                            new = PhotoID.photo(of: person, on: home, hash: hash, nth: nth)
                            if try !isGone(.photo, new) { break }
                        }
                    } else if try isGone(.photo, new) { new = UUID().uuidString.lowercased() }
                    if new != photo.id {
                        // The name in the folder first, so that the rows never say there is a copy where there is none.
                        if try !hasCopy(of: new) { try FileManager.default.copyItem(at: copy(photo.id), to: copy(new)) }
                        try between("while it gets its ID")
                        gone.append(photo.id)
                        names[photo.id] = new
                        // The same photo twice on one moment is one.
                        if try read(photo: new) != nil {
                            try database.run("DELETE FROM photos WHERE id = ?", .text(photo.id))
                            try database.run("DELETE FROM unsent WHERE kind = 'photo' AND id = ?", .text(photo.id))
                            continue
                        }
                        try database.run("UPDATE photos SET id = ? WHERE id = ?", .text(new), .text(photo.id))
                        try database.run("UPDATE links SET photo_id = ? WHERE photo_id = ?", .text(new), .text(photo.id))
                        try database.run("UPDATE unsent SET id = ? WHERE kind = 'photo' AND id = ?", .text(new), .text(photo.id))
                    }
                    try database.run("UPDATE photos SET is_ready = 1 WHERE id = ?", .text(new))
                    if try !isUnsent(.photo, new) { try unsent("photo", new) }
                }
                return (names, gone)
            }
            var left = waiting[...], count = 0
            while count < atMost, let id = left.popFirst() {
                do {
                    let one = try database.part { try ready(id) }
                    renamed.merge(one.names) { $1 }
                    old += one.gone
                    count += 1
                } catch { NSLog("One is not ready to be sent, and the others go on: \(error)") }
            }
            try between("before it has its ID")
            return !left.isEmpty
        }
        try between("before the copy under its old ID is erased")
        old.forEach(erase(copyOf:))
        return (renamed, hasMore)
    }
    private func isReady(_ kind: Kind, _ id: String) throws -> Bool { try !database.rows("SELECT 1 FROM \(kind == .entry ? "entries" : "photos") WHERE id = ? AND is_ready = 1", .text(id)) { _ in }.isEmpty }
    /// The first that is not deleted, says nothing, and has no photo.
    private func alone(of person: String, print: String, butNot own: String) throws -> String {
        for nth in 0... {
            let id = PhotoID.alone(of: person, print: print, nth: nth)
            if try isGone(.entry, id) { continue }
            if id == own { return id }
            if let other = try read(entry: id), try !other.isBare || !photos(of: id).isEmpty { continue }
            return id
        }
        fatalError()
    }
    /// Photos of the account that were on the line only as their twins from here, and were taken off with them. One that got words, or
    /// another photo beside it, or was put on the line again, stays.
    private func takeOffTheirs(of person: String) throws {
        each(try database.rows("SELECT photo_id FROM taken_off WHERE owner = ?", .text(person)) { $0.text(0)! }) { photo in
            try database.change {
                try database.run("DELETE FROM taken_off WHERE photo_id = ? AND owner = ?", .text(photo), .text(person))
                if try isOnlyPhoto(photo), let entry = try read(photo: photo)?.entry { try remove(entry: entry) }
            }
        }
    }

    /// One that fails is tried the next time, and stops no other.
    private func each(_ some: [String], _ does: (String) throws -> Void) {
        for one in some { do { try does(one) } catch { NSLog("One thing could not be got ready, and the others go on: \(error)") } }
    }

    // MARK: what goes next

    enum Work: Equatable, Sendable {
        /// `version` is the account's that it was made from, and nil for a new one.
        case save(String, Content, version: Int?, turn: Int)
        case add(PhotoToSend, turn: Int)
        /// What the library calls it.
        case name(String, libraryId: String, version: Int, turn: Int)
        /// `version` is the one that they had seen, and 0 when the account never gave one.
        case deleteEntry(String, ifEmpty: Bool, version: Int, turn: Int)
        case deletePhoto(String, turn: Int)
        var takesMoment: Bool { if case .deleteEntry(_, ifEmpty: false, _, _) = self { true } else { false } }
        var id: String { switch self { case .save(let id, _, _, _), .name(let id, _, _, _), .deleteEntry(let id, _, _, _), .deletePhoto(let id, _): id; case .add(let photo, _): photo.id } }
        var turn: Int { switch self { case .save(_, _, _, let turn), .add(_, let turn), .name(_, _, _, let turn), .deleteEntry(_, _, _, let turn), .deletePhoto(_, let turn): turn } }
    }
    /// The next thing that can go for this person, and nil when there is nothing. First what was taken off, and then each entry before its
    /// photos. One that says nothing goes only when its photo can follow, and then that is next, so that the account does not have a
    /// moment with neither for longer. And one that would say nothing any more waits for the photo it got, or the account refuses it.
    func nextWork(of person: String, without skipped: Set<String> = []) throws -> Work? {
        try database.change {
            try check(person)
            guard try sends() else { return nil }
            let gone = try database.rows("""
                SELECT u.kind, u.id, u.turn, g.if_empty, (SELECT count(*) FROM gone p JOIN unsent w ON w.kind = 'photo' AND w.id = p.id WHERE p.kind = 'photo' AND p.entry = g.id), g.version
                FROM unsent u JOIN gone g ON g.kind = u.kind AND g.id = u.id WHERE g.owner = ? ORDER BY u.turn
                """, .text(person)) { (isPhoto: $0.text(0) == "photo", id: $0.text(1)!, turn: $0.whole(2)!, ifEmpty: $0.whole(3) == 1, photos: $0.whole(4) ?? 0, version: $0.whole(5) ?? 0) }
            for one in gone where !skipped.contains(one.id) {
                if one.isPhoto { return .deletePhoto(one.id, turn: one.turn) }
                if one.photos == 0 { return .deleteEntry(one.id, ifEmpty: one.ifEmpty, version: one.version, turn: one.turn) }
            }
            let photos = try database.rows("""
                SELECT p.id, p.entry_id, p.place, p.taken, p.type, p.bytes, p.width, p.height, l.library_id, u.turn, p.version, p.is_ready, e.version, e.name = '' AND e.words IS NULL FROM unsent u JOIN photos p ON p.id = u.id JOIN entries e ON e.id = p.entry_id
                LEFT JOIN links l ON l.photo_id = p.id WHERE u.kind = 'photo' AND e.owner = ? ORDER BY u.turn
                """, .text(person)) { row in
                (photo: PhotoToSend(id: row.text(0)!, entry: row.text(1)!, place: row.number(2), taken: row.text(3), type: row.text(4) ?? "", bytes: row.whole(5) ?? 0, width: row.whole(6) ?? 0, height: row.whole(7) ?? 0, libraryId: row.text(8)),
                 turn: row.whole(9)!, version: row.whole(10), isReady: row.whole(11) == 1, hasEntry: !row.isNull(12), isAllThereIs: row.whole(13) == 1)
            }.filter { !skipped.contains($0.photo.id) }
            if let one = photos.first(where: { $0.isAllThereIs && $0.version == nil && $0.isReady && $0.hasEntry }) { return .add(one.photo, turn: one.turn) }
            let entries = try database.rows("SELECT e.id, e.name, e.words, e.timing, e.version, e.is_ready, u.turn, EXISTS (SELECT 1 FROM photos WHERE entry_id = e.id AND version IS NOT NULL), EXISTS (SELECT 1 FROM photos WHERE entry_id = e.id AND version IS NULL) FROM unsent u JOIN entries e ON e.id = u.id WHERE u.kind = 'entry' AND e.owner = ? ORDER BY u.turn", .text(person)) {
                (id: $0.text(0)!, content: Content(name: $0.text(1)!, words: $0.text(2), timing: $0.text(3)!), version: $0.whole(4), isReady: $0.whole(5) == 1, turn: $0.whole(6)!, hasTheirs: $0.whole(7) == 1, hasNew: $0.whole(8) == 1)
            }
            for one in entries where !skipped.contains(one.id) && (one.version != nil || one.isReady) {
                if one.content.isBare, !one.hasTheirs {
                    // A photo that may go was looked at above, and of a new entry it is still to come.
                    let canFollow = photos.contains { $0.photo.entry == one.id && $0.version == nil && $0.isReady }
                    if one.version == nil ? !canFollow : one.hasNew { continue }
                }
                return .save(one.id, one.content, version: one.version, turn: one.turn)
            }
            for one in photos {
                if let version = one.version {
                    if let name = one.photo.libraryId { return .name(one.photo.id, libraryId: name, version: version, turn: one.turn) }
                    try database.run("DELETE FROM unsent WHERE turn = ?", .whole(one.turn))
                } else if one.isReady, one.hasEntry { return .add(one.photo, turn: one.turn) }
            }
            return nil
        }
    }
    /// It is about to be sent. False when it is not so any more.
    func trying(_ work: Work, of person: String) throws -> Bool {
        try database.change {
            try check(person)
            guard try sends(), try isStill(work.turn) else { return false }
            switch work {
            case .save(let id, let content, _, _):
                let all = try tried(id)
                if !all.contains(content) { try database.run("UPDATE entries SET tried = ? WHERE id = ?", .text(Content.write(all + [content])), .text(id)) }
            case .add(let photo, _): try database.run("UPDATE photos SET sent = max(sent, 1) WHERE id = ?", .text(photo.id))
            case .name, .deleteEntry, .deletePhoto: break
            }
            return true
        }
    }
    func isStill(_ turn: Int) throws -> Bool { try !database.rows("SELECT 1 FROM unsent WHERE turn = ?", .whole(turn)) { _ in }.isEmpty }
    /// Another device is sending it whole. That is not to be ended from here, so it counts as never asked for.
    func isAnothers(_ photo: String) throws { try database.run("UPDATE photos SET sent = 0 WHERE id = ? AND version IS NULL", .text(photo)) }

    // MARK: what the account answers

    /// It took what was sent. Changed here since, it stays unsent, and what the account has is what that change was made from.
    func wasSaved(_ sent: Content, _ turn: Int, as theirs: TheirEntry, of person: String) throws {
        try database.change {
            try check(person)
            try between("before the answer is written down")
            // A later one was read meanwhile. What is here was put together with that one, and may have to go still.
            guard let version = try versionOf(theirs.id), theirs.version >= version else { return }
            let isSame = try isStill(turn)
            if isSame { try database.run("DELETE FROM unsent WHERE turn = ?", .whole(turn)) }
            guard theirs.version > version || isSame else { return }
            try database.run("UPDATE entries SET version = max(coalesce(version, 0), ?), changed_at = ?, tried = NULL, base = ? WHERE id = ?",
                             .whole(theirs.version), .text(theirs.changedAt), isSame ? .null : .text(Content(theirs).written()), .text(theirs.id))
        }
    }
    /// Nil when there is no such entry here, and 0 when the account has not answered for it yet.
    private func versionOf(_ entry: String) throws -> Int? { try database.rows("SELECT coalesce(version, 0) FROM entries WHERE id = ?", .text(entry)) { $0.whole(0)! }.first }

    /// What the account says of an entry, as it was read or as the answer to an older save. What was changed here and not sent is put
    /// together with it (Content.merged) and goes there next.
    func meet(_ theirs: TheirEntry, of person: String) throws {
        try database.change {
            try check(person)
            guard let version = try versionOf(theirs.id), let entry = try read(entry: theirs.id) else {
                guard try !isGone(.entry, theirs.id) else { return }
                return try database.run("INSERT INTO entries (id, name, words, timing, version, changed_at, owner) VALUES (?, ?, ?, ?, ?, ?, ?)",
                                        .text(theirs.id), .text(theirs.name), .init(theirs.words), .text(theirs.timing), .whole(theirs.version), .text(theirs.changedAt), .text(person))
            }
            guard theirs.version > version else { return }
            let (mine, new) = (Content(entry), Content(theirs))
            var (all, left): (Content, Content?) = (new, nil)
            if try version == 0 || isUnsent(.entry, theirs.id) {
                // An answer got lost, and nobody else changed it.
                if try tried(theirs.id).contains(new) { all = mine } else {
                    let (known, photos) = try (base(theirs.id), photos(of: theirs.id))
                    func merged(_ one: Content, since base: Content?) -> (all: Content, left: Content?) {
                        Content.merged(one, new, since: base, isDateJustTaken: base == nil && photos.contains { $0.taken.map { Given.isJust(one.timing, $0) } == true })
                    }
                    // One whose answer got lost did arrive where all of it is in there, and then both went on from that.
                    (all, left) = merged(mine, since: try tried(theirs.id).last { merged($0, since: known).all == new } ?? known)
                }
            }
            try database.run("UPDATE entries SET name = ?, words = ?, timing = ?, version = ?, changed_at = ?, tried = NULL, base = ? WHERE id = ?",
                             .text(all.name), .init(all.words), .text(all.timing), .whole(theirs.version), .text(theirs.changedAt), all == new ? .null : .text(new.written()), .text(theirs.id))
            if all == new { try database.run("DELETE FROM unsent WHERE kind = 'entry' AND id = ?", .text(theirs.id)) } else if all != mine || left != nil { try unsent("entry", theirs.id) }
            if let left { try put(Entry(id: UUID().uuidString.lowercased(), name: left.name, words: left.words, timing: left.timing)) }
        }
    }
    /// The account refused to have nothing left of it: the photo that it had there is gone. Where another one is still to come, or that was
    /// not heard of yet, this is false, and it waits. Otherwise what it says there stands again, since the words went for a photo.
    func staysAsItWas(_ id: String, _ turn: Int, of person: String) throws -> Bool {
        try database.change {
            try check(person)
            guard try isStill(turn), let mine = try read(entry: id) else { return true }
            guard try photos(of: id).isEmpty, let base = try base(id) else { return false }
            let isAll = Given.isSame(mine.timing, base.timing)
            try database.run("UPDATE entries SET name = ?, words = ?, tried = NULL, base = ? WHERE id = ?", .text(base.name), .init(base.words), isAll ? .null : .text(base.written()), .text(id))
            if isAll { try database.run("DELETE FROM unsent WHERE turn = ?", .whole(turn)) } else { try unsent("entry", id) }
            return true
        }
    }
    /// The photo is on the account. One that another device had added whole stays whole there.
    func hasArrived(_ theirs: TheirPhoto, _ turn: Int, of person: String) throws {
        try database.change {
            try check(person)
            try between("before the answer is written down")
            guard let mine = try read(photo: theirs.id) else { return }
            try database.run("UPDATE photos SET version = ?, changed_at = ?, place = ?, full_kept = ? WHERE id = ? AND coalesce(version, 0) < ?",
                             .whole(theirs.version), .text(theirs.changedAt), .number(theirs.place), .whole(theirs.fullKept ? 1 : 0), .text(theirs.id), .whole(theirs.version))
            // What the library calls it may have been found out meanwhile, or the one that was there has no name yet.
            if mine.libraryId == nil || theirs.libraryId != nil { try database.run("DELETE FROM unsent WHERE kind = 'photo' AND id = ?", .text(theirs.id)) }
        }
        mark(copyOf: theirs.id)
    }
    /// The answer said that it was deleted.
    func takeOffNow(_ kind: Kind, _ id: String, at: String, of person: String) throws {
        let went = try database.change {
            try check(person)
            return try takeOff(kind, id, at: at, of: person)
        }
        went.forEach(erase(copyOf:))
        erased()
    }
    /// There is nobody to tell.
    func leave(_ turn: Int) throws { try database.run("DELETE FROM unsent WHERE turn = ?", .whole(turn)) }
    /// The account has heard of that end.
    func wasTold(_ kind: Kind, _ id: String, _ turn: Int, of person: String) throws {
        try database.change {
            try check(person)
            try between("before the answer is written down")
            try database.run("DELETE FROM unsent WHERE turn = ?", .whole(turn))
            try database.run("UPDATE gone SET is_told = 1, seen = NULL WHERE kind = ?1 AND id = ?2 OR ?1 = 'entry' AND kind = 'photo' AND entry = ?2", .text(kind.rawValue), .text(id))
        }
    }

    // MARK: other words

    /// Other words for something that they looked at. `was` is what they saw. If it says something else by now, such as what came from
    /// the account meanwhile, the two are put together, and if it is gone, what they wrote stands by itself. Gives what it says now.
    @discardableResult
    func say(_ name: String, _ words: String?, of was: Entry) throws -> Entry {
        try database.change {
            let new = Content(name: name, words: words, timing: was.timing)
            guard let now = try read(entry: was.id) else {
                let entry = Entry(id: UUID().uuidString.lowercased(), name: name, words: words, timing: was.timing)
                if !entry.isBare { try put(entry) }
                return entry
            }
            let (all, left) = Content.merged(new, Content(now), since: Content(was))
            var entry = now
            (entry.name, entry.words, entry.timing) = (all.name, all.words, now.timing)
            if Content(entry) != Content(now) { try put(entry) }
            if let left { try put(Entry(id: UUID().uuidString.lowercased(), name: left.name, words: left.words, timing: now.timing)) }
            return entry
        }
    }
}
