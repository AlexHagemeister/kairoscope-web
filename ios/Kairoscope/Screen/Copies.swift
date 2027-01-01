import CoreGraphics
import Foundation

/// The small copies as the line draws them, in memory. One is read when the line first wants it, beside the main thread, so the
/// app opens as quickly with a thousand photos as with none. The painters read them from their own threads.
final class Copies: @unchecked Sendable {
    private let store: Store
    private let lock = NSLock()
    private var all: [String: CGImage] = [:]
    private var asked: Set<String> = []
    /// Those that are not on this phone, and when the line last wanted each.
    private var missing: [String: Double] = [:]
    /// One was wanted that is not here. Comes from any thread.
    var onMissing: @Sendable () -> Void = {}
    private let reading = DispatchQueue(label: "copies", qos: .userInitiated)
    /// In px. On the line none is drawn larger than about 90 points.
    private static let longest = 360
    /// How many bytes of them stay when they are off the screen.
    static let most = 45_000_000

    init(_ store: Store) { self.store = store }

    subscript(id: String) -> CGImage? { lock.withLock { all[id] } }
    var bytes: Int { lock.withLock { all.values.reduce(0) { $0 + $1.bytesPerRow * $1.height } } }
    /// Lets go of these, one after another, until there are no more than `most` bytes. Gives which.
    func thin(_ unseen: [String], to most: Int) -> [String] {
        var (left, gone) = (bytes, [String]())
        for id in unseen where left > most {
            left -= self[id].map { $0.bytesPerRow * $0.height } ?? 0
            gone.append(id)
        }
        forget(gone)
        return gone
    }

    /// For how long one that is not wanted any more counts as on the screen, in seconds. The line wants what it shows in every frame.
    private static let lately = 0.5
    /// Those that the line shows now, or is about to, and that are not here.
    func wanted() -> [String] {
        let now = Core.clock() / 1000
        return lock.withLock { missing.filter { now - $0.value < Copies.lately }.keys.sorted() }
    }
    /// Nobody has it, for now.
    func giveUp(_ ids: [String]) { lock.withLock { for id in ids { missing[id] = nil } } }

    /// Nothing while there is none, and then it is on its way.
    func size(_ id: String) -> (Int, Int) {
        let now = Core.clock() / 1000
        let (image, isNew, isBack) = lock.withLock {
            let last = missing[id]
            if last != nil { missing[id] = now }
            return (all[id], asked.insert(id).inserted, last.map { now - $0 >= Copies.lately } ?? false)
        }
        if let image { return (image.width, image.height) }
        if isBack { onMissing() }
        if isNew {
            reading.async { [self] in
                let image: CGImage
                do {
                    guard let one = try store.copy(of: id, longest: Copies.longest) else {
                        lock.withLock { missing[id] = Core.clock() / 1000 }
                        return onMissing()
                    }
                    image = Copies.calm(one)
                    store.touch(copyOf: id)
                } catch { return NSLog("A small copy could not be read just now") }
                // One that came from the camera meanwhile is newer.
                lock.withLock { if all[id] == nil && asked.contains(id) { all[id] = image } }
            }
        }
        return (0, 0)
    }
    func show(_ image: CGImage, for id: String) {
        let calm = Copies.calm(image)
        lock.withLock {
            all[id] = calm
            missing[id] = nil
            _ = asked.insert(id)
        }
    }
    /// The same photos under other IDs, so that none has to be read again.
    func rename(_ ids: [String: String]) {
        lock.withLock {
            for (old, new) in ids {
                if let image = all.removeValue(forKey: old), all[new] == nil { all[new] = image; asked.insert(new) }
                asked.remove(old)
                missing[old] = nil
            }
        }
    }
    func forget(_ ids: [String]) {
        lock.withLock {
            for id in ids {
                all[id] = nil
                asked.remove(id)
                missing[id] = nil
            }
        }
    }

    /// One brighter than this on the whole is held down to it, or a page of paper would outshine the dot (pictures.ts).
    private static let brightest = 0.72
    private static func calm(_ image: CGImage) -> CGImage {
        let space = CGColorSpace(name: CGColorSpace.sRGB)!
        let scale = min(1, Double(longest) / Double(max(image.width, image.height)))
        let (width, height) = (max(1, Int((Double(image.width) * scale).rounded())), max(1, Int((Double(image.height) * scale).rounded())))
        guard let small = Painter.context(8, 8, space), let whole = Painter.context(width, height, space) else { return image }
        small.draw(image, in: CGRect(x: 0, y: 0, width: 8, height: 8))
        let bytes = small.data!.assumingMemoryBound(to: UInt8.self)
        var sum = 0
        for i in 0..<(8 * small.bytesPerRow) where i % 4 != 3 && i % small.bytesPerRow < 32 { sum += Int(bytes[i]) }
        let bright = Double(sum) / (64 * 3 * 255)
        // Drawn once into what the painters draw on, so that they only have to copy.
        let all = CGRect(x: 0, y: 0, width: width, height: height)
        whole.interpolationQuality = .high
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
