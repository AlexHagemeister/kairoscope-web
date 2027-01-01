import CryptoKit
import Foundation

/// What an entry says: what was said about it, and when it was.
struct Content: Codable, Equatable, Sendable {
    var name = ""
    var words: String?
    /// JSON, as in Entry.
    var timing: String

    init(name: String = "", words: String? = nil, timing: String) { (self.name, self.words, self.timing) = (name, words, timing) }
    init(_ entry: Entry) { self.init(name: entry.name, words: entry.words, timing: entry.timing) }
    init(_ entry: TheirEntry) { self.init(name: entry.name, words: entry.words, timing: entry.timing) }

    var isBare: Bool { name.isEmpty && words == nil }
    func saysTheSame(as other: Content) -> Bool { name == other.name && words == other.words }
    /// By what they hold: the server gives a date back with its parts in another order.
    static func == (a: Content, b: Content) -> Bool { a.saysTheSame(as: b) && Given.isSame(a.timing, b.timing) }

    /// The server takes no more than this, in UTF-16 units.
    static let most = 50_000

    /// What becomes of an entry that was changed both here and elsewhere since `base`, part by part. Where only one of them changed
    /// something, that holds. Where both did, no words go: both are there, the other's first. Of two titles the one from here stays, and
    /// the other goes to the words. Of two dates the one from here holds, and if the other was said in words, those stay too.
    ///
    /// Without a `base` the same moment began in two places. `isDateJustTaken` says that nobody gave it its date here.
    /// `left` is what did not fit in, which then stands by itself.
    static func merged(_ mine: Content, _ theirs: Content, since base: Content?, isDateJustTaken: Bool = false) -> (all: Content, left: Content?) {
        var all = mine, more = [String]()
        let before = base?.name ?? ""
        if mine.name == before || mine.name.isEmpty && theirs.name != before { all.name = theirs.name }
        else if theirs.name != before, theirs.name != mine.name { more.append(theirs.name) }
        if base.map({ Given.isSame(mine.timing, $0.timing) }) ?? isDateJustTaken { all.timing = theirs.timing }
        else if !Given.isSame(theirs.timing, mine.timing), !Given.isSame(theirs.timing, base?.timing ?? "") { more += Given.said(theirs.timing) }
        if mine.words == base?.words { all.words = theirs.words }
        // What was written on from is in there as a piece of its own, such as after they were put together once. So that piece becomes this.
        else if let was = base?.words, let now = theirs.words, let on = replaced(was, in: now, with: mine.words) { all.words = on }
        else if theirs.words != base?.words, let words = theirs.words { more.append(words) }
        // What is in there already is not said twice.
        for text in more.reversed() where !text.isEmpty && !says(text, in: all.words ?? "") {
            all.words = all.words.map { says($0, in: text) ? text : text + "\n\n" + $0 } ?? text
        }
        guard (all.words ?? "").utf16.count > most else { return (all, nil) }
        return (Content(name: theirs.name, words: theirs.words, timing: all.timing), mine)
    }

    /// Nil where it is no paragraph of its own in there, or where one of the two says all of the other already.
    private static func replaced(_ old: String, in all: String, with new: String?) -> String? {
        let gap = "\n\n"
        if let new, says(all, in: new) || says(new, in: all) { return nil }
        var from = all.startIndex
        while !old.isEmpty, let found = all.range(of: old, range: from..<all.endIndex) {
            let (before, after) = (all[..<found.lowerBound], all[found.upperBound...])
            if before.isEmpty || before.hasSuffix(gap), after.isEmpty || after.hasPrefix(gap) {
                let left = [String(before.dropLast(before.isEmpty ? 0 : 2)), new ?? "", String(after.dropFirst(after.isEmpty ? 0 : 2))].filter { !$0.isEmpty }
                return left.isEmpty ? nil : left.joined(separator: gap)
            }
            from = all.index(after: found.lowerBound)
        }
        return nil
    }

    /// Whether it is in there as it is, and not only as a part of other words.
    private static func says(_ text: String, in all: String) -> Bool {
        var from = all.startIndex
        while let found = all.range(of: text, range: from..<all.endIndex) {
            let isWord = { (at: String.Index) in all[at].isLetter || all[at].isNumber }
            let begins = found.lowerBound == all.startIndex || !isWord(all.index(before: found.lowerBound))
            if begins, found.upperBound == all.endIndex || !isWord(found.upperBound) { return true }
            from = all.index(after: found.lowerBound)
        }
        return false
    }

    /// Says whether words are these, without having them.
    private var hash: String {
        let text = String(data: try! JSONEncoder().encode([name, words ?? ""]), encoding: .utf8)!
        return Data(SHA256.hash(data: Data(text.utf8))).base64EncodedString()
    }
    static func hashes(of all: [Content]) -> String { all.map(\.hash).joined(separator: " ") }
    func isOne(of hashes: String) -> Bool { hashes.split(separator: " ").contains { $0 == hash } }

    static func read(_ text: String) throws -> Content { try JSONDecoder().decode(Content.self, from: Data(text.utf8)) }
    static func readAll(_ text: String) throws -> [Content] { try JSONDecoder().decode([Content].self, from: Data(text.utf8)) }
    static func write(_ all: [Content]) throws -> String { String(data: try JSONEncoder().encode(all), encoding: .utf8)! }
    func written() throws -> String { String(data: try JSONEncoder().encode(self), encoding: .utf8)! }
}

/// Whether two dates are the same, by what they hold. What they mean is the core's to say.
enum Given {
    private static func read(_ text: String) -> NSDictionary? { (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? NSDictionary }
    static func isSame(_ a: String, _ b: String) -> Bool { a == b || read(a).map { $0 == read(b) } == true }
    /// It is when the photo was taken, to the minute, and nobody gave it another date (toMinute in src/core/photo).
    static func isJust(_ timing: String, _ taken: String) -> Bool {
        guard let timing = read(timing), let taken = read(taken), let from = (taken["from"] as? NSDictionary)?.mutableCopy() as? NSMutableDictionary else { return false }
        from.removeObjects(forKeys: ["second", "ms"])
        return timing == ["start": ["v": 1, "from": from, "about": taken["about"] ?? false] as NSDictionary, "end": NSNull()] as NSDictionary
    }
    /// The person's own words for it.
    static func said(_ timing: String) -> [String] { ["start", "end"].compactMap { ((read(timing)?[$0]) as? NSDictionary)?["said"] as? String } }
}
