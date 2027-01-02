import Foundation

// What goes to the core and comes from it, as text. Dates go through as they are.

/// A text as JSON.
private func quoted(_ text: String) -> String { String(data: try! JSONEncoder().encode(text), encoding: .utf8)! }

extension Entry {
    var forCore: String { "{\"id\":\(quoted(id)),\"name\":\(quoted(name)),\"timing\":\(timing)\(words.map { ",\"words\":\(quoted($0))" } ?? "")}" }
}
extension Photo {
    var forCore: String { "{\"id\":\(quoted(id)),\"entryId\":\(quoted(entry)),\"place\":\(place),\"ratio\":\(ratio)\(taken.map { ",\"taken\":\($0)" } ?? "")}" }
}

extension Core {
    /// When something is, as the core worked it out, and where on the screen its point stands.
    struct When {
        let timing: String
        let taken: String?
        let x: Double
    }
    func when(_ call: String, _ arguments: Any...) -> When? {
        guard let text = self.call(call, with: arguments)?.toString(), let all = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
              let x = all["x"] as? Double, let timing = all["timing"] else { return nil }
        let back = { (one: Any) in (try? JSONSerialization.data(withJSONObject: one, options: [.sortedKeys])).flatMap { String(data: $0, encoding: .utf8) } }
        guard let timing = back(timing) else { return nil }
        return When(timing: timing, taken: all["taken"].flatMap { $0 is NSNull ? nil : back($0) }, x: x)
    }

    private func back(_ one: Any?) -> String? {
        guard let one, !(one is NSNull) else { return nil }
        return (try? JSONSerialization.data(withJSONObject: one, options: [.sortedKeys])).flatMap { String(data: $0, encoding: .utf8) }
    }
    private func read(_ call: String, _ arguments: Any...) -> [String: Any]? {
        self.call(call, with: arguments)?.toString().flatMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any] }
    }
    /// When one of several was that were chosen together, by what its file says.
    func dated(_ said: PhotoFile.Said) -> Keeper.Dated {
        let all = read("dated", said.when, said.fraction, said.offset)
        return (back(all?["timing"]), back(all?["taken"]), all?["isAhead"] as? Bool ?? false)
    }
    /// What was said about when so far.
    struct Chosen {
        let timing: String
        /// A place on the line is meant, and not just now.
        let hasPlace: Bool
        /// It was said, and not only pointed at.
        let isSaid: Bool
    }
    func chosen() -> Chosen? {
        guard let all = read("chosen"), let timing = back(all["timing"]) else { return nil }
        return Chosen(timing: timing, hasPlace: all["hasPlace"] as? Bool ?? false, isSaid: all["isSaid"] as? Bool ?? false)
    }
    /// They are done with saying when. Gives the title by now, and nothing while their words have no place yet.
    func said(_ title: String) -> String? { read("said", title)?["title"] as? String }
    func arrive(_ entries: [Entry], _ photos: [Photo], isFirst: Bool, follows: Bool) {
        call("arrive", "{\"entries\":[\(entries.map(\.forCore).joined(separator: ","))],\"photos\":[\(photos.map(\.forCore).joined(separator: ","))]}", isFirst, follows)
    }

    /// What was written, as it can be kept, or what is wrong with it.
    struct Reads: Decodable, Equatable {
        var name: String?
        var words: String?
        var problem: String?
        var isNothing: Bool { (name ?? "").isEmpty && words == nil }
    }
    func reads(_ title: String, _ more: String) -> Reads {
        call("reads", title, more)?.toString().flatMap { try? JSONDecoder().decode(Reads.self, from: Data($0.utf8)) } ?? Reads(name: title, words: more.isEmpty ? nil : more)
    }

    /// What a tap opens: the photos of moments, side by side, and moments that have none.
    struct Page: Decodable, Equatable {
        let entry: String
        let photo: String?
    }
    struct Opened: Decodable {
        let pages: [Page]
        let at: Int
    }

    /// One of several that a tap may have meant.
    struct Choice: Decodable, Equatable {
        let entry: String
        let name: String
        let when: String
    }

    func have(_ entries: [Entry], _ photos: [Photo]) {
        call("have", "{\"entries\":[\(entries.map(\.forCore).joined(separator: ","))],\"photos\":[\(photos.map(\.forCore).joined(separator: ","))]}")
    }
    func land(_ entry: Entry, _ photo: Photo?) { call("land", "{\"entry\":\(entry.forCore)\(photo.map { ",\"photo\":\($0.forCore)" } ?? "")}") }
}
