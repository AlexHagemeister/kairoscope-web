import UIKit

/// A photo as it came from the camera: the file, untouched, and what the phone has to do with it.
struct Shot {
    let data: Data
    /// The phone goes on working on it in the library (deferred photo delivery).
    let isProxy: Bool
    /// From the shutter.
    let at: Date
}

/// What looks: the camera, or on a simulator, which has none, a drawing in its place.
@MainActor
protocol Eye: AnyObject {
    var view: UIView { get }
    /// There is a picture to see, or there is none any more.
    var onSees: (Bool) -> Void { get set }
    /// Why there is none, in words, and whether Settings can help.
    var onCannot: (_ why: String, _ inSettings: Bool) -> Void { get set }

    /// Ready to start at once. Asks for nothing.
    func prepare()
    /// Call it as early as a finger comes down. Asks for permission only if `mayAsk`.
    func open(mayAsk: Bool)
    func close()
    /// False while a photo is on its way, and then nothing changes.
    func flip() -> Bool
    /// From 1, which is how the camera opens. Gives what it became.
    func zoom(to factor: CGFloat) -> CGFloat
    func focus(at point: CGPoint)
    /// The picture that was there when the shutter went is given at once, and the photo follows. Nil when there can be no photo now.
    func shoot(_ done: @escaping (Result<Shot, Error>) -> Void) -> UIImage?
}

@MainActor
func makeEye() -> Eye {
    #if targetEnvironment(simulator)
    StandIn()
    #else
    Camera()
    #endif
}
