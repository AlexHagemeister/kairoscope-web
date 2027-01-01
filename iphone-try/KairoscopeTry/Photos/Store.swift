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

/// What is on the line, in the app's own folder: one small file, and a tiny copy of each photo. Never the photo.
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
        guard let data = try? Data(contentsOf: file) else { return }
        guard let all = try? JSONDecoder().decode([Entry].self, from: data) else {
            // Never written over: what cannot be read is put aside.
            try? FileManager.default.moveItem(at: file, to: folder.appendingPathComponent("unread-\(Int(Date().timeIntervalSince1970)).json"))
            return
        }
        for entry in all {
            entries[entry.id] = entry
            if let data = try? Data(contentsOf: copy(entry.id)) { copies[entry.id] = UIImage(data: data)?.cgImage.map(Store.calm) }
        }
    }

    private func copy(_ id: String) -> URL { folder.appendingPathComponent(id + ".jpg") }

    func put(_ entry: Entry) { entries[entry.id] = entry }
    func show(_ image: CGImage, for id: String) { copies[id] = Store.calm(image) }

    /// Only what is in the library is written down. Anything else would be a photo that nobody can open.
    func save() {
        let all = entries.values.filter { $0.asset != nil }.sorted { $0.id < $1.id }
        guard let data = try? JSONEncoder().encode(all) else { return }
        try? data.write(to: file, options: .atomic)
    }
    func save(copy image: CGImage, for id: String) {
        try? UIImage(cgImage: image).jpegData(compressionQuality: 0.8)?.write(to: copy(id), options: .atomic)
    }
    func image(_ id: String) -> UIImage? {
        // As it is, and not as calm as on the line.
        UIImage(contentsOfFile: copy(id).path) ?? copies[id].map { UIImage(cgImage: $0) }
    }
    func remove(_ id: String) {
        entries[id] = nil
        copies[id] = nil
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
