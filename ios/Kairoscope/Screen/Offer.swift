import UIKit

/// Right after something was put on the line, or taken off it: a way to take that back, and a place to say something about a photo
/// that says nothing yet. It goes by itself.
@MainActor
final class Offer: UIView {
    /// False when it could not be kept.
    var onName: (_ id: String, _ name: String) -> Bool = { _, _ in true }
    var onLeave: () -> Void = {}
    /// What they have typed so far, which is not meant yet.
    var onType: (_ id: String, _ text: String) -> Void = { _, _ in }
    private(set) lazy var typing = WhileTyping { [weak self] in
        guard let self, let id else { return }
        onType(id, field.text)
    }
    /// The entry that was put there. Nil when something was taken off.
    private(set) var id: String?
    private(set) var isThere = false
    private var undoes: () -> Void = {}
    private var ends: () -> Void = {}
    private let field = Title(21, asking: "say something", returns: .done)
    private let line = UIView()
    private let back = UIView()
    private lazy var undo = Chip(sign: .back, saying: "undo") { [weak self] in
        guard let self, isThere else { return }
        go()
        undoes()
    }
    private var leaves: DispatchWorkItem?
    /// Long enough to be noticed and reached, and then the line is as it was.
    private static let stays = 8.0

    override init(frame: CGRect) {
        super.init(frame: frame)
        alpha = 0
        field.onChange = { [weak self] in
            self?.setNeedsLayout()
            self?.typing.typed()
        }
        field.onBegin = { [weak self] in self?.leaves?.cancel() }
        field.onEnd = { [weak self] in self?.leave() }
        field.onReturn = { [weak self] in self?.leave() }
        line.backgroundColor = Look.dim
        back.backgroundColor = Look.ground
        back.isUserInteractionEnabled = false
        for view in [back, line, field, undo] { addSubview(view) }
    }
    required init?(coder: NSCoder) { fatalError() }

    /// `ends` is called when it was not taken back, and never will be.
    /// More may be still to come while it `waits`, and then it stays until that is over (hasCome).
    func show(for id: String?, asking: Bool, waits: Bool = false, undo: @escaping () -> Void, ends: @escaping () -> Void = {}) {
        leave()
        // What could not be kept of the last one was said to be so, and there is one place for it.
        if isThere { go() }
        (self.id, isThere, undoes, self.ends) = (id, true, undo, ends)
        field.say("")
        for view in [field, line] { view.isHidden = !asking }
        fade(to: 1, 0.45, after: 0.25)
        leaves?.cancel()
        if !waits { hasCome() }
    }
    func hasCome() {
        guard isThere else { return }
        leaves?.cancel()
        let leaves = DispatchWorkItem { [weak self] in self?.leave() }
        self.leaves = leaves
        DispatchQueue.main.asyncAfter(deadline: .now() + Offer.stays, execute: leaves)
    }
    /// What was written is kept, whatever made it go.
    func leave(keeping: Bool = true) {
        guard isThere else { return }
        leaves?.cancel()
        let text = field.text.trimmingCharacters(in: .whitespacesAndNewlines)
        // They were told, and what they wrote is nowhere else. It stays until it can be kept, or is taken back.
        if keeping, let id, !text.isEmpty {
            if !onName(id, text) { return typing.now() }
            typing.drop()
        } else { typing.now() }
        go()
        ends()
    }
    private func go() {
        leaves?.cancel()
        typing.drop()
        (id, isThere) = (nil, false)
        field.resignFirstResponder()
        fade(to: 0)
        onLeave()
    }
    var isTyping: Bool { field.isFirstResponder }
    /// It stands over the keyboard, and what is on the line there would show around the words.
    var isOver = false { didSet { back.alpha = isOver ? 1 : 0 } }

    override func point(inside point: CGPoint, with event: UIEvent?) -> Bool { super.point(inside: point, with: event) || (!field.isHidden && field.frame.contains(point)) }
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        let found = super.hitTest(point, with: event)
        return found === self ? nil : found
    }
    override func layoutSubviews() {
        super.layoutSubviews()
        undo.frame = CGRect(x: bounds.width - 64, y: 0, width: 44, height: 44)
        // It grows upward.
        let high = field.height(for: bounds.width - 128)
        field.frame = CGRect(x: 64, y: 42 - high, width: bounds.width - 128, height: high)
        line.frame = CGRect(x: bounds.midX - 60, y: 41, width: 120, height: 1)
        back.frame = CGRect(x: 0, y: field.frame.minY, width: bounds.width, height: high + 80)
    }
}
