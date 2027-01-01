import ImageIO
import Photos
import UIKit

/// The person's own photo library. Photos live there and nowhere else: here is how one goes in, and how it is found again.
enum Library {
    enum Problem: Error {
        /// Kairoscope may not.
        case notAllowed
        case failed
    }

    static var status: PHAuthorizationStatus { PHPhotoLibrary.authorizationStatus(for: .readWrite) }
    static var isAllowed: Bool { status == .authorized || status == .limited }

    /// Asks once, the first time. "Limited" is enough, since the phone adds what an app saves to what it may see.
    static func ask() async -> Bool {
        if status == .notDetermined { _ = await PHPhotoLibrary.requestAuthorization(for: .readWrite) }
        return isAllowed
    }

    /// The file as it came from the camera. Gives what the library knows it by.
    static func keep(_ shot: Shot) async throws -> String {
        guard isAllowed else { throw Problem.notAllowed }
        var id: String?
        try await PHPhotoLibrary.shared().performChanges {
            let request = PHAssetCreationRequest.forAsset()
            request.addResource(with: shot.isProxy ? .photoProxy : .photo, data: shot.data, options: nil)
            request.creationDate = shot.at
            id = request.placeholderForCreatedAsset?.localIdentifier
        }
        guard let id else { throw Problem.failed }
        return id
    }

    enum Found {
        /// The best there is so far. The last one is the photo itself.
        case image(UIImage, isWhole: Bool)
        /// It is not in the library any more.
        case gone
        /// It may be there, and Kairoscope is not allowed to see it.
        case hidden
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
        guard let asset = PHAsset.fetchAssets(withLocalIdentifiers: [id], options: nil).firstObject else {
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

    // MARK: what a file says of itself

    struct Said {
        var when = ""
        var fraction = ""
        var offset = ""
    }
    static func said(by data: Data) -> Said {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let all = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let exif = all[kCGImagePropertyExifDictionary] as? [CFString: Any] else { return Said() }
        return Said(when: exif[kCGImagePropertyExifDateTimeOriginal] as? String ?? "",
                    fraction: (exif[kCGImagePropertyExifSubsecTimeOriginal] as? String) ?? "",
                    offset: exif[kCGImagePropertyExifOffsetTimeOriginal] as? String ?? "")
    }

    /// The tiny copy for the line, and the only thing that is kept of a photo.
    static func small(_ data: Data, longest: Int = 360) -> CGImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        return CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: longest,
        ] as CFDictionary)
    }
}
