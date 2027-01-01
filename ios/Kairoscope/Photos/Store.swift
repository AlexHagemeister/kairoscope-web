import UIKit

/// One photo on the line. Its dates are the core's, kept as it wrote them, and nothing here reads one.
struct Entry: Codable {
    let id: String
    var name = ""
    /// JSON, an EntryTiming of src/core/time.
    var timing: String
    /// JSON, a GivenDate, or "null" when the photo does not say.
    var taken: String
    /// Width over height.
    var ratio: Double
    /// What the photo library knows it by. Nil until it is in there.
    var asset: String?

    var forCore: String {
        let quoted = { (text: String) in String(data: try! JSONEncoder().encode(text), encoding: .utf8)! }
        return "{\"id\":\(quoted(id)),\"name\":\(quoted(name)),\"timing\":\(timing),\"taken\":\(taken),\"ratio\":\(ratio)}"
    }
}

/// What is on the line, in the app's own folder: one small file, and a tiny copy of each photo. The photo itself is there only
/// from the shutter until the library has it.
@MainActor
final class Store {
    private(set) var entries: [String: Entry] = [:]
    private let folder: URL
    private var file: URL { folder.appendingPathComponent("line.json") }
    /// Read by the painters, from their own threads.
    let copies = Copies()

    final class Copies: @unchecked Sendable {
        private let lock = NSLock()
        private var all: [String: CGImage] = [:]
        subscript(id: String) -> CGImage? {
            get { lock.withLock { all[id] } }
            set { lock.withLock { all[id] = newValue } }
        }
    }

    init() {
        folder = URL.applicationSupportDirectory.appending(path: "Line")
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try? FileManager.default.createDirectory(at: shots, withIntermediateDirectories: true)
        readLine()
        readWaiting()
        readCopies()
    }
    private func readLine() {
        guard let data = try? Data(contentsOf: file) else { return }
        guard let all = try? JSONDecoder().decode([Entry].self, from: data) else {
            // Never written over: what cannot be read is put aside.
            try? FileManager.default.moveItem(at: file, to: folder.appendingPathComponent("unread-\(Int(Date().timeIntervalSince1970)).json"))
            return
        }
        for entry in all { entries[entry.id] = entry }
    }
    /// The small copies, and what the library has not taken yet.
    private func readCopies() {
        for entry in entries.values {
            // One that waits may have never landed, and then it has none.
            if !hasCopy(entry.id), let shot = shot(entry.id), let small = Library.small(shot.data) { save(copy: small, for: entry.id) }
            if let data = try? Data(contentsOf: copy(entry.id)) { copies[entry.id] = UIImage(data: data)?.cgImage.map(Store.calm) }
        }
    }

    private func copy(_ id: String) -> URL { folder.appendingPathComponent(id + ".jpg") }

    func put(_ entry: Entry) {
        entries[entry.id] = entry
        if waiting[entry.id] != nil { waits(entry.id, entry) }
    }
    func show(_ image: CGImage, for id: String) { copies[id] = Store.calm(image) }

    // MARK: what the library does not have yet

    /// A photo from its shutter on. What belongs to it is written down at once, and the file as soon as the camera gives it.
    struct Waiting: Codable {
        /// Nil when it was taken off the line, or never got there. The library gets it all the same.
        var entry: Entry?
        let at: Date
        var isProxy = false
    }
    private(set) var waiting: [String: Waiting] = [:]
    /// How many were lost, since the app was gone before the camera gave them.
    private(set) var lost = 0
    private var shots: URL { folder.appendingPathComponent("Waiting") }
    private func shot(_ id: String, _ kind: String) -> URL { shots.appendingPathComponent(id + "." + kind) }
    /// Where the library's name for it is noted.
    func note(_ id: String) -> URL { shot(id, "asset") }
    func noted(_ id: String) -> String? { try? String(contentsOf: note(id), encoding: .utf8) }

    private func hasFile(_ id: String) -> Bool { FileManager.default.fileExists(atPath: shot(id, "photo").path) }
    /// What the library knows it by, as far as that is known: with no file left here, what was noted is all there is.
    func asset(_ id: String) -> String? { entries[id]?.asset ?? (waiting[id] != nil && !hasFile(id) ? noted(id) : nil) }

    private func readWaiting() {
        for name in (try? FileManager.default.contentsOfDirectory(atPath: shots.path)) ?? [] where name.hasSuffix(".json") {
            let id = String(name.dropLast(5))
            guard let data = try? Data(contentsOf: shot(id, "json")), let one = try? JSONDecoder().decode(Waiting.self, from: data) else { continue }
            guard entries[id]?.asset == nil else {
                // The library has it, and only this was left to erase.
                erase(id)
                continue
            }
            waiting[id] = one
            // With a note but no file the library may have it, and only the library can say (Screen.bringIn).
            guard hasFile(id) || noted(id) != nil else {
                lost += 1
                erase(id)
                try? FileManager.default.removeItem(at: copy(id))
                continue
            }
            if let entry = one.entry { entries[id] = entry }
        }
        // A note is the last that is erased, and may be left over.
        for name in (try? FileManager.default.contentsOfDirectory(atPath: shots.path)) ?? [] where name.hasSuffix(".asset") {
            let id = String(name.dropLast(6))
            if !FileManager.default.fileExists(atPath: shot(id, "json").path) { try? FileManager.default.removeItem(at: note(id)) }
        }
    }
    func waits(_ id: String, _ entry: Entry?, at: Date? = nil, isProxy: Bool? = nil) {
        var one = waiting[id] ?? Waiting(entry: entry, at: at ?? Date())
        one.entry = entry
        if let isProxy { one.isProxy = isProxy }
        waiting[id] = one
        try? JSONEncoder().encode(one).write(to: shot(id, "json"), options: .atomic)
    }
    /// The file, off the main thread. False when there was no room for it.
    func write(_ shot: Shot, for id: String) async -> Bool {
        let (data, url) = (shot.data, self.shot(id, "photo"))
        return await Task.detached(priority: .userInitiated) { (try? data.write(to: url, options: .atomic)) != nil }.value
    }
    func shot(_ id: String) -> Shot? {
        guard let one = waiting[id], let data = try? Data(contentsOf: shot(id, "photo")) else { return nil }
        return Shot(data: data, isProxy: one.isProxy, at: one.at)
    }
    /// The library has it, or there is nothing to have.
    func erase(_ id: String) {
        waiting[id] = nil
        // The note goes last: without its file, it says that the photo is not lost.
        for kind in ["photo", "json", "asset"] { try? FileManager.default.removeItem(at: shot(id, kind)) }
    }

    // MARK: what is kept

    /// Only what is in the library is written down here. The rest is among what waits.
    @discardableResult
    func save() -> Bool {
        let all = entries.values.filter { $0.asset != nil }.sorted { $0.id < $1.id }
        guard let data = try? JSONEncoder().encode(all) else { return false }
        return (try? data.write(to: file, options: .atomic)) != nil
    }
    func save(copy image: CGImage, for id: String) {
        try? UIImage(cgImage: image).jpegData(compressionQuality: 0.8)?.write(to: copy(id), options: .atomic)
    }
    func hasCopy(_ id: String) -> Bool { FileManager.default.fileExists(atPath: copy(id).path) }
    func image(_ id: String) -> UIImage? {
        // As it is, and not as calm as on the line.
        UIImage(contentsOfFile: copy(id).path) ?? copies[id].map { UIImage(cgImage: $0) }
    }
    func remove(_ id: String) {
        entries[id] = nil
        copies[id] = nil
        if waiting[id] != nil { waits(id, nil) }
        try? FileManager.default.removeItem(at: copy(id))
        save()
    }

    /// One brighter than this on the whole is held down to it, or a page of paper would outshine the dot (pictures.ts).
    private static let brightest = 0.72
    private static func calm(_ image: CGImage) -> CGImage {
        let space = CGColorSpace(name: CGColorSpace.sRGB)!
        guard let small = Painter.context(8, 8, space), let whole = Painter.context(image.width, image.height, space) else { return image }
        small.draw(image, in: CGRect(x: 0, y: 0, width: 8, height: 8))
        let bytes = small.data!.assumingMemoryBound(to: UInt8.self)
        var sum = 0
        for i in 0..<(8 * small.bytesPerRow) where i % 4 != 3 && i % small.bytesPerRow < 32 { sum += Int(bytes[i]) }
        let bright = Double(sum) / (64 * 3 * 255)
        // Drawn once into what the painters draw on, so that they only have to copy.
        let all = CGRect(x: 0, y: 0, width: image.width, height: image.height)
        whole.translateBy(x: 0, y: all.height)
        whole.scaleBy(x: 1, y: -1)
        whole.draw(image, in: all)
        if bright > brightest {
            whole.setFillColor(CGColor(srgbRed: 0, green: 0, blue: 0, alpha: 1 - brightest / bright))
            whole.fill(all)
        }
        return whole.makeImage() ?? image
    }
}
