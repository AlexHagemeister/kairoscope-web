import CoreGraphics
import Foundation

/// Photos that were chosen together. It is written down before the first is read, with what was said about them, and each leaves it
/// in the same change that puts it on the line. So wherever the phone stops the app, the next start knows which are missing.
struct Batch: Codable, Equatable {
    struct One: Codable, Hashable, Sendable {
        /// What the library on this phone calls it.
        let asset: String
        /// In the order they were chosen, and where it goes among the photos of their moment.
        let place: Double
    }
    var id = UUID().uuidString.lowercased()
    /// Those that are not on the line yet.
    var left: [One]
    /// JSON, an EntryTiming: what was pointed at or said, and just now if nothing was.
    var timing: String
    /// It was said, and is for all of them. Otherwise each is from when it was taken.
    var isSaid = false
    /// It was pointed at or said, so those without a date are from then.
    var hasPlace = false
    /// The moment they all go onto. Without one each stands by itself.
    var moment: String?
    /// The moment was there before.
    var isJoining = false
    var name = ""
    var words: String?
    /// The moment was made, with the first that came.
    var isBegun = false
    /// The place of the one whose date the moment has: the first that was chosen and has one.
    var dated: Double?
    /// Whose it is, and nobody's where nobody ever signed in.
    var owner: String?
    /// One that is on the line is not put there twice, or not on the same moment. Words make a moment of their own of whatever they are
    /// written for.
    var isOnce: Bool { moment == nil || isJoining }
}

extension Store {
    private static let batch = "batch "
    /// `note` is where their words were until now.
    func chose(_ batch: Batch, from note: String? = nil) throws {
        try database.change {
            var batch = batch
            batch.owner = try owner()
            try put(batch)
            if let note { try self.note(note, nil) }
        }
    }
    private func put(_ batch: Batch) throws { try note(Store.batch + batch.id, batch.left.isEmpty ? nil : String(data: JSONEncoder().encode(batch), encoding: .utf8)) }
    /// Of whoever is signed in here, or was last, since what was caught before anyone was is theirs.
    func owner() throws -> String? { try database.rows("SELECT person FROM account") { $0.text(0)! }.first }
    /// Nil when there is none, or none that is theirs.
    func batch(_ id: String) throws -> Batch? {
        guard let batch = try note(Store.batch + id).map({ try JSONDecoder().decode(Batch.self, from: Data($0.utf8)) }) else { return nil }
        return try batch.owner == nil || batch.owner == owner() ? batch : nil
    }
    /// What is not all on the line yet, of the one who is here.
    func batches() throws -> [Batch] {
        try database.rows("SELECT name FROM notes WHERE name LIKE 'batch %' ORDER BY rowid") { $0.text(0)! }.compactMap { name in
            do { return try batch(String(name.dropFirst(Store.batch.count))) } catch let error as DecodingError {
                // One that cannot be read holds up no other.
                NSLog("What was chosen together could not be read: \(error)")
                return nil
            }
        }
    }

    /// What came of one.
    enum Brought {
        case put(Entry, Photo)
        /// It was put there meanwhile by something else, such as another batch.
        case known(Photo)
        /// They do not want it any more.
        case over
        /// The moment that gets it is not here yet, or they were not asked yet whether it may change. It waits.
        case early
        /// The moment is the account's, and nothing may go there.
        case refused
    }
    /// One of them goes on the line, whole: its small copy, its row, and with the first of a moment the moment. `own` is when it was
    /// taken, as the line has it.
    func bring(_ one: Batch.One, of id: String, own: String?, taken: String?, copy image: CGImage, file: PhotoFile?) throws -> Brought {
        let new = UUID().uuidString.lowercased()
        guard let data = PhotoFile.jpeg(image) else { throw CocoaError(.fileWriteUnknown) }
        // The copy is written in the same change. Sweeping is a change too (sweep), so it never sees the one without the other. Where this
        // fails or is killed, a copy that no row knows is swept at the next start.
        return try database.change {
            let came = try row(one, new, of: id, own: own, taken: taken, image, file)
            if case .put = came { try data.write(to: copy(new), options: .atomic) }
            try between("before one of several is on the line")
            return came
        }
    }
    private func row(_ one: Batch.One, _ new: String, of id: String, own: String?, taken: String?, _ image: CGImage, _ file: PhotoFile?) throws -> Brought {
        guard var batch = try batch(id), batch.left.contains(one) else { return .over }
        if batch.isOnce, let there = try photo(one.asset, on: batch.moment) {
            try leave([one], of: id)
            return .known(there)
        }
        if let shut = try shut(batch) {
            if case .over = shut { try note(Store.batch + id, nil) }
            if case .refused = shut { try leave([one], of: id) }
            return shut
        }
        batch.left.removeAll { $0 == one }
        var entry: Entry
        if let moment = batch.moment {
            if var there = try read(entry: moment) {
                // The first that was chosen and has a date says when it was, whichever comes first, and only as long as nobody else did.
                if !batch.isJoining, !batch.isSaid, let own, one.place < batch.dated ?? .infinity, Given.isSame(there.timing, batch.timing) {
                    there.timing = own
                    try put(there)
                    (batch.timing, batch.dated) = (own, one.place)
                }
                entry = there
            } else {
                if !batch.isJoining, !batch.isSaid, let own { (batch.timing, batch.dated) = (own, one.place) }
                entry = Entry(id: moment, name: batch.name, words: batch.words, timing: batch.timing)
                batch.isBegun = true
                try put(entry)
            }
        } else {
            entry = Entry(id: UUID().uuidString.lowercased(), timing: batch.isSaid ? batch.timing : own ?? batch.timing)
            try put(entry)
        }
        let photo = Photo(id: new, entry: entry.id, place: batch.moment == nil ? 1 : one.place, taken: taken, ratio: Double(image.width) / Double(image.height), asset: one.asset)
        try put(photo)
        try database.run("UPDATE photos SET small = ? WHERE id = ?", .whole(max(image.width, image.height)), .text(new))
        if let file {
            try put(file, of: new)
            // As it is shown.
            try put(ratio: photo.ratio, of: new)
        }
        try put(batch)
        return .put(entry, photo)
    }
    /// One that is there by this name, on that moment if there is one.
    func photo(_ asset: String, on moment: String?) throws -> Photo? { try photos(inLibrary: asset, nil).first { moment == nil || $0.entry == moment } }
    /// Why its moment cannot get one now. Nil when it can, or is still to be made.
    func shut(_ batch: Batch) throws -> Brought? {
        guard let moment = batch.moment else { return nil }
        if let there = try read(entry: moment) {
            guard there.isFromAccount, try !sends() else { return nil }
            return try owner().flatMap(mayGo(for:)) == false ? .refused : .early
        }
        // It was taken off meanwhile, and they went with it.
        if try isGone(.entry, moment) { return .over }
        // Signing out takes what the account has off this phone, and it comes back with the person. What does not come then was lost
        // there and not deleted, and is made anew with these.
        return try (batch.isJoining || batch.isBegun) && !hasRead() ? .early : nil
    }
    /// Its moment goes by another ID now.
    func follow(_ moment: String, to new: String) throws {
        try followUnfinished(moment, to: new)
        try database.run("UPDATE notes SET text = json_set(text, '$.moment', ?) WHERE name LIKE 'batch %' AND json_extract(text, '$.moment') = ?", .text(new), .text(moment))
    }
    /// They took it off the line, and what was still to come goes with it, and what they were writing for it.
    func letGo(of moment: String) throws {
        try finished(moment)
        try database.run("DELETE FROM notes WHERE name LIKE 'batch %' AND json_extract(text, '$.moment') = ?", .text(moment))
    }
    /// What was chosen before anyone was ever signed in is of the first who is.
    func takeBatches(for person: String) throws { try database.run("UPDATE notes SET text = json_set(text, '$.owner', ?) WHERE name LIKE 'batch %' AND json_extract(text, '$.owner') IS NULL", .text(person)) }

    /// These are not waited for any more: they are on the line already, cannot be read, or are not wanted. When none of them came, the
    /// words that were written for them go on the line without, and this gives them.
    @discardableResult
    func leave(_ ones: [Batch.One], of id: String) throws -> Entry? {
        try database.change {
            guard var batch = try batch(id) else { return nil }
            batch.left.removeAll(where: ones.contains)
            try put(batch)
            guard batch.left.isEmpty, let moment = batch.moment, !batch.isJoining, !batch.isBegun else { return nil }
            let words = Entry(id: moment, name: batch.name, words: batch.words, timing: batch.timing)
            guard !words.isBare else { return nil }
            try put(words)
            return words
        }
    }
    /// They said when those were that have no date. They go on as some of their own, since what is left of the others has dates.
    func answer(_ ones: [Batch.One], of id: String, timing: String) throws -> Batch? {
        try database.change {
            guard var batch = try batch(id) else { return nil }
            var said = Batch(left: batch.left.filter(ones.contains), timing: timing, isSaid: true, hasPlace: true)
            said.owner = batch.owner
            batch.left.removeAll(where: ones.contains)
            try put(batch)
            try put(said)
            return said
        }
    }
    /// All that came of them goes from the line, and nothing more comes: whole moments, and `photos` that went on one that was there. All
    /// of it in one change. `note` is where their words go back to, and `again` is what waits again for an answer.
    func takeBack(_ id: String, _ entries: [String], photos some: [String] = [], into note: (name: String, text: String)? = nil, again: Batch? = nil) throws {
        let photos = try database.change {
            try self.note(Store.batch + id, nil)
            let photos = try entries.flatMap { try takeOff($0) ?? [] }
            for photo in some where try read(photo: photo) != nil { try forget("photo", photo) }
            if let note { try self.note(note.name, note.text) }
            if let again { try chose(again) }
            return photos + some
        }
        photos.forEach(erase(copyOf:))
        erased()
    }

    /// Of what came a moment ago, what is still so, as it is now. It may have been taken off, or have another ID by now, and then the
    /// line has it that way already. Or someone else is here by now, and it is not theirs to see.
    func still(_ some: [Landed]) -> [Landed] {
        some.compactMap { one in
            do {
                guard let entry = try read(entry: one.entry.id), try isOnLine(entry.id) else { return nil }
                if let photo = one.photo, try read(photo: photo.id)?.entry != entry.id { return nil }
                return Landed(entry: entry, photo: one.photo, copy: one.copy)
            } catch { return one }
        }
    }
}
/// What is on the line now, and was not before. Without a photo it is words that lost theirs.
struct Landed {
    let entry: Entry
    var photo: Photo?
    var copy: CGImage?
}
