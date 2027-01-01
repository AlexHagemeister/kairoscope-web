import Foundation

/// Two people's changes to one text, or one person's on two devices, put together by words against the text that both began from.
///
/// It is in Swift and not in src/core because only the phone merges: the server refuses an older save, and the web asks its person.
/// It runs inside a change of the database, beside everything else, where the core's JavaScript does not run (it has one thread, the
/// line's). If the web ever merges too, this moves to src/core.
///
/// - Changes in different places go in once each, and so does the same change on both sides.
/// - Two additions at one place stand one after the other, the account's first. A whole sentence that is in both is there once.
/// - What one side took away and the other left alone goes. Where the other changed something in it, the sentences with that change stay.
/// - Only a stretch that both wrote anew is there twice: inside a sentence as "walked / biked", and otherwise sentence after sentence.
///
/// Every word of the old text is in the result at most as often as it was, but for a small one, such as "and", between two words that both
/// wrote anew. So putting together again what was put together does not grow.
struct Merging {
    let text: String
    /// Both wrote one stretch anew, and it is there twice.
    let isTwice: Bool

    /// The result, and what both began from: empty when that is not known.
    static func merge(mine: String, theirs: String, base: String) -> Merging {
        if mine == theirs || mine == base { return Merging(text: theirs, isTwice: false) }
        if theirs == base { return Merging(text: mine, isTwice: false) }
        var work = Work()
        let (b, t, m) = (work.pieces(base), work.pieces(theirs), work.pieces(mine))
        return work.merge(b, t, m)
    }
    /// Whether all of `part` stands in `all` in one piece, and not only as a part of other words.
    static func says(_ part: String, in all: String) -> Bool {
        var work = Work()
        let (part, all) = (work.pieces(part), work.pieces(all))
        return work.isIn(part, all)
    }
}

/// A text is cut into words, spaces, line breaks, and signs, each of which is a number from here on, the same for the same.
private struct Work {
    enum Kind { case space, lineBreak, sign, word, /** One letter of a script that has no spaces between words, or a picture. */ single }
    typealias Piece = Int
    /// `old` of the one text became `new` of the other.
    struct Change { var old: Range<Int>, new: Range<Int> }

    private var numbers: [String: Piece] = [:], letter: [UInt32: Piece] = [:]
    private var texts: [String] = [], kinds: [Kind] = []
    /// Of each, whether a sentence can end with it, and whether it can still follow that end.
    private var isEnd: [Bool] = [], isCloser: [Bool] = []
    private var (space, lineBreak, slash) = (0, 0, 0)
    init() { (space, lineBreak, slash) = (number(" ", .space), number("\n", .lineBreak), number("/", .sign)) }

    private mutating func number(_ text: String, _ kind: Kind) -> Piece {
        if let known = numbers[text] { return known }
        texts.append(text)
        kinds.append(kind)
        isEnd.append(Work.ends.contains(text))
        isCloser.append(Work.closers.contains(text))
        numbers[text] = texts.count - 1
        return texts.count - 1
    }

    // MARK: cutting

    /// Han, kana, Thai, Lao, Burmese, Khmer: nothing says there where a word ends.
    private static func hasNoSpaces(_ c: Unicode.Scalar) -> Bool {
        switch c.value {
        case 0x0E00...0x0EFF, 0x1000...0x109F, 0x1780...0x17FF, 0x3040...0x30FF, 0x31F0...0x31FF, 0x3400...0x9FFF, 0xF900...0xFAFF, 0xFF66...0xFF9D, 0x20000...0x3FFFF: true
        default: false
        }
    }
    private static func kind(_ c: Character) -> Kind {
        let first = c.unicodeScalars.first!
        if first.isASCII, c.utf8.count == 1 {
            return switch first.value {
            case 0x30...0x39, 0x41...0x5A, 0x61...0x7A: .word
            case 0x0A, 0x0D, 0x0B, 0x0C: .lineBreak
            case 0x20, 0x09: .space
            case 0x24, 0x2B, 0x3C...0x3E, 0x5E, 0x60, 0x7C, 0x7E: .single
            default: .sign
            }
        }
        if hasNoSpaces(first) { return .single }
        if c.isNewline { return .lineBreak }
        if c.isWhitespace { return .space }
        if c.isLetter || c.isNumber { return .word }
        return c.isPunctuation ? .sign : .single
    }
    private static let inWords: Set<Character> = ["'", "’", "-", ".", ":", ",", "/", "_"]
    /// Cut only between what a reader sees as one letter.
    mutating func pieces(_ text: String) -> [Piece] {
        var all: [Piece] = []
        all.reserveCapacity(text.utf8.count / 3)
        var at = text.startIndex
        while at < text.endIndex {
            let kind = Work.kind(text[at]), from = at
            at = text.index(after: at)
            if kind == .word {
                while at < text.endIndex {
                    if Work.kind(text[at]) == .word { at = text.index(after: at) } else if Work.inWords.contains(text[at]) {
                        // "don't" and "3.50" are one.
                        let next = text.index(after: at)
                        guard next < text.endIndex, Work.kind(text[next]) == .word else { break }
                        at = next
                    } else { break }
                }
            }
            // One letter is looked up by what it is, which is quicker.
            let letters = text.unicodeScalars[from..<at], only = letters.first!
            if letters.index(after: from) == at {
                if let known = letter[only.value] { all.append(known) } else {
                    let new = number(String(text[from..<at]), kind)
                    letter[only.value] = new
                    all.append(new)
                }
            } else { all.append(number(String(text[from..<at]), kind)) }
        }
        return all
    }
    private func text(_ all: [Piece]) -> String { all.reduce(into: "") { $0 += texts[$1] } }
    private func isWord(_ one: Piece) -> Bool { kinds[one] == .word || kinds[one] == .single }
    private func isBlank(_ one: Piece) -> Bool { kinds[one] == .space || kinds[one] == .lineBreak }
    private func hasWord<All: Sequence<Piece>>(_ all: All) -> Bool { all.contains(where: isWord) }

    private static let ends: Set<String> = [".", "!", "?", "…", "。", "！", "？"]
    private static let closers: Set<String> = ["\"", "'", "”", "’", ")", "»", "」", "』", "）"]
    /// For each piece the number of the sentence that it is in. What follows a sentence up to the next one belongs to it.
    private func sentences(_ all: [Piece]) -> [Int] {
        var (at, now) = (0, 0), its: [Int] = []
        its.reserveCapacity(all.count)
        func take() {
            its.append(now)
            at += 1
        }
        while at < all.count {
            let one = all[at]
            take()
            if isEnd[one] {
                while at < all.count, isEnd[all[at]] || isCloser[all[at]] { take() }
                // One in the middle of something, such as ".5", ends nothing.
                guard at == all.count || isBlank(all[at]) || "。！？".contains(texts[one]) else { continue }
                while at < all.count, isBlank(all[at]) { take() }
                now += 1
            } else if kinds[one] == .lineBreak {
                while at < all.count, isBlank(all[at]) { take() }
                now += 1
            }
        }
        return its
    }

    /// What opens something is a word apart from what is before it, and every other sign stands right behind that.
    private func isOpener(_ one: Piece) -> Bool { "([{«“„‘\"'¿¡-–—*#@&".contains(texts[one]) }

    // MARK: what changed

    /// More than this and it was written anew, as far as looking for the fewest changes goes: in all of it, and between two things that hold.
    private static let most = 400, mostBetween = 80

    func changes(_ old: [Piece], _ new: [Piece]) -> [Change] {
        // By the words alone. Spaces and signs are everywhere, and to keep some of those words would be taken for others.
        let (a, b) = (old.indices.filter { isWord(old[$0]) }, new.indices.filter { isWord(new[$0]) })
        var some: [Change] = [], all: [Change] = []
        find(a.map { old[$0] }, 0..<a.count, b.map { new[$0] }, 0..<b.count, &some)
        // From one that stayed to the next one that did, as far as it differs there.
        func add(_ inOld: Range<Int>, _ inNew: Range<Int>) {
            var (a0, a1, b0, b1) = (inOld.lowerBound, inOld.upperBound, inNew.lowerBound, inNew.upperBound)
            while a0 < a1, b0 < b1, old[a0] == new[b0] { (a0, b0) = (a0 + 1, b0 + 1) }
            while a0 < a1, b0 < b1, old[a1 - 1] == new[b1 - 1] { (a1, b1) = (a1 - 1, b1 - 1) }
            if a0 < a1 || b0 < b1 { all.append(Change(old: a0..<a1, new: b0..<b1)) }
        }
        var (i, j, x, y) = (0, 0, 0, 0)
        for one in some + [Change(old: a.count..<a.count, new: b.count..<b.count)] {
            while i < one.old.lowerBound {
                add(x..<a[i], y..<b[j])
                (x, y, i, j) = (a[i] + 1, b[j] + 1, i + 1, j + 1)
            }
            (i, j) = (one.old.upperBound, one.new.upperBound)
        }
        add(x..<old.count, y..<new.count)
        // The same change can be read in several places, as in "very very". Both sides put it at the last of them.
        for i in all.indices.reversed() {
            let next = i + 1 < all.count ? all[i + 1].old.lowerBound : old.count
            var one = all[i]
            while one.old.upperBound < next {
                if one.old.isEmpty, new[one.new.lowerBound] == new[one.new.upperBound] {} else if one.new.isEmpty, old[one.old.lowerBound] == old[one.old.upperBound] {} else { break }
                one = Change(old: one.old.lowerBound + 1..<one.old.upperBound + 1, new: one.new.lowerBound + 1..<one.new.upperBound + 1)
            }
            all[i] = one
            if i + 1 < all.count, one.old.upperBound == all[i + 1].old.lowerBound {
                all[i] = Change(old: one.old.lowerBound..<all[i + 1].old.upperBound, new: one.new.lowerBound..<all[i + 1].new.upperBound)
                all.remove(at: i + 1)
            }
        }
        return all
    }
    private func find(_ a: [Piece], _ inA: Range<Int>, _ b: [Piece], _ inB: Range<Int>, lengths: [Int] = [8, 3, 1], most: Int = Work.most, _ all: inout [Change]) {
        var (a0, a1, b0, b1) = (inA.lowerBound, inA.upperBound, inB.lowerBound, inB.upperBound)
        while a0 < a1, b0 < b1, a[a0] == b[b0] { (a0, b0) = (a0 + 1, b0 + 1) }
        while a0 < a1, b0 < b1, a[a1 - 1] == b[b1 - 1] { (a1, b1) = (a1 - 1, b1 - 1) }
        guard a0 < a1 || b0 < b1 else { return }
        func add(_ one: Change) {
            if let last = all.last, last.old.upperBound == one.old.lowerBound, last.new.upperBound == one.new.lowerBound {
                all[all.count - 1] = Change(old: last.old.lowerBound..<one.old.upperBound, new: last.new.lowerBound..<one.new.upperBound)
            } else { all.append(one) }
        }
        if a0 == a1 || b0 == b1 { return add(Change(old: a0..<a1, new: b0..<b1)) }
        if let few = fewest(a, a0..<a1, b, b0..<b1, most) { return few.forEach(add) }
        // What is there once in both holds the two together, first by long stretches.
        for length in lengths {
            let held = anchors(a, a0..<a1, b, b0..<b1, length)
            guard !held.isEmpty else { continue }
            var (x, y) = (a0, b0)
            for one in held where one.a >= x && one.b >= y {
                find(a, x..<one.a, b, y..<one.b, lengths: lengths, most: Work.mostBetween, &all)
                (x, y) = (one.a + length, one.b + length)
            }
            return find(a, x..<a1, b, y..<b1, lengths: lengths, most: Work.mostBetween, &all)
        }
        add(Change(old: a0..<a1, new: b0..<b1))
    }
    /// Myers, "An O(ND) Difference Algorithm". Nil when there are too many.
    private func fewest(_ a: [Piece], _ inA: Range<Int>, _ b: [Piece], _ inB: Range<Int>, _ most: Int) -> [Change]? {
        let (n, m) = (inA.count, inB.count), most = min(most, n + m), mid = most + 1
        guard abs(n - m) <= most else { return nil }
        var far = [Int](repeating: 0, count: 2 * most + 3), steps: [[Int]] = []
        for d in 0...most {
            steps.append(Array(far[mid - d...mid + d]))
            for k in stride(from: -d, through: d, by: 2) {
                var x = k == -d || k != d && far[mid + k - 1] < far[mid + k + 1] ? far[mid + k + 1] : far[mid + k - 1] + 1
                while x < n, x - k < m, x - k >= 0, a[inA.lowerBound + x] == b[inB.lowerBound + x - k] { x += 1 }
                far[mid + k] = x
                guard x >= n, x - k >= m else { continue }
                return back(d, n, m, steps).map { Change(old: $0.old.lowerBound + inA.lowerBound..<$0.old.upperBound + inA.lowerBound, new: $0.new.lowerBound + inB.lowerBound..<$0.new.upperBound + inB.lowerBound) }
            }
        }
        return nil
    }
    private func back(_ count: Int, _ n: Int, _ m: Int, _ steps: [[Int]]) -> [Change] {
        var (x, y) = (n, m), all: [Change] = []
        for d in stride(from: count, to: 0, by: -1) {
            // As it was before this step: index k + d.
            let far = steps[d], k = x - y
            func at(_ k: Int) -> Int { far[k + d] }
            let isNew = k == -d || k != d && at(k - 1) < at(k + 1)
            let (px, pk) = isNew ? (at(k + 1), k + 1) : (at(k - 1), k - 1), py = px - pk
            all.append(isNew ? Change(old: px..<px, new: py..<py + 1) : Change(old: px..<px + 1, new: py..<py))
            (x, y) = (px, py)
        }
        return all.reversed()
    }
    /// Stretches of that length that are there once in each, as many as come in the same order.
    private func anchors(_ a: [Piece], _ inA: Range<Int>, _ b: [Piece], _ inB: Range<Int>, _ length: Int) -> [(a: Int, b: Int)] {
        guard inA.count >= length, inB.count >= length else { return [] }
        func key(_ all: [Piece], _ at: Int) -> UInt64 {
            var key: UInt64 = 0
            for i in at..<at + length { key = (key ^ UInt64(all[i] + 1)) &* 0x9E37_79B9_7F4A_7C15; key ^= key >> 29 }
            return key
        }
        // By hand, since a dictionary takes most of the time that there is for a long text. -1 is for none, and -2 for several.
        let size = 1 << (Int.bitWidth - max(8, max(inA.count, inB.count)).leadingZeroBitCount + 1)
        func once(_ all: [Piece], _ range: Range<Int>) -> (keys: [UInt64], places: [Int]) {
            var keys = [UInt64](repeating: 0, count: size), places = [Int](repeating: -1, count: size)
            for at in range.lowerBound...range.upperBound - length where length > 1 || isWord(all[at]) {
                let key = key(all, at)
                var slot = Int(truncatingIfNeeded: key) & (size - 1)
                while places[slot] != -1, keys[slot] != key { slot = (slot + 1) & (size - 1) }
                (keys[slot], places[slot]) = (key, places[slot] == -1 ? at : -2)
            }
            return (keys, places)
        }
        let (old, new) = (once(a, inA), once(b, inB))
        var pairs: [(a: Int, b: Int)] = []
        for (i, at) in old.places.enumerated() where at >= 0 {
            var slot = Int(truncatingIfNeeded: old.keys[i]) & (size - 1)
            while new.places[slot] != -1, new.keys[slot] != old.keys[i] { slot = (slot + 1) & (size - 1) }
            let to = new.places[slot]
            if to >= 0, a[at..<at + length] == b[to..<to + length] { pairs.append((at, to)) }
        }
        pairs.sort { $0.a < $1.a }
        // The longest run that goes up in both.
        var ends: [Int] = [], before = [Int](repeating: -1, count: pairs.count)
        for (i, one) in pairs.enumerated() {
            var (low, high) = (0, ends.count)
            while low < high { let mid = (low + high) / 2; if pairs[ends[mid]].b < one.b { low = mid + 1 } else { high = mid } }
            if low > 0 { before[i] = ends[low - 1] }
            if low == ends.count { ends.append(i) } else { ends[low] = i }
        }
        var run: [(a: Int, b: Int)] = [], at = ends.last ?? -1
        while at >= 0 { run.append(pairs[at]); at = before[at] }
        return run.reversed()
    }

    // MARK: putting together

    /// What was changed at one place of the old text, by one of them or by both.
    private struct Place { var old: Range<Int>, theirs: [Change], mine: [Change], isTwice = false }

    func merge(_ base: [Piece], _ theirs: [Piece], _ mine: [Piece]) -> Merging {
        let its = sentences(base)
        func isInside(_ gap: Int) -> Bool { gap > 0 && gap < base.count && its[gap - 1] == its[gap] }
        func begins(_ at: Int) -> Bool { at == 0 || at == base.count || its[at - 1] != its[at] }
        /// What one says there. Of what it left alone and the other did not, only the sentences that it changed something in.
        func said(_ place: Place, _ text: [Piece], _ own: [Change], _ others: [Change]) -> [Piece] {
            var touched = Set<Int>()
            for one in own where hasWord(text[one.new]) {
                let at = one.old.lowerBound
                // What ends no sentence at the beginning of one belongs to it.
                if !one.old.isEmpty { touched.formUnion(one.old.map { its[$0] }) } else if at < base.count, isInside(at) || !text[one.new].last(where: { !isBlank($0) }).map({ isEnd[$0] || isCloser[$0] })! { touched.insert(its[at]) }
            }
            var all: [Piece] = [], at = place.old.lowerBound, gap: [Piece] = []
            /// What comes first stands as far from what is before it as it did.
            func add(_ more: ArraySlice<Piece>) {
                if all.isEmpty, let first = more.first, !isBlank(first), place.old.lowerBound > 0, !isBlank(base[place.old.lowerBound - 1]) { all = gap }
                all += more
            }
            func left(to end: Int) {
                while at < end {
                    if touched.contains(its[at]) || !others.contains(where: { $0.old.contains(at) }) { add(base[at...at]) } else if isBlank(base[at]) { gap.append(base[at]) } else { gap = [] }
                    at += 1
                }
            }
            for one in own {
                left(to: one.old.lowerBound)
                add(text[one.new])
                at = one.old.upperBound
            }
            left(to: place.old.upperBound)
            return all
        }

        // Which changes meet. Those that only touch do not.
        var places: [Place] = []
        let all = changes(base, theirs).map { (one: $0, isTheirs: true) } + changes(base, mine).map { (one: $0, isTheirs: false) }
        for (one, isTheirs) in all.sorted(by: { ($0.one.old.lowerBound, $0.one.old.upperBound, $0.isTheirs ? 0 : 1) < ($1.one.old.lowerBound, $1.one.old.upperBound, $1.isTheirs ? 0 : 1) }) {
            if let last = places.last {
                let (a, b) = (last.old, one.old)
                let meets = a.isEmpty && b.isEmpty ? a.lowerBound == b.lowerBound : b.lowerBound < a.upperBound && a.lowerBound < (b.isEmpty ? b.lowerBound : b.upperBound)
                if meets {
                    places[places.count - 1].old = a.lowerBound..<max(a.upperBound, b.upperBound)
                    if isTheirs { places[places.count - 1].theirs.append(one) } else { places[places.count - 1].mine.append(one) }
                    continue
                }
            }
            places.append(Place(old: one.old, theirs: isTheirs ? [one] : [], mine: isTheirs ? [] : [one]))
        }
        // Where both wrote something anew.
        for i in places.indices where !places[i].theirs.isEmpty && !places[i].mine.isEmpty && !places[i].old.isEmpty {
            let place = places[i]
            places[i].isTwice = place.theirs.contains { hasWord(theirs[$0.new]) } && place.mine.contains { hasWord(mine[$0.new]) }
                && said(place, theirs, place.theirs, place.mine) != said(place, mine, place.mine, place.theirs)
        }
        // Two of those with no more than a small word between them are one, or the two would be read word by word in turn.
        func letters(_ range: Range<Int>) -> Int { range.reduce(0) { $0 + (isWord(base[$1]) ? texts[base[$1]].count : 0) } }
        func join(_ first: Int, _ last: Int) {
            let some = places[first...last]
            places.replaceSubrange(first...last, with: [Place(old: places[first].old.lowerBound..<places[last].old.upperBound, theirs: some.flatMap(\.theirs), mine: some.flatMap(\.mine), isTwice: true)])
        }
        var i = 0
        while i < places.count {
            guard places[i].isTwice else { i += 1; continue }
            var j = i + 1, isNear = true
            while j < places.count {
                let between = places[j - 1].old.upperBound..<places[j].old.lowerBound
                // Each keeps to its sentence, and what both did alike is not said twice.
                isNear = letters(between) <= 3 && its[places[j].old.lowerBound < base.count ? places[j].old.lowerBound : base.count - 1] == its[places[i].old.lowerBound]
                if !isNear || places[j].isTwice || !places[j].theirs.isEmpty && !places[j].mine.isEmpty { break }
                j += 1
            }
            if j < places.count, isNear, places[j].isTwice { join(i, j) } else { i += 1 }
        }
        // What one of them changed right beside it goes with what that one says there.
        i = 0
        while i + 1 < places.count {
            let (a, b) = (places[i], places[i + 1])
            if a.old.upperBound == b.old.lowerBound, a.isTwice != b.isTwice, (a.isTwice ? b : a).theirs.isEmpty || (a.isTwice ? b : a).mine.isEmpty { join(i, i + 1); i = max(0, i - 1) } else { i += 1 }
        }
        // One that is all of its sentence but for the signs around it is the whole sentence.
        for i in places.indices where places[i].isTwice {
            let (low, high) = (i > 0 ? places[i - 1].old.upperBound : 0, i + 1 < places.count ? places[i + 1].old.lowerBound : base.count)
            var (from, to) = (places[i].old.lowerBound, places[i].old.upperBound)
            while from > low, !begins(from), !isWord(base[from - 1]) { from -= 1 }
            while to < high, !begins(to), !isWord(base[to]) { to += 1 }
            guard begins(from), begins(to) else { continue }
            // What stands between it and the next one stays between them.
            while to > places[i].old.upperBound, isBlank(base[to - 1]) { to -= 1 }
            places[i].old = from..<to
        }
        func isWhole(_ old: Range<Int>) -> Bool {
            var to = old.upperBound
            while to < base.count, isBlank(base[to]), !begins(to) { to += 1 }
            return begins(old.lowerBound) && begins(to)
        }
        // Whole sentences one after the other are one stretch too.
        i = 0
        while i + 1 < places.count {
            if places[i].isTwice, places[i + 1].isTwice, isWhole(places[i].old), isWhole(places[i + 1].old), !base[places[i].old.upperBound..<places[i + 1].old.lowerBound].contains(where: { !isBlank($0) }) { join(i, i + 1) } else { i += 1 }
        }

        let paragraphs = base.contains { kinds[$0] == .lineBreak } && !zip(base, base.dropFirst()).contains { kinds[$0] == .lineBreak && kinds[$1] == .lineBreak } ? [lineBreak] : [lineBreak, lineBreak]
        var result: [Piece] = [], at = 0, isTwice = false
        func add<All: Collection<Piece>>(_ more: All, tidy: Bool = false) {
            guard let first = more.first else { return }
            if let last = result.last {
                // Two changes side by side, each of which had the space on its other side.
                if kinds[last] == .word, kinds[first] == .word { result.append(space) }
                if tidy, kinds[last] == .space, kinds[first] == .space { return result += more.dropFirst() }
            }
            result += more
        }
        for place in places {
            add(base[at..<place.old.lowerBound])
            at = place.old.upperBound
            if place.mine.isEmpty || place.theirs.isEmpty {
                let (text, some) = place.mine.isEmpty ? (theirs, place.theirs) : (mine, place.mine)
                for one in some { add(text[one.new]) }
                continue
            }
            let (a, b) = (said(place, theirs, place.theirs, place.mine), said(place, mine, place.mine, place.theirs))
            let isLines = (place.old.lowerBound == 0 || kinds[base[place.old.lowerBound - 1]] == .lineBreak) && (at == base.count || kinds[base[at]] == .lineBreak)
            let (hasA, hasB) = (place.theirs.contains { hasWord(theirs[$0.new]) }, place.mine.contains { hasWord(mine[$0.new]) })
            if a == b { add(a, tidy: true) } else if place.old.isEmpty {
                if hasA && hasB || !hasA && !hasB { add(hasA ? inTurn(a, b, isLines ? paragraphs : [space]) : b, tidy: true) } else {
                    // A full stop on one side, and more words before it on the other.
                    let (words, signs) = hasA ? (a, b) : (b, a)
                    add(words, tidy: true)
                    if let last = words.last, isWord(last) { add(signs.filter { !isBlank($0) }) }
                }
            } else if !hasA || !hasB {
                // One only took something away, or changed signs, and the other has words there.
                if hasA { add(a, tidy: true) } else if hasB { add(b, tidy: true) } else {
                    let (goneA, goneB) = (place.theirs.allSatisfy(\.new.isEmpty), place.mine.allSatisfy(\.new.isEmpty))
                    if !goneA || !goneB { add(goneB ? a : b, tidy: true) }
                }
            } else {
                isTwice = true
                add(isWhole(place.old) ? inTurn(a, b, isLines ? paragraphs : [space]) : either(a, b), tidy: true)
            }
        }
        add(base[at...])
        // What stood between two things, of which only one is left.
        if result != theirs, result != mine {
            if let last = result.last, isBlank(last), base.last.map(isBlank) != true { while let last = result.last, isBlank(last) { result.removeLast() } }
            if let first = result.first, isBlank(first), base.first.map(isBlank) != true { result = Array(result.drop(while: isBlank)) }
        }
        return Merging(text: text(result), isTwice: isTwice)
    }

    /// Sentence after sentence, theirs first, and what is in both once.
    private func inTurn(_ a: [Piece], _ b: [Piece], _ gap: [Piece]) -> [Piece] {
        func cut(_ all: [Piece]) -> [ArraySlice<Piece>] {
            let its = sentences(all)
            var some: [ArraySlice<Piece>] = [], from = 0
            for i in all.indices where i + 1 == all.count || its[i] != its[i + 1] { some.append(all[from...i]); from = i + 1 }
            return some
        }
        func bare(_ one: ArraySlice<Piece>) -> ArraySlice<Piece> {
            var one = one
            while let last = one.last, isBlank(last) { one.removeLast() }
            while let first = one.first, isBlank(first) { one.removeFirst() }
            return one
        }
        var all: [Piece] = []
        func add(_ more: [Piece]) {
            guard let first = more.first else { return }
            if let last = all.last, !isBlank(last), !isBlank(first) {
                let isTight = gap == [space] && kinds[first] == .sign && !isOpener(first) || gap.count == 1 && kinds[gap[0]] == .space && (kinds[first] == .single && (kinds[last] == .single || "。！？".contains(texts[last])))
                if !isTight { all += gap }
            }
            all += more
        }
        func pair(_ x: [Piece], _ y: [Piece]) {
            let (p, q) = (Array(bare(x[...])), Array(bare(y[...])))
            if !p.isEmpty, isIn(p, q) { return add(y) }
            if !q.isEmpty, isIn(q, p) { return add(x) }
            add(x)
            add(y)
        }
        let (x, y) = (cut(a), cut(b))
        var names: [ArraySlice<Piece>: Int] = [:], count = 0
        func name(_ one: ArraySlice<Piece>) -> Int {
            let its = bare(one)
            if let known = names[its] { return known }
            count += 1
            // A lone sign is nothing that two would say.
            if hasWord(its) { names[its] = count }
            return count
        }
        let (p, q) = (x.map(name), y.map(name))
        var (i, j) = (0, 0), found: [Change] = []
        find(p, 0..<p.count, q, 0..<q.count, lengths: [8, 3], &found)
        for one in found + [Change(old: p.count..<p.count, new: q.count..<q.count)] {
            while i < one.old.lowerBound {
                add(Array(x[i].count >= y[j].count ? x[i] : y[j]))
                (i, j) = (i + 1, j + 1)
            }
            pair(x[one.old].flatMap { $0 }, y[one.new].flatMap { $0 })
            (i, j) = (one.old.upperBound, one.new.upperBound)
        }
        return all
    }
    /// Inside a sentence. What both begin or end with is there once.
    private func either(_ a: [Piece], _ b: [Piece]) -> [Piece] {
        var (from, to) = (0, 0)
        // Of several sentences each is whole.
        if Set(sentences(a)).count < 2, Set(sentences(b)).count < 2 {
            while from < min(a.count, b.count), a[from] == b[from] { from += 1 }
            while to < min(a.count, b.count) - from, a[a.count - 1 - to] == b[b.count - 1 - to] { to += 1 }
        }
        let (head, tail) = (a[..<from], a[(a.count - to)...])
        var (x, y) = (a[from..<a.count - to], b[from..<b.count - to])
        guard hasWord(x), hasWord(y) else { return Array(head + (hasWord(x) ? x : y) + tail) }
        while let last = x.last, isBlank(last) { x.removeLast() }
        while let first = y.first, isBlank(first) { y.removeFirst() }
        return Array(head + x + [space, slash, space] + y + tail)
    }
    func isIn(_ part: [Piece], _ all: [Piece]) -> Bool {
        guard let first = part.first else { return true }
        guard part.count <= all.count else { return false }
        return (0...all.count - part.count).contains { all[$0] == first && all[$0..<$0 + part.count] == part[...] }
    }
}
