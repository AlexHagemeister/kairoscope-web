import Foundation
import Metal

/// The light at the beginning of time, drawn by the graphics chip: first the web's squares of 4 pt, each worked out as
/// src/app/app/line/light-cells.ts does it, and then all of them smoothed up to the screen, as a canvas does it. Every number it is
/// drawn from comes from there (core/light-cells.ts, core/build.mjs), and mac/LightChecks.swift holds the two side by side.
final class Light {
    /// What does not change, and is there as long as the app is once the light has been near.
    final class Kit: @unchecked Sendable {
        let device: MTLDevice
        let queue: MTLCommandQueue
        fileprivate let cells, smooth: MTLRenderPipelineState
        /// The clouds, how the light thins out, and its grain.
        fileprivate let tables: MTLBuffer

        /// Takes a while the first time on a phone, so never on the main thread. Nil where there is no Metal, or something is wrong.
        init?(tables file: URL) {
            guard let device = MTLCreateSystemDefaultDevice(), let queue = device.makeCommandQueue(), let data = try? Data(contentsOf: file), data.count == 4 * Light.tableCount,
                  let tables = data.withUnsafeBytes({ device.makeBuffer(bytes: $0.baseAddress!, length: data.count, options: .storageModeShared) }) else { return nil }
            do {
                // From its source, since a build that compiles it needs Xcode's Metal toolchain, which is a download of its own.
                // With a Light.metal in its place this is device.makeDefaultLibrary().
                let library = try device.makeLibrary(source: Light.shader, options: nil)
                let pipeline = { (part: String, format: MTLPixelFormat) in
                    let about = MTLRenderPipelineDescriptor()
                    about.vertexFunction = library.makeFunction(name: "stretch")
                    about.fragmentFunction = library.makeFunction(name: part)
                    about.colorAttachments[0].pixelFormat = format
                    return try device.makeRenderPipelineState(descriptor: about)
                }
                (cells, smooth) = try (pipeline("cells", Light.cellFormat), pipeline("smooth", Light.format))
            } catch {
                NSLog("The light cannot be drawn: \(error)")
                return nil
            }
            (self.device, self.queue, self.tables) = (device, queue, tables)
        }
    }

    static let format = MTLPixelFormat.bgra8Unorm
    private static let cellFormat = MTLPixelFormat.rgba8Unorm
    private static let tableCount = 256 * 256 + 261 + 1024

    private let kit: Kit
    /// The squares, as they were worked out last.
    private(set) var cells: MTLTexture?
    private var numbers: [Float] = []
    /// They are to be worked out anew. The core says so once, and a frame may be dropped.
    private var isNew = false

    init(_ kit: Kit) { self.kit = kit }

    /// What the core says of it.
    func take(_ from: UnsafeBufferPointer<Float>) {
        numbers = Array(from)
        isNew = isNew || numbers[6] == 1
    }
    /// How far it reaches up and down from the line, in points.
    var reach: CGFloat { CGFloat(numbers[4]) }

    /// Into `target`, whose left edge is that of the screen, over the ground. `line` is how far down in it the line is, and `scale`
    /// is px for a point.
    func draw(into target: MTLTexture, line: CGFloat, scale: CGFloat, ground: UInt32, with commands: MTLCommandBuffer) {
        let (columns, rows) = (Int(numbers[2]), Int(numbers[3]))
        if cells?.width != columns || cells?.height != rows {
            let about = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: Light.cellFormat, width: columns, height: rows, mipmapped: false)
            about.usage = [.renderTarget, .shaderRead]
            about.storageMode = .private
            cells = kit.device.makeTexture(descriptor: about)
            isNew = true
        }
        guard let cells else { return }
        let pass = { (into: MTLTexture, clear: MTLClearColor, state: MTLRenderPipelineState, from: Float, to: Float, more: (MTLRenderCommandEncoder) -> Void) in
            let about = MTLRenderPassDescriptor()
            about.colorAttachments[0].texture = into
            about.colorAttachments[0].loadAction = .clear
            about.colorAttachments[0].storeAction = .store
            about.colorAttachments[0].clearColor = clear
            guard let encoder = commands.makeRenderCommandEncoder(descriptor: about) else { return }
            encoder.setRenderPipelineState(state)
            // Across, from 0 to 1. Nothing is worked out beside it.
            encoder.setVertexBytes([from, to], length: 8, index: 0)
            more(encoder)
            encoder.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
            encoder.endEncoding()
        }
        if isNew {
            isNew = false
            pass(cells, MTLClearColor(red: 0, green: 0, blue: 0, alpha: 0), kit.cells, numbers[7] / Float(columns), numbers[8] / Float(columns)) {
                // Over 4 KB, so not as bytes.
                $0.setFragmentBuffer(kit.device.makeBuffer(bytes: numbers, length: 4 * numbers.count, options: .storageModeShared), offset: 0, index: 0)
                $0.setFragmentBuffer(kit.tables, offset: 0, index: 1)
            }
        }
        let part = { (shift: UInt32) in Float((ground >> shift) & 255) / 255 }
        let (red, green, blue) = (part(16), part(8), part(0))
        let from = Float(Int(CGFloat(numbers[1]) * scale)) / Float(target.width)
        pass(target, MTLClearColor(red: Double(red), green: Double(green), blue: Double(blue), alpha: 1), kit.smooth, from, 1) {
            // The rest of `ground` is how far down the squares begin.
            let values: [Float] = [red, green, blue, Float(line - reach) * Float(scale), numbers[0], numbers[1] * Float(scale), numbers[5] * Float(scale), 0]
            $0.setFragmentBytes(values, length: 4 * values.count, index: 0)
            $0.setFragmentTexture(cells, index: 0)
        }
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
        constant float *all = of + 32 + 12 * column;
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
    """
}
