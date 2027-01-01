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
    private func owner() throws -> String? { try database.rows("SELECT person FROM account") { $0.text(0)! }.first }
    /// Nil when there is none, or none that is theirs.
    func batch(_ id: String) throws -> Batch? {
        guard let batch = try note(Store.batch + id).map({ try JSONDecoder().decode(Batch.self, from: Data($0.utf8)) }) else { return nil }
        return try batch.owner == nil || batch.owner == owner() ? batch : nil
    }
    /// What is not all on the line yet, of the one who is here.
    func batches() throws -> [Batch] {
        try database.rows("SELECT name FROM notes WHERE name LIKE 'batch %' ORDER BY rowid") { $0.text(0)! }.compactMap { try batch(String($0.dropFirst(Store.batch.count))) }
    }

    /// One of them goes on the line, whole: its small copy, its row, and with the first of a moment the moment. Nil when they do not
    /// want it any more. `own` is when it was taken, as the line has it.
    func bring(_ one: Batch.One, of id: String, own: String?, taken: String?, copy image: CGImage, file: PhotoFile?) throws -> (entry: Entry, photo: Photo)? {
        let new = UUID().uuidString.lowercased()
        // The copy first. One that no row knows is swept away, and a row without one would stay empty where the library may not be read.
        guard let data = PhotoFile.jpeg(image) else { throw CocoaError(.fileWriteUnknown) }
        try data.write(to: copy(new), options: .atomic)
        // Killed here, the next start sweeps it.
        try between("before one of several is on the line")
        do {
            guard let came = try database.change({ try row(one, new, of: id, own: own, taken: taken, image, file) }) else {
                erase(copyOf: new)
                return nil
            }
            return came
        } catch {
            erase(copyOf: new)
            throw error
        }
    }
    private func row(_ one: Batch.One, _ new: String, of id: String, own: String?, taken: String?, _ image: CGImage, _ file: PhotoFile?) throws -> (entry: Entry, photo: Photo)? {
        guard var batch = try batch(id), batch.left.contains(one) else { return nil }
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
                // It was taken off meanwhile, and they went with it.
                guard !batch.isJoining, !batch.isBegun else {
                    try note(Store.batch + id, nil)
                    return nil
                }
                if !batch.isSaid, let own { (batch.timing, batch.dated) = (own, one.place) }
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
        return (entry, photo)
    }
    /// These are not waited for any more: they are on the line already, cannot be read, or are not wanted.
    func leave(_ ones: [Batch.One], of id: String) throws {
        try database.change {
            guard var batch = try batch(id) else { return }
            batch.left.removeAll(where: ones.contains)
            try put(batch)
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
    /// All that came of them goes from the line, and nothing more comes. All of it in one change. `note` is where their words go back to.
    func takeBack(_ id: String, _ entries: [String], into note: (name: String, text: String)? = nil) throws {
        let photos = try database.change {
            try self.note(Store.batch + id, nil)
            let photos = try entries.flatMap { try takeOff($0) ?? [] }
            if let note { try self.note(note.name, note.text) }
            return photos
        }
        photos.forEach(erase(copyOf:))
        erased()
    }
}
