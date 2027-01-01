import CoreText
import Foundation

/// Jost and Cormorant Garamond, from the files in Fonts. No UIKit here, so the Mac tool draws with the same.
final class Typefaces {
    private var faces: [String: CTFontDescriptor] = [:]
    private var made: [String: CTFont] = [:]
    /// Painters ask from several threads.
    private let lock = NSLock()

    init(folder: URL) {
        for (name, file) in [("Jost", "Jost-Light"), ("Cormorant", "CormorantGaramond"), ("Cormorant italic", "CormorantGaramond-Italic")] {
            guard let data = try? Data(contentsOf: folder.appendingPathComponent(file + ".ttf")),
                  let all = CTFontManagerCreateFontDescriptorsFromData(data as CFData) as? [CTFontDescriptor] else { continue }
            faces[name] = all.first
        }
    }

    /// Jost is there in its light weight only, which is the only one the line uses but for the count on a stack.
    func font(_ family: String, _ size: CGFloat, weight: Int = 300, italic: Bool = false, evenDigits: Bool = false) -> CTFont {
        let key = "\(family) \(size) \(weight) \(italic) \(evenDigits)"
        lock.lock()
        defer { lock.unlock() }
        if let font = made[key] { return font }
        let isJost = family.hasPrefix("Jost")
        guard var face = faces[isJost ? "Jost" : italic ? "Cormorant italic" : "Cormorant"] else {
            return CTFontCreateUIFontForLanguage(.system, size, nil)!
        }
        var more: [CFString: Any] = [:]
        if !isJost { more[kCTFontVariationAttribute] = [0x7767_6874 /* wght */: weight] }
        if evenDigits { more[kCTFontFeatureSettingsAttribute] = [[kCTFontOpenTypeFeatureTag: "tnum", kCTFontOpenTypeFeatureValue: 1]] }
        if !more.isEmpty { face = CTFontDescriptorCreateCopyWithAttributes(face, more as CFDictionary) }
        let font = CTFontCreateWithFontDescriptor(face, size, nil)
        made[key] = font
        return font
    }

    /// As the canvas names one: "italic 500 18px Cormorant".
    func font(css: String) -> CTFont {
        var parts = css.split(separator: " ").map(String.init)
        let italic = parts.first == "italic"
        if italic { parts.removeFirst() }
        guard parts.count >= 3 else { return font("Jost", 12) }
        return font(parts[2], CGFloat(Double(parts[1].dropLast(2)) ?? 12), weight: Int(parts[0]) ?? 300, italic: italic)
    }

    func width(_ text: String, css: String) -> Double {
        CTLineGetTypographicBounds(Typefaces.line(text, font(css: css)), nil, nil, nil)
    }

    static func line(_ text: String, _ font: CTFont) -> CTLine {
        CTLineCreateWithAttributedString(NSAttributedString(string: text, attributes: [
            NSAttributedString.Key(kCTFontAttributeName as String): font,
            NSAttributedString.Key(kCTForegroundColorFromContextAttributeName as String): true,
        ]))
    }
}
