import IOSurface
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
    /// Ms that the last drawing took.
    private(set) var spent = 0.0
    /// A finger: 0 came down, 1 moved, 2 lifted, 3 was taken away. Where it is in the window, and whether it is the first.
    var onTouch: ((_ kind: Int, _ id: Int, _ at: CGPoint, _ time: Double, _ isFirst: Bool) -> Void)?
    private var fingers: [ObjectIdentifier: (id: Int, isFirst: Bool)] = [:]
    private var count = 0
    /// What was asked for while it was busy still has to be drawn.
    private(set) var isBehind = false

    init(crew: Crew, ground: UInt32, aside: Bool) {
        (self.crew, self.ground, isAside) = (crew, ground, aside)
        super.init(frame: .zero)
        isOpaque = ground >> 24 == 255
        layer.contentsGravity = .resize
        isMultipleTouchEnabled = true
    }
    required init?(coder: NSCoder) { fatalError() }

    /// Takes the numbers along, which may be gone by the time they are drawn. `scale` is px for a unit of the canvas.
    func draw(_ numbers: UnsafePointer<Double>, _ length: Int, strings: [String], scale: CGFloat) {
        let (width, height) = (Int((bounds.width * traitCollection.displayScale).rounded()), Int((bounds.height * traitCollection.displayScale).rounded()))
        guard width > 0, height > 0 else { return }
        if surfaces.first?.width != width || surfaces.first?.height != height {
            guard !isBusy else { return isBehind = true }
            surfaces = (0..<3).compactMap { _ in Canvas.surface(width, height) }
            last = []
        }
        guard !surfaces.isEmpty else { return }
        // Nothing has changed, as far out where a minute is no px.
        let isSame = length == last.count && last.withUnsafeBufferPointer { memcmp($0.baseAddress!, numbers, length * 8) == 0 }
        if isSame && length > 0 { return }
        guard !isBusy else { return isBehind = true }
        isBehind = false
        last = Array(UnsafeBufferPointer(start: numbers, count: length))
        turn = (turn + 1) % surfaces.count
        if surfaces[turn].isInUse { turn = (turn + 1) % surfaces.count }
        let surface = surfaces[turn]
        crew.strings = strings
        if isAside {
            isBusy = true
            let mine = last
            queue.async { [crew, ground] in
                let began = CACurrentMediaTime()
                mine.withUnsafeBufferPointer { Canvas.paint($0.baseAddress!, length, crew, surface, scale, ground) }
                let took = CACurrentMediaTime() - began
                DispatchQueue.main.async {
                    self.isBusy = false
                    self.show(surface, took)
                }
            }
        } else {
            let began = CACurrentMediaTime()
            Canvas.paint(numbers, length, crew, surface, scale, ground)
            show(surface, CACurrentMediaTime() - began)
        }
    }

    private func show(_ surface: IOSurface, _ took: Double) {
        spent = took * 1000
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        layer.contents = surface
        CATransaction.commit()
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
