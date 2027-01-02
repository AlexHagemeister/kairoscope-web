import CoreGraphics
import Foundation

private var failed = 0
func expect(_ isTrue: Bool, _ what: String) {
    print(isTrue ? "ok    " : "FAILED", what)
    if !isTrue { failed += 1 }
}
struct ChecksFailed: Error {}

private func photo(_ hue: CGFloat, _ width: Int = 270, _ height: Int = 360) -> CGImage {
    let context = Painter.context(width, height, CGColorSpace(name: CGColorSpace.sRGB)!)!
    context.setFillColor(CGColor(srgbRed: 0.2 + 0.5 * hue, green: 0.35, blue: 0.7 - 0.5 * hue, alpha: 1))
    context.fill(CGRect(x: 0, y: 0, width: width, height: height))
    context.setFillColor(CGColor(srgbRed: 0.95, green: 0.8, blue: 0.5, alpha: 1))
    context.fillEllipse(in: CGRect(x: 60, y: 60, width: 90, height: 90))
    return context.makeImage()!
}
private func json(_ text: String?) -> [String: Any] {
    (text.flatMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) } as? [String: Any]) ?? [:]
}
private func text(_ object: Any) -> String { String(data: try! JSONSerialization.data(withJSONObject: object), encoding: .utf8)! }
/// How long a drawing takes, and that it is not far longer than it was: 2 to 3 ms for the line and 5 for the disc on an M-series
/// Mac. There is room for a Mac that is busy.
private func times(_ bench: Bench, _ what: String) {
    let f = { (n: Double) in String(format: "%.2f", n) }
    print("       \(what): core \(f(median(bench.coreMs))) ms, 99% \(f(worst(bench.coreMs))). drawing \(f(median(bench.drawMs))) ms, 99% \(f(worst(bench.drawMs))). disc \(f(median(bench.discMs))) ms, 99% \(f(worst(bench.discMs)))")
    expect(median(bench.drawMs) < 9 && median(bench.discMs) < 15, "that is quick enough")
}

/// A life of photos: 300 of them, and 42 spans.
private func aLife() -> (has: String, photos: [String: CGImage]) {
    var photos: [String: CGImage] = [:]
    let life = (0..<300).map { i -> (entry: [String: Any], photo: [String: Any]) in
        photos["p\(i)"] = photo(CGFloat(i % 10) / 10)
        let day: [String: Any] = ["v": 1, "from": ["year": 1990 + (i * 7) % 36, "month": 1 + (i * 5) % 12, "day": 1 + (i * 11) % 28, "hour": 12, "minute": 5], "about": false]
        return (["id": "e\(i)", "name": i % 3 == 0 ? "Thing \(i)" : "", "timing": ["start": day, "end": NSNull()]], ["id": "p\(i)", "entryId": "e\(i)", "place": 1, "taken": day, "ratio": 0.75])
    }
    let spans = (0..<42).map { i -> [String: Any] in
        let year = { (year: Int) -> [String: Any] in ["v": 1, "from": ["year": year], "about": i % 3 == 0] }
        return ["id": "s\(i)", "name": "Span \(i)", "timing": ["start": year(1988 + i * 9 % 36), "end": year(1990 + i * 9 % 36 + i % 5)]]
    }
    return (text(["entries": life.map(\.entry) + spans, "photos": life.map(\.photo)]), photos)
}

/// From now to all of time and back, slowly enough that every zoom is drawn, in a line of its own each time, so that nothing is known yet.
func pace(script: URL, fonts: URL, out: URL) throws {
    let (life, photos) = aLife()
    let f = { (n: Double) in String(format: "%.2f", n) }
    for (what, all) in [("nothing of one's own", #"{"entries":[],"photos":[]}"#), ("300 photos and 42 spans", life)] {
        let bench = try Bench(script: script, fonts: fonts)
        bench.photos = photos
        bench.core.call("have", all)
        bench.run(0.3)
        let first = bench.coreMs.max() ?? 0
        for isOut in [true, false] {
            bench.clearTimes()
            bench.zoomThroughTime(out: isOut)
            let all = bench.frameMs.sorted()
            print("       all of time \(isOut ? "out" : "in "), \(what): \(all.count) frames, median \(f(median(all))) ms, 99% \(f(worst(all))), most \(all.suffix(3).map(f).joined(separator: " ")). core \(f(median(bench.coreMs))), most \(f(bench.coreMs.max() ?? 0)).\(isOut ? " Laying out history \(f(bench.resizeMs)), and the first frames \(f(first)) at most" : "")")
            expect(median(all) < 8, "that is quick enough")
            if isOut {
                expect(bench.last("seen") != nil && bench.core.strings.contains("10 billion years ago"), "all of time is there, and its history")
                bench.write("11-all-of-time, \(what)", to: out)
            }
        }
    }
    // The same with the plain line, as it is where there is no Metal.
    for hasLight in [false, true] {
        let bench = try Bench(script: script, fonts: fonts)
        bench.hasLight = hasLight
        bench.core.call("have", #"{"entries":[],"photos":[]}"#)
        bench.zoomThroughTime(out: true)
        let say = { (what: String) in
            let light = bench.lightMs.isEmpty ? "" : ". The light: \(bench.lightMs.count) times, \(f(median(bench.askMs))) ms to ask for, 99% \(f(worst(bench.askMs))), and the graphics chip \(f(median(bench.lightMs))), 99% \(f(worst(bench.lightMs)))"
            print("       \(hasLight ? "the light" : "a plain line"), \(what): core \(f(median(bench.coreMs))) ms, 99% \(f(worst(bench.coreMs))), drawing \(f(median(bench.drawMs))), 99% \(f(worst(bench.drawMs)))\(light)")
        }
        bench.clearTimes()
        bench.run(1)
        say("all of time at rest")
        if hasLight { expect(bench.light != nil && bench.lightMs.count < 3, "a light that does not move is drawn once") }
        bench.clearTimes()
        bench.zoomIntoTheLight()
        say("zooming into it")
        bench.clearTimes()
        bench.run(1)
        say("the first second at rest")
        expect(["blinding light", "13.8 billion"].contains { bench.last("age")?.contains($0) == true }, "the first second is in view")
        bench.write("12-the-first-second\(hasLight ? "" : ", plain")", to: out)
        if hasLight {
            expect(median(bench.lightMs) < 8, "that is quick enough")
            // Two taps, and it is a clock again.
            bench.core.call("returnToNow")
            bench.run(6)
            expect(bench.light == nil, "at home nothing is left of the light")
        }
    }
}

/// What a painter that has drawn `before` makes of `ops`.
private func painted(_ ops: [Double], after before: [Double] = [], strings: [String], _ typefaces: Typefaces) -> Data {
    let painter = Painter(typefaces: typefaces)
    painter.strings = strings
    if !before.isEmpty { painter.draw(before, before.count, in: Painter.context(60, 30, CGColorSpace(name: CGColorSpace.sRGB)!)!) }
    let context = Painter.context(60, 30, CGColorSpace(name: CGColorSpace.sRGB)!)!
    painter.draw(ops, ops.count, in: context)
    return Data(bytes: context.data!, count: context.bytesPerRow * context.height)
}

func checks(script: URL, fonts: URL, out: URL) throws {
    let bench = try Bench(script: script, fonts: fonts)
    let core = bench.core
    let middle = CGPoint(x: bench.size.width / 2, y: bench.size.height / 2)
    core.call("have", #"{"entries":[],"photos":[]}"#)
    bench.run(0.5)
    bench.write("1-home", to: out)
    expect(bench.last("caption")?.contains(":") == true, "the caption says \(bench.last("caption") ?? "nothing")")
    bench.clearTimes()
    bench.run(1)
    times(bench, "at home")

    // A tap on the dot, and a photo from the camera.
    expect(core.call("onDot", middle.x)!.toBool() && !core.call("onDot", middle.x - 60)!.toBool(), "the dot is known, and what is beside it")
    bench.tap(middle.x, middle.y)
    expect(bench.last("began") == "now", "a tap on the dot begins something now")
    expect(bench.last("when") == "just now", "it says just now")
    expect(bench.last("alone") == nil, "it waits for a second tap")
    bench.run(0.4)
    expect(bench.last("alone") != nil, "and then no more")
    bench.run(1.2)
    bench.write("2-adding", to: out)
    bench.photos["a"] = photo(0.9)
    let took = json(core.call("took", Date().timeIntervalSince1970 * 1000)?.toString())
    let x = took["x"] as? Double ?? -1
    expect(x > 0 && x < bench.size.width, "its point is on the screen, at \(x)")
    core.call("land", text(["entry": ["id": "e", "name": "", "timing": took["timing"]!], "photo": ["id": "a", "entryId": "e", "place": 1, "taken": took["taken"]!, "ratio": 0.75]]))
    bench.run(0.35)
    bench.write("3-landing", to: out)
    bench.run(2)
    bench.write("4-landed", to: out)
    let lies = core.call("lies", "a")!
    expect(lies.isObject, "its picture is on the line, \(lies.isObject ? lies.toDictionary()! : [:])")
    expect(abs((bench.last("away") == "yes" ? 1 : 0)) == 0, "and the present is in the middle again")
    core.call("say", "e", "First light over the bay", "")
    bench.run(1)
    bench.write("5-named", to: out)

    // A tap on the picture opens it.
    if let spot = lies.toDictionary(), let px = spot["x"] as? Double, let py = spot["y"] as? Double {
        bench.tap(px, py)
        bench.run(0.5)
        expect((json(bench.last("open"))["pages"] as? [[String: String]])?.first?["photo"] == "a", "a tap on the picture opens it")
    }

    // Two taps take it back.
    bench.told = []
    bench.tap(middle.x, middle.y)
    bench.run(0.1)
    bench.tap(middle.x, middle.y)
    bench.run(0.5)
    expect(bench.last("taken back") != nil, "a second tap takes it back")

    // The past, and a photo that says when it was taken.
    bench.drag(from: CGPoint(x: 200, y: 600), to: CGPoint(x: 200, y: 240), seconds: 0.25)
    bench.run(0.8)
    bench.clearTimes()
    bench.drag(from: CGPoint(x: 200, y: 600), to: CGPoint(x: 205, y: 300), seconds: 0.25)
    bench.run(0.8)
    times(bench, "zooming")
    bench.write("6-further-out", to: out)
    bench.told = []
    bench.tap(100, middle.y)
    expect(bench.last("began") == "then", "a tap on the past begins something then: \(bench.last("when") ?? "")")
    bench.run(1)
    let chose = json(core.call("chose", "2019:06:03 16:05:09", "", "-07:00")?.toString())
    expect((chose["taken"] as? [String: Any])?["from"] != nil && bench.last("when")?.contains("2019") == true, "a chosen photo is from when it was taken: \(bench.last("when") ?? "")")

    // The disc.
    bench.openDisc(CGSize(width: 353, height: 310))
    bench.run(0.5)
    bench.write("7-disc", to: out, disc: true)
    bench.clicks = []
    bench.clearTimes()
    bench.drag(from: CGPoint(x: 120, y: 90), to: CGPoint(x: 260, y: 90), seconds: 0.25, turning: true)
    bench.run(0.1)
    bench.write("8-disc-turning", to: out, disc: true)
    bench.run(2)
    times(bench, "turning the disc")
    expect(bench.clicks.count > 2 && bench.clicks.allSatisfy { $0 == 1 }, "turning the years clicks for each: \(bench.clicks.count)")
    bench.write("9-disc-at-rest", to: out, disc: true)
    expect(bench.last("when")?.contains("2019") == false, "and says another year: \(bench.last("when") ?? "")")
    core.call("close")
    bench.run(1.5)

    // After many words, a font has a high number too.
    var words = [String](repeating: "", count: 1100)
    (words[2], words[3], words[1030]) = ("June", "July", "300 12px Jost")
    let says = { (text: Double) -> [Double] in [8, text, 1030, 0, 5, 20, 1, 1, 1, 1] }
    expect(painted(says(3), after: says(2), strings: words, bench.typefaces) == painted(says(3), strings: words, bench.typefaces), "a word is not taken for another one, however many there were")

    let life = aLife()
    bench.photos = life.photos
    // The first has to be as the app has it. The others must have seen every frame, since an image is sent once.
    let counts = ProcessInfo.processInfo.environment["CREWS"]?.split(separator: ",").compactMap { Int($0) } ?? []
    bench.compare(counts)
    core.call("have", life.has)
    bench.run(1.5)
    bench.clearTimes()
    for _ in 0..<2 {
        bench.drag(from: CGPoint(x: 200, y: 600), to: CGPoint(x: 200, y: 200), seconds: 0.3)
        bench.run(0.4)
    }
    times(bench, "300 photos and 42 spans, zooming")
    for one in bench.compared() { print(String(format: "       %d strips: %.2f ms, 99%% %.2f, %d frames differ, by %d of 255 at most", one.count, one.ms, one.slowest, one.differs, one.most), bench.rows[one.count]?.sorted { $0.key < $1.key }.map { "\($0.key):\($0.value)" }.joined(separator: " ") ?? "") }
    bench.write("10-a-life", to: out)
    try pace(script: script, fonts: fonts, out: out)
    print(failed == 0 ? "All well." : "\(failed) failed.")
    if failed > 0 { exit(1) }
}
