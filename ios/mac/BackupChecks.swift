import CoreGraphics
import CoreText
import Foundation

/// Which small copies go into the phone's backup, and that this stays right whatever is written over them.
func backupChecks() throws {
    let (place, ada) = (Place(), Member(id: "ada", email: "ada@example.com"))
    var places = [place]
    var store = try place.open()
    try store.signedIn(ada)
    let small = PhotoFile.small(jpeg())!, sent = PhotoFile.jpeg(small)!
    func mine(_ words: String? = nil) throws -> (entry: String, photo: String) {
        let (entry, photo) = (newID(), newID())
        try store.put(Entry(id: entry, words: words, timing: timing), Photo(id: photo, entry: entry, taken: taken, ratio: 0.75))
        try store.put(copy: small, of: photo)
        return (entry, photo)
    }
    let file = PhotoFile(jpeg())!, taken = #"{"about":false,"from":{"day":1,"hour":2,"minute":56,"month":1,"second":10,"year":2027},"v":1}"#
    func theirs(_ photo: String = newID(), entry: String = newID()) throws -> String {
        _ = try store.takeIn(News(items: [TheirEntry(id: entry, timing: timing, version: 1)], next: "1"), of: "ada")
        let one = TheirPhoto(id: photo, entry: entry, taken: taken, type: file.type!, bytes: file.bytes, width: file.width, height: file.height, version: 1)
        _ = try store.takeIn(News(items: [one], next: "1"), of: "ada")
        return photo
    }
    func set(_ isOut: Bool, _ photo: String) throws {
        var (file, values) = (store.copy(photo), URLResourceValues())
        values.isExcludedFromBackup = isOut
        try file.setResourceValues(values)
        _ = try isLeftOut(photo, isOut)
    }
    /// A Mac sets the mark beside what goes on here, so it gets a moment, and after that up to 3 seconds more to be as it should.
    func isLeftOut(_ photo: String, _ should: Bool) throws -> Bool {
        for _ in 0..<30 {
            usleep(100_000)
            if try store.isLeftOut(copyOf: photo) == should { return true }
        }
        return false
    }

    let (own, other) = (try mine("Cold.").photo, try theirs())
    try store.put(small: sent, of: other)
    expect(try isLeftOut(own, false) && isLeftOut(other, true), "a small copy from here goes into the backup, and one the server has does not")
    try store.put(small: sent, of: other)
    store.touch(copyOf: other)
    expect(try isLeftOut(other, true), "nor does it when it is written again, or looked at")
    try set(true, own)
    try store.put(copy: small, of: own)
    expect(try isLeftOut(own, false), "and one from here does when it is written again, whatever it was marked before")
    try store.put(copy: small, of: other)
    expect(try isLeftOut(other, true), "and one of the account's does not, also when the phone made it")

    // As from before there were marks, and as one that was marked wrong.
    try set(false, other)
    try set(true, own)
    store = try place.open()
    try store.thinCopies(to: 1_000_000)
    expect(try isLeftOut(own, false) && isLeftOut(other, true), "each start puts the marks right, in both directions")

    // The same photo on both. One without words becomes the account's, and one with words stays from here.
    for words in [nil, "So cold."] as [String?] {
        places.append(Place())
        store = try places.last!.open()
        try store.signedIn(ada)
        let here = try mine(words), entry = newID()
        try store.put(file, of: here.photo)
        let there = try theirs(PhotoID.photo(of: "ada", on: entry, hash: file.hash, nth: 0), entry: entry)
        _ = try store.joinTwins()
        if words == nil {
            expect(try store.read(photo: here.photo) == nil && store.hasCopy(of: there) && isLeftOut(there, true), "one that becomes the account's leaves the backup")
        } else {
            expect(try store.read(photo: here.photo) != nil && store.hasCopy(of: here.photo) && isLeftOut(here.photo, false), "one that is on both and says more here stays in it")
        }
    }

    // Many, as at a start.
    places.append(Place())
    store = try places.last!.open()
    try store.signedIn(ada)
    for _ in 0..<1000 { try sent.write(to: store.copy(try theirs())) }
    let began = Date()
    store.markCopies()
    let first = Date().timeIntervalSince(began)
    store.markCopies()
    print(String(format: "       marking 1000 small copies: %.0f ms, and %.0f ms when they are marked", first * 1000, (Date().timeIntervalSince(began) - first) * 1000))
}

/// The text of the fonts' license is shown in Jost, which is cut down to the letters that are used.
func licenseChecks(_ fonts: URL) throws {
    let text = try String(contentsOf: fonts.appending(path: "FONTS-LICENSE.txt"), encoding: .utf8)
    let font = Typefaces(folder: fonts).font("Jost", 13)
    let missing = Set(text.utf16).subtracting([10]).filter { letter in
        var (letter, glyph) = (letter, CGGlyph())
        return !CTFontGetGlyphsForCharacters(font, &letter, &glyph, 1)
    }
    expect(missing.isEmpty, "Jost has every letter of the license \(missing.compactMap { Unicode.Scalar($0) }.map(String.init).sorted())")
    expect(["The Jost Project Authors", "The Cormorant Project Authors", "SIL OPEN FONT LICENSE Version 1.1", "PERMISSION & CONDITIONS", "DISCLAIMER"].allSatisfy(text.contains), "and the license names both fonts and is whole")
}
