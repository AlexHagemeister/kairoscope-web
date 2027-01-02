import Foundation
import UniformTypeIdentifiers

/// A photo as the library's own picker hands it over. That takes no access, and is there only until the app ends.
struct Handed: @unchecked Sendable {
    let provider: NSItemProvider?

    /// Nil when it did not come, such as from iCloud without a connection, or when there is nothing in it: one that was marked as
    /// the library opened comes without its file.
    func data() async -> Data? {
        guard let provider, !provider.registeredTypeIdentifiers.isEmpty else { return nil }
        let type = provider.registeredTypeIdentifiers.first { UTType($0)?.conforms(to: .image) == true } ?? UTType.image.identifier
        nonisolated(unsafe) var loading: Progress?
        #if targetEnvironment(simulator)
        try? await Task.sleep(for: .seconds(StandIn.bringing))
        #endif
        return await withTaskCancellationHandler {
            await withCheckedContinuation { done in
                loading = provider.loadDataRepresentation(forTypeIdentifier: type) { data, _ in done.resume(returning: data) }
            }
        } onCancel: { loading?.cancel() }
    }
}
