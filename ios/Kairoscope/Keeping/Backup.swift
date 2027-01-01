import Foundation

// Which small copies go into the phone's backup. Of a photo from here it may be the only one there is, so it does. One that the
// server has can be fetched again, and Apple asks to leave such out.

extension Store {
    /// By what the photo is now. Call it each time the file was written, since that may drop the mark or keep an old one, and when a
    /// photo from here has become the account's. What cannot be told, or not marked, stays in the backup.
    /// What is read of a mark can be a moment old, at least on a Mac, so only many at once are spared the writing (`isToSpare`).
    func mark(copyOf id: String, isToSpare: Bool = false) {
        do {
            let isTheirs = try database.rows("SELECT 1 FROM photos WHERE id = ? AND version IS NOT NULL", .text(id)) { _ in }.isEmpty == false
            guard try hasCopy(of: id) else { return }
            if isToSpare, try isLeftOut(copyOf: id) == isTheirs { return }
            var (file, values) = (copy(id), URLResourceValues())
            values.isExcludedFromBackup = isTheirs
            try file.setResourceValues(values)
        } catch { NSLog("Whether a small copy goes into the backup could not be marked: \(error)") }
    }
    func isLeftOut(copyOf id: String) throws -> Bool { try copy(id).resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup == true }
    /// All of them: those from before there was a mark, and what was left when the app was gone in between.
    func markCopies() { for file in Store.files(in: copy("").deletingLastPathComponent()) { mark(copyOf: file.deletingPathExtension().lastPathComponent, isToSpare: true) } }
}
