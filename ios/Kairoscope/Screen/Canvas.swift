import IOSurface
import Metal
import QuartzCore
import UIKit

/// A view that shows what a crew of painters drew. Three surfaces take turns, so none is drawn on while the screen shows it.
final class Canvas: UIView {
    private let crew: Crew
    private let ground: UInt32
    /// Beside the main thread, a frame later. For what takes too long to wait for.
    private let isAside: Bool
    private let queue = DispatchQueue(label: "canvas", qos: .userInteractive)
    private var isBusy = false
    private var surfaces: [IOSurface] = []
    private var turn = 0
    private var last: [Double] = []
    /// What is drawn, and under it the light at the beginning, which is only there while there is one.
    private let picture = CALayer()
    private var light: (light: Light, kit: Light.Kit)?
    private var under: CAMetalLayer?
    /// It is not on the screen yet as the core said it last.
    private var owes = false
    /// A drawable can be waited for up to a second. Where none came, the line does not wait again in every frame.
    private var asksAgain = 0.0
    private var hasFailed = false
    /// Nothing of it was drawn since the light came or went.
    private var isStale = false
    #if DEBUG
    /// Ms that the last drawing took.
    private(set) var spent = 0.0
    /// And what the light cost the main thread in this frame, but for the wait until the screen had room for it.
    private(set) var lit = 0.0
    private(set) var waited = 0.0
    #endif
    /// A finger: 0 came down, 1 moved, 2 lifted, 3 was taken away. Where it is in the window, and whether it is the first.
    var onTouch: ((_ kind: Int, _ id: Int, _ at: CGPoint, _ time: Double, _ isFirst: Bool) -> Void)?
    private var fingers: [ObjectIdentifier: (id: Int, isFirst: Bool)] = [:]
    private var count = 0

    init(crew: Crew, ground: UInt32, aside: Bool) {
        (self.crew, self.ground, isAside) = (crew, ground, aside)
        super.init(frame: .zero)
        isOpaque = ground >> 24 == 255
        picture.contentsGravity = .resize
        picture.isOpaque = isOpaque
        layer.addSublayer(picture)
        isMultipleTouchEnabled = true
    }
    required init?(coder: NSCoder) { fatalError() }

    /// Whether it can draw now. Until then the numbers stay with the core, which sends an image in them only once.
    func isReady() -> Bool {
        let (width, height) = (Int((bounds.width * traitCollection.displayScale).rounded()), Int((bounds.height * traitCollection.displayScale).rounded()))
        guard !isBusy, width > 0, height > 0 else { return false }
        if surfaces.first?.width != width || surfaces.first?.height != height {
            surfaces = (0..<3).compactMap { _ in Canvas.surface(width, height) }
            last = []
        }
        return !surfaces.isEmpty
    }
    /// Only when it is ready. Takes the numbers along, which may be gone by the time they are drawn. `scale` is px for a unit of the canvas.
    func draw(_ numbers: UnsafePointer<Double>, _ length: Int, strings: [String], scale: CGFloat) {
        // Nothing has changed, as far out where a minute is no px.
        let isSame = !isStale && length == last.count && last.withUnsafeBufferPointer { memcmp($0.baseAddress!, numbers, length * 8) == 0 }
        if isSame && length > 0 { return }
        isStale = false
        // Over the light one sees through it, and the ground is under both.
        let ground = light == nil ? ground : 0
        last = Array(UnsafeBufferPointer(start: numbers, count: length))
        turn = (turn + 1) % surfaces.count
        if surfaces[turn].isInUse { turn = (turn + 1) % surfaces.count }
        let surface = surfaces[turn]
        crew.strings = strings
        if isAside {
            isBusy = true
            let mine = last
            queue.async { [crew] in
                #if DEBUG
                let began = CACurrentMediaTime()
                #endif
                mine.withUnsafeBufferPointer { Canvas.paint($0.baseAddress!, length, crew, surface, scale, ground) }
                #if DEBUG
                let took = CACurrentMediaTime() - began
                #endif
                DispatchQueue.main.async {
                    self.isBusy = false
                    #if DEBUG
                    self.spent = took * 1000
                    #endif
                    self.show(surface)
                }
            }
        } else {
            #if DEBUG
            let began = CACurrentMediaTime()
            #endif
            Canvas.paint(numbers, length, crew, surface, scale, ground)
            #if DEBUG
            spent = (CACurrentMediaTime() - began) * 1000
            #endif
            show(surface)
        }
    }

    private func show(_ surface: IOSurface) {
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        picture.contents = surface
        picture.isOpaque = light == nil && isOpaque
        CATransaction.commit()
    }
    override func layoutSubviews() {
        super.layoutSubviews()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        picture.frame = bounds
        CATransaction.commit()
    }

    /// The light at the beginning, as the core says it. It is drawn in the next `drawLight`.
    func lit(_ numbers: UnsafeBufferPointer<Float>, with kit: Light.Kit) {
        guard Light.shows(numbers) else {
            // Its memory goes with it. The ground is a part of what is drawn again.
            dropLight()
            (light, owes, isStale) = (nil, false, true)
            return
        }
        if light == nil { (light, isStale) = ((Light(kit), kit), true) }
        light?.light.take(numbers)
        owes = true
    }

    /// In every frame before `draw`, and in the same transaction, so both are on the screen at once. What could not be drawn is owed,
    /// and is drawn in the next one: the core says a light that rests only once.
    func drawLight() {
        #if DEBUG
        (lit, waited) = (0, 0)
        #endif
        if owes, CACurrentMediaTime() >= asksAgain { owes = !presentLight() }
    }
    /// The app has left the screen, and what the light takes there can go: some 28 MB. The numbers and the squares stay.
    func dropLight() {
        under?.removeFromSuperlayer()
        under = nil
        owes = light != nil
    }
    /// It is back, or what the chip was asked for failed.
    func owesLight() {
        asksAgain = 0
        light?.light.again()
        owes = light != nil
    }

    /// Whether it is on its way to the screen.
    private func presentLight() -> Bool {
        guard let (light, kit) = light else { return true }
        #if DEBUG
        let began = CACurrentMediaTime()
        defer { lit = (CACurrentMediaTime() - began) * 1000 - waited }
        #endif
        let under = under ?? layerForLight(kit)
        // On whole px, as far as it reaches.
        let scale = traitCollection.displayScale
        let top = ((bounds.midY - light.reach) * scale).rounded(.down) / scale
        let size = CGSize(width: (bounds.width * scale).rounded(), height: ((2 * light.reach + 1) * scale).rounded(.up))
        if under.drawableSize != size { under.drawableSize = size }
        under.frame = CGRect(x: 0, y: top, width: bounds.width, height: size.height / scale)
        under.contentsScale = scale
        #if DEBUG
        #endif
        let asked = CACurrentMediaTime()
        let drawable = under.nextDrawable()
        #if DEBUG
        waited = (CACurrentMediaTime() - asked) * 1000
        #endif
        if drawable == nil, CACurrentMediaTime() - asked > 0.1 { asksAgain = CACurrentMediaTime() + 0.5 }
        guard let drawable, let commands = kit.queue.makeCommandBuffer() else { return false }
        let isWhole = light.draw(into: drawable.texture, line: bounds.midY - top, scale: scale, ground: ground, with: commands)
        commands.addCompletedHandler { [weak self] done in
            guard done.status == .error else { return }
            let why = "\(done.error.map { "\($0)" } ?? "?")"
            DispatchQueue.main.async { self?.lightFailed(why) }
        }
        commands.commit()
        commands.waitUntilScheduled()
        drawable.present()
        return isWhole
    }
    private func layerForLight(_ kit: Light.Kit) -> CAMetalLayer {
        let under = CAMetalLayer()
        under.device = kit.device
        under.pixelFormat = Light.format
        under.colorspace = CGColorSpace(name: CGColorSpace.sRGB)
        under.isOpaque = true
        // It moves with the ruler, and not a frame after it.
        under.presentsWithTransaction = true
        layer.insertSublayer(under, below: picture)
        backgroundColor = UIColor(red: CGFloat((ground >> 16) & 255) / 255, green: CGFloat((ground >> 8) & 255) / 255, blue: CGFloat(ground & 255) / 255, alpha: 1)
        self.under = under
        return under
    }
    private func lightFailed(_ why: String) {
        // It may fail in every frame, and is said once.
        if !hasFailed { NSLog("The light was not drawn: \(why)") }
        hasFailed = true
        owesLight()
    }

    private func hear(_ touches: Set<UITouch>, _ kind: Int) {
        guard let onTouch else { return }
        for touch in touches.sorted(by: { $0.timestamp < $1.timestamp }) {
            let key = ObjectIdentifier(touch)
            if kind == 0 {
                count += 1
                fingers[key] = (count, fingers.isEmpty)
            }
            guard let (id, isFirst) = fingers[key] else { continue }
            if kind >= 2 { fingers[key] = nil }
            onTouch(kind, id, touch.location(in: nil), touch.timestamp * 1000, isFirst)
        }
    }
    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) { hear(touches, 0) }
    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) { hear(touches, 1) }
    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) { hear(touches, 2) }
    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) { hear(touches, 3) }

    /// Images the painters let go of, for the core to send again.
    func letGo() -> [Int] { isBusy ? [] : crew.letGo() }

    private static func paint(_ numbers: UnsafePointer<Double>, _ length: Int, _ crew: Crew, _ surface: IOSurface, _ scale: CGFloat, _ ground: UInt32) {
        surface.lock(options: [], seed: nil)
        crew.draw(numbers, length, into: surface.baseAddress, width: surface.width, height: surface.height, bytesPerRow: surface.bytesPerRow, scale: scale, ground: ground)
        surface.unlock(options: [], seed: nil)
    }

    private static func surface(_ width: Int, _ height: Int) -> IOSurface? {
        let surface = IOSurface(properties: [.width: width, .height: height, .bytesPerElement: 4, .pixelFormat: 0x4247_5241 /* BGRA */])
        if let surface, let space = CGColorSpace(name: CGColorSpace.sRGB)?.copyPropertyList() {
            IOSurfaceSetValue(unsafeBitCast(surface, to: IOSurfaceRef.self), "IOSurfaceColorSpace" as CFString, space)
        }
        return surface
    }
}
