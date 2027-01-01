import UIKit

/// Pictures on their way between the line and the hand.
@MainActor
enum Flight {
    /// The picture gets small on its way, and is gone into its point on the line as it gets there.
    static func toss(_ image: UIImage, from: CGRect, to end: CGPoint, in view: UIView, above: UIView, _ landed: @escaping @MainActor @Sendable () -> Void) {
        guard !UIAccessibility.isReduceMotionEnabled else {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3, execute: landed)
            return
        }
        let picture = UIImageView(image: image)
        picture.contentMode = .scaleAspectFill
        picture.clipsToBounds = true
        picture.layer.cornerRadius = 12
        picture.layer.cornerCurve = .continuous
        picture.layer.borderColor = Look.bright.cgColor
        picture.frame = from
        view.insertSubview(picture, aboveSubview: above)
        let seconds = 0.52
        let path = UIBezierPath()
        path.move(to: picture.center)
        // Up in a small arc, as something that is tossed.
        path.addQuadCurve(to: end, controlPoint: CGPoint(x: (from.midX + end.x) / 2 + (end.x < from.midX ? 46 : -46), y: from.midY - (from.midY - end.y) * 0.35))
        let way = CAKeyframeAnimation(keyPath: "position")
        way.path = path.cgPath
        let small = CABasicAnimation(keyPath: "transform.scale")
        (small.fromValue, small.toValue) = (1, 9 / from.width)
        let round = CABasicAnimation(keyPath: "cornerRadius")
        (round.fromValue, round.toValue) = (12, from.width / 2)
        let edge = CABasicAnimation(keyPath: "borderWidth")
        (edge.fromValue, edge.toValue) = (0, from.width / 9)
        let all = CAAnimationGroup()
        all.animations = [way, small, round, edge]
        all.duration = seconds
        all.timingFunction = CAMediaTimingFunction(controlPoints: 0.45, 0, 0.25, 1)
        all.isRemovedOnCompletion = false
        all.fillMode = .forwards
        CATransaction.begin()
        CATransaction.setCompletionBlock {
            picture.fade(to: 0, 0.12)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { picture.removeFromSuperview() }
        }
        picture.layer.add(all, forKey: "fly")
        CATransaction.commit()
        // It has all but stopped a little before it ends, and that is when it is felt.
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds * 0.88, execute: landed)
    }

    /// From where it lies on the line to where it is looked at, or back.
    static func move(_ image: UIImage?, from: CGRect, to: CGRect, in view: UIView, _ done: @escaping () -> Void) {
        guard let image, !UIAccessibility.isReduceMotionEnabled else { return done() }
        let picture = UIImageView(image: image)
        picture.contentMode = .scaleAspectFill
        picture.clipsToBounds = true
        picture.layer.cornerRadius = 4
        picture.frame = from
        view.addSubview(picture)
        UIView.animate(withDuration: 0.34, delay: 0, usingSpringWithDamping: 0.95, initialSpringVelocity: 0) {
            picture.frame = to
        } completion: { _ in
            done()
            picture.fade(to: 0, 0.1)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) { picture.removeFromSuperview() }
        }
    }
}
