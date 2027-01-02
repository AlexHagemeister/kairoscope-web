import Photos
import UIKit

/// The person's own photo library. Photos live there, and here only until it has them (Keeper): this is how one goes in, and how
/// it is found again.
struct Library: Shelf {
    static var status: PHAuthorizationStatus { PHPhotoLibrary.authorizationStatus(for: .readWrite) }
    /// "Limited" is enough, since the phone adds what an app saves to what it may see.
    var isAllowed: Bool { Library.status == .authorized || Library.status == .limited }
    var seesAll: Bool { Library.status == .authorized }
    var wasAsked: Bool { Library.status != .notDetermined }
    func ask() async -> Bool {
        if !wasAsked { _ = await PHPhotoLibrary.requestAuthorization(for: .readWrite) }
        return isAllowed
    }

    private static func asset(_ id: String) -> PHAsset? { PHAsset.fetchAssets(withLocalIdentifiers: [id], options: nil).firstObject }
    func has(_ asset: String) -> Bool { Library.asset(asset) != nil }

    /// The file as it came from the camera.
    func keep(_ shot: Shot, named: @escaping @Sendable (String) -> Void) async throws -> String {
        do { return try await put(shot, as: shot.isProxy ? .photoProxy : .photo, named) }
        // The phone clears away what it needs to finish one, if that waits for long. What there is of it is a photo too.
        catch let error as PHPhotosError where shot.isProxy && error.code == .invalidResource { return try await put(shot, as: .photo, named) }
    }
    private func put(_ shot: Shot, as kind: PHAssetResourceType, _ named: @escaping @Sendable (String) -> Void) async throws -> String {
        var id: String?
        #if targetEnvironment(simulator)
        try await StandIn.slowLibrary()
        #endif
        try await PHPhotoLibrary.shared().performChanges {
            let request = PHAssetCreationRequest.forAsset()
            request.addResource(with: kind, data: shot.data, options: nil)
            request.creationDate = shot.at
            id = request.placeholderForCreatedAsset?.localIdentifier
            if let id { named(id) }
        }
        guard let id else { throw ShelfProblem.failed }
        return id
    }

    func file(_ id: String, mayFetch: Bool) async -> InLibrary? {
        guard let asset = Library.asset(id) else { return nil }
        let all = PHAssetResource.assetResources(for: asset)
        // The phone is still working on it (deferred photo delivery), and this is not the file yet.
        guard !all.contains(where: { $0.type == .photoProxy }), let one = all.first(where: { $0.type == .photo }), let original = await Library.data(of: one, mayFetch) else { return nil }
        guard all.contains(where: { $0.type == .fullSizePhoto }) else { return InLibrary(original: original) }
        // Without how it looks now, it would be shown as it does not look.
        guard let edited = await Library.edited(asset, mayFetch) else { return nil }
        return InLibrary(original: original, edited: edited)
    }
    func said(by id: String) async -> PhotoFile.Said? {
        guard let asset = Library.asset(id) else { return nil }
        let all = PHAssetResource.assetResources(for: asset)
        guard let one = all.first(where: { $0.type == .photo }) ?? all.first(where: { $0.type == .photoProxy }) else { return nil }
        return await Library.data(of: one, true).map { PhotoFile.said(by: $0) }
    }
    func record(of id: String) -> (at: Date, isScreenshot: Bool)? {
        Library.asset(id).flatMap { asset in asset.creationDate.map { ($0, asset.mediaSubtypes.contains(.photoScreenshot)) } }
    }
    private static func data(of one: PHAssetResource, _ mayFetch: Bool) async -> Data? {
        let options = PHAssetResourceRequestOptions()
        options.isNetworkAccessAllowed = mayFetch
        return await withCheckedContinuation { done in
            // It calls back on one queue, one piece after another.
            nonisolated(unsafe) var all = Data()
            PHAssetResourceManager.default().requestData(for: one, options: options) { all.append($0) } completionHandler: { done.resume(returning: $0 == nil ? all : nil) }
        }
    }
    private static func edited(_ asset: PHAsset, _ mayFetch: Bool) async -> Data? {
        let options = PHImageRequestOptions()
        options.isNetworkAccessAllowed = mayFetch
        options.version = .current
        options.deliveryMode = .highQualityFormat
        return await withCheckedContinuation { done in
            PHImageManager.default().requestImageDataAndOrientation(for: asset, options: options) { data, _, _, _ in done.resume(returning: data) }
        }
    }

    func libraryIds(_ ids: [String]) async -> [String: String] {
        await Task.detached(priority: .utility) {
            PHPhotoLibrary.shared().cloudIdentifierMappings(forLocalIdentifiers: ids).compactMapValues { try? $0.get().archivalStringValue }
        }.value
    }

    func asset(of libraryId: String) async throws -> String? {
        try await Task.detached(priority: .userInitiated) {
            guard let name = PHCloudIdentifier(archivalStringValue: libraryId), let found = PHPhotoLibrary.shared().localIdentifierMappings(for: [name])[name] else { throw ShelfProblem.failed }
            do { return try found.get() } catch let error as PHPhotosError where error.code == .identifierNotFound { return nil }
            // Several with the same picture in them, so any of them is it.
            catch let error as PHPhotosError where error.code == .multipleIdentifiersFound {
                guard let one = (error.userInfo[PHLocalIdentifiersErrorKey] as? [String])?.first else { throw error }
                return one
            }
        }.value
    }

    // MARK: choosing some

    func nearest(to date: Date) -> String? {
        guard isAllowed else { return nil }
        let one = { (isBefore: Bool) -> PHAsset? in
            let options = PHFetchOptions()
            options.predicate = NSPredicate(format: isBefore ? "creationDate <= %@" : "creationDate > %@", date as NSDate)
            options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: !isBefore)]
            options.fetchLimit = 1
            return PHAsset.fetchAssets(with: .image, options: options).firstObject
        }
        let away = { (one: PHAsset) in abs(one.creationDate?.timeIntervalSince(date) ?? .infinity) }
        let found = [one(true), one(false)].compactMap { $0 }.min { away($0) < away($1) }
        // The library shows all there is, and of the few that may be seen here the nearest can be years away from then.
        if let found, !seesAll, away(found) > 45 * 86_400 { return nil }
        return found?.localIdentifier
    }

    // MARK: opening one

    enum Found {
        /// The best there is so far. The last one is the photo itself.
        case image(UIImage, isWhole: Bool)
        /// It is not in the library any more.
        case gone
        /// It may be there, and Kairoscope is not allowed to see it.
        case hidden
        /// The library has not taken it yet.
        case waiting
        /// It never will, since the photo was lost before the camera had finished it.
        case onlyCopy
        /// The account has it as a link, and this library does not know it, or not yet.
        case elsewhere
        /// It is kept on the server, and is on its way. Nothing is said of that.
        case coming
        /// It is kept on the server, and did not come.
        case notLoaded
        /// It is in iCloud, and could not be fetched.
        case unreached
    }

    /// Opens the real one. Calls back more than once: a small one first, if there is one.
    @discardableResult
    static func open(_ id: String, for size: CGSize, _ found: @escaping @MainActor (Found) -> Void) -> PHImageRequestID? {
        guard status == .authorized || status == .limited else {
            Task { @MainActor in found(.hidden) }
            return nil
        }
        guard let asset = asset(id) else {
            // With only some photos allowed, one that was chosen and is not among them looks the same as one that is gone.
            let isHidden = status == .limited
            Task { @MainActor in found(isHidden ? .hidden : .gone) }
            return nil
        }
        let options = PHImageRequestOptions()
        options.deliveryMode = .opportunistic
        options.isNetworkAccessAllowed = true
        options.resizeMode = .fast
        return PHImageManager.default().requestImage(for: asset, targetSize: size, contentMode: .aspectFit, options: options) { image, info in
            let isWhole = (info?[PHImageResultIsDegradedKey] as? Bool) != true
            Task { @MainActor in
                if let image { found(.image(image, isWhole: isWhole)) }
                else if info?[PHImageErrorKey] != nil { found(.unreached) }
            }
        }
    }
}
