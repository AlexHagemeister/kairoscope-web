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
    /// They want another photo on it.
    var onAdd: (_ entry: String) -> Void = { _ in }
    var onProblem: (String) -> Void = { _ in }

    /// Also to erase something takes a little room.
    private static let stillThere = "That could not be taken off. It is still on the line. This phone may have no room left."

    init(line: LineView, keeper: Keeper) { (self.line, self.keeper) = (line, keeper) }

    func open(_ about: String, in view: UIView) {
        guard viewer == nil, let opened = try? JSONDecoder().decode(Core.Opened.self, from: Data(about.utf8)), !opened.pages.isEmpty,
              opened.pages.allSatisfy({ store.entry($0.entry) != nil }) else { return }
        let viewer = Viewer(opened, keeper: keeper) { [line] in line.core.call("when", $0)?.toString() ?? "" }
        viewer.frame = view.bounds
        viewer.onClose = { [weak self] in self?.close() }
        viewer.onSay = { [weak self] in self?.say($0, $1, $2) ?? true }
        viewer.onRemove = { [weak self] in self?.remove($0, only: $1, staying: $2) }
        viewer.onWhen = { [weak self] entry in
            self?.close(toTheLine: false)
            self?.onWhen(entry)
        }
        viewer.onAdd = { [weak self] in self?.stepAside(for: $0) }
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
    /// The app may be gone after this, and what is being written with it.
    func left() { viewer?.keep() }

    /// It waits unseen while another photo is taken or chosen for it.
    private func stepAside(for entry: String) {
        viewer?.fade(to: 0, 0.2)
        line.isCovered = false
        onAdd(entry)
    }
    /// `known` is one that was chosen and is on it already.
    func comeBack(with got: Catching.Got?, known: String?) {
        guard let viewer, let view = viewer.superview else { return }
        line.isCovered = true
        viewer.fade(to: 1, 0.3)
        if let known { viewer.show(known) }
        guard let got else { return }
        viewer.add(got.photo)
        viewer.layoutIfNeeded()
        viewer.hidePicture(true)
        Flight.move(got.image, from: view.convert(got.from, from: nil), to: viewer.pictureFrame, in: view) { viewer.hidePicture(false) }
    }
    func lookAgain(at photo: String) {
        guard let viewer else { return }
        if store.photo(photo) != nil { viewer.lookAgain(at: photo) } else if !viewer.drop(photo) { close(toTheLine: false) }
    }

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

    /// Other words for something that is there. False when they could not be kept, which they are told.
    @discardableResult
    func say(_ id: String, _ title: String, _ more: String) -> Bool {
        let reads = line.core.reads(title, more)
        if let problem = reads.problem {
            onProblem(problem)
            return false
        }
        let kept: Entry?
        do { kept = try store.read(entry: id) } catch {
            onProblem(Catching.noRoom)
            return false
        }
        guard var entry = kept else { return true }
        let (name, words) = (reads.name ?? "", reads.words)
        guard name != entry.name || words != entry.words else { return true }
        // All that a moment without a photo has is its words, and taking it off the line is another thing.
        guard !reads.isNothing || (try? store.photos(of: id).isEmpty) == false else { return true }
        (entry.name, entry.words) = (name, words)
        do { try store.put(entry) } catch {
            onProblem(Catching.noRoom)
            return false
        }
        line.core.call("say", id, name, words ?? "")
        return true
    }

    /// Off the line. What is nowhere else goes altogether, if that is what they were told.
    private func remove(_ id: String, only photo: String?, staying: Bool) {
        if let photo { return remove(photo: photo, staying: staying) }
        close(toTheLine: false)
        let photos = (try? store.photos(of: id)) ?? []
        guard takeOff(id) else { return }
        if !staying { for photo in photos where photo.asset == nil { _ = keeper.erase(photo.id) } }
    }
    /// One of several. The moment stays, with the others and its words.
    private func remove(photo id: String, staying: Bool) {
        let isHere = store.photo(id)?.asset == nil
        do { try store.remove(photo: id) } catch { return onProblem(Opening.stillThere) }
        line.core.call("part", id)
        line.copies.forget([id])
        if !staying && isHere { _ = keeper.erase(id) }
        if viewer?.drop(id) == false { close(toTheLine: false) }
    }
    @discardableResult
    func takeOff(_ id: String) -> Bool {
        let photos: [String]
        do {
            photos = try store.photos(of: id).map(\.id)
            try store.remove(entry: id)
        } catch {
            onProblem(Opening.stillThere)
            return false
        }
        line.core.call("remove", id)
        line.copies.forget(photos)
        return true
    }
}
