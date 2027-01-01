#if !targetEnvironment(simulator)
@preconcurrency import AVFoundation
import CoreImage
import UIKit

/// The phone's camera. The session lives on a queue of its own, since starting it takes a while and would hold up the line.
/// It has no microphone: with one, a phone feels no haptics.
final class Camera: NSObject, Eye {
    let view: UIView
    var onSees: (Bool) -> Void = { _ in }
    var onCannot: (String, Bool) -> Void = { _, _ in }

    private let preview: AVCaptureVideoPreviewLayer
    private let session = AVCaptureSession()
    private let queue = DispatchQueue(label: "camera", qos: .userInteractive)
    private let photos = AVCapturePhotoOutput()
    private let frames = AVCaptureVideoDataOutput()
    private let newest = Newest()
    private var rotation: AVCaptureDevice.RotationCoordinator?
    private var device: AVCaptureDevice?
    /// What the zoom of 1 is on a phone with several lenses, which counts from its widest.
    private var one: CGFloat = 1
    private var isBack = true
    private var isOpen = false
    private var isSetUp = false
    /// Photos on their way. The session has to run until each is done.
    private var waiting: Set<Int64> = []
    /// Who is told of each. Kept until the phone says it is over, however late.
    private var told: [Int64: Waiting] = [:]
    /// It failed since it was opened, and was started again.
    private var hasFailed = false

    private final class Preview: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
    }

    override init() {
        let view = Preview()
        self.view = view
        preview = view.layer as! AVCaptureVideoPreviewLayer
        super.init()
        preview.session = session
        preview.videoGravity = .resizeAspectFill
        newest.onFirst = { [weak self] in
            Task { @MainActor in
                guard let self, self.isOpen else { return }
                self.onSees(true)
            }
        }
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(wasTaken), name: AVCaptureSession.wasInterruptedNotification, object: session)
        center.addObserver(self, selector: #selector(wasGivenBack), name: AVCaptureSession.interruptionEndedNotification, object: session)
        center.addObserver(self, selector: #selector(failed), name: AVCaptureSession.runtimeErrorNotification, object: session)
    }

    // MARK: open and close

    func prepare() {
        guard AVCaptureDevice.authorizationStatus(for: .video) == .authorized else { return }
        setUp()
    }

    func open(mayAsk: Bool) {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            let isNew = !isOpen
            isOpen = true
            setUp()
            newest.forget()
            if isNew {
                hasFailed = false
                rest()
            }
            start()
        case .notDetermined:
            guard mayAsk else { return }
            isOpen = true
            AVCaptureDevice.requestAccess(for: .video) { _ in
                Task { @MainActor in
                    guard self.isOpen else { return }
                    // It opens now, or says why not.
                    self.isOpen = false
                    self.open(mayAsk: true)
                }
            }
        default:
            if mayAsk { onCannot(eyeIsForbidden, true) }
        }
    }

    func close() {
        guard isOpen else { return }
        isOpen = false
        onSees(false)
        stop()
    }
    private func start() {
        queue.async { [session] in if !session.isRunning { session.startRunning() } }
    }
    /// A photo on its way would be lost with the session, so it stops after the last one.
    private func stop() {
        guard !isOpen, waiting.isEmpty else { return }
        queue.async { [session] in session.stopRunning() }
    }
    private func isOver(_ id: Int64) {
        guard waiting.remove(id) != nil else { return }
        stop()
    }
    /// As it is when nobody has touched it: no zoom, and nothing looked at in particular.
    private func rest() {
        guard let device else { return }
        queue.async { [one] in Camera.rest(device, one) }
    }
    nonisolated private static func rest(_ device: AVCaptureDevice, _ one: CGFloat) {
        guard (try? device.lockForConfiguration()) != nil else { return }
        defer { device.unlockForConfiguration() }
        device.videoZoomFactor = min(device.maxAvailableVideoZoomFactor, max(device.minAvailableVideoZoomFactor, one))
        look(device, at: CGPoint(x: 0.5, y: 0.5))
    }
    nonisolated private static func look(_ device: AVCaptureDevice, at point: CGPoint) {
        if device.isFocusPointOfInterestSupported, device.isFocusModeSupported(.continuousAutoFocus) {
            device.focusPointOfInterest = point
            device.focusMode = .continuousAutoFocus
        }
        if device.isExposurePointOfInterestSupported, device.isExposureModeSupported(.continuousAutoExposure) {
            device.exposurePointOfInterest = point
            device.exposureMode = .continuousAutoExposure
        }
    }

    @objc private func wasTaken(_ note: Notification) {
        let reason = (note.userInfo?[AVCaptureSessionInterruptionReasonKey] as? Int).flatMap(AVCaptureSession.InterruptionReason.init)
        // In the background it is always taken, and comes back by itself.
        guard reason != .videoDeviceNotAvailableInBackground else { return }
        Task { @MainActor in if self.isOpen { self.onCannot("Something else is using the camera.", false) } }
    }

    @objc private func wasGivenBack(_ note: Notification) {
        Task { @MainActor in
            guard self.isOpen else { return }
            // The next picture says that it sees again.
            self.newest.forget()
            self.start()
        }
    }

    /// Once it is started again, a little later. A camera that goes on failing is said to.
    @objc private func failed(_ note: Notification) {
        Task { @MainActor in
            guard self.isOpen else { return }
            guard !self.hasFailed else { return self.onCannot("The camera does not start just now.", false) }
            self.hasFailed = true
            try? await Task.sleep(for: .seconds(0.5))
            guard self.isOpen else { return }
            self.newest.forget()
            self.start()
        }
    }

    // MARK: setting up

    private func setUp() {
        guard !isSetUp else { return }
        isSetUp = true
        use(isBack: isBack, isFirst: true)
    }

    private func use(isBack: Bool, isFirst: Bool) {
        let kinds: [AVCaptureDevice.DeviceType] = isBack
            ? [.builtInTripleCamera, .builtInDualWideCamera, .builtInDualCamera, .builtInWideAngleCamera]
            : [.builtInTrueDepthCamera, .builtInWideAngleCamera]
        let found = AVCaptureDevice.DiscoverySession(deviceTypes: kinds, mediaType: .video, position: isBack ? .back : .front).devices
        guard let device = kinds.lazy.compactMap({ kind in found.first { $0.deviceType == kind } }).first,
              let input = try? AVCaptureDeviceInput(device: device) else {
            return onCannot("There is no camera here.", false)
        }
        self.device = device
        one = 1 / max(0.01, device.displayVideoZoomFactorMultiplier)
        rotation = AVCaptureDevice.RotationCoordinator(device: device, previewLayer: preview)
        queue.async { [session, photos, frames, newest, one] in
            session.beginConfiguration()
            session.sessionPreset = .photo
            session.inputs.forEach(session.removeInput)
            if session.canAddInput(input) { session.addInput(input) }
            if isFirst {
                if session.canAddOutput(photos) { session.addOutput(photos) }
                frames.alwaysDiscardsLateVideoFrames = true
                frames.setSampleBufferDelegate(newest, queue: newest.queue)
                if session.canAddOutput(frames) { session.addOutput(frames) }
            }
            // As good as the phone can, and ready for the next one at once, where it has that.
            photos.maxPhotoQualityPrioritization = .quality
            if photos.isZeroShutterLagSupported { photos.isZeroShutterLagEnabled = true }
            if photos.isResponsiveCaptureSupported { photos.isResponsiveCaptureEnabled = true }
            if photos.isFastCapturePrioritizationSupported { photos.isFastCapturePrioritizationEnabled = true }
            if photos.isAutoDeferredPhotoDeliverySupported { photos.isAutoDeferredPhotoDeliveryEnabled = true }
            if let seen = frames.connection(with: .video) {
                if seen.isVideoRotationAngleSupported(90) { seen.videoRotationAngle = 90 }
                // As in a mirror, like the preview.
                if seen.isVideoMirroringSupported {
                    seen.automaticallyAdjustsVideoMirroring = false
                    seen.isVideoMirrored = !isBack
                }
            }
            session.commitConfiguration()
            // Only now is the format the one that the photos will have, and a size that it does not have is a crash.
            // 24 megapixels where there are that many, as the phone's own camera takes. 48 takes too long.
            let sizes = device.activeFormat.supportedMaxPhotoDimensions.filter { Int($0.width) * Int($0.height) < 26_000_000 }
            if let most = sizes.max(by: { Int($0.width) * Int($0.height) < Int($1.width) * Int($1.height) }) { photos.maxPhotoDimensions = most }
            Camera.rest(device, one)
            // What was seen until here came from the other camera.
            newest.forget()
        }
    }

    // MARK: using it

    func flip() -> Bool {
        // The photo on its way comes from the camera that would go.
        guard waiting.isEmpty else { return false }
        isBack.toggle()
        onSees(false)
        newest.close()
        use(isBack: isBack, isFirst: false)
        return true
    }

    func zoom(to factor: CGFloat) -> CGFloat {
        guard let device, (try? device.lockForConfiguration()) != nil else { return 1 }
        defer { device.unlockForConfiguration() }
        // Past ten times there is little left to see.
        let wanted = min(min(device.maxAvailableVideoZoomFactor, 10 * one), max(device.minAvailableVideoZoomFactor, factor * one))
        device.videoZoomFactor = wanted
        return wanted / one
    }

    func focus(at point: CGPoint) {
        guard let device, (try? device.lockForConfiguration()) != nil else { return }
        defer { device.unlockForConfiguration() }
        Camera.look(device, at: preview.captureDevicePointConverted(fromLayerPoint: point))
    }

    func shoot(_ done: @escaping (Result<Shot, Error>) -> Void) -> UIImage? {
        guard isOpen, session.isRunning, let connection = photos.connection(with: .video), connection.isActive, let newest = newest.picture() else { return nil }
        let settings = photos.availablePhotoCodecTypes.contains(.hevc)
            ? AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.hevc]) : AVCapturePhotoSettings()
        settings.photoQualityPrioritization = photos.maxPhotoQualityPrioritization
        settings.maxPhotoDimensions = photos.maxPhotoDimensions
        if photos.supportedFlashModes.contains(.auto) { settings.flashMode = .auto }
        // The app stays upright, and a photo is as the phone was held.
        if let angle = rotation?.videoRotationAngleForHorizonLevelCapture, connection.isVideoRotationAngleSupported(angle) { connection.videoRotationAngle = angle }
        let id = settings.uniqueID
        let one = Waiting(at: Date()) { result in
            Task { @MainActor in done(result) }
        } isOver: { [weak self] in
            Task { @MainActor in
                self?.told[id] = nil
                self?.isOver(id)
            }
        }
        waiting.insert(id)
        told[id] = one
        photos.capturePhoto(with: settings, delegate: one)
        // If the phone never says so, the camera does not stay on for it. A photo that comes later is kept all the same.
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(15))
            self?.isOver(id)
        }
        // After the photo is set off, since it takes a moment. It is the picture that was there before.
        return newest.image()
    }

    /// One photo on its way.
    private final class Waiting: NSObject, AVCapturePhotoCaptureDelegate {
        private let at: Date
        private let done: (Result<Shot, Error>) -> Void
        private let isOver: () -> Void
        private var isDone = false
        struct Nothing: Error {}

        init(at: Date, done: @escaping (Result<Shot, Error>) -> Void, isOver: @escaping () -> Void) { (self.at, self.done, self.isOver) = (at, done, isOver) }

        private func give(_ photo: AVCapturePhoto?, isProxy: Bool, _ error: Error?) {
            guard !isDone else { return }
            isDone = true
            if let data = photo?.fileDataRepresentation() { done(.success(Shot(data: data, isProxy: isProxy, at: at))) }
            else { done(.failure(error ?? Nothing())) }
        }
        func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) { give(photo, isProxy: false, error) }
        func photoOutput(_ output: AVCapturePhotoOutput, didFinishCapturingDeferredPhotoProxy proxy: AVCaptureDeferredPhotoProxy?, error: Error?) { give(proxy, isProxy: true, error) }
        func photoOutput(_ output: AVCapturePhotoOutput, didFinishCaptureFor settings: AVCaptureResolvedPhotoSettings, error: Error?) {
            // Always the last of them.
            give(nil, isProxy: false, error)
            isOver()
        }
    }

    /// The last picture that the camera saw. It is what flies to the line, since the photo itself takes a moment.
    private final class Newest: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, @unchecked Sendable {
        let queue = DispatchQueue(label: "camera frames", qos: .userInteractive)
        var onFirst: () -> Void = {}
        private let lock = NSLock()
        private var buffer: CVPixelBuffer?
        /// The camera was changed or started, and what comes first may still be from before.
        private var toSkip = 0
        private let drawing = CIContext(options: [.cacheIntermediates: false])

        /// Nothing counts until `forget`.
        func close() {
            lock.withLock { (buffer, toSkip) = (nil, .max) }
        }
        func forget() {
            lock.withLock { (buffer, toSkip) = (nil, 1) }
        }
        func captureOutput(_ output: AVCaptureOutput, didOutput sample: CMSampleBuffer, from connection: AVCaptureConnection) {
            let isFirst = lock.withLock {
                if toSkip > 0 { toSkip -= 1; return false }
                let isFirst = buffer == nil
                buffer = CMSampleBufferGetImageBuffer(sample)
                return isFirst
            }
            if isFirst { onFirst() }
        }
        func picture() -> Picture? { lock.withLock { buffer }.map { Picture(buffer: $0, drawing: drawing) } }
        struct Picture {
            let buffer: CVPixelBuffer
            let drawing: CIContext
            func image() -> UIImage {
                let seen = CIImage(cvPixelBuffer: buffer)
                return drawing.createCGImage(seen, from: seen.extent).map { UIImage(cgImage: $0) } ?? UIImage(ciImage: seen)
            }
        }
    }
}
#endif
