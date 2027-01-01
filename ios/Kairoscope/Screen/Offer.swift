import UIKit

/// Right after a photo has landed: a place to say something about it, and a way to take it back. It goes by itself.
@MainActor
final class Offer: UIView, UITextFieldDelegate {
    /// False when it could not be kept.
    var onName: (_ id: String, _ name: String) -> Bool = { _, _ in true }
    var onUndo: (_ id: String) -> Void = { _ in }
    var onLeave: () -> Void = {}
    /// The entry it is about.
    private(set) var id: String?
    private let field = UITextField()
    private let line = UIView()
    private lazy var undo = Chip(sign: .back, saying: "undo") { [weak self] in
        guard let self, let id else { return }
        leave(keeping: false)
        onUndo(id)
    }
    private var leaves: DispatchWorkItem?
    /// Long enough to be noticed and reached, and then the line is as it was.
    private static let stays = 8.0

    override init(frame: CGRect) {
        super.init(frame: frame)
        alpha = 0
        field.delegate = self
        field.font = Look.cormorant(21, 600)
        field.textColor = Look.bright
        field.tintColor = Look.gold
        field.textAlignment = .center
        field.returnKeyType = .done
        field.keyboardAppearance = .dark
        field.attributedPlaceholder = Look.words("say something", Look.cormorant(19, 500, italic: true), Look.label)
        line.backgroundColor = Look.dim
        for view in [line, field, undo] { addSubview(view) }
    }
    required init?(coder: NSCoder) { fatalError() }

    func show(for id: String) {
        if self.id != nil { leave() }
        self.id = id
        field.text = ""
        fade(to: 1, 0.45, after: 0.25)
        wait()
    }
    private func wait() {
        leaves?.cancel()
        let leaves = DispatchWorkItem { [weak self] in self?.leave() }
        self.leaves = leaves
        DispatchQueue.main.asyncAfter(deadline: .now() + Offer.stays, execute: leaves)
    }
    /// What was written is kept, whatever made it go.
    func leave(keeping: Bool = true) {
        leaves?.cancel()
        guard let id else { return }
        self.id = nil
        let text = (field.text ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        // They were told, and what they wrote is nowhere else. It stays until it can be kept, or is taken back.
        guard !keeping || text.isEmpty || onName(id, text) else { return self.id = id }
        field.resignFirstResponder()
        fade(to: 0)
        onLeave()
    }
    var isTyping: Bool { field.isFirstResponder }

    func textFieldDidBeginEditing(_ field: UITextField) { leaves?.cancel() }
    func textFieldDidEndEditing(_ field: UITextField) { leave() }
    func textFieldShouldReturn(_ field: UITextField) -> Bool {
        leave()
        return false
    }
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        let found = super.hitTest(point, with: event)
        return found === self ? nil : found
    }
    override func layoutSubviews() {
        super.layoutSubviews()
        undo.frame = CGRect(x: bounds.width - 64, y: 0, width: 44, height: 44)
        field.frame = CGRect(x: 64, y: 0, width: bounds.width - 128, height: 44)
        line.frame = CGRect(x: bounds.midX - 60, y: 41, width: 120, height: 1)
    }
}
