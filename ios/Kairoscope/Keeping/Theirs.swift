import Foundation

// What the person has on the web, as the store keeps it. The server's rules for reading are in src/app/api/v1/API.md, "Reading".

/// An entry as the server has it.
struct TheirEntry: Equatable, Sendable {
    let id: String
    var name = ""
    var words: String?
    var timing: String
    var version: Int
    var changedAt = ""
}
/// A photo as the server has it.
struct TheirPhoto: Equatable, Sendable {
    let id: String
    let entry: String
    var place = 1.0
    var taken: String?
    var type = "image/jpeg"
    var bytes = 1
    var width = 3
    var height = 4
    var fullKept = true
    var libraryId: String?
    var version: Int
    var changedAt = ""
}
/// One page of what is new.
struct News<Item: Sendable>: Sendable {
    var items: [Item]
    var gone: [(id: String, at: String)] = []
    let next: String
    var hasMore = false
}

struct Member: Equatable, Sendable {
    let id: String
    let email: String
}

extension Store {
    /// Whoever is signed in, or was last, sees what is theirs and what is nobody's. Of a photo that is here with words, and by itself on
    /// the account, the one with words is shown.
    static let isShown = """
        (e.owner IS NULL OR e.owner = (SELECT person FROM account))
        AND NOT (\(saysNothing) AND EXISTS (SELECT 1 FROM photos a WHERE a.entry_id = e.id AND (
            EXISTS (SELECT 1 FROM photos b WHERE b.twin = a.id) OR EXISTS (SELECT 1 FROM taken_off t WHERE t.photo_id = a.id AND t.owner = e.owner))))
        """
    /// One of the account's that is a photo and nothing else, so that its twin from here stands for all of it.
    private static let saysNothing = "e.version IS NOT NULL AND e.name = '' AND e.words IS NULL AND (SELECT count(*) FROM photos o WHERE o.entry_id = e.id) = 1"
    /// Whoever takes the one from here off the line means the photo, and it would come back as the account's.
    func takeOffTwin(of photo: String) throws {
        try database.run("INSERT OR IGNORE INTO taken_off (photo_id, owner) SELECT a.id, e.owner FROM photos b JOIN photos a ON a.id = b.twin JOIN entries e ON e.id = a.entry_id WHERE b.id = ? AND \(Store.saysNothing)", .text(photo))
    }

    enum AccountProblem: Error {
        /// Someone else is signed in by now, or nobody.
        case notTheirs
        /// A photo came before its entry. Nothing of the page was written: read the entries first.
        case entryMissing
        /// This one was taken off here, and has something by now that they had not seen. Nothing of the page was written: let it come
        /// back (comesBack), and read again.
        case hasMore(entry: String)
    }

    // MARK: who

    /// Nil when nobody is signed in. Throws when that cannot be told.
    func member() throws -> Member? {
        try database.rows("SELECT person, email FROM account WHERE is_in = 1") { Member(id: $0.text(0)!, email: $0.text(1)!) }.first
    }
    func check(_ person: String) throws { if try member()?.id != person { throw AccountProblem.notTheirs } }

    /// They are signed in. What was caught before anyone ever was is theirs from now on. If it was someone else before, nothing of that
    /// account stays, and what that person caught here waits unseen until they are back. Gives how many moments do.
    @discardableResult
    func signedIn(_ member: Member) throws -> Int {
        let last = try database.rows("SELECT person FROM account") { $0.text(0)! }.first
        try database.change {
            if last != member.id {
                try takeOffAccount()
                // What is being written is theirs too.
                if let last { try note("draft of \(last)", try note(Store.draft)) }
                let own = "draft of \(member.id)"
                if let draft = try note(own) {
                    try note(Store.draft, draft)
                    try note(own, nil)
                } else if last != nil { try note(Store.draft, nil) }
                try database.run("DELETE FROM account")
            }
            try database.run("INSERT INTO account (only, person, email, is_in, asked_at) VALUES (1, ?, ?, 1, ?) ON CONFLICT (only) DO UPDATE SET email = excluded.email, is_in = 1, asked_at = excluded.asked_at",
                             .text(member.id), .text(member.email), .number(Date().timeIntervalSince1970))
            try between("before they are signed in")
            for table in ["entries", "gone"] { try database.run("UPDATE \(table) SET owner = ? WHERE owner IS NULL", .text(member.id)) }
            try takeBatches(for: member.id)
            try takeUnfinished(for: member.id)
        }
        try between("before what was another's is swept")
        if last != member.id { sweepCopies() }
        return try database.rows("SELECT count(*) FROM entries WHERE owner <> ?", .text(member.id)) { $0.whole(0) ?? 0 }.first ?? 0
    }
    /// They are not any more. What the account has goes from this phone, and what it has not heard of stays, also where that is a change.
    func signedOut() throws {
        try database.change {
            try takeOffAccount()
            try database.run("UPDATE account SET is_in = 0, asked_at = 0, entries_next = NULL, photos_next = NULL, entries_again = 0, photos_again = 0, has_read = 0")
            try between("before they are signed out")
        }
        try between("before what was the account's is swept")
        sweepCopies()
    }
    /// What was changed here and not sent is nowhere else, and neither is a photo that was put on something of the account's.
    private static let accountsOnly = ["DELETE FROM photos WHERE version IS NOT NULL",
                                       "DELETE FROM entries WHERE version IS NOT NULL AND id NOT IN (SELECT id FROM unsent WHERE kind = 'entry') AND id NOT IN (SELECT entry_id FROM photos)"]
    private func takeOffAccount() throws {
        for sql in Store.accountsOnly { try database.run(sql) }
        try database.run("DELETE FROM gone WHERE is_told = 1")
        try database.run("UPDATE photos SET twin = NULL WHERE twin IS NOT NULL")
        // Such as a name in the library that the account was to hear of.
        try database.run("DELETE FROM unsent WHERE id NOT IN (SELECT id FROM photos UNION SELECT id FROM entries UNION SELECT id FROM gone)")
    }
    /// Small copies that no row knows. Where that does not work, the next start does it.
    private func sweepCopies() {
        do { try sweep() } catch { NSLog("Small copies that are not needed any more are still here: \(error)") }
        erased()
        putAside.forEach(takeOffAccount(in:))
    }
    /// What could not be read once may hold the account's too (open). Where its database still cannot be read, it is left as it is:
    /// nothing says then what is the account's, and what was caught here may be nowhere else.
    private func takeOffAccount(in aside: URL) {
        let copies = Store.files(in: aside.appending(path: "Copies")), name = { (file: URL) in file.deletingPathExtension().lastPathComponent }
        do {
            guard FileManager.default.fileExists(atPath: aside.appending(path: "line.sqlite").path) else { throw CocoaError(.fileNoSuchFile) }
            let old = try Database(aside.appending(path: "line.sqlite"))
            let theirs = try Set(old.rows("SELECT id FROM photos WHERE version IS NOT NULL") { $0.text(0)! })
            for copy in copies where theirs.contains(name(copy)) { try FileManager.default.removeItem(at: copy) }
            try old.change { for sql in Store.accountsOnly { try old.run(sql) } }
            _ = try old.rows("PRAGMA wal_checkpoint(TRUNCATE)") { _ in }
        } catch {
            NSLog("What was put aside could not be read: \(error)")
        }
    }

    /// When the server last said that they are signed in.
    func askedAt() throws -> Date { Date(timeIntervalSince1970: try database.rows("SELECT asked_at FROM account") { $0.number(0) }.first ?? 0) }
    func asked(_ person: String, at now: Date = Date()) throws { try database.run("UPDATE account SET asked_at = ? WHERE person = ?", .number(now.timeIntervalSince1970), .text(person)) }

    // MARK: what is new

    enum Kind: String {
        case entry, photo
        fileprivate var table: String { self == .entry ? "entries" : "photos" }
        /// What another person changed and did not send is here too, and says nothing of this account.
        fileprivate var isTheirs: String { self == .entry ? "owner = ?" : "entry_id IN (SELECT id FROM entries WHERE owner = ?)" }
    }
    /// How far it was read. Nil for not at all.
    func next(_ kind: Kind) throws -> String? { try database.rows("SELECT \(kind.table)_next FROM account") { $0.text(0) }.first ?? nil }
    /// All of it has been here once.
    func hasRead() throws -> Bool { try database.rows("SELECT has_read FROM account WHERE is_in = 1") { $0.whole(0) == 1 }.first ?? false }

    /// The server does not know the place any more. Everything is read again while what is here stays, and at the end what did not come back goes.
    func readAgain(_ kind: Kind, of person: String) throws {
        try database.change {
            try check(person)
            try database.run("UPDATE \(kind.table) SET seen = 0 WHERE version IS NOT NULL AND \(kind.isTheirs)", .text(person))
            try database.run("UPDATE account SET \(kind.table)_next = NULL, \(kind.table)_again = 1")
        }
    }

    /// A page of entries, and the place it reaches, in one change. True when something on the line is different now.
    func takeIn(_ news: News<TheirEntry>, of person: String) throws -> Bool {
        try takeIn(.entry, news, of: person) { try meet($0, of: person) } id: { $0.id }
    }
    func takeIn(_ news: News<TheirPhoto>, of person: String) throws -> Bool {
        var arrived: [String] = []
        defer { for id in arrived { mark(copyOf: id) } }
        return try takeIn(.photo, news, of: person) { one in
            guard try read(entry: one.entry) != nil else {
                // Its entry went first, and its own end is on its way. But if that was taken off here, they had not seen this photo.
                if try isGone(.entry, one.entry) {
                    if try !isTold(.entry, one.entry) { throw AccountProblem.hasMore(entry: one.entry) }
                    return
                }
                throw AccountProblem.entryMissing
            }
            let isNews = try read(photo: one.id).map { !$0.isFromAccount } ?? false
            try database.run("""
                INSERT INTO photos (id, entry_id, place, taken, ratio, type, bytes, width, height, full_kept, version, changed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (id) DO UPDATE SET place = excluded.place, full_kept = excluded.full_kept, version = excluded.version, changed_at = excluded.changed_at
                WHERE coalesce(version, 0) < excluded.version
                """, .text(one.id), .text(one.entry), .number(one.place), .init(one.taken), .number(Double(one.width) / Double(max(1, one.height))), .text(one.type), .whole(one.bytes),
                             .whole(one.width), .whole(one.height), .whole(one.fullKept ? 1 : 0), .whole(one.version), .text(one.changedAt))
            if isNews { arrived.append(one.id) }
            // One from here has arrived, or another phone was faster. All that may be left to say is what the library calls it.
            if isNews, try one.libraryId != nil || read(photo: one.id)?.libraryId == nil { try database.run("DELETE FROM unsent WHERE kind = 'photo' AND id = ?", .text(one.id)) }
            if let name = one.libraryId { try link(one.id, asset: nil, libraryId: name) }
        } id: { $0.id }
    }
    private func takeIn<Item>(_ kind: Kind, _ news: News<Item>, of person: String, put: (Item) throws -> Void, id: (Item) -> String) throws -> Bool {
        var erased: [String] = []
        let isNew = try database.change {
            try check(person)
            let before = try database.changes()
            for one in news.items {
                if try isGone(kind, id(one)), try !cameBack(kind, id(one)) {
                    if let entry = one as? TheirEntry, try hasMore(entry) { throw AccountProblem.hasMore(entry: entry.id) }
                    if let entry = one as? TheirEntry { try saw(entry) }
                    continue
                }
                try put(one)
                try between("in the middle of a page")
            }
            for one in news.gone { erased += try takeOff(kind, one.id, at: one.at, of: person) }
            var isNew = try database.changes() != before
            for one in news.items { try database.run("UPDATE \(kind.table) SET seen = 1 WHERE id = ? AND seen = 0", .text(id(one))) }
            if !news.hasMore {
                let missing = try database.rows("SELECT id FROM \(kind.table) WHERE seen = 0 AND version IS NOT NULL AND \(kind.isTheirs)", .text(person)) { $0.text(0)! }
                for one in missing { erased += try takeOff(kind, one, at: nil, of: person) }
                isNew = isNew || !missing.isEmpty
                try database.run("UPDATE account SET \(kind.table)_again = 0")
                if kind == .photo { try database.run("UPDATE account SET has_read = 1 WHERE entries_next IS NOT NULL AND entries_again = 0") }
            }
            try between("before the place is written down")
            try database.run("UPDATE account SET \(kind.table)_next = ?", .text(news.next))
            return isNew
        }
        try between("after a page")
        erased.forEach(erase(copyOf:))
        if !news.gone.isEmpty { self.erased() }
        return isNew
    }
    func isGone(_ kind: Kind, _ id: String) throws -> Bool { try !database.rows("SELECT 1 FROM gone WHERE kind = ? AND id = ?", .text(kind.rawValue), .text(id)) { _ in }.isEmpty }
    /// It went with its moment, which is back (comesBack), and it did arrive there, though nobody here heard of that. So it is back too.
    private func cameBack(_ kind: Kind, _ id: String) throws -> Bool {
        guard kind == .photo, try !database.rows("SELECT 1 FROM gone g JOIN entries e ON e.id = g.entry WHERE g.kind = 'photo' AND g.id = ? AND g.version = 0 AND g.is_told = 0", .text(id), each: { _ in }).isEmpty else { return false }
        try database.run("DELETE FROM unsent WHERE kind = 'photo' AND id = ?", .text(id))
        try database.run("DELETE FROM gone WHERE kind = 'photo' AND id = ?", .text(id))
        return true
    }
    /// The account has heard of it, or said so itself.
    private func isTold(_ kind: Kind, _ id: String) throws -> Bool { try database.rows("SELECT 1 FROM gone g JOIN unsent u ON u.kind = g.kind AND u.id = g.id WHERE g.kind = ? AND g.id = ?", .text(kind.rawValue), .text(id)) { _ in }.isEmpty }
    /// It was taken off here, which the account has not heard yet, and says something that they had not seen then.
    private func hasMore(_ entry: TheirEntry) throws -> Bool {
        guard !Content(entry).isBare, try !isTold(.entry, entry.id) else { return false }
        let seen = try database.rows("SELECT seen FROM gone WHERE kind = 'entry' AND id = ?", .text(entry.id)) { $0.text(0) }.first ?? nil
        return seen.map { !Content(entry).isOne(of: $0) } ?? false
    }
    /// It says nothing new, so this is the version that is to go.
    private func saw(_ entry: TheirEntry) throws { try database.run("UPDATE gone SET version = max(coalesce(version, 0), ?) WHERE kind = 'entry' AND id = ?", .whole(entry.version), .text(entry.id)) }
    /// The account did not delete it, since it has another version by now, and this is it. Where that says something they had not seen,
    /// it comes back, and this is true. Otherwise it is to go all the same, as that version.
    func metGone(_ entry: TheirEntry, _ turn: Int, of person: String) throws -> Bool {
        try database.change {
            try check(person)
            guard try isStill(turn) else { return false }
            guard try hasMore(entry) else {
                try saw(entry)
                return false
            }
            try comesBack(entry.id, of: person)
            return true
        }
    }
    /// It is not taken off after all, and everything is read again, since what came of it meanwhile was passed over. But a photo that
    /// this phone began to send, and that the account never confirmed (version 0), is still to go: the file is not coming any more, and
    /// until the account hears of that, it holds up the end of this moment for every other device as well (API.md).
    func comesBack(_ entry: String, of person: String) throws {
        try database.change {
            try check(person)
            for (kind, which) in [("photo", "version IS NOT 0 AND entry"), ("entry", "id")] {
                try database.run("DELETE FROM unsent WHERE kind = '\(kind)' AND id IN (SELECT id FROM gone WHERE kind = '\(kind)' AND \(which) = ?)", .text(entry))
                try database.run("DELETE FROM gone WHERE kind = '\(kind)' AND \(which) = ?", .text(entry))
            }
            for kind in [Kind.entry, .photo] { try readAgain(kind, of: person) }
        }
    }
    /// The account does not have it any more. Gives the photos that went. `at` is when it was deleted, and nil when that is not known to be so.
    ///
    /// A deletion holds for what was there to be seen, and of a photo only the account's own word says that it was. Where a lost answer
    /// leaves that open, it was not: what comes back can be taken off again, and what is gone cannot be had back. Words that were written here since, and photos that never arrived, go on as
    /// a moment of their own. So nothing of it is brought back that someone deleted, and nothing is lost that nobody did.
    @discardableResult
    func takeOff(_ kind: Kind, _ id: String, at: String?, of person: String) throws -> [String] {
        var went: [String] = []
        let photos = try kind == .photo ? [read(photo: id)].compactMap { $0 } : self.photos(of: id)
        if at != nil, kind == .photo { try database.run("DELETE FROM taken_off WHERE photo_id = ?", .text(id)) }
        for photo in photos {
            guard photo.isFromAccount || kind == .photo else { continue }
            if at != nil { try database.run("DELETE FROM taken_off WHERE photo_id = ?", .text(photo.id)) }
            if !photo.isFromAccount {
                // It was deleted there before it came from here, which is another time. It gets the next ID.
                try database.run("UPDATE photos SET is_ready = 0, sent = 0 WHERE id = ?", .text(id))
                continue
            }
            try database.run("DELETE FROM photos WHERE id = ?", .text(photo.id))
            try database.run("UPDATE photos SET twin = NULL WHERE twin = ?", .text(photo.id))
            try database.run("DELETE FROM unsent WHERE kind = 'photo' AND id = ?", .text(photo.id))
            went.append(photo.id)
        }
        if kind == .entry, let entry = try read(entry: id) {
            let (mine, left) = try (Content(entry), self.photos(of: id))
            let isNew = try !entry.isFromAccount && tried(id).isEmpty
            let isNewlySaid = try !mine.isBare && !wasThere(mine, of: entry)
            // What the account lost without anybody deleting it goes there again if it was not all sent.
            let isLost = try at == nil && !mine.isBare && isUnsent(.entry, id)
            try database.run("DELETE FROM unsent WHERE kind = 'entry' AND id = ?", .text(id))
            if isNew || isNewlySaid || isLost || !left.isEmpty {
                // What was deleted keeps its end, and this gets an ID of its own.
                let new = at == nil ? id : UUID().uuidString.lowercased(), says = isNew || isNewlySaid || isLost
                try database.run("PRAGMA defer_foreign_keys = ON")
                try database.run("UPDATE entries SET id = ?, name = ?, words = ?, version = NULL, changed_at = NULL, base = NULL, tried = NULL, is_ready = 0, seen = 1 WHERE id = ?",
                                 .text(new), .text(says ? mine.name : ""), .init(says ? mine.words : nil), .text(id))
                try database.run("UPDATE photos SET entry_id = ?, is_ready = 0, sent = 0 WHERE entry_id = ?", .text(new), .text(id))
                try follow(id, to: new)
                try unsent("entry", new)
            } else { try database.run("DELETE FROM entries WHERE id = ?", .text(id)) }
        }
        if let at {
            try database.run("INSERT INTO gone (kind, id, at, owner, is_told) VALUES (?, ?, ?, ?, 1) ON CONFLICT (kind, id) DO UPDATE SET is_told = 1, seen = NULL", .text(kind.rawValue), .text(id), .text(at), .text(person))
            // It was taken off here too.
            try database.run("DELETE FROM unsent WHERE kind = ? AND id = ? AND id NOT IN (SELECT id FROM \(kind.table))", .text(kind.rawValue), .text(id))
        }
        return went
    }

    // MARK: the same moment twice

    /// A photo from here that the account has too shows once. Which one it is there is worked out as the web works it out (PhotoID),
    /// so nothing is asked of the server. Call it while nothing on its way or on the screen goes by the ID of a moment from here.
    ///
    /// Where the moment here says no more than the account's, it becomes that one: its small copy gets the new name, then the rows
    /// change, and only then is the old file erased. Where the account's is the photo and nothing else, and what is here may be sent,
    /// it becomes that one too, and what it says goes there. Where neither is so they are two moments with one photo, as on the web.
    /// As long as nothing may be sent, `twin` says which is the same, and the one from here stands for both.
    /// One that fails is logged and tried the next time, and the others go on. `isNew` when something is different now, and `renamed` has
    /// the photos and entries that are one of the account's now.
    @discardableResult
    func joinTwins() throws -> (isNew: Bool, renamed: [String: String]) {
        var renamed: [String: String] = [:]
        guard let person = try member()?.id, try hasRead() else { return (false, renamed) }
        let sends = try sends()
        struct One { let id, entry, hash, type: String; let bytes, width, height: Int; let taken, twin: String? }
        let here = try database.rows("""
            SELECT p.id, p.entry_id, p.hash, p.type, p.bytes, p.width, p.height, p.taken, p.twin FROM photos p JOIN entries e ON e.id = p.entry_id
            WHERE e.owner = ? AND e.version IS NULL AND e.tried IS NULL AND p.sent = 0 AND p.version IS NULL AND p.hash IS NOT NULL AND p.type IS NOT NULL AND p.id NOT IN (SELECT photo_id FROM shots) ORDER BY p.id
            """, .text(person)) { One(id: $0.text(0)!, entry: $0.text(1)!, hash: $0.text(2)!, type: $0.text(3)!, bytes: $0.whole(4)!, width: $0.whole(5)!, height: $0.whole(6)!, taken: $0.text(7), twin: $0.text(8)) }
        func become(_ theirs: (id: String, entry: String, taken: String?), _ one: One, saying said: Entry? = nil) throws -> Bool {
            guard try self.become(theirs.id, one.id, of: one.entry, saying: said) else { return false }
            (renamed[one.id], renamed[one.entry]) = (theirs.id, theirs.entry)
            return true
        }
        func join(_ one: One) throws -> Bool {
            let alike = try database.rows("SELECT id, entry_id, taken FROM photos WHERE version IS NOT NULL AND bytes = ? AND type = ? AND width = ? AND height = ? ORDER BY id",
                                          .whole(one.bytes), .text(one.type), .whole(one.width), .whole(one.height)) { (id: $0.text(0)!, entry: $0.text(1)!, taken: $0.text(2)) }
            let same = try alike.filter { theirs in
                // Those of the first photos on the line are random, and say nothing (looksLike in identity.ts).
                guard PhotoID.isWorkedOut(theirs.id) else { return one.taken != nil && theirs.taken != nil && Given.isSame(one.taken!, theirs.taken!) }
                for nth in 0... {
                    let id = PhotoID.photo(of: person, on: theirs.entry, hash: one.hash, nth: nth)
                    if id == theirs.id { return true }
                    if try !isGone(.photo, id) { return false }
                }
                return false
            }
            guard !same.isEmpty, let entry = try read(entry: one.entry) else { return false }
            let isAlone = try photos(of: one.entry).count == 1
            let mate = try same.first { theirs in
                guard isAlone, let other = try read(entry: theirs.entry) else { return false }
                let saysNoMore = entry.isBare || (entry.name == other.name && entry.words == other.words)
                return saysNoMore && (Given.isSame(entry.timing, other.timing) || entry.isBare && one.taken.map { Given.isJust(entry.timing, $0) } == true)
            }
            if let mate { return try become(mate, one) }
            if sends {
                if isAlone, let bare = try same.first(where: { try isOnlyPhoto($0.id) }) {
                    let isDateTheirs = one.taken.map { Given.isJust(entry.timing, $0) } == true
                    return try become(bare, one, saying: Entry(id: bare.entry, name: entry.name, words: entry.words, timing: isDateTheirs ? read(entry: bare.entry)?.timing ?? entry.timing : entry.timing))
                }
                // It was put on the line again since, so the other one stays as well.
                for theirs in same { try database.run("DELETE FROM taken_off WHERE photo_id = ?", .text(theirs.id)) }
                try database.run("UPDATE photos SET twin = NULL WHERE id = ?", .text(one.id))
                return one.twin != nil
            }
            if same.contains(where: { $0.id == one.twin }) { return false }
            // It may have been deleted on the web just now.
            try database.run("UPDATE photos SET twin = ?1 WHERE id = ?2 AND EXISTS (SELECT 1 FROM photos WHERE id = ?1)", .text(same[0].id), .text(one.id))
            return true
        }
        var isNew = false
        unjoined = []
        for one in here {
            do { if try join(one) { isNew = true } } catch {
                unjoined.insert(one.entry)
                // Killed in the middle counts as new, since its rows may have changed already.
                NSLog("A photo that is there twice could not be joined: \(error)")
                if try read(photo: one.id) == nil { isNew = true }
            }
        }
        return (isNew, renamed)
    }
    /// It is one of the account's, and all there is of its moment.
    func isOnlyPhoto(_ id: String) throws -> Bool { try !database.rows("SELECT 1 FROM photos a JOIN entries e ON e.id = a.entry_id WHERE a.id = ? AND a.version IS NOT NULL AND \(Store.saysNothing)", .text(id)) { _ in }.isEmpty }
    /// False when the account's is not there any more, and then the one from here stays as it was. `said` is what it says from now on.
    private func become(_ theirs: String, _ photo: String, of entry: String, saying said: Entry? = nil) throws -> Bool {
        if try hasCopy(of: photo), try !hasCopy(of: theirs) { try Data(contentsOf: copy(photo)).write(to: copy(theirs), options: .atomic) }
        try between("before one becomes the account's")
        let isThere = try database.change {
            guard let other = try read(photo: theirs), other.isFromAccount else { return false }
            if let said {
                guard try isOnlyPhoto(theirs) else { return false }
                try put(said)
            }
            // The account was not told that name, and the person's other devices find the photo by it.
            if other.libraryId == nil, try read(photo: photo)?.libraryId != nil { try unsent("photo", theirs) }
            // It was put on the line again.
            try database.run("DELETE FROM taken_off WHERE photo_id = ?", .text(theirs))
            try database.run("""
                INSERT INTO links (photo_id, asset, library_id) SELECT ?, asset, library_id FROM links WHERE photo_id = ?
                ON CONFLICT (photo_id) DO UPDATE SET asset = coalesce(asset, excluded.asset), library_id = coalesce(library_id, excluded.library_id)
                """, .text(theirs), .text(photo))
            try database.run("UPDATE photos SET small = max(small, (SELECT small FROM photos WHERE id = ?)) WHERE id = ?", .text(photo), .text(theirs))
            // The server never heard of it, so there is nothing to tell.
            try database.run("DELETE FROM photos WHERE id = ?", .text(photo))
            try database.run("DELETE FROM entries WHERE id = ?", .text(entry))
            try follow(entry, to: other.entry)
            try database.run("DELETE FROM unsent WHERE id IN (?, ?)", .text(photo), .text(entry))
            try between("while one becomes the account's")
            return true
        }
        if isThere { mark(copyOf: theirs) } else { erase(copyOf: theirs) }
        try between("before the copy under its old name is erased")
        if isThere { erase(copyOf: photo) }
        return isThere
    }

    // MARK: small copies of what the account has

    /// As it came from the server. Written for a photo that is there, and for no other.
    func put(small data: Data, of id: String) throws {
        guard let image = PhotoFile.image(data, longest: nil) else { throw CocoaError(.fileReadCorruptFile) }
        try data.write(to: copy(id), options: .atomic)
        try database.run("UPDATE photos SET small = ? WHERE id = ?", .whole(max(image.width, image.height)), .text(id))
        if try read(photo: id) == nil { erase(copyOf: id) }
        mark(copyOf: id)
    }
    /// Photos of the account whose small copy was never here. One that made room for others is fetched again only when it is looked at.
    func neverHere() throws -> Set<String> { Set(try database.rows("SELECT id FROM photos WHERE version IS NOT NULL AND small = 0") { $0.text(0)! }) }
    /// Whether it was, or is no photo of the account.
    func wasHere(_ id: String) throws -> Bool { try database.rows("SELECT 1 FROM photos WHERE id = ? AND version IS NOT NULL AND small = 0", .text(id)) { _ in }.isEmpty }
    /// How many bytes all small copies take.
    func roomOfCopies() -> Int { Store.files(in: copy("").deletingLastPathComponent()).reduce(0) { $0 + ((try? $1.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0) } }
    /// It was looked at, so it is the last to go.
    func touch(copyOf id: String) { try? FileManager.default.setAttributes([.modificationDate: Date()], ofItemAtPath: copy(id).path) }
    /// Erases the ones that were looked at longest ago, until there are no more than `most` bytes. Only what the server can give
    /// again: of a photo from here, this may be the only copy.
    func thinCopies(to most: Int) throws {
        let theirs = Set(try database.rows("SELECT id FROM photos WHERE version IS NOT NULL") { $0.text(0)! })
        var all = Store.files(in: copy("").deletingLastPathComponent()).compactMap { file -> (id: String, at: Date, bytes: Int)? in
            let id = file.deletingPathExtension().lastPathComponent
            guard theirs.contains(id), let about = try? file.resourceValues(forKeys: [.contentModificationDateKey, .fileSizeKey]) else { return nil }
            return (id, about.contentModificationDate ?? .distantPast, about.fileSize ?? 0)
        }
        var left = all.reduce(0) { $0 + $1.bytes }
        all.sort { $0.at < $1.at }
        for one in all where left > most {
            erase(copyOf: one.id)
            left -= one.bytes
        }
    }

    /// Where what is being written is noted down.
    static let draft = "draft"
}
