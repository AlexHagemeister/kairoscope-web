import Foundation
import Metal

/// The light at the beginning of time, drawn by the graphics chip: first the web's squares of 4 pt, each worked out as
/// src/app/app/line/light-cells.ts does it, then all of them smoothed up to the screen, as a canvas does it, and over them the first
/// stars (first-stars.ts there). Every number it is drawn from comes from there (core/light-cells.ts, core/build.mjs), and
/// mac/LightChecks.swift holds the two side by side.
final class Light {
    /// What does not change, and is there as long as the app is once the light has been near.
    final class Kit: @unchecked Sendable {
        let device: MTLDevice
        let queue: MTLCommandQueue
        fileprivate let cells, smooth, stars: MTLRenderPipelineState
        /// The clouds, how the light thins out, its grain, and the stars.
        fileprivate let tables: MTLBuffer

        /// Takes a while the first time on a phone, so never on the main thread. Says what is missing where it cannot be had.
        init(tables file: URL?) throws {
            guard let device = MTLCreateSystemDefaultDevice(), let queue = device.makeCommandQueue() else { throw Missing(what: "There is no Metal") }
            guard let file, let data = try? Data(contentsOf: file), data.count > 4 * Light.starsFrom else { throw Missing(what: "light.bin is not there, or too short") }
            guard let tables = data.withUnsafeBytes({ device.makeBuffer(bytes: $0.baseAddress!, length: data.count, options: .storageModeShared) }) else { throw Missing(what: "There is no memory for it") }
            // From its source, since a build that compiles it needs Xcode's Metal toolchain, which is a download of its own.
            // With a Light.metal in its place this is device.makeDefaultLibrary().
            let options = MTLCompileOptions()
            // In the order that is written, or years as two floats would be no more exact than as one.
            options.mathMode = .safe
            let library = try device.makeLibrary(source: Light.shader, options: options)
            let pipeline = { (place: String, part: String, format: MTLPixelFormat) in
                let about = MTLRenderPipelineDescriptor()
                about.vertexFunction = library.makeFunction(name: place)
                about.fragmentFunction = library.makeFunction(name: part)
                about.colorAttachments[0].pixelFormat = format
                if part == "star" {
                    about.colorAttachments[0].isBlendingEnabled = true
                    about.colorAttachments[0].destinationRGBBlendFactor = .oneMinusSourceAlpha
                    about.colorAttachments[0].destinationAlphaBlendFactor = .oneMinusSourceAlpha
                }
                return try device.makeRenderPipelineState(descriptor: about)
            }
            cells = try pipeline("stretch", "cells", Light.cellFormat)
            smooth = try pipeline("stretch", "smooth", Light.format)
            stars = try pipeline("grain", "star", Light.format)
            (self.device, self.queue, self.tables) = (device, queue, tables)
        }
    }

    struct Missing: Error { let what: String }

    /// Metal's memory for the numbers of a frame, used again once the frame is over.
    private final class Spare: @unchecked Sendable {
        private let lock = NSLock()
        private var all: [MTLBuffer] = []
        func take(_ length: Int, _ device: MTLDevice) -> MTLBuffer? {
            lock.lock()
            defer { lock.unlock() }
            // After the screen has another size the old ones are of no use.
            all.removeAll { $0.length != length }
            return all.popLast() ?? device.makeBuffer(length: length, options: .storageModeShared)
        }
        func give(_ one: MTLBuffer) {
            lock.lock()
            defer { lock.unlock() }
            all.append(one)
        }
    }

    static let format = MTLPixelFormat.bgra8Unorm
    private static let cellFormat = MTLPixelFormat.rgba8Unorm
    private static let starsFrom = 256 * 256 + 261 + 1024

    private let kit: Kit
    /// The squares, as they were worked out last.
    private(set) var cells: MTLTexture?
    private var numbers: [Float] = []
    private let spare = Spare()
    /// They are to be worked out anew. The core says so once, and a frame may be dropped.
    private var isNew = false

    init(_ kit: Kit) { self.kit = kit }

    /// What the core says of it.
    func take(_ from: UnsafeBufferPointer<Float>) {
        if numbers.count == from.count { numbers.withUnsafeMutableBufferPointer { _ = $0.update(fromContentsOf: from) } } else { numbers = Array(from) }
        isNew = isNew || numbers[6] == 1
    }
    /// The chip did not get done what it was asked for, so the squares cannot be trusted.
    func again() { isNew = true }
    /// Whether the core has any of it in view: the light itself, or stars.
    static func shows(_ numbers: UnsafeBufferPointer<Float>) -> Bool { numbers[0] > 0 || numbers[32] > 0 }
    /// How far it reaches up and down from the line, in points. The stars lie within it.
    var reach: CGFloat { CGFloat(numbers[4]) }

    /// Into `target`, whose left edge is that of the screen, over the ground. `line` is how far down in it the line is, and `scale`
    /// is px for a point. False when something could not be had, and then it is to be drawn again.
    @discardableResult
    func draw(into target: MTLTexture, line: CGFloat, scale: CGFloat, ground: UInt32, with commands: MTLCommandBuffer) -> Bool {
        var isWhole = true
        let pass = { (into: MTLTexture, clear: MTLClearColor, state: MTLRenderPipelineState?, from: Float, to: Float, more: (MTLRenderCommandEncoder) -> Void, over: (MTLRenderCommandEncoder) -> Void) in
            let about = MTLRenderPassDescriptor()
            about.colorAttachments[0].texture = into
            about.colorAttachments[0].loadAction = .clear
            about.colorAttachments[0].storeAction = .store
            about.colorAttachments[0].clearColor = clear
            guard let encoder = commands.makeRenderCommandEncoder(descriptor: about) else { return isWhole = false }
            if let state {
                encoder.setRenderPipelineState(state)
                // Across, from 0 to 1. Nothing is worked out beside it.
                encoder.setVertexBytes([from, to], length: 8, index: 0)
                more(encoder)
                encoder.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
            }
            over(encoder)
            encoder.endEncoding()
        }
        if numbers[0] > 0 {
            let (columns, rows) = (Int(numbers[2]), Int(numbers[3]))
            if cells?.width != columns || cells?.height != rows {
                let about = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: Light.cellFormat, width: columns, height: rows, mipmapped: false)
                about.usage = [.renderTarget, .shaderRead]
                about.storageMode = .private
                cells = kit.device.makeTexture(descriptor: about)
                isNew = true
            }
            if isNew, let cells, let sent = spare.take(4 * numbers.count, kit.device) {
                isNew = false
                sent.contents().copyMemory(from: numbers, byteCount: 4 * numbers.count)
                commands.addCompletedHandler { [spare] _ in spare.give(sent) }
                pass(cells, MTLClearColor(red: 0, green: 0, blue: 0, alpha: 0), kit.cells, numbers[7] / Float(columns), numbers[8] / Float(columns), {
                    // Over 4 KB, so not as bytes.
                    $0.setFragmentBuffer(sent, offset: 0, index: 0)
                    $0.setFragmentBuffer(kit.tables, offset: 0, index: 1)
                }, { _ in })
                isNew = !isWhole
            }
            isWhole = isWhole && !isNew
        } else { cells = nil }
        let part = { (shift: UInt32) in Float((ground >> shift) & 255) / 255 }
        let (red, green, blue) = (part(16), part(8), part(0))
        let from = Float(Int(CGFloat(numbers[1]) * scale)) / Float(target.width)
        pass(target, MTLClearColor(red: Double(red), green: Double(green), blue: Double(blue), alpha: 1), cells == nil ? nil : kit.smooth, from, 1, {
            // The rest of `ground` is how far down the squares begin.
            let values: [Float] = [red, green, blue, Float(line - CGFloat(numbers[4])) * Float(scale), numbers[0], numbers[1] * Float(scale), numbers[5] * Float(scale), 0]
            $0.setFragmentBytes(values, length: 4 * values.count, index: 0)
            $0.setFragmentTexture(cells, index: 0)
        }, {
            guard numbers[32] > 0 else { return }
            $0.setRenderPipelineState(kit.stars)
            $0.setVertexBytes(Array(numbers[32..<48]) + [Float(target.width), Float(target.height), Float(line), Float(scale)], length: 80, index: 0)
            $0.setVertexBuffer(kit.tables, offset: 4 * Light.starsFrom, index: 1)
            $0.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4, instanceCount: (kit.tables.length / 4 - Light.starsFrom) / 12)
        })
        return isWhole
    }

    /// `of` is core/light-cells.ts's head and columns, and the names are those of light.ts.
    private static let shader = """
    #include <metal_stdlib>
    using namespace metal;

    vertex float4 stretch(uint i [[vertex_id]], constant float2 &across [[buffer(0)]]) {
        return float4(mix(across.x, across.y, float(i & 1)) * 2 - 1, i < 2 ? 1 : -1, 0, 1);
    }

    static float ease(float from, float to, float value) {
        float t = saturate((value - from) / (to - from));
        return t * t * (3 - 2 * t);
    }
    static float tileAt(constant float *tile, float u, float v) {
        float2 corner = floor(float2(u, v));
        float2 part = float2(u, v) - corner;
        int4 at = int4(int2(corner), int2(corner) + 1) & 255;
        float upper = mix(tile[at.y * 256 + at.x], tile[at.y * 256 + at.z], part.x);
        float lower = mix(tile[at.w * 256 + at.x], tile[at.w * 256 + at.z], part.x);
        return mix(upper, lower, part.y);
    }
    static float cloudAt(constant float *tile, constant float *layers, constant float *drift, float x, float y) {
        float sum = 0;
        for (int i = 0; i < 2; i++) {
            constant float *layer = layers + 4 * i;
            float u = layer[1] + x * layer[0];
            float v = layer[2] + y * layer[0];
            sum += layer[3] * (tileAt(tile, u + drift[0], v + drift[1]) + tileAt(tile, v + drift[2], u + 90 + drift[3]));
        }
        return sum * 0.8;
    }

    fragment float4 cells(float4 place [[position]], constant float *of [[buffer(0)]], constant float *tables [[buffer(1)]]) {
        int column = int(place.x), row = int(place.y);
        constant float *all = of + 48 + 12 * column;
        float age = all[3], foggy = all[4], fogLight = all[5], free = all[6], light = all[7], glow = all[8], clouds = all[9], open = all[11];
        bool torn = all[10] > 0;
        float TORN = of[12], CLOUDS = of[13], BRIGHT = of[14], OUTLINE = of[15], WALL_LIGHT = of[16];
        constant float *tile = tables, *falloff = tables + 65536, *grains = falloff + 261;

        float y = (row + 0.5) * of[5] - of[4];
        float out = abs(y) / open;
        float strength = 0;
        if (out < 1.6) {
            if (clouds > 0) {
                float cloud = clouds * cloudAt(tile, of + 17, of + 25, place.x * of[5] - of[9], y);
                float here = torn ? 1 - ease(of[10], of[11], age + TORN * cloud) : foggy;
                float billow = 1 + CLOUDS * (cloud > 0 ? cloud * BRIGHT : cloud);
                light = here * fogLight * billow + (1 - here) * free + 4 * here * (1 - here) * WALL_LIGHT;
                out *= 1 - OUTLINE * here * cloud;
            }
            light += glow * (1 - light);
            if (out < 1.3) strength = light * falloff[int(max(0.0, out) * 200)];
        }
        float grain = grains[(row * 151 + column * 57) & 1023] * min(1.0, strength * 60);
        // In whole steps, as a canvas keeps them.
        float alpha = saturate(rint(strength * 255 + grain) / 255);
        return float4(rint(float3(all[0], all[1], all[2])) / 255 * alpha, alpha);
    }

    fragment float4 smooth(float4 place [[position]], constant float *of [[buffer(0)]], texture2d<float> cells [[texture(0)]]) {
        constexpr sampler linear(filter::linear, address::clamp_to_edge);
        float2 size = float2(cells.get_width(), cells.get_height());
        float2 at = float2(place.x, place.y - of[3]) / of[6];
        // A px that the beginning lies in has a part of it, and nothing exists left of that.
        float strength = at.y < 0 || at.y > size.y ? 0 : of[4] * saturate(place.x + 0.5 - of[5]);
        float4 light = cells.sample(linear, at / size) * strength;
        return float4(light.rgb + float3(of[0], of[1], of[2]) * (1 - light.a), 1);
    }

    struct Grain { float4 place [[position]]; float2 from; float radius; float4 color; };

    // `of` is the stars' part of the head (drawFirstStars), and then how large the target is, where the line is, and the scale.
    vertex Grain grain(uint i [[vertex_id]], uint which [[instance_id]], constant float *of [[buffer(0)]], constant float *grains [[buffer(1)]]) {
        constant float *one = grains + 12 * which;
        float room = of[4], most = of[6], scale = of[19];
        float x = ((one[0] - of[1]) + (one[1] - of[2])) * of[3] + of[10] / 2;
        float open = most * tanh(min(20.0, (of[7] * sqrt(max(0.0, x - of[5])) + 2) / most));
        float strength = ease(one[3] - of[8], one[3], room) * one[4];
        float2 middle = float2(x + one[5] * room, of[18] + one[2] * open * of[9] + one[6] * room) * scale;
        float radius = one[7] * (0.5 + room / 2) * scale;
        float2 corner = (float2(i & 1, i >> 1) * 2 - 1) * (radius + 1);
        Grain out;
        float2 at = (middle + corner) / float2(of[16], of[17]);
        // Those that do not show are nowhere, and cost nothing.
        bool isOut = strength <= 0 || x < -8 || x > of[10] + 8;
        out.place = isOut ? float4(-2, -2, 0, 1) : float4(at.x * 2 - 1, 1 - at.y * 2, 0, 1);
        out.from = corner;
        out.radius = radius;
        out.color = float4(float3(one[8], one[9], one[10]), 1) * strength;
        return out;
    }
    fragment float4 star(Grain in [[stage_in]]) {
        return in.color * saturate(in.radius - length(in.from) + 0.5);
    }
    """
}
