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

    /// And this of a title.
    static let mostOfName = 200

    /// What becomes of an entry that was changed both here and elsewhere since `base`, part by part. Where only one of them changed
    /// something, that holds. Where both did, no words go: they are put together word by word (Merging). Two titles are, too, where that
    /// makes one. Otherwise the one from here stays, and the other goes to the words. Of two dates the one from here holds, and if the
    /// other was said in words, those stay too.
    ///
    /// Without a `base` the same moment began in two places, and both texts stand there, the other's first. `isDateJustTaken` says that
    /// nobody gave it its date here. `left` is what did not fit in, which then stands by itself.
    static func merged(_ mine: Content, _ theirs: Content, since base: Content?, isDateJustTaken: Bool = false) -> (all: Content, left: Content?) {
        var all = mine, more = [String]()
        if let name = oneName(mine.name, theirs.name, since: base?.name ?? "") { all.name = name } else { more.append(theirs.name) }
        if base.map({ Given.isSame(mine.timing, $0.timing) }) ?? isDateJustTaken { all.timing = theirs.timing }
        else if !Given.isSame(theirs.timing, mine.timing), !Given.isSame(theirs.timing, base?.timing ?? "") { more += Given.said(theirs.timing) }
        var words = Merging.merge(mine: mine.words ?? "", theirs: theirs.words ?? "", base: base?.words ?? "").text
        // What is in there already is not said twice.
        for text in more.reversed() where !text.isEmpty && !Merging.says(text, in: words) { words = words.isEmpty ? text : text + "\n\n" + words }
        all.words = words.contains { !$0.isWhitespace } ? words : nil
        guard words.utf16.count > most else { return (all, nil) }
        return (Content(name: theirs.name, words: theirs.words, timing: all.timing), mine)
    }
    /// Nil when they are two: both said anew what it is called, or it would be too long for one.
    private static func oneName(_ mine: String, _ theirs: String, since base: String) -> String? {
        if mine == theirs || mine == base { return theirs }
        if theirs == base || theirs.isEmpty { return mine }
        if mine.isEmpty || Merging.says(mine, in: theirs) { return theirs }
        if Merging.says(theirs, in: mine) { return mine }
        if base.isEmpty { return nil }
        let one = Merging.merge(mine: mine, theirs: theirs, base: base)
        return one.isTwice || one.text.utf16.count > mostOfName || one.text.contains(where: \.isNewline) ? nil : one.text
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
