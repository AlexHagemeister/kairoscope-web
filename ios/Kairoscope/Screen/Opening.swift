import UIKit

/// Something on the line is opened: it comes up from where it lies, is looked at or changed, and goes back there.
@MainActor
final class Opening {
    private let line: LineView
    private let keeper: Keeper
    private let fetching: Fetching
    private var store: Store { keeper.store }
    private var viewer: Viewer?
    private var choosing: Choosing?
    private var reading: Reading?
    /// Something of the world's history is open under the line, which goes on and decides what closes it.
    var isReading: Bool { reading != nil }
    var isOpen: Bool { viewer != nil || choosing != nil }
    var isChoosing: Bool { choosing != nil }

    /// They want to say anew when it was.
    var onWhen: (_ entry: String) -> Void = { _ in }
    /// They want another photo on it.
    var onAdd: (_ entry: String) -> Void = { _ in }
    /// Something is off the line, and can be had back until that is over.
    var onTakenOff: (_ undo: @escaping () -> Void, _ over: @escaping () -> Void) -> Void = { _, _ in }
    var onProblem: (String) -> Void = { _ in }
    /// They want to let things go to their account, so that this can be changed.
    var onSettings: () -> Void = {}
    /// Something became another moment than the line knows of.
    var onLine: () -> Void = {}

    /// Also to erase something takes a little room.
    static let stillThere = "That could not be taken off. It is still on the line. This phone may have no room left."

    init(line: LineView, keeper: Keeper, fetching: Fetching) { (self.line, self.keeper, self.fetching) = (line, keeper, fetching) }

    func open(_ about: String, in view: UIView) {
        guard viewer == nil, let opened = try? JSONDecoder().decode(Core.Opened.self, from: Data(about.utf8)), !opened.pages.isEmpty,
              opened.pages.allSatisfy({ store.entry($0.entry) != nil }) else { return }
        let viewer = Viewer(opened, keeper: keeper, fetching: fetching) { [line] in line.core.call("when", $0)?.toString() ?? "" }
        viewer.frame = view.bounds
        viewer.onClose = { [weak self] in self?.close() }
        viewer.onSay = { [weak self] in self?.write($0, $1, $2, was: $3) ?? (true, nil, false) }
        viewer.onRemove = { [weak self] in self?.remove($0, only: $1, staying: $2) }
        viewer.onSettings = { [weak self] in
            self?.close()
            self?.onSettings()
        }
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
    /// Something of the world's history, or nothing when that closes. It is over the line and under everything else.
    func read(_ about: String, in view: UIView) {
        let next = try? JSONDecoder().decode(Reading.About.self, from: Data(about.utf8))
        reading?.go()
        reading = next.map(Reading.init)
        line.isRead = reading != nil
        guard let reading else { return }
        reading.onCover = { [weak self, weak reading] in if let reading, reading === self?.reading || $0 == 0 { self?.line.covered = $0 } }
        reading.onClose = { [line] in line.core.call("unread") }
        view.insertSubview(reading, aboveSubview: line)
        layout(view.bounds)
        reading.layoutIfNeeded()
        reading.come()
    }
    /// Several names, and a tap on one opens it.
    func choose(_ about: String, in view: UIView, under top: CGFloat) {
        guard !isOpen, let all = try? JSONDecoder().decode([Core.Choice].self, from: Data(about.utf8)), !all.isEmpty else { return }
        let choosing = Choosing(all, under: top) { [weak self] entry in
            self?.leaveChoosing()
            if let entry { self?.line.core.call("pick", entry) }
        }
        choosing.frame = view.bounds
        choosing.alpha = 0
        self.choosing = choosing
        // No name of the line is cut in half where the list begins.
        line.core.call("asks", true)
        view.addSubview(choosing)
        choosing.fade(to: 1, 0.45)
        UIAccessibility.post(notification: .screenChanged, argument: choosing)
    }
    private func leaveChoosing() {
        guard let choosing else { return }
        self.choosing = nil
        line.core.call("asks", false)
        choosing.isUserInteractionEnabled = false
        choosing.fade(to: 0, 0.3)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { choosing.removeFromSuperview() }
    }
    func layout(_ bounds: CGRect) {
        for one in [viewer, choosing] as [UIView?] { one?.frame = bounds }
        reading?.frame = line.forReading
        reading?.under = line.underRuler - line.forReading.minY
    }
    /// The app may be gone after this, and what is being written with it.
    func left() {
        viewer?.keep()
        // It goes by IDs that may be others when they are back.
        leaveChoosing()
    }
    /// Something came from the account, and it may be about what is open.
    func hasNews() { viewer?.hasNews() }
    func hasMore() { viewer?.hasMore() }
    /// What is open goes by the ID that the account will know it by, from now on.
    func rename(_ ids: [String: String]) { viewer?.rename(ids) }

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
    /// The small copy of one from the account is here now.
    func came(_ copy: CGImage, of photo: String) { viewer?.came(UIImage(cgImage: copy), of: photo) }
    func lookAgain(at photo: String) {
        guard let viewer else { return }
        if store.photo(photo) != nil { viewer.lookAgain(at: photo) } else if !viewer.drop(photo) { close(toTheLine: false) }
    }

    /// Someone else is about to be here. It goes at once, whosever it is, and what was written in it is kept.
    func putAway() {
        line.core.call("unread")
        if let choosing {
            choosing.removeFromSuperview()
            self.choosing = nil
            line.core.call("asks", false)
        }
        guard let viewer else { return }
        viewer.endEditing(true)
        viewer.keepLeft()
        fetching.stopFull()
        self.viewer = nil
        line.isCovered = false
        viewer.removeFromSuperview()
    }
    private func close(toTheLine: Bool = true) {
        guard let viewer, let view = viewer.superview else { return }
        fetching.stopFull()
        self.viewer = nil
        viewer.endEditing(true)
        viewer.keepLeft()
        line.isCovered = false
        viewer.isUserInteractionEnabled = false
        if toTheLine, let to = viewer.photo.flatMap(line.lies) {
            Flight.move(viewer.pictureShown, from: viewer.pictureFrame, to: to, in: view) {}
            viewer.hidePicture(true)
        }
        viewer.fade(to: 0, 0.25)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { viewer.removeFromSuperview() }
    }

    /// Other words for something that is there. False when they could not be kept, which they are told. `was` is what they saw.
    func say(_ id: String, _ title: String, _ more: String) -> Bool {
        let isKept = write(id, title, more, was: nil).isKept
        if isKept { try? store.finished(id) }
        return isKept
    }
    /// They type still, and go elsewhere.
    func writeDown() { viewer?.typing.now() }
    /// Gives what it says now, and whether that is more than they wrote, since something had come from the account.
    private func write(_ id: String, _ title: String, _ more: String, was: Entry?) -> (isKept: Bool, now: Entry?, isMore: Bool) {
        let reads = line.core.reads(title, more)
        if let problem = reads.problem {
            onProblem(problem)
            return (false, nil, false)
        }
        do {
            guard var was = try was ?? store.read(entry: id) else { return (true, nil, false) }
            let (name, words) = (reads.name ?? "", reads.words)
            guard name != was.name || words != was.words else { return (true, was, false) }
            // All that a moment without a photo has is its words, and taking it off the line is another thing.
            guard try !reads.isNothing || !store.photos(of: id).isEmpty else { return (true, was, false) }
            // Only the words are theirs to change here.
            was.timing = try store.read(entry: id)?.timing ?? was.timing
            let now = try store.say(name, words, of: was)
            if now.id == id { line.core.call("say", id, now.name, now.words ?? "") } else {
                // It was deleted elsewhere while they wrote, and stands by itself now.
                onLine()
                DispatchQueue.main.async { self.close(toTheLine: false) }
            }
            let isMore = now.name != name || now.words != words
            // What did not fit in stands by itself, and the line does not have it.
            if isMore { onLine() }
            return (true, now, isMore)
        } catch {
            onProblem(Catching.noRoom)
            return (false, nil, false)
        }
    }

    /// Off the line: the moment, or one photo of it while there are others. It is erased only once that cannot be taken back any more
    /// (Offer). Until then all of it is where it was, and the line does not show it, so whenever the app is gone it is whole, or gone.
    /// `seen` is what they had before them: what comes from the account until then was not meant.
    private func remove(_ seen: Seen, only photo: String?, staying: Bool) {
        close(toTheLine: false)
        hide(seen.entry.id, only: photo)
        onTakenOff({ [line] in line.show() }, { [weak self] in self?.erase(seen, only: photo, staying: staying) })
    }
    private func hide(_ id: String, only photo: String?) { if let photo { line.core.call("part", photo) } else { line.core.call("remove", id) } }
    /// What is nowhere else goes altogether, if that is what they were told.
    private func erase(_ seen: Seen, only photo: String?, staying: Bool) {
        let id = seen.entry.id
        do {
            let photos = try store.photos(of: id).filter { photo == nil || $0.id == photo }
            if let photo { try store.remove(photo: photo) } else if try !store.remove(entry: id, seen: seen) {
                line.show()
                return
            }
            // The line may have been read anew meanwhile, and then it is there again.
            hide(id, only: photo)
            line.copies.forget(photos.map(\.id))
            if !staying { for photo in photos where photo.asset == nil { _ = keeper.erase(photo.id) } }
        } catch {
            line.show()
            onProblem(Opening.stillThere)
        }
    }
}
