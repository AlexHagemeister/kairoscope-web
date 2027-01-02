import CoreGraphics
import Foundation
import ImageIO
import Metal

/// A phone without one: the size of an iPhone 16, a clock that is ours, and fingers.
final class Bench {
    let core: Core
    let typefaces: Typefaces
    private let crew: Crew
    private let discCrew: Crew
    /// Crews of other sizes that draw the same frames, to compare how long they take and whether anything looks different.
    private var others: [(count: Int, crew: Crew, context: CGContext, ms: [Double], differs: Int, most: Int)] = []
    /// By the size of the crew, for every 64 rows of px, by how much one differed at most.
    private(set) var rows: [Int: [Int: Int]] = [:]
    func compare(_ counts: [Int]) {
        let held = held
        others = counts.map { ($0, Crew($0, typefaces: typefaces) { held.photos[$0] }, Painter.context(context.width, context.height, CGColorSpace(name: CGColorSpace.sRGB)!)!, [], 0, 0) }
    }
    func compared() -> [(count: Int, ms: Double, slowest: Double, differs: Int, most: Int)] { others.map { ($0.count, median($0.ms), worst($0.ms), $0.differs, $0.most) } }
    private func drawOthers(_ numbers: UnsafePointer<Double>, _ length: Int) {
        for i in others.indices {
            let (crew, to) = (others[i].crew, others[i].context)
            crew.strings = core.strings
            let began = Core.clock()
            crew.draw(numbers, length, into: to.data!, width: to.width, height: to.height, bytesPerRow: to.bytesPerRow, scale: scale, ground: 0xFF050403)
            others[i].ms.append(Core.clock() - began)
            let length = to.height * to.bytesPerRow
            guard memcmp(to.data!, others[0].context.data!, length) != 0 else { continue }
            others[i].differs += 1
            // By how much at most, of 255, and in which rows.
            let (a, b) = (to.data!.assumingMemoryBound(to: UInt8.self), others[0].context.data!.assumingMemoryBound(to: UInt8.self))
            for y in 0..<to.height where memcmp(a + y * to.bytesPerRow, b + y * to.bytesPerRow, to.bytesPerRow) != 0 {
                var most = 0
                for x in y * to.bytesPerRow..<(y + 1) * to.bytesPerRow { most = max(most, abs(Int(a[x]) - Int(b[x]))) }
                others[i].most = max(others[i].most, most)
                rows[others[i].count, default: [:]][y / 64 * 64, default: 0] = max(rows[others[i].count]?[y / 64 * 64] ?? 0, most)
            }
        }
    }
    private let held = Held()
    let size: CGSize
    let scale: CGFloat
    var told: [(String, String)] = []
    var clicks: [Int] = []
    var photos: [String: CGImage] { get { held.photos } set { held.photos = newValue } }
    private final class Held: @unchecked Sendable { var photos: [String: CGImage] = [:] }
    private(set) var coreMs: [Double] = []
    private(set) var drawMs: [Double] = []
    /// Both together, for each frame that drew something.
    private(set) var frameMs: [Double] = []
    let context: CGContext
    /// The light at the beginning, which Canvas.swift has under the line. Nil as long as there is none.
    private(set) var light: Light?
    private(set) var kit: Light.Kit?
    private lazy var under: MTLTexture = {
        let about = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: Light.format, width: context.width, height: context.height, mipmapped: false)
        about.usage = [.renderTarget, .shaderRead]
        about.storageMode = .shared
        return kit!.device.makeTexture(descriptor: about)!
    }()
    /// What the graphics chip took for it, and what it cost the thread that asked for it.
    private(set) var lightMs: [Double] = []
    private(set) var askMs: [Double] = []
    /// As soon as the core says that it will be needed, or not at all.
    var hasLight = true
    private func drawLight() {
        guard let kit else { return }
        let began = Core.clock()
        core.light { numbers in
            guard Light.shows(numbers) else { return light = nil }
            if light == nil { light = Light(kit) }
            light!.take(numbers)
            let commands = kit.queue.makeCommandBuffer()!
            light!.draw(into: under, line: size.height / 2, scale: scale, ground: 0xFF050403, with: commands)
            commands.commit()
            commands.waitUntilScheduled()
            askMs.append(Core.clock() - began)
            commands.waitUntilCompleted()
            lightMs.append((commands.gpuEndTime - commands.gpuStartTime) * 1000)
        }
    }
    private(set) var discContext: CGContext?

    init(script: URL, fonts: URL, size: CGSize = CGSize(width: 393, height: 852), scale: CGFloat = 3) throws {
        typefaces = Typefaces(folder: fonts)
        core = try Core(script: script, typefaces: typefaces)
        let held = held
        // As many as the app has (LineView).
        crew = Crew(4, typefaces: typefaces) { held.photos[$0] }
        discCrew = Crew(4, typefaces: typefaces) { held.photos[$0] }
        (self.size, self.scale) = (size, scale)
        context = Painter.context(Int(size.width * scale), Int(size.height * scale), CGColorSpace(name: CGColorSpace.sRGB)!)!
        core.sizeOf = { [unowned self] in photos[$0].map { ($0.width, $0.height) } ?? (0, 0) }
        core.onTell = { [unowned self] in
            told.append(($0, $1))
            guard $0 == "light", hasLight else { return }
            kit = try? Light.Kit(tables: script.deletingLastPathComponent().appendingPathComponent("light.bin"))
            if kit != nil { core.call("lights", true) }
        }
        core.onClick = { [unowned self] ring, _, _ in clicks.append(ring) }
        let began = Core.clock()
        // With the rows of the time in view and of its name, as the app has them.
        let row = { (top: Double, high: Double) in ["left": 0, "right": size.width, "top": top, "bottom": top + high] }
        core.call("resize", size.width, size.height, 190, 120, [row(122, 18), row(152, 24)])
        resizeMs = Core.clock() - began
    }
    /// History is laid out in it, all at once.
    private(set) var resizeMs = 0.0

    /// Time here is the Mac's own, since the core reads the clock.
    func run(_ seconds: Double, each: (() -> Void)? = nil) {
        let end = Core.clock() + seconds * 1000
        while Core.clock() < end {
            let began = Core.clock()
            let has = core.frame(at: began)
            core.readStrings()
            crew.strings = core.strings
            discCrew.strings = core.strings
            let asked = Core.clock()
            coreMs.append(asked - began)
            if has & 4 != 0 { drawLight() }
            let lit = Core.clock()
            var drew = lit
            if has & 1 != 0 {
                core.drawn(1) { numbers, length, _ in
                    crew.draw(numbers, length, into: context.data!, width: context.width, height: context.height, bytesPerRow: context.bytesPerRow, scale: scale, ground: light == nil ? 0xFF050403 : 0)
                    drew = Core.clock()
                    drawOthers(numbers, length)
                }
                drawMs.append(drew - lit)
                frameMs.append(drew - lit + asked - began)
            }
            if has & 2 != 0 { drawDisc() }
            each?()
            // Not asleep: the Mac would slow down meanwhile, and the same frame then takes 2 times as long or not, by chance.
            while Core.clock() - began < 1000 / 120 {}
        }
    }

    private(set) var discMs: [Double] = []
    func openDisc(_ size: CGSize) {
        discContext = Painter.context(Int(size.width * scale), Int(size.height * scale), CGColorSpace(name: CGColorSpace.sRGB)!)
        core.call("openDisc", size.width, size.height, scale)
    }
    private func drawDisc() {
        guard let discContext else { return }
        let began = Core.clock()
        core.drawn(2) { numbers, length, _ in
            discCrew.draw(numbers, length, into: discContext.data!, width: discContext.width, height: discContext.height, bytesPerRow: discContext.bytesPerRow, scale: 1, ground: 0)
        }
        discMs.append(Core.clock() - began)
    }

    func touch(_ kind: Int, _ x: Double, _ y: Double, id: Int = 1, first: Bool = true) {
        core.call("touch", kind, id, x, y, Core.clock(), first, false)
    }
    func tap(_ x: Double, _ y: Double) {
        touch(0, x, y)
        run(0.05)
        touch(2, x, y)
    }
    func drag(from: CGPoint, to: CGPoint, seconds: Double = 0.3, turning: Bool = false) {
        let put = { (kind: Int, p: CGPoint) in
            if turning { self.core.call("turn", kind, 1, p.x, p.y, Core.clock()) } else { self.touch(kind, p.x, p.y) }
        }
        put(0, from)
        let began = Core.clock()
        run(seconds) {
            let t = min(1, (Core.clock() - began) / (seconds * 1000))
            put(1, CGPoint(x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t))
        }
        put(2, to)
    }

    /// Two fingers, over and over, until all of time is there, or back to the second.
    func zoomThroughTime(out: Bool) {
        for _ in 0..<(out ? 20 : 22) {
            let (x, y, near, far) = (size.width / 2, size.height * 0.7, 20.0, 190.0)
            let put = { (kind: Int, apart: Double) in
                for (id, side) in [(1, -1.0), (2, 1.0)] { self.touch(kind, x + side * apart, y, id: id, first: id == 1) }
            }
            put(0, out ? far : near)
            let began = Core.clock()
            run(0.45) {
                let t = min(1, (Core.clock() - began) / 450)
                put(1, (out ? far : near) * pow(out ? near / far : far / near, t))
            }
            put(2, out ? near : far)
            run(0.1)
        }
    }

    /// Two fingers around the light in the widest view, over and over. It holds on to them, until the first second is there.
    func zoomIntoTheLight() {
        for _ in 0..<20 {
            let put = { (kind: Int, apart: Double) in
                for (id, side) in [(1, -1.0), (2, 1.0)] { self.touch(kind, 76 + side * apart, self.size.height * 0.6, id: id, first: id == 1) }
            }
            put(0, 10)
            let began = Core.clock()
            run(0.45) { put(1, 10 * pow(7, min(1, (Core.clock() - began) / 450))) }
            put(2, 70)
            run(0.1)
        }
    }

    func last(_ what: String) -> String? { told.last { $0.0 == what }?.1 }
    func clearTimes() { (coreMs, drawMs, discMs, frameMs, lightMs, askMs) = ([], [], [], [], [], []) }

    func write(_ name: String, to folder: URL, disc: Bool = false) {
        guard let image = (disc ? discContext! : context).makeImage(),
              let ground = Painter.context(image.width, image.height, CGColorSpace(name: CGColorSpace.sRGB)!) else { return }
        ground.setFillColor(CGColor(srgbRed: 5 / 255, green: 4 / 255, blue: 3 / 255, alpha: 1))
        let all = CGRect(x: 0, y: 0, width: image.width, height: image.height)
        ground.fill(all)
        ground.translateBy(x: 0, y: all.height)
        ground.scaleBy(x: 1, y: -1)
        if !disc, light != nil {
            let beneath = Painter.context(image.width, image.height, CGColorSpace(name: CGColorSpace.sRGB)!)!
            under.getBytes(beneath.data!, bytesPerRow: beneath.bytesPerRow, from: MTLRegionMake2D(0, 0, image.width, image.height), mipmapLevel: 0)
            ground.draw(beneath.makeImage()!, in: all)
        }
        ground.draw(image, in: all)
        let file = CGImageDestinationCreateWithURL(folder.appendingPathComponent(name + ".png") as CFURL, "public.png" as CFString, 1, nil)!
        CGImageDestinationAddImage(file, ground.makeImage()!, nil)
        CGImageDestinationFinalize(file)
    }
}

func median(_ all: [Double]) -> Double { all.isEmpty ? 0 : all.sorted()[all.count / 2] }
func worst(_ all: [Double]) -> Double { all.isEmpty ? 0 : all.sorted()[Int(Double(all.count - 1) * 0.99)] }
