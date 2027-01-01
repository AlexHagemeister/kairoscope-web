import CoreGraphics
import CoreText
import Foundation

/// Draws what core/recorder.ts wrote down. One painter for each surface, used from one thread at a time.
final class Painter {
    /// Words and fonts by number. They come from the same table as the numbers.
    var strings: [String] = []
    /// A photo's small copy.
    var photo: (String) -> CGImage? = { _ in nil }

    private let typefaces: Typefaces
    private let space = CGColorSpace(name: CGColorSpace.sRGB)!
    private struct Words { let line: CTLine; let width: CGFloat }
    private struct Key: Hashable { let text: Int; let face: Int }
    private var words: [Key: Words] = [:]
    private var images: [Int: (image: CGImage, seen: Int)] = [:]
    private var frame = 0

    init(typefaces: Typefaces) { self.typefaces = typefaces }

    private var at: UnsafePointer<Double>!
    private func next() -> CGFloat { defer { at += 1 }; return CGFloat(at.pointee) }
    private func count() -> Int { defer { at += 1 }; return Int(at.pointee) }

    /// `context` has its origin at the top left, and one unit is one of the canvas's.
    func draw(_ from: UnsafePointer<Double>, _ length: Int, in context: CGContext) {
        frame += 1
        at = from
        context.saveGState()
        run(until: from + length, in: context)
        context.restoreGState()
    }

    /// Images that nothing has shown for a while go, and are sent again when they are wanted.
    func letGo() -> [Int] {
        guard images.count > 900 else { return [] }
        let old = images.filter { $0.value.seen < frame - 240 }.map(\.key)
        for id in old { images[id] = nil }
        return old
    }

    func forget(_ ids: Set<Int>) {
        for id in ids { images[id] = nil }
    }

    private func run(until end: UnsafePointer<Double>, in context: CGContext) {
        let base = context.ctm
        while at < end {
            switch count() {
            case 1: context.saveGState()
            case 2: context.restoreGState()
            case 3: context.concatenate(transform())
            case 4:
                let to = transform()
                context.concatenate(context.ctm.inverted())
                context.concatenate(to.concatenating(base))
            case 5:
                path(in: context)
                paint(in: context)
            case 6:
                path(in: context)
                context.setLineWidth(next())
                context.setLineCap(count() == 1 ? .round : .butt)
                stroke(in: context)
            case 7:
                path(in: context)
                context.clip()
            case 8: text(in: context)
            case 9: image(in: context)
            case 10: photo(in: context)
            case 11: define()
            default:
                assertionFailure("Painter and recorder.ts do not agree")
                return
            }
        }
    }

    private func transform() -> CGAffineTransform {
        CGAffineTransform(a: next(), b: next(), c: next(), d: next(), tx: next(), ty: next())
    }

    private func path(in context: CGContext) {
        let end = count()
        let stop = at + end
        context.beginPath()
        while at < stop {
            switch count() {
            case 0: context.move(to: CGPoint(x: next(), y: next()))
            case 1: context.addLine(to: CGPoint(x: next(), y: next()))
            case 2:
                let (x, y, r, a, b, back) = (next(), next(), next(), next(), next(), count())
                // A canvas draws all of a circle where CoreGraphics takes away what is more than one turn.
                if abs(b - a) >= 2 * .pi { context.addEllipse(in: CGRect(x: x - r, y: y - r, width: 2 * r, height: 2 * r)) }
                else { context.addArc(center: CGPoint(x: x, y: y), radius: r, startAngle: a, endAngle: b, clockwise: back == 1) }
            case 3: context.addRect(CGRect(x: next(), y: next(), width: next(), height: next()))
            default:
                let box = CGRect(x: next(), y: next(), width: max(0, next()), height: max(0, next()))
                let radius = min(next(), box.width / 2, box.height / 2)
                context.addPath(CGPath(roundedRect: box, cornerWidth: radius, cornerHeight: radius, transform: nil))
            }
        }
    }

    private func solid() -> CGColor {
        CGColor(colorSpace: space, components: [next(), next(), next(), next()])!
    }

    private func stroke(in context: CGContext) {
        if at.pointee == 0 {
            at += 1
            context.setStrokeColor(solid())
            context.strokePath()
        } else {
            context.replacePathWithStrokedPath()
            paint(in: context)
        }
    }

    private func paint(in context: CGContext) {
        let kind = count()
        if kind == 0 {
            context.setFillColor(solid())
            context.fillPath()
            return
        }
        let alpha = next()
        let from = (0..<[0, 4, 6, 3][kind]).map { _ in next() }
        var places: [CGFloat] = []
        var colors: [CGFloat] = []
        for _ in 0..<count() {
            places.append(next())
            for _ in 0..<4 { colors.append(next()) }
        }
        guard alpha > 0, isHere(context.boundingBoxOfPath, in: context), let gradient = CGGradient(colorSpace: space, colorComponents: colors, locations: places, count: places.count) else { return context.beginPath() }
        context.saveGState()
        context.clip()
        context.setAlpha(alpha)
        let all: CGGradientDrawingOptions = [.drawsBeforeStartLocation, .drawsAfterEndLocation]
        switch kind {
        case 1: context.drawLinearGradient(gradient, start: CGPoint(x: from[0], y: from[1]), end: CGPoint(x: from[2], y: from[3]), options: all)
        case 2: context.drawRadialGradient(gradient, startCenter: CGPoint(x: from[0], y: from[1]), startRadius: from[2], endCenter: CGPoint(x: from[3], y: from[4]), endRadius: from[5], options: all)
        default: CGContextDrawConicGradient(context, gradient, CGPoint(x: from[1], y: from[2]), from[0])
        }
        context.restoreGState()
    }

    private func text(in context: CGContext) {
        let (text, face, isCentered) = (count(), count(), count() == 1)
        let (x, y) = (next(), next())
        let size = fontSize(face)
        // Its letters reach no higher or lower than this, and how far to the side does not matter, unless they are turned as on the disc.
        guard abs(context.ctm.b) > 0.01 || isHere(CGRect(x: x, y: y - 1.2 * size, width: 0, height: 1.7 * size), in: context) else {
            at += 4
            return
        }
        context.setFillColor(solid())
        let key = Key(text: text, face: face)
        let shown: Words
        if let known = words[key] { shown = known } else {
            let line = Typefaces.line(strings[text], typefaces.font(css: strings[face]))
            shown = Words(line: line, width: CTLineGetTypographicBounds(line, nil, nil, nil))
            if words.count > 2000 { words.removeAll() }
            words[key] = shown
        }
        context.textMatrix = CGAffineTransform(scaleX: 1, y: -1)
        context.textPosition = CGPoint(x: isCentered ? x - shown.width / 2 : x, y: y)
        CTLineDraw(shown.line, context)
    }

    /// Whether any of it is on the strip that this painter has, as far up or down as it reaches. Each goes over everything, and
    /// CoreGraphics works out letters and gradients before it finds that they are outside.
    private func isHere(_ box: CGRect, in context: CGContext) -> Bool {
        let to = box.applying(context.ctm)
        return to.maxY > -1 && to.minY < CGFloat(context.height) + 1
    }
    private var sizes: [Int: CGFloat] = [:]
    private func fontSize(_ face: Int) -> CGFloat {
        if let size = sizes[face] { return size }
        let size = CTFontGetSize(typefaces.font(css: strings[face]))
        sizes[face] = size
        return size
    }

    private func put(_ image: CGImage, in box: CGRect, _ alpha: CGFloat, _ context: CGContext) {
        context.saveGState()
        context.setAlpha(alpha)
        context.translateBy(x: box.minX, y: box.maxY)
        context.scaleBy(x: 1, y: -1)
        context.draw(image, in: CGRect(origin: .zero, size: box.size))
        context.restoreGState()
    }

    private func image(in context: CGContext) {
        let id = count()
        _ = (next(), next(), next(), next()) // It is always all of it.
        let box = CGRect(x: next(), y: next(), width: next(), height: next())
        let alpha = next()
        guard let (image, _) = images[id] else { return }
        images[id]!.seen = frame
        // The metal of the disc lies there as it is, px on px, and then there is nothing to work out between them.
        let isLevel = context.ctm.b == 0 && context.ctm.c == 0 && context.convertToDeviceSpace(box).width == CGFloat(image.width)
        if isLevel { context.interpolationQuality = .none }
        put(image, in: box, alpha, context)
        if isLevel { context.interpolationQuality = .medium }
    }

    private func photo(in context: CGContext) {
        let id = strings[count()]
        let cut = CGRect(x: next(), y: next(), width: next(), height: next())
        let box = CGRect(x: next(), y: next(), width: next(), height: next())
        let alpha = next()
        guard isHere(box, in: context), let whole = photo(id) else { return }
        // All of it is drawn, and the edge that is cut is outside of the clip that is set already.
        let scale = box.width / cut.width
        put(whole, in: CGRect(x: box.minX - cut.minX * scale, y: box.minY - cut.minY * scale, width: CGFloat(whole.width) * scale, height: CGFloat(whole.height) * scale), alpha, context)
    }

    private func define() {
        let (id, width, height) = (count(), count(), count())
        let length = count()
        let end = at + length
        defer { at = end }
        guard width > 0, height > 0, let context = Painter.context(width, height, space) else { return }
        run(until: end, in: context)
        if let image = context.makeImage() { images[id] = (image, frame) }
    }

    /// Its origin is at the top left, as a canvas's is.
    static func context(_ width: Int, _ height: Int, _ space: CGColorSpace, data: UnsafeMutableRawPointer? = nil, bytesPerRow: Int = 0) -> CGContext? {
        let context = CGContext(data: data, width: width, height: height, bitsPerComponent: 8, bytesPerRow: bytesPerRow, space: space,
                                bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
        context?.translateBy(x: 0, y: CGFloat(height))
        context?.scaleBy(x: 1, y: -1)
        // Words grow with the zoom, and would hop from one whole px to the next.
        context?.setAllowsFontSubpixelPositioning(true)
        context?.setShouldSubpixelPositionFonts(true)
        context?.setAllowsFontSubpixelQuantization(false)
        context?.setShouldSubpixelQuantizeFonts(false)
        context?.setShouldSmoothFonts(false)
        context?.interpolationQuality = .medium
        return context
    }
}
