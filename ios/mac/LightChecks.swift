import Foundation
import JavaScriptCore
import Metal

/// The squares of the light at the beginning: what the shader makes of them, and what the web's own code does, in the same views.
func lightChecks(_ out: URL) {
    guard let kit = try? Light.Kit(tables: out.appendingPathComponent("light.bin")) else { return expect(MTLCreateSystemDefaultDevice() == nil, "there is no light only where there is no Metal") }
    do {
        _ = try Light.Kit(tables: nil)
        expect(false, "without its file there is no light, and it says so")
    } catch { expect((error as? Light.Missing)?.what.contains("light.bin") == true, "without its file there is no light, and it says so") }
    let context = JSContext()!
    context.exceptionHandler = { print("FAILED", $1?.toString() ?? "?") }
    context.evaluateScript(try! String(contentsOf: out.appendingPathComponent("light-check.js"), encoding: .utf8))
    let year = 31_557_600.0
    let light = Light(kit)
    var (most, differ, all) = (0, 0, 0)
    var (smoothMost, smoothDiffer, smoothAll) = (0, 0, 0)
    for zoom in [0.001, 1, 86_400, 30 * year, 1000 * year, 3000 * year, 20_000 * year, 1e6 * year, 84e6 * year] {
        for x0 in [28, 195.3, -4000] where x0 > 0 || zoom <= 1000 * year {
            for clouds in [1, 0.4] {
                // A phone that has been on for 40 days.
                let both = context.objectForKeyedSubscript("squares").call(withArguments: [x0, zoom, 393, 852, 3.456e9 + zoom.truncatingRemainder(dividingBy: 977), clouds])!
                let bytes = { (i: Int) in JSObjectGetTypedArrayBytesPtr(context.jsGlobalContextRef, both.atIndex(i).jsValueRef, nil)! }
                let count = JSObjectGetTypedArrayLength(context.jsGlobalContextRef, both.atIndex(0).jsValueRef, nil)
                light.take(UnsafeBufferPointer(start: bytes(0).assumingMemoryBound(to: Float.self), count: count))
                let commands = kit.queue.makeCommandBuffer()!
                let about = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: Light.format, width: 393, height: 852, mipmapped: false)
                about.usage = .renderTarget
                light.draw(into: kit.device.makeTexture(descriptor: about)!, line: 426, scale: 1, ground: 0xFF050403, with: commands)
                let cells = light.cells!
                let length = cells.width * cells.height * 4
                let back = kit.device.makeBuffer(length: length, options: .storageModeShared)!
                let copy = commands.makeBlitCommandEncoder()!
                copy.copy(from: cells, sourceSlice: 0, sourceLevel: 0, sourceOrigin: MTLOrigin(), sourceSize: MTLSize(width: cells.width, height: cells.height, depth: 1),
                          to: back, destinationOffset: 0, destinationBytesPerRow: cells.width * 4, destinationBytesPerImage: length)
                copy.endEncoding()
                commands.commit()
                commands.waitUntilCompleted()
                let (ours, web) = (back.contents().assumingMemoryBound(to: UInt8.self), bytes(1).assumingMemoryBound(to: UInt8.self))
                for i in 0..<length {
                    // The web's are not laid under their own strength yet.
                    let strength = Double(web[i / 4 * 4 + 3])
                    let want = i % 4 == 3 ? strength : Double(web[i]) * strength / 255
                    let off = Int(abs(Double(ours[i]) - want).rounded())
                    (most, differ, all) = (max(most, off), differ + (off > 0 ? 1 : 0), all + (strength > 0 ? 1 : 0))
                }

                // The same squares smoothed: each px lies between the middles of four, and what is left of the Big Bang is ground. Once
                // whole, and once as it fades.
                var numbers = Array(UnsafeBufferPointer(start: bytes(0).assumingMemoryBound(to: Float.self), count: count))
                if clouds < 1 { numbers[0] = 0.5 }
                numbers[32] = 0
                numbers.withUnsafeBufferPointer { light.take($0) }
                let shown = picture(of: light, with: kit)
                let (columns, rows, reach) = (cells.width, cells.height, Double(numbers[4]))
                let at = { (column: Int, row: Int, part: Int) -> Double in
                    let i = 4 * (min(rows - 1, max(0, row)) * columns + min(columns - 1, max(0, column)))
                    return part == 3 ? Double(web[i + 3]) : Double(web[i + part]) * Double(web[i + 3]) / 255
                }
                for y in stride(from: 1, to: 2556, by: 5) {
                    for x in stride(from: y % 7, to: 1179, by: 7) {
                        let (u, v) = ((Double(x) + 0.5) / 12, (Double(y) + 0.5 - 3 * (426 - reach)) / 12)
                        let isIn = v >= 0 && v <= Double(rows)
                        let (left, top) = (Int((u - 0.5).rounded(.down)), Int((v - 0.5).rounded(.down)))
                        let (s, t) = (u - 0.5 - Double(left), v - 0.5 - Double(top))
                        let here = isIn ? Double(numbers[0]) * min(1, max(0, Double(x) + 1 - 3 * max(0, x0))) : 0
                        let between = { (part: Int) in
                            let (upper, lower) = (at(left, top, part) * (1 - s) + at(left + 1, top, part) * s, at(left, top + 1, part) * (1 - s) + at(left + 1, top + 1, part) * s)
                            return (upper * (1 - t) + lower * t) * here
                        }
                        let alpha = between(3) / 255
                        for (part, ground) in [5.0, 4, 3].enumerated() {
                            let off = Int(abs(Double(shown[4 * (y * 1179 + x) + 2 - part]) - between(part) - ground * (1 - alpha)).rounded())
                            (smoothMost, smoothDiffer, smoothAll) = (max(smoothMost, off), smoothDiffer + (off > 0 ? 1 : 0), smoothAll + (alpha > 0 ? 1 : 0))
                        }
                    }
                }
            }
        }
    }
    print("       \(differ) of \(all) numbers in the light differ, by \(most) of 255 at most")
    expect(all > 100_000 && most <= 1 && differ < all / 100, "the light at the beginning is the web's")
    print("       \(smoothDiffer) of \(smoothAll) numbers differ once it is smoothed, by \(smoothMost) of 255 at most")
    expect(smoothAll > 100_000 && smoothMost <= 2 && smoothDiffer < smoothAll / 5, "and so it is once it is smoothed, and ends at the Big Bang")

    // The stars, as the web's own code puts them there, one circle over the other, and here in full numbers.
    (most, differ, all) = (0, 0, 0)
    var circles = 0
    // All of time, where about half have room, then more and more of them, and then one from close by.
    for (x0, zoom) in [(28, 84e6 * year), (28, 2e7 * year), (60, 8e6 * year), (60, 3e6 * year), (-300, 1e6 * year), (nil, 1e6 * year), (nil, year)] as [(Double?, Double)] {
        let both = context.objectForKeyedSubscript("stars").call(withArguments: [x0 as Any? ?? NSNull(), zoom, 393, 852])!
        let list = { (i: Int) in (JSObjectGetTypedArrayBytesPtr(context.jsGlobalContextRef, both.atIndex(i).jsValueRef, nil)!, JSObjectGetTypedArrayLength(context.jsGlobalContextRef, both.atIndex(i).jsValueRef, nil)) }
        light.take(UnsafeBufferPointer(start: list(0).0.assumingMemoryBound(to: Float.self), count: list(0).1))
        let ours = picture(of: light, with: kit)
        var want = [Double](repeating: 0, count: 1179 * 2556 * 3)
        for i in 0..<1179 * 2556 { (want[3 * i], want[3 * i + 1], want[3 * i + 2]) = (5, 4, 3) }
        let all7 = UnsafeBufferPointer(start: list(1).0.assumingMemoryBound(to: Double.self), count: list(1).1)
        for at in stride(from: 0, to: all7.count, by: 7) {
            circles += 1
            let (x, y, radius) = (3 * all7[at], 3 * all7[at + 1], 3 * all7[at + 2])
            for row in stride(from: max(0, Int(y - radius - 2)), to: min(2556, Int(y + radius + 3)), by: 1) {
                for column in stride(from: max(0, Int(x - radius - 2)), to: min(1179, Int(x + radius + 3)), by: 1) {
                    let covers = min(1, max(0, radius - hypot(Double(column) + 0.5 - x, Double(row) + 0.5 - y) + 0.5)) * all7[at + 3]
                    guard covers > 0 else { continue }
                    for part in 0..<3 { want[3 * (row * 1179 + column) + part] += (all7[at + 4 + part] - want[3 * (row * 1179 + column) + part]) * covers }
                }
            }
        }
        compare(ours, want)
    }
    print("       \(circles) circles of stars: \(differ) of \(all) numbers differ, by \(most) of 255 at most")
    expect(circles > 500 && most <= 3 && differ < all / 20, "the first stars are where the web has them, as large, and as strong")

    /// By more than what rounding to whole steps makes of it.
    func compare(_ ours: [UInt8], _ want: [Double]) {
        for i in 0..<1179 * 2556 {
            for part in 0..<3 {
                let off = Int((abs(Double(ours[4 * i + 2 - part]) - want[3 * i + part])).rounded())
                if want[3 * i + part] > Double(6 - part) { all += 1 }
                if off > 0 { (most, differ) = (max(most, off), differ + (off > 1 ? 1 : 0)) }
            }
        }
    }
}

/// What the screen of a phone shows of it, without the line.
private func picture(of light: Light, with kit: Light.Kit) -> [UInt8] {
    let about = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: Light.format, width: 1179, height: 2556, mipmapped: false)
    about.usage = .renderTarget
    about.storageMode = .shared
    let (picture, commands) = (kit.device.makeTexture(descriptor: about)!, kit.queue.makeCommandBuffer()!)
    light.draw(into: picture, line: 426, scale: 3, ground: 0xFF050403, with: commands)
    commands.commit()
    commands.waitUntilCompleted()
    var px = [UInt8](repeating: 0, count: 1179 * 2556 * 4)
    picture.getBytes(&px, bytesPerRow: 1179 * 4, from: MTLRegionMake2D(0, 0, 1179, 2556), mipmapLevel: 0)
    return px
}
