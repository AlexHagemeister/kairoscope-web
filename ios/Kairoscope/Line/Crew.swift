import CoreGraphics
import Foundation

/// Several painters side by side, each with a strip of the same surface, since one alone is too slow for the disc
/// at 120 frames a second. The photos all lie in the lower half, so the line takes 4 too: with 2, one of them did most of the work. Each goes over everything, and what is outside of its strip costs it next to nothing.
final class Crew {
    private let painters: [Painter]
    private let space = CGColorSpace(name: CGColorSpace.sRGB)!

    init(_ count: Int, typefaces: Typefaces, photo: @escaping (String) -> CGImage?) {
        painters = (0..<count).map { _ in
            let painter = Painter(typefaces: typefaces)
            painter.photo = photo
            return painter
        }
    }

    var strings: [String] = [] { didSet { for painter in painters { painter.strings = strings } } }

    /// Into `memory`, over `ground`, as premultiplied 0xAARRGGBB. `scale` is how many px there are to a unit of the canvas.
    func draw(_ numbers: UnsafePointer<Double>, _ length: Int, into memory: UnsafeMutableRawPointer, width: Int, height: Int, bytesPerRow: Int, scale: CGFloat, ground: UInt32) {
        let rows = (height + painters.count - 1) / painters.count
        DispatchQueue.concurrentPerform(iterations: painters.count) { i in
            let (top, bottom) = (i * rows, min(height, (i + 1) * rows))
            guard top < bottom else { return }
            let strip = memory + top * bytesPerRow
            var color = ground
            memset_pattern4(strip, &color, (bottom - top) * bytesPerRow)
            guard let context = Painter.context(width, bottom - top, space, data: strip, bytesPerRow: bytesPerRow) else { return }
            context.translateBy(x: 0, y: CGFloat(-top))
            context.scaleBy(x: scale, y: scale)
            painters[i].draw(numbers, length, in: context)
        }
    }

    /// Images that none of them has shown for a while.
    func letGo() -> [Int] {
        let gone = Set(painters.flatMap { $0.letGo() })
        for painter in painters { painter.forget(gone) }
        return Array(gone)
    }
}
