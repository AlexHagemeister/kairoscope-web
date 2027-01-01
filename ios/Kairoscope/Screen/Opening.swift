import UIKit

/// Something on the line is opened: it comes up from where it lies, is looked at or changed, and goes back there.
@MainActor
final class Opening {
    private let line: LineView
    private let keeper: Keeper
    private var store: Store { keeper.store }
    private var viewer: Viewer?
    var isOpen: Bool { viewer != nil }

    /// They want to say anew when it was.
    var onWhen: (_ entry: String) -> Void = { _ in }
    var onProblem: (String) -> Void = { _ in }

    init(line: LineView, keeper: Keeper) { (self.line, self.keeper) = (line, keeper) }

    func open(_ about: String, in view: UIView) {
        guard viewer == nil, let opened = try? JSONDecoder().decode(Core.Opened.self, from: Data(about.utf8)), !opened.pages.isEmpty,
              opened.pages.allSatisfy({ store.entry($0.entry) != nil }) else { return }
        let viewer = Viewer(opened, store: store) { [line] in line.core.call("when", $0)?.toString() ?? "" }
        viewer.frame = view.bounds
        viewer.onClose = { [weak self] in self?.close() }
        viewer.onSay = { [weak self] in self?.say($0, $1, $2) }
        viewer.isOnItsWay = { [keeper] in keeper.working.contains($0) }
        viewer.onRemove = { [weak self] in self?.remove($0, staying: $1) }
        viewer.onWhen = { [weak self] entry in
            self?.close(toTheLine: false)
            self?.onWhen(entry)
        }
        self.viewer = viewer
        line.isCovered = true
        view.addSubview(viewer)
        viewer.layoutIfNeeded()
        viewer.alpha = 0
        viewer.hidePicture(true)
        viewer.fade(to: 1, 0.3)
        let from = viewer.photo.flatMap(line.lies) ?? viewer.pictureFrame.insetBy(dx: 40, dy: 40)
        Flight.move(viewer.pictureShown, from: from, to: viewer.pictureFrame, in: view) { viewer.hidePicture(false) }
    }
    func layout(_ bounds: CGRect) { viewer?.frame = bounds }

    private func close(toTheLine: Bool = true) {
        guard let viewer, let view = viewer.superview else { return }
        self.viewer = nil
        viewer.endEditing(true)
        line.isCovered = false
        viewer.isUserInteractionEnabled = false
        if toTheLine, let to = viewer.photo.flatMap(line.lies) {
            Flight.move(viewer.pictureShown, from: viewer.pictureFrame, to: to, in: view) {}
            viewer.hidePicture(true)
        }
        viewer.fade(to: 0, 0.25)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { viewer.removeFromSuperview() }
    }

    /// Other words for something that is there.
    func say(_ id: String, _ title: String, _ more: String) {
        guard var entry = store.entry(id) else { return }
        let reads = line.core.reads(title, more)
        if let problem = reads.problem { return onProblem(problem) }
        let (name, words) = (reads.name ?? "", reads.words)
        guard name != entry.name || words != entry.words else { return }
        // All that a moment without a photo has is its words, and taking it off the line is another thing.
        guard !reads.isNothing || !store.photos(of: id).isEmpty else { return }
        (entry.name, entry.words) = (name, words)
        do { try store.put(entry) } catch { return onProblem(Catching.noRoom) }
        line.core.call("say", id, name, words ?? "")
    }

    /// Off the line. What is nowhere else goes altogether, if that is what they were told.
    private func remove(_ id: String, staying: Bool) {
        close(toTheLine: false)
        let photos = store.photos(of: id)
        guard takeOff(id) else { return }
        if !staying { for photo in photos where photo.asset == nil { _ = keeper.erase(photo.id) } }
    }
    @discardableResult
    func takeOff(_ id: String) -> Bool {
        let photos = store.photos(of: id).map(\.id)
        do { try store.remove(entry: id) } catch {
            onProblem(Catching.noRoom)
            return false
        }
        line.core.call("remove", id)
        line.copies.forget(photos)
        return true
    }
}
