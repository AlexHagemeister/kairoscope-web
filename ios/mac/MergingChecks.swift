import Foundation

// One text that was changed on both sides is put together: nothing that somebody wrote is lost, and nothing grows.

private func together(_ base: String?, _ theirs: String, _ mine: String) -> String {
    Content.merged(Content(words: mine, timing: then), Content(words: theirs, timing: then), since: base.map { Content(words: $0, timing: then) }).all.words ?? ""
}
private func count(_ part: String, in all: String) -> Int { all.components(separatedBy: part).count - 1 }

@MainActor
func mergingChecks() async throws {
    asReadByAPerson()
    titles()
    try await sideBySide()
    try await lostAnswer()
    byChance()
    try await atRest()
    quick()
}

private func asReadByAPerson() {
    let lake = "We drove to the lake."
    let rows: [(what: String, base: String?, theirs: String, mine: String, wanted: String)] = [
        ("in two places", lake, "We drove slowly to the lake.", "We drove to the lake. It was cold.", "We drove slowly to the lake. It was cold."),
        ("both at the end", lake, lake + " Anna came too.", lake + " It was cold.", lake + " Anna came too. It was cold."),
        ("a paragraph each", lake, lake + "\n\nAnna came too.", lake + "\n\nIt was cold.", lake + "\n\nAnna came too.\n\nIt was cold."),
        ("both the same", lake, lake + " It was cold.", lake + " It was cold.", lake + " It was cold."),
        ("both the same, and one more", lake, lake + " It was cold.", lake + " It was cold. Anna came too.", lake + " It was cold. Anna came too."),
        ("one word anew on both", lake, "We walked to the lake.", "We biked to the lake.", "We walked / biked to the lake."),
        ("a sentence anew on both", "We slept. \(lake) Then we ate.", "We slept. They walked home. Then we ate.", "We slept. I flew away. Then we ate.", "We slept. They walked home. I flew away. Then we ate."),
        ("a paragraph anew on both", "It was grey. We left early.\n\nAt noon we ate.", "Nobody got up. Ben made coffee.\n\nAt noon we ate.", "I woke first. The car was dead.\n\nAt noon we ate.", "Nobody got up. Ben made coffee.\n\nI woke first. The car was dead.\n\nAt noon we ate."),
        ("erased there, left alone here", "One. Two. Three.", "One. Three.", "One. Two. Three. Four.", "One. Three. Four."),
        ("erased there, changed here", "One. We swam until dark. Three.", "One. Three.", "One. We swam until dusk. Three.", "One. We swam until dusk. Three."),
        ("more erased there than was changed here", "First. We drove. We swam until dark. Last.", "First. Last.", "First. We drove. We swam until dusk. Last.", "First. We swam until dusk. Last."),
        ("all erased there, added to here", lake, "", lake + " It was cold.", "It was cold."),
        ("another word erased on each", "one two three four", "one three four", "one two four", "one four"),
        ("signs", "We went", "We went.", "We went home", "We went home."),
        ("no spaces", "湖まで車で行った。寒かった。", "湖まで船で行った。寒かった。", "湖まで車で行った。寒かった。母も来た。", "湖まで船で行った。寒かった。母も来た。"),
        ("no spaces, one word anew on both", "湖まで車で行った。", "湖まで船で行った。", "湖まで徒歩で行った。", "湖まで船 / 徒歩で行った。"),
        ("pictures of several parts", "Us 👨‍👩‍👧 at 🏔️.", "Us 👨‍👩‍👧 at 🌊.", "Us 👨‍👩‍👧‍👦 at 🏔️.", "Us 👨‍👩‍👧‍👦 at 🌊."),
        ("lines that end as on Windows", "Milk\r\nEggs\r\nBread", "Milk\r\nSix eggs\r\nBread", "Milk\r\nEggs\r\nBread\r\nTea", "Milk\r\nSix eggs\r\nBread\r\nTea"),
        ("other letters", "Мы поехали к озеру.", "Мы поехали к морю.", "Мы поехали к озеру. Было холодно.", "Мы поехали к морю. Было холодно."),
        ("from the right", "ذهبنا إلى البحيرة.", "ذهبنا إلى البحر.", "ذهبنا إلى البحيرة. كان باردا.", "ذهبنا إلى البحر. كان باردا."),
        ("nothing that both began from", nil, "Said there.", "Said here.", "Said there.\n\nSaid here."),
        ("nothing that both began from, and part of it the same", nil, "We drove. Anna sang.", "We drove. Anna sang. Ben slept.", "We drove. Anna sang. Ben slept."),
    ]
    for row in rows {
        let got = together(row.base, row.theirs, row.mine)
        expect(got.utf16.elementsEqual(row.wanted.utf16), "a text changed on both sides, \(row.what)\(got == row.wanted ? "" : ": \(got)")")
    }
}

private func titles() {
    func name(_ base: String, _ theirs: String, _ mine: String) -> Content { Content.merged(Content(name: mine, timing: then), Content(name: theirs, timing: then), since: Content(name: base, timing: then)).all }
    expect(name("Trip", "Trip to Rome", "Summer trip").name == "Summer trip to Rome" && name("Trip", "Trip to Rome", "Our Trip") == Content(name: "Our Trip to Rome", timing: then), "a title that was changed in two places is one")
    expect(name("River", "Lake", "Sea") == Content(name: "Sea", words: "Lake", timing: then), "of two titles the one from here stays, and the other goes to the words")
    let long = String(repeating: "a ", count: 90)
    let both = name("Trip", "Trip " + long + "x", "Trip " + long + "y")
    expect(both.name.utf16.count <= 200 && both.words != nil, "and one that would be too long is two")
}

/// The web and the phone write in turn, and neither had read the other.
@MainActor
private func sideBySide() async throws {
    typealias Writes = (_ text: String, _ turn: Int) -> String
    struct Row { let what, text, held: String; let web, phone: Writes }
    let lake = "We drove to the lake.", atEnd = { (who: String) -> Writes in { text, i in "\(text) \(who) \(i)." } }
    let rows = [
        Row(what: "both at the end", text: lake, held: "to the lake", web: atEnd("Web"), phone: atEnd("Phone")),
        Row(what: "the web in the middle, the phone at the end", text: lake, held: "to the lake", web: { text, i in text.replacingOccurrences(of: "drove", with: "drove\(i)") }, phone: atEnd("Phone")),
        Row(what: "a paragraph each", text: lake, held: "to the lake", web: { text, i in "\(text)\n\nWeb \(i)." }, phone: { text, i in "\(text)\n\nPhone \(i)." }),
        Row(what: "without full stops", text: "We drove to the lake", held: "to the lake", web: { text, i in "\(text) web\(i)" }, phone: { text, i in "\(text) phone\(i)" }),
        Row(what: "the same word", text: lake, held: "to the lake", web: { _, i in "We web\(i) to the lake." }, phone: { _, i in "We phone\(i) to the lake." }),
        Row(what: "without spaces", text: "湖まで車で行った。", held: "で行った", web: { text, i in "\(text)あ\(i)。" }, phone: { text, i in text.replacingOccurrences(of: "湖", with: "大湖") + "い\(i)。" }),
        Row(what: "pictures", text: "👨‍👩‍👧🏔️ at the lake", held: "at the lake", web: { text, _ in text + "🌊" }, phone: { text, _ in "🌞" + text }),
    ]
    for row in rows {
        let phone = try Phone(), id = phone.server.put("ada", name: "Trip", words: row.text, timing: then)
        try await phone.signIn()
        var sizes: [Int] = []
        for i in 1...9 {
            _ = phone.server.put("ada", id, name: "Trip", words: row.web(phone.life.entries[id]!.words!, i), timing: then)
            let was = phone.store.entry(id)!
            try phone.store.say("Trip", row.phone(was.words!, i), of: was)
            try phone.ready()
            try await phone.send()
            sizes.append(count(row.held, in: phone.life.entries[id]!.words!))
        }
        expect(try sizes == Array(repeating: 1, count: 9) && phone.isOne(), "nine times changed on both, \(row.what), what was there is there once: \(sizes)")
    }
}

/// It arrived, and nobody here heard of that.
@MainActor
private func lostAnswer() async throws {
    for isNew in [false, true] {
        let phone = try Phone(waits: [3600]), id = isNew ? newID() : phone.server.put("ada", words: "We drove", timing: then)
        try await phone.signIn()
        try phone.store.put(Entry(id: id, words: "We drove home", timing: then))
        try phone.ready()
        phone.server.fails = [("save", true, .unreached)]
        try await phone.send()
        try phone.restart()
        _ = phone.server.put("ada", id, name: "", words: "We drove home and slept", timing: then)
        try phone.store.put(Entry(id: id, words: "We drove home early", timing: then))
        for _ in 0..<2 { try await phone.sync() }
        expect(try phone.isOne() && phone.life.entries[id]?.words == "We drove home and slept early", "changed on both after an answer got lost, what had arrived is there once\(isNew ? ", also of a new one" : ""): \(phone.life.entries[id]?.words ?? "")")
    }
}

/// The same from the same seed each time.
struct Chance: RandomNumberGenerator {
    var state: UInt64
    mutating func next() -> UInt64 {
        state &+= 0x9E3779B97F4A7C15
        var z = state
        z = (z ^ (z >> 30)) &* 0xBF58476D1CE4E5B9
        z = (z ^ (z >> 27)) &* 0x94D049BB133111EB
        return z ^ (z >> 31)
    }
}
private func words(_ text: String) -> [String] { text.split { !$0.isLetter && !$0.isNumber }.map(String.init) }
/// Each word is there once in all, so that what becomes of it can be told.
private struct Writer {
    var chance: Chance, count = 0
    mutating func word() -> String { count += 1; return "word\(count)" }
    mutating func sentence() -> String { (0..<Int.random(in: 1...7, using: &chance)).map { _ in word() }.joined(separator: " ") + "." }
    mutating func text() -> String { (0..<Int.random(in: 1...4, using: &chance)).map { _ in (0..<Int.random(in: 1...4, using: &chance)).map { _ in sentence() }.joined(separator: " ") }.joined(separator: "\n\n") }
    /// One to four changes, each as a hand makes them.
    mutating func edited(_ text: String) -> String {
        var text = text
        for _ in 0..<Int.random(in: 1...4, using: &chance) {
            let all = words(text)
            guard let one = all.randomElement(using: &chance), let at = text.range(of: one + (text.contains(one + ".") ? "." : " ")) ?? text.range(of: one) else { text = sentence(); continue }
            let its = at.lowerBound..<text.index(at.lowerBound, offsetBy: one.count)
            switch Int.random(in: 0..<8, using: &chance) {
            case 0: text += " " + sentence()
            case 1: text = sentence() + " " + text
            case 2: text += "\n\n" + sentence()
            case 3: text.insert(contentsOf: " " + word(), at: its.upperBound)
            case 4: text.insert(contentsOf: word() + " ", at: its.lowerBound)
            case 5: text.replaceSubrange(its, with: word())
            case 6:
                let to = text.index(its.upperBound, offsetBy: 1, limitedBy: text.endIndex) ?? text.endIndex
                text.removeSubrange(its.lowerBound..<(text[its.upperBound..<to] == " " ? to : its.upperBound))
            default:
                // From here to some place in the same paragraph, written anew.
                let end = text.range(of: "\n\n", range: its.upperBound..<text.endIndex)?.lowerBound ?? text.endIndex
                let to = text.index(its.upperBound, offsetBy: Int.random(in: 0...text.distance(from: its.upperBound, to: end), using: &chance))
                var stop = to
                while stop < end, text[stop].isLetter || text[stop].isNumber { stop = text.index(after: stop) }
                text.replaceSubrange(its.lowerBound..<stop, with: word() + " " + word())
            }
        }
        return text
    }
}

private func byChance() {
    var bad: [String] = []
    let times = 3000
    for seed in 0..<times {
        var writer = Writer(chance: Chance(state: UInt64(seed) &* 7919))
        let base = writer.text(), theirs = writer.edited(base), mine = writer.edited(base), all = together(base, theirs, mine)
        let (was, a, b, now) = (Set(words(base)), Set(words(theirs)), Set(words(mine)), words(all)), its = Set(now)
        func wrong(_ what: String) { bad.append("seed \(seed), \(what)\n  base   \(base)\n  theirs \(theirs)\n  mine   \(mine)\n  all    \(all)".replacingOccurrences(of: "\n\n", with: "|")) }
        if !a.union(b).subtracting(was).isSubset(of: its) { wrong("a word that was added is lost") }
        else if !was.intersection(a).intersection(b).isSubset(of: its) { wrong("a word that both left is lost") }
        else if now.count != its.count { wrong("doubled: \(Dictionary(grouping: now, by: { $0 }).filter { $0.value.count > 1 }.keys.sorted())") }
        // What one of them took away comes back only beside a change in the same sentence.
        else {
            func sentences(_ text: String) -> Set<String> { Set(text.components(separatedBy: "\n\n").flatMap { $0.split(separator: ".").map { $0.trimmingCharacters(in: .whitespaces) } }) }
            let changed = sentences(base).subtracting(sentences(theirs)).subtracting(sentences(mine))
            if !its.intersection(was).subtracting(a.intersection(b)).isSubset(of: Set(changed.flatMap(words))) { wrong("what one took away is back") }
        }
        if together(theirs, all, theirs) != all || together(base, theirs, theirs) != theirs || together(base, base, mine) != mine { wrong("it does not rest") }
        // Heard of again, with what had been the newest then, it is no more than it was.
        if words(together(theirs, all, all)).count != now.count { wrong("it grows") }
    }
    bad.prefix(3).forEach { print("      ", $0) }
    expect(bad.isEmpty, "changed on both sides by chance, \(times) times: no word is lost, and none is there twice\(bad.isEmpty ? "" : " (not \(bad.count) times)")")
}

/// Two phones and the web change one moment and hear of each other in any order.
@MainActor
private func atRest() async throws {
    var bad: [String] = []
    for seed in 0..<60 {
        var writer = Writer(chance: Chance(state: UInt64(seed) &* 104_729))
        let server = FakeServer(), phones = [try Phone(server), try Phone(server)], id = server.put("ada", name: "Trip", words: writer.text(), timing: then)
        for phone in phones { try await phone.signIn() }
        let began = Set(words(server.lives["ada"]!.entries[id]!.words!))
        var written = Set<String>()
        for _ in 0..<6 {
            let before = server.lives["ada"]!.entries[id]!.words ?? ""
            let text = writer.edited(before)
            written.formUnion(words(text))
            _ = server.put("ada", id, name: "Trip", words: text, timing: then)
            for phone in phones.shuffled(using: &writer.chance) {
                let was = phone.store.entry(id)!, text = writer.edited(was.words ?? "")
                written.formUnion(words(text))
                try phone.store.say("Trip", text, of: was)
                if Bool.random(using: &writer.chance) { try await phone.sync() }
            }
        }
        for _ in 0..<3 { for phone in phones { try await phone.sync() } }
        let (count, now) = (server.changes.count, server.lives["ada"]!.entries[id]!.words ?? "")
        for phone in phones { try await phone.sync() }
        let all = words(now)
        if try !phones.allSatisfy({ try $0.isOne() }) { bad.append("seed \(seed), apart: \(now)") }
        else if server.changes.count != count { bad.append("seed \(seed), still sending: \(now)") }
        else if Set(all).count != all.count { bad.append("seed \(seed), \(Dictionary(grouping: all, by: { $0 }).filter { $0.value.count > 1 }.keys.sorted()) doubled: \(now)") }
        // A word that somebody wrote may be erased by whoever saw it, and only so.
        else if !written.isSuperset(of: Set(all).subtracting(began)) { bad.append("seed \(seed), from nowhere: \(now)") }
    }
    bad.prefix(3).forEach { print("      ", $0) }
    expect(bad.isEmpty, "two phones and the web that write in one moment and hear of each other in any order say the same in the end, each word once, and nothing goes round\(bad.isEmpty ? "" : " (not \(bad.count) times)")")
}

private func quick() {
    var chance = Chance(state: 5)
    func text(_ of: Int, _ gap: String, _ word: (Int) -> String) -> String {
        var all = ""
        while all.utf16.count < 49_000 { all += (0..<10).map { _ in word(Int.random(in: 0..<of, using: &chance)) }.joined(separator: gap) + (gap.isEmpty ? "。" : ". ") }
        return String(all.prefix(49_000))
    }
    let kana = { (at: Int) in String(Character(Unicode.Scalar(0x3042 + at)!)) }, latin = { (at: Int) in "word\(at)" }
    let (a, j) = (text(3000, " ", latin), text(80, "", kana))
    for (what, base, theirs, mine) in [("changed in many places", a, a.replacingOccurrences(of: "word1", with: "other"), a.replacingOccurrences(of: "word2", with: "more")), ("with nothing alike", a, text(3000, " ", latin), text(3000, " ", latin)),
                                       ("without spaces", j, j.replacingOccurrences(of: "あ", with: "う"), j.replacingOccurrences(of: "い", with: "え")), ("without spaces and with nothing alike", j, text(80, "", kana), text(80, "", kana)),
                                       ("of one word", String(repeating: "na ", count: 16_000), String(repeating: "la ", count: 16_000), String(repeating: "na ba ", count: 8000))] {
        // The quickest of some, since other things run on this Mac.
        let time = (0..<5).map { _ in ContinuousClock().measure { _ = together(base, theirs, mine) } }.min()!
        expect(time < .milliseconds(80), "a text of 50,000 letters \(what) takes \(Int(time / .milliseconds(1))) ms")
    }
}
