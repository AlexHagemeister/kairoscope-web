import CryptoKit
import Foundation
import ImageIO

/// What a photo's own file says, and what is worked out from it, by the rules of src/app/api/v1/API.md.
struct PhotoFile {
    /// Nil when it is a kind the server does not take, such as a raw photo.
    let type: String?
    let bytes: Int
    /// Of the full photo, the right way up.
    let width: Int
    let height: Int
    /// What the photo's ID is made from once it is known whose it is, and the ID of a moment that is only this photo.
    let hash: String
    let print: String

    static let longest = 640
    private static let types = ["public.jpeg": "image/jpeg", "public.heic": "image/heic", "public.heif": "image/heif", "public.png": "image/png",
                                "org.webmproject.webp": "image/webp", "public.avif": "image/avif", "com.compuserve.gif": "image/gif"]

    /// Nil when it is no picture.
    init?(_ data: Data) {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil), let kind = CGImageSourceGetType(source) as String?,
              let all = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let wide = all[kCGImagePropertyPixelWidth] as? Int, let high = all[kCGImagePropertyPixelHeight] as? Int else { return nil }
        let liesOnItsSide = (all[kCGImagePropertyOrientation] as? Int ?? 1) >= 5
        (width, height) = liesOnItsSide ? (high, wide) : (wide, high)
        (type, bytes) = (PhotoFile.types[kind], data.count)
        (hash, print) = (PhotoID.hash(data), PhotoID.print(data))
    }

    /// The small copy for the line, turned the right way up.
    static func small(_ data: Data, longest: Int = longest) -> CGImage? {
        CGImageSourceCreateWithData(data as CFData, nil).flatMap { small($0, longest) }
    }
    /// The same of a file, without having all of it in memory.
    static func small(at file: URL, longest: Int) -> CGImage? { CGImageSourceCreateWithURL(file as CFURL, nil).flatMap { small($0, longest) } }
    private static func small(_ source: CGImageSource, _ longest: Int) -> CGImage? {
        CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: longest,
        ] as CFDictionary)
    }
    /// A small copy, as it is. `longest` is in px, and nil for all of it.
    static func image(_ data: Data, longest: Int?) -> CGImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        guard let longest else { return CGImageSourceCreateImageAtIndex(source, 0, nil) }
        return CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceShouldCacheImmediately: true, kCGImageSourceThumbnailMaxPixelSize: longest,
        ] as CFDictionary)
    }
    /// The same picture, no longer than that.
    static func scaled(_ image: CGImage, to longest: Int) -> CGImage {
        let scale = Double(longest) / Double(max(image.width, image.height))
        guard scale < 1, let space = CGColorSpace(name: CGColorSpace.sRGB) else { return image }
        let (width, height) = (max(1, Int(Double(image.width) * scale)), max(1, Int(Double(image.height) * scale)))
        guard let drawing = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return image }
        drawing.interpolationQuality = .high
        drawing.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        return drawing.makeImage() ?? image
    }
    /// A JPEG of it, on white where it is clear, and with nothing in it about where or when.
    static func jpeg(_ image: CGImage) -> Data? {
        var flat = image
        if ![.none, .noneSkipFirst, .noneSkipLast].contains(image.alphaInfo), let space = CGColorSpace(name: CGColorSpace.sRGB),
           let drawing = CGContext(data: nil, width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) {
            let all = CGRect(x: 0, y: 0, width: image.width, height: image.height)
            drawing.setFillColor(CGColor(srgbRed: 1, green: 1, blue: 1, alpha: 1))
            drawing.fill(all)
            drawing.draw(image, in: all)
            flat = drawing.makeImage() ?? image
        }
        let data = NSMutableData()
        guard let out = CGImageDestinationCreateWithData(data, "public.jpeg" as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(out, flat, [kCGImageDestinationLossyCompressionQuality: 0.8] as CFDictionary)
        return CGImageDestinationFinalize(out) ? data as Data : nil
    }

    /// When it was taken, as the file has it. The core makes a date of it.
    struct Said: Sendable {
        var when = ""
        var fraction = ""
        var offset = ""
        init(when: String = "", fraction: String = "", offset: String = "") { (self.when, self.fraction, self.offset) = (when, fraction, offset) }
        /// As a camera would have written it then, here.
        init(_ date: Date, in zone: TimeZone = .current) {
            let ms = Int((date.timeIntervalSince1970 * 1000).rounded()), date = Date(timeIntervalSince1970: Double(ms) / 1000)
            var days = Calendar(identifier: .gregorian)
            days.timeZone = zone
            let at = days.dateComponents([.year, .month, .day, .hour, .minute, .second], from: date), east = zone.secondsFromGMT(for: date) / 60
            when = String(format: "%04d:%02d:%02d %02d:%02d:%02d", at.year!, at.month!, at.day!, at.hour!, at.minute!, at.second!)
            fraction = String(format: "%03d", (ms % 1000 + 1000) % 1000)
            offset = String(format: "%@%02d:%02d", east < 0 ? "-" : "+", abs(east) / 60, abs(east) % 60)
        }
    }
    static func said(by data: Data) -> Said {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let all = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let exif = all[kCGImagePropertyExifDictionary] as? [CFString: Any] else { return Said() }
        return Said(when: exif[kCGImagePropertyExifDateTimeOriginal] as? String ?? "",
                    fraction: exif[kCGImagePropertyExifSubsecTimeOriginal] as? String ?? "",
                    offset: exif[kCGImagePropertyExifOffsetTimeOriginal] as? String ?? "")
    }
}

/// How a photo picked again is known to be the same one: src/core/photo/identity.ts in Swift, and held to the same IDs
/// (mac/KeepingChecks.swift). The IDs need to know whose photo it is. Until it is about to be sent there is no telling, so
/// photos have random IDs, and the two things an ID is made from are kept beside them (Ours.swift).
enum PhotoID {
    private static let piece = 4_000_000
    private static let printed = 32_768

    static func hash(_ file: Data) -> String {
        var all = SHA256()
        for at in stride(from: 0, to: file.count, by: piece) { all.update(data: Data(SHA256.hash(data: part(file, at, at + piece)))) }
        return hex(all.finalize())
    }
    static func print(_ file: Data) -> String {
        let size = file.count
        guard size > 3 * printed else { return "\(size) \(hex(SHA256.hash(data: file)))" }
        let middle = (size - printed) / 2
        var all = SHA256()
        for at in [0, middle, size - printed] { all.update(data: part(file, at, at + printed)) }
        return "\(size) \(hex(all.finalize()))"
    }
    static func photo(of person: String, on entry: String, hash: String, nth: Int) -> String { id("photo \(person) \(entry) \(hash) \(nth)") }
    /// Of a photo that the small test had, from what it called it.
    static func ofTest(_ id: String) -> String { PhotoID.id("test \(id)") }
    /// Of the entry of a photo that stands by itself.
    static func alone(of person: String, print: String, nth: Int) -> String { id("alone \(person) \(print) \(nth)") }

    /// Whether it was made from the photo's file (isWorkedOut in identity.ts).
    static func isWorkedOut(_ id: String) -> Bool { id.dropFirst(14).first == "8" }

    private static func part(_ file: Data, _ from: Int, _ to: Int) -> Data { file.dropFirst(from).prefix(to - from) }
    private static func hex(_ bytes: some Sequence<UInt8>) -> String { bytes.map { String(format: "%02x", $0) }.joined() }
    private static func id(_ seed: String) -> String {
        var bytes = Array(SHA256.hash(data: Data(seed.utf8)).prefix(16))
        bytes[6] = bytes[6] & 0x0F | 0x80
        bytes[8] = bytes[8] & 0x3F | 0x80
        let all = hex(bytes)
        var (id, from) = ([Substring](), all.startIndex)
        for length in [8, 4, 4, 4, 12] {
            let to = all.index(from, offsetBy: length)
            id.append(all[from..<to])
            from = to
        }
        return id.joined(separator: "-")
    }
}
