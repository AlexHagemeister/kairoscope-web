import Foundation
import JavaScriptCore

/// The core and the line of the web, in JavaScriptCore (core/entry.ts). Everything that is asked of it goes through here,
/// on the main thread.
final class Core {
    /// What it says: what happened, and about what.
    var onTell: (String, String) -> Void = { _, _ in }
    var onClick: (_ ring: Int, _ loud: Double, _ late: Double) -> Void = { _, _, _ in }
    var sizeOf: (String) -> (Int, Int) = { _ in (0, 0) }

    private let context = JSContext()!
    private var calls: JSValue!

    /// Ms, on the clock that touches and frames are on.
    static func clock() -> Double { ProcessInfo.processInfo.systemUptime * 1000 }

    init(script: URL, typefaces: Typefaces) throws {
        context.exceptionHandler = { _, error in
            let line = error?.objectForKeyedSubscript("line")?.toString() ?? ""
            NSLog("The core: \(error?.toString() ?? "?") at \(line) \(error?.objectForKeyedSubscript("stack")?.toString() ?? "")")
            assertionFailure("The core failed")
        }
        let native = JSValue(newObjectIn: context)!
        let clock: @convention(block) () -> Double = { Core.clock() }
        let measure: @convention(block) (String, String) -> Double = { typefaces.width($0, css: $1) }
        let size: @convention(block) (String) -> [Int] = { [unowned self] in let (w, h) = self.sizeOf($0); return [w, h] }
        let tell: @convention(block) (String, String) -> Void = { [unowned self] in self.onTell($0, $1) }
        let click: @convention(block) (Int, Double, Double) -> Void = { [unowned self] in self.onClick($0, $1, $2) }
        let log: @convention(block) (String) -> Void = { NSLog("The core: \($0)") }
        for (name, block) in [("clock", clock), ("measure", measure), ("sizeOf", size), ("tell", tell), ("click", click), ("log", log)] as [(String, Any)] {
            native.setObject(block, forKeyedSubscript: name as NSString)
        }
        context.setObject(native, forKeyedSubscript: "native" as NSString)
        context.evaluateScript(try String(contentsOf: script, encoding: .utf8), withSourceURL: script)
        calls = context.objectForKeyedSubscript("kairoscope")
    }

    @discardableResult
    func call(_ name: String, _ arguments: Any...) -> JSValue? { call(name, with: arguments) }
    @discardableResult
    func call(_ name: String, with arguments: [Any]) -> JSValue? { calls.invokeMethod(name, withArguments: arguments) }

    /// What there is to draw: 1 the line, 2 the disc, 4 the light at the beginning.
    func frame(at time: Double) -> Int { Int(call("frame", time)?.toInt32() ?? 0) }

    /// The numbers to draw, which are only there until the next call, and how strongly.
    func drawn(_ which: Int, _ use: (UnsafePointer<Double>, Int, Double) -> Void) {
        guard let all = call("drawn", which), let numbers = all.atIndex(0),
              let bytes = JSObjectGetTypedArrayBytesPtr(context.jsGlobalContextRef, numbers.jsValueRef, nil) else { return }
        use(UnsafePointer(bytes.assumingMemoryBound(to: Double.self)), Int(all.atIndex(1)!.toInt32()), all.atIndex(2)!.toDouble())
    }

    /// The light at the beginning, in numbers (core/light-cells.ts), which are only there until the next call.
    func light(_ use: (UnsafeBufferPointer<Float>) -> Void) {
        guard let numbers = call("light"), let bytes = JSObjectGetTypedArrayBytesPtr(context.jsGlobalContextRef, numbers.jsValueRef, nil) else { return }
        use(UnsafeBufferPointer(start: bytes.assumingMemoryBound(to: Float.self), count: JSObjectGetTypedArrayLength(context.jsGlobalContextRef, numbers.jsValueRef, nil)))
    }

    private(set) var strings: [String] = []
    /// Words and fonts that came since the last time.
    func readStrings() {
        guard let all = calls.objectForKeyedSubscript("strings"), let length = all.objectForKeyedSubscript("length")?.toInt32() else { return }
        for i in strings.count..<max(strings.count, Int(length)) { strings.append(all.atIndex(i).toString()) }
    }
}
