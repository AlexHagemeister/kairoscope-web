import AVFoundation
import CoreHaptics
import UIKit

/// What a hand feels, and the jewel it hears. Nothing sounds on a simulator.
@MainActor
final class Feel {
    /// What a mark going by feels like: light, and sharper the finer its ring is, as its sound is higher.
    private static let sharpness: [Float] = [0.5, 0.6, 0.7, 0.8, 0.9, 1]
    private static let loudness: [Double] = [0.3, 0.5, 0.75, 1]
    private static let light: Float = 0.62
    /// Two clicks are never closer than a crown's teeth (player.ts).
    private static let gap = 0.024

    private let engine: CHHapticEngine?
    private var clicks: [[CHHapticPatternPlayer]] = []
    private var landing: CHHapticPatternPlayer?
    private var pressing: CHHapticPatternPlayer?
    private var isRunning = false
    private var last = -Double.infinity
    private let light = UIImpactFeedbackGenerator(style: .light)
    private let full = UIImpactFeedbackGenerator(style: .medium)
    private let jewel: (Int) -> [Float]
    #if !targetEnvironment(simulator)
    private lazy var sound = Sound(jewel: jewel)
    #endif

    init(jewel: @escaping (Int) -> [Float]) {
        self.jewel = jewel
        engine = CHHapticEngine.capabilitiesForHardware().supportsHaptics ? try? CHHapticEngine() : nil
        engine?.playsHapticsOnly = true
        // The phone may stop it at any time, and then it starts again with the next thing that is felt.
        engine?.stoppedHandler = { [weak self] _ in Task { @MainActor in self?.isRunning = false } }
        engine?.resetHandler = { [weak self] in
            Task { @MainActor in
                self?.isRunning = false
                self?.clicks = []
                self?.ready()
            }
        }
    }

    /// Makes what it needs, and starts nothing.
    func prepare() {
        #if !targetEnvironment(simulator)
        _ = sound
        #endif
        makePlayers()
    }
    /// Call it before something is about to be felt.
    func ready() {
        #if !targetEnvironment(simulator)
        sound.ready()
        #endif
        guard let engine else {
            light.prepare()
            full.prepare()
            return
        }
        makePlayers()
        guard !isRunning else { return }
        isRunning = true
        engine.start { [weak self] error in if error != nil { Task { @MainActor in self?.isRunning = false } } }
    }

    private func makePlayers() {
        guard let engine, clicks.isEmpty else { return }
        clicks = Feel.sharpness.map { sharp in Feel.loudness.compactMap { loud in
            try? engine.makePlayer(with: CHHapticPattern(events: [Feel.tap(Feel.light * Float(loud), sharp)], parameters: []))
        } }
        // The photo comes down softly and is there: a full, low tap, and a breath of it after.
        landing = try? engine.makePlayer(with: CHHapticPattern(events: [
            Feel.tap(0.95, 0.3),
            CHHapticEvent(eventType: .hapticContinuous, parameters: [CHHapticEventParameter(parameterID: .hapticIntensity, value: 0.35), CHHapticEventParameter(parameterID: .hapticSharpness, value: 0.1),
                                                                    CHHapticEventParameter(parameterID: .decayTime, value: 0.14), CHHapticEventParameter(parameterID: .sustained, value: 0)], relativeTime: 0.01, duration: 0.15),
        ], parameters: []))
        pressing = try? engine.makePlayer(with: CHHapticPattern(events: [Feel.tap(0.8, 0.85)], parameters: []))
    }

    private static func tap(_ strong: Float, _ sharp: Float) -> CHHapticEvent {
        CHHapticEvent(eventType: .hapticTransient, parameters: [CHHapticEventParameter(parameterID: .hapticIntensity, value: strong), CHHapticEventParameter(parameterID: .hapticSharpness, value: sharp)], relativeTime: 0)
    }

    func rest() {
        engine?.stop()
        isRunning = false
        #if !targetEnvironment(simulator)
        sound.rest()
        #endif
    }

    private func play(_ player: CHHapticPatternPlayer?, late: Double = 0, or generator: UIImpactFeedbackGenerator) {
        if !isRunning { ready() }
        guard let engine, let player, (try? player.start(atTime: late > 0 ? engine.currentTime + late : CHHapticTimeImmediate)) != nil else { return generator.impactOccurred() }
    }

    /// A mark went by. One that would lag behind the hand is left out, and a fast run is softer, so it purrs (player.ts).
    func click(_ ring: Int, _ loud: Double, _ late: Double) {
        let now = CACurrentMediaTime()
        let at = max(now + late, last + Feel.gap)
        guard at - now < 0.07 else { return }
        let strong = loud * (0.55 + 0.45 * max(0, min(1, (at - last - Feel.gap) / 0.08)))
        last = at
        let ring = min(max(ring, 0), Feel.sharpness.count - 1)
        if !isRunning { ready() }
        let level = Feel.loudness.enumerated().min { abs($0.element - strong) < abs($1.element - strong) }!.offset
        play(clicks.indices.contains(ring) && clicks[ring].indices.contains(level) ? clicks[ring][level] : nil, late: at - now, or: light)
        #if !targetEnvironment(simulator)
        sound.play(ring, Float(strong), in: at - now)
        #endif
    }
    /// Something begins under a finger.
    func touch() {
        click(2, 1, 0)
    }
    func shutter() { play(pressing, or: full) }
    func land() { play(landing, or: full) }
}

#if !targetEnvironment(simulator)
/// Plays the jewel (src/app/app/jewel.ts), with whatever else the phone plays, and not at all in silent mode.
private final class Sound: @unchecked Sendable {
    private let engine = AVAudioEngine()
    private let voices = (0..<8).map { _ in AVAudioPlayerNode() }
    private let buffers: [AVAudioPCMBuffer]
    private let queue = DispatchQueue(label: "sound", qos: .userInteractive)
    private var turn = 0

    init(jewel: (Int) -> [Float]) {
        let format = AVAudioFormat(standardFormatWithSampleRate: 48_000, channels: 1)!
        buffers = (0..<6).map { ring in
            let samples = jewel(ring)
            let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(max(1, samples.count)))!
            buffer.frameLength = AVAudioFrameCount(samples.count)
            for (i, sample) in samples.enumerated() { buffer.floatChannelData![0][i] = sample }
            return buffer
        }
        for voice in voices {
            engine.attach(voice)
            engine.connect(voice, to: engine.mainMixerNode, format: format)
        }
    }

    func ready() {
        queue.async { [self] in
            guard !engine.isRunning else { return }
            let session = AVAudioSession.sharedInstance()
            // It mixes by itself. Without it nothing may sound, since the category there was before stops their music.
            guard (try? session.setCategory(.ambient)) != nil else { return }
            try? session.setPreferredIOBufferDuration(0.005)
            try? session.setActive(true)
            guard (try? engine.start()) != nil else { return }
            voices.forEach { $0.play() }
        }
    }
    func rest() {
        queue.async { [self] in
            voices.forEach { $0.stop() }
            engine.stop()
        }
    }
    func play(_ ring: Int, _ loud: Float, in seconds: Double) {
        let at = AVAudioTime(hostTime: mach_absolute_time() + AVAudioTime.hostTime(forSeconds: max(0, seconds)))
        queue.async { [self] in
            guard engine.isRunning else { return }
            turn = (turn + 1) % voices.count
            let voice = voices[turn]
            voice.volume = loud
            voice.scheduleBuffer(buffers[ring], at: seconds > 0.002 ? at : nil)
        }
    }
}
#endif
