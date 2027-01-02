import Foundation

/// Words that someone is still writing for a moment that is on the line. They are written down while they type, so that little is lost
/// when the app is gone, and beside the moment and not in it: nothing of them goes to the account or is shown anywhere else. Once they are
/// done with them (Store.say) the moment has them. Left unfinished, they are in the field when the moment is opened again.
struct Unfinished: Codable, Equatable {
    var name: String
    var more: String
    /// What the moment said when they began. It may say something else by then, and the two are put together by this.
    var wasName: String
    var wasWords: String?
    var timing: String
    /// Whose moment it is, since it may be gone from this phone while nobody is signed in.
    var owner: String?
    func was(_ id: String) -> Entry { Entry(id: id, name: wasName, words: wasWords, timing: timing) }
}

extension Store {
    private static let unfinished = "unfinished "
    func unfinished(_ entry: String) throws -> Unfinished? { try note(Store.unfinished + entry).map { try JSONDecoder().decode(Unfinished.self, from: Data($0.utf8)) } }
    /// Only of one that is there. `was` is what they saw, and without it what the moment said as this was first written down.
    func write(_ name: String, _ more: String, for entry: String, was: Entry?) throws {
        try database.change {
            guard let now = try read(entry: entry) else { return }
            let was = try was ?? unfinished(entry)?.was(entry) ?? now
            let one = Unfinished(name: name, more: more, wasName: was.name, wasWords: was.words, timing: was.timing, owner: try database.rows("SELECT owner FROM entries WHERE id = ?", .text(entry)) { $0.text(0) }.first ?? nil)
            try note(Store.unfinished + entry, String(data: JSONEncoder().encode(one), encoding: .utf8))
        }
    }
    /// The moment has them, or they were taken back.
    func finished(_ entry: String) throws { try note(Store.unfinished + entry, nil) }
    /// Those that were begun before anyone was signed in are theirs from now on, as their moments are.
    func takeUnfinished(for person: String) throws { try database.run("UPDATE notes SET text = json_set(text, '$.owner', ?) WHERE name LIKE 'unfinished %' AND json_extract(text, '$.owner') IS NULL", .text(person)) }
    /// Its moment goes by another ID now.
    func followUnfinished(_ entry: String, to new: String) throws { try database.run("UPDATE OR REPLACE notes SET name = ? WHERE name = ?", .text(Store.unfinished + new), .text(Store.unfinished + entry)) }
    /// Those whose moment was deleted elsewhere meanwhile, or lost, and which nobody can open any more. Whoever deleted it had not seen them, so they
    /// stand by themselves, as when the moment goes while someone writes (say). Gives how many.
    @discardableResult
    func freeUnfinished(reads: (_ name: String, _ more: String) -> (name: String, words: String?)) throws -> Int {
        var count = 0
        for id in try database.rows("SELECT name FROM notes WHERE name LIKE 'unfinished %'", each: { String($0.text(0)!.dropFirst(Store.unfinished.count)) }) {
            try database.change {
                guard let one = try? unfinished(id), try isGone(.entry, id) || hasRead() && read(entry: id) == nil, try one.owner == nil || one.owner == owner() else { return }
                let (name, words) = reads(one.name, one.more)
                try say(name, words, of: one.was(id))
                try finished(id)
                count += 1
            }
        }
        return count
    }
}

/// Keeps something while someone types: at most once in so many seconds, and once more after the last letter, so that no more than
/// that is ever missing.
@MainActor
final class WhileTyping {
    private let seconds: Double
    private let keep: () -> Void
    private var next: DispatchWorkItem?
    init(every seconds: Double = 1, _ keep: @escaping () -> Void) { (self.seconds, self.keep) = (seconds, keep) }
    func typed() {
        guard next == nil else { return }
        let next = DispatchWorkItem { [weak self] in MainActor.assumeIsolated { self?.now() } }
        self.next = next
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: next)
    }
    /// What was typed since is kept at once, such as when they go elsewhere.
    func now() {
        guard next != nil else { return }
        drop()
        keep()
    }
    /// It was kept another way, or is not wanted any more.
    func drop() {
        next?.cancel()
        next = nil
    }
}
