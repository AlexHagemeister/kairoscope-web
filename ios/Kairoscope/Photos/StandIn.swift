#if targetEnvironment(simulator)
import Photos
import UIKit

/// STAND-IN. A simulator has no camera, so this draws something to look at and to shoot. It is in no build for a phone.
final class StandIn: Eye {
    let view: UIView = UIImageView()
    var onSees: (Bool) -> Void = { _ in }
    var onCannot: (String, Bool) -> Void = { _, _ in }
    private var isBack = true
    private var factor: CGFloat = 1
    /// No two pictures are the same file, also after a new start: the same file is the same photo, and would be there once.
    private var taken = Int.random(in: 0..<100_000)
    private var isOpen = false

    /// How long a photo takes. Another number shows what a slow one does: SIMCTL_CHILD_SHOT_SECONDS=2 xcrun simctl launch …
    private static let seconds = Double(ProcessInfo.processInfo.environment["SHOT_SECONDS"] ?? "") ?? 0.3
    /// How long one from the library takes, as from iCloud.
    static let bringing = Double(ProcessInfo.processInfo.environment["BRING_SECONDS"] ?? "") ?? 0
    /// How long the library takes, and how often it fails first.
    private static let library = Double(ProcessInfo.processInfo.environment["LIBRARY_SECONDS"] ?? "") ?? 0
    private static var fails = Int(ProcessInfo.processInfo.environment["LIBRARY_FAILS"] ?? "") ?? 0
    /// As if they had said no to the camera: CAMERA_DENIED=1.
    private static let isDenied = ProcessInfo.processInfo.environment["CAMERA_DENIED"] != nil
    /// As if they had marked that many in the library, the newest first, and sent them up: CHOOSE=300.
    static let chooses = Int(ProcessInfo.processInfo.environment["CHOOSE"] ?? "") ?? 0
    static func chosen() -> [Panel.Picked] {
        let options = PHFetchOptions()
        options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
        options.fetchLimit = chooses
        let all = PHAsset.fetchAssets(with: .image, options: options)
        return (0..<all.count).map { Panel.Picked(asset: all[$0].localIdentifier, provider: nil) }
    }
    /// As if a later iOS did not take a mark off: KEEPS_MARK=1.
    static let keepsMark = ProcessInfo.processInfo.environment["KEEPS_MARK"] != nil
    /// For how long the mark is to be seen: MARK_SECONDS=8.
    static let marks = Double(ProcessInfo.processInfo.environment["MARK_SECONDS"] ?? "") ?? 0.7
    static func slowLibrary() async throws {
        if fails > 0 {
            fails -= 1
            throw ShelfProblem.failed
        }
        try await Task.sleep(for: .seconds(library))
    }

    func prepare() {}
    func open(mayAsk: Bool) {
        if StandIn.isDenied {
            if mayAsk { onCannot(eyeIsForbidden, true) }
            return
        }
        if !isOpen { factor = 1 }
        isOpen = true
        draw()
        // About as long as a camera takes.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { if self.isOpen { self.onSees(true) } }
    }
    func close() {
        guard isOpen else { return }
        isOpen = false
        onSees(false)
    }
    func flip() -> Bool {
        isBack.toggle()
        draw()
        return true
    }
    func zoom(to factor: CGFloat) -> CGFloat {
        self.factor = min(10, max(0.5, factor))
        draw()
        return self.factor
    }
    func focus(at point: CGPoint) {}

    func shoot(_ done: @escaping (Result<Shot, Error>) -> Void) -> UIImage? {
        let (image, now) = (picture(), Date())
        taken += 1
        draw()
        DispatchQueue.main.asyncAfter(deadline: .now() + StandIn.seconds) {
            done(.success(Shot(data: image.jpegData(compressionQuality: 0.9)!, isProxy: false, at: now)))
        }
        return image
    }

    private func draw() {
        (view as! UIImageView).image = picture()
        view.contentMode = .scaleAspectFill
    }

    private func picture() -> UIImage {
        let size = CGSize(width: 1080, height: 1440)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: size, format: format).image { drawing in
            let c = drawing.cgContext
            let hue = CGFloat((taken * 3701) % 10_000) / 10_000
            let sky = [UIColor(hue: isBack ? 0.6 + hue / 5 : 0.9, saturation: 0.45, brightness: 0.35, alpha: 1), UIColor(hue: 0.08, saturation: 0.5, brightness: 0.75, alpha: 1)]
            c.drawLinearGradient(CGGradient(colorsSpace: nil, colors: sky.map(\.cgColor) as CFArray, locations: nil)!, start: .zero, end: CGPoint(x: 0, y: size.height), options: [])
            c.translateBy(x: size.width / 2, y: size.height / 2)
            c.scaleBy(x: factor, y: factor)
            UIColor(hue: 0.11, saturation: 0.35, brightness: 0.98, alpha: 1).setFill()
            c.fillEllipse(in: CGRect(x: -150 + hue * 300, y: -160, width: 220, height: 220))
            UIColor(hue: 0.62, saturation: 0.4, brightness: 0.16, alpha: 1).setFill()
            c.move(to: CGPoint(x: -3000, y: 3000))
            for x in stride(from: -3000.0, through: 3000, by: 20) { c.addLine(to: CGPoint(x: x, y: 150 + 70 * sin(x / 170 + Double(hue) * 6) + 25 * sin(x / 61))) }
            c.addLine(to: CGPoint(x: 3000, y: 3000))
            c.fillPath()
            let words = NSAttributedString(string: "stand-in", attributes: [.font: UIFont.systemFont(ofSize: 34), .foregroundColor: UIColor(white: 1, alpha: 0.4)])
            words.draw(at: CGPoint(x: -words.size().width / 2, y: 320))
        }
    }
}
#endif
