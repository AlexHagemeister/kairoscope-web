import CoreGraphics
import Foundation

private var failed = 0
func expect(_ is: Bool, _ what: String) {
    print(`is` ? "ok    " : "FAILED", what)
    if !`is` { failed += 1 }
}
struct ChecksFailed: Error {}

func checks(script: URL, fonts: URL, out: URL) throws {
    let bench = try Bench(script: script, fonts: fonts)
    bench.run(0.5)
    bench.write("home", to: out)
    expect(bench.last("caption")?.isEmpty == false, "the caption says \(bench.last("caption") ?? "nothing")")
    bench.clearTimes()
    bench.run(1)
    print("at home: core \(median(bench.coreMs)) ms, worst \(worst(bench.coreMs)); drawing \(median(bench.drawMs)) ms, worst \(worst(bench.drawMs))")
    if failed > 0 { throw ChecksFailed() }
}
