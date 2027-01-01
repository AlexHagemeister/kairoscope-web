import Foundation
import JavaScriptCore
import Metal

/// The squares of the light at the beginning: what the shader makes of them, and what the web's own code does, in the same views.
func lightChecks(_ out: URL) {
    guard let kit = Light.Kit(tables: out.appendingPathComponent("light.bin")) else { return expect(MTLCreateSystemDefaultDevice() == nil, "there is no light only where there is no Metal") }
    let context = JSContext()!
    context.exceptionHandler = { print("FAILED", $1?.toString() ?? "?") }
    context.evaluateScript(try! String(contentsOf: out.appendingPathComponent("light-check.js"), encoding: .utf8))
    let year = 31_557_600.0
    let light = Light(kit)
    var (most, differ, all) = (0, 0, 0)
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
            }
        }
    }
    print("       \(differ) of \(all) numbers in the light differ, by \(most) of 255 at most")
    expect(all > 100_000 && most <= 1 && differ < all / 100, "the light at the beginning is the web's")

    for zoom in [year, 1e6 * year] {
        let star = context.objectForKeyedSubscript("star").call(withArguments: [zoom, 393, 852])!
        let count = JSObjectGetTypedArrayLength(context.jsGlobalContextRef, star.atIndex(0).jsValueRef, nil)
        light.take(UnsafeBufferPointer(start: JSObjectGetTypedArrayBytesPtr(context.jsGlobalContextRef, star.atIndex(0).jsValueRef, nil)!.assumingMemoryBound(to: Float.self), count: count))
        let about = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: Light.format, width: 1179, height: 2556, mipmapped: false)
        about.usage = .renderTarget
        about.storageMode = .shared
        let (picture, commands) = (kit.device.makeTexture(descriptor: about)!, kit.queue.makeCommandBuffer()!)
        light.draw(into: picture, line: 426, scale: 3, ground: 0xFF050403, with: commands)
        commands.commit()
        commands.waitUntilCompleted()
        var px = [UInt8](repeating: 0, count: 4)
        picture.getBytes(&px, bytesPerRow: 4, from: MTLRegionMake2D(589, Int((426 + star.atIndex(1).toDouble()) * 3), 1, 1), mipmapLevel: 0)
        expect(px[2] > 200, "a star is where the web has it, at \(zoom == year ? "a year" : "a million years") to a point")
    }
}
