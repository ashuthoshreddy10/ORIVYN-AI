import AVFoundation
import Speech

/// The only place in Orivy Voice that opens the microphone. Works while ORIVYN is on the screen; iOS shows its orange dot for as long as it is open.
/// Waiting for the phrase, each piece of sound is looked at once and then forgotten. One utterance stays in memory until it was turned into words.
final class Ear {
  /// type, and what belongs to it
  var tell: ([String: Any]) -> Void = { _ in }
  var threshold: Float = 0.5
  var endSilence = 900

  private let queue = DispatchQueue(label: "orivy.ear")
  private let engine = AVAudioEngine()
  private var converter: AVAudioConverter?
  private let wake: WakeWordEngine?
  private var armed = false, held: String?, running = false, capturing = false
  private var sound = [Int16](), ends = Endpointer(), early = false, db = -99.0, retry = Retry(), trying = 0
  private var waited = 0, limit = 0, skip = 0, high = 0, pause = 0, since = 0
  private var request: SFSpeechAudioBufferRecognitionRequest?, task: SFSpeechRecognitionTask?, words: String?, finished = false, failed = false, asked: ((String?) -> Void)?
  private var watching = [NSObjectProtocol]()
  private static let format = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true)!

  init(model: Data?) {
    wake = model.flatMap { try? OrivyWakeEngine(model: $0) }
    let c = NotificationCenter.default
    watching.append(c.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: nil) { [weak self] n in
      let began = (n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt).flatMap(AVAudioSession.InterruptionType.init) == .began
      self?.queue.async { self?.interrupted(began) }
    })
    // The part of iOS that does sound was restarted: everything has to be built anew.
    watching.append(c.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: nil, queue: nil) { [weak self] _ in self?.queue.async { self?.restart() } })
    // Headphones came or went: the microphone is another one now, with another format.
    watching.append(c.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil) { [weak self] _ in self?.queue.async { self?.restart() } })
  }
  deinit { watching.forEach(NotificationCenter.default.removeObserver) }

  var allowed: Bool { AVAudioSession.sharedInstance().recordPermission == .granted }
  var open: Bool { queue.sync { running } }
  var waiting: Bool { queue.sync { running && armed && held == nil } }
  var holding: String? { queue.sync { held } }

  func arm() -> Bool { queue.sync { armed = wake != nil; guard armed, held == nil else { return false }; if ensure() { return true }; later(); return false } }
  func disarm() { queue.sync { armed = false; trying += 1; retry.reset(); if !capturing { close() } } }
  func hold(_ why: String) { queue.sync { held = why; forget(); close() } }
  func release(_ why: String) { queue.sync { if held == why { held = nil; if armed { _ = ensure() } } } }

  func capture(_ waitMs: Int, live language: String?) -> Bool {
    queue.sync {
      guard held == nil, ensure() else { return false }
      cancelWords()
      if !early { sound.removeAll(keepingCapacity: true); ends = Endpointer(); skip = 0 }
      waited = 0; limit = waitMs / 20; capturing = true
      if let language { follow(language) }
      if early { early = false; if ends.started { tell(["type": "speechStart"]) }; if ends.ended { tell(["type": "speechEnd"]) } }
      return true
    }
  }
  /// The person says that this was all.
  func enough() { queue.async { guard self.capturing, self.ends.started, !self.ends.ended else { return }; self.ends.finish(); self.tell(["type": "speechEnd"]) } }
  func take() -> Data { queue.sync { sound.withUnsafeBufferPointer { Data(buffer: $0) } } }
  func drop() { queue.sync { cancelWords(); forget(); if !armed { close() } } }

  private func forget() { for i in sound.indices { sound[i] = 0 }; sound.removeAll(); capturing = false; early = false; ends = Endpointer() }

  /// Tries again after a failure, in ever longer steps, for as long as listening is wanted.
  private func later() {
    trying += 1; let mine = trying
    queue.asyncAfter(deadline: .now() + retry.next()) { [weak self] in
      guard let self, self.trying == mine, self.armed, self.held == nil else { return }
      if self.ensure() { self.tell(["type": "resumed"]) } else { self.later() }
    }
  }
  private func broken(_ why: String) { tell(["type": "failed", "why": why]); if armed && held == nil { later() } }

  private func ensure() -> Bool {
    if running && engine.isRunning { return true }
    guard allowed else { return false }
    do {
      let session = AVAudioSession.sharedInstance()
      try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothHFP, .duckOthers])
      try session.setActive(true)
      let input = engine.inputNode, from = input.outputFormat(forBus: 0)
      guard from.sampleRate > 0, let c = AVAudioConverter(from: from, to: Self.format) else { return false }
      converter = c
      input.removeTap(onBus: 0)
      input.installTap(onBus: 0, bufferSize: 2048, format: from) { [weak self] buffer, _ in self?.convert(buffer) }
      engine.prepare()
      try engine.start()
      wake?.reset()
      running = true
      return true
    } catch { close(); return false }
  }
  private func close() {
    guard running else { return }
    running = false
    engine.inputNode.removeTap(onBus: 0)
    engine.stop()
    queue.async { [weak self] in self?.wake?.reset() } // it remembers the last second and a half
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }
  private func restart() { guard running else { return }; running = false; engine.inputNode.removeTap(onBus: 0); engine.stop(); if !ensure() { broken("The microphone changed and did not answer.") } }
  private func interrupted(_ began: Bool) {
    if began { guard running || armed else { return }; cancelWords(); forget(); close(); held = "call"; tell(["type": "interrupted", "why": "call"]) } else if held == "call" { held = nil; tell(["type": "resumed"]) }
  }

  private func convert(_ buffer: AVAudioPCMBuffer) {
    guard let converter, let out = AVAudioPCMBuffer(pcmFormat: Self.format, frameCapacity: AVAudioFrameCount(Double(buffer.frameLength) * 16000 / buffer.format.sampleRate) + 32) else { return }
    var given = false, error: NSError?
    converter.convert(to: out, error: &error) { _, status in
      if given { status.pointee = .noDataNow; return nil }
      given = true; status.pointee = .haveData; return buffer
    }
    guard error == nil, out.frameLength > 0, let data = out.int16ChannelData?[0] else { return }
    let part = Array(UnsafeBufferPointer(start: data, count: Int(out.frameLength)))
    queue.async { [weak self] in self?.hear(part) }
  }

  private func hear(_ part: [Int16]) {
    guard running else { return }
    let e = part.reduce(0.0) { $0 + Double($1) * Double($1) } / Double(max(1, part.count))
    db = 20 * log10(e.squareRoot() / 32768 + 1e-5)
    part.withUnsafeBufferPointer { p in wake?.feed(p) { self.judge($0) } }
    if (capturing || early) && !ends.ended && sound.count < 16000 * 40 { sound += part; if !ends.started && !early && sound.count > 8000 { sound.removeFirst(sound.count - 4000) } }
    if early && sound.count > 16000 * 12 { forget() }
    if capturing {
      append(part)
      since += part.count
      if since >= 1600 { since = 0; tell(["type": "level", "level": min(1, max(0, (db + 62) / 50))]) }
    }
  }

  /// The same rules as `heard` in Ear.kt.
  private func judge(_ h: Heard) {
    if pause > 0 { pause -= 1 } else if armed || capturing {
      high = h.wake >= threshold ? high + 1 : 0
      if high >= 2 && !(capturing && ends.started && !ends.ended) {
        high = 0; pause = 100; forget(); early = true; skip = 10
        tell(["type": "wake", "score": h.wake]); return
      }
    }
    guard capturing || early, !ends.ended else { return }
    if skip > 0 { skip -= 1; return }
    waited += 1
    let before = ends.started
    if before && sound.count >= 16000 * 40 { ends.finish(); if capturing { tell(["type": "speechEnd"]) }; return }
    switch ends.hear(speech: h.speech, db: db, endSilence: endSilence) {
    case .began: if capturing { tell(["type": "speechStart"]) }
    case .ended: if capturing { tell(["type": "speechEnd"]) }
    case .nothing: if !before && capturing && waited > limit { cancelWords(); forget(); tell(["type": "silence"]) }
    }
  }

  // --- words, by Apple's recogniser on the phone. Never by the one on Apple's servers.

  static func dictates(_ language: String) -> Bool { SFSpeechRecognizer(locale: Locale(identifier: language))?.supportsOnDeviceRecognition == true }

  private func follow(_ language: String) {
    guard SFSpeechRecognizer.authorizationStatus() == .authorized, let r = SFSpeechRecognizer(locale: Locale(identifier: language)), r.supportsOnDeviceRecognition, r.isAvailable else { return }
    let q = SFSpeechAudioBufferRecognitionRequest()
    q.requiresOnDeviceRecognition = true
    q.shouldReportPartialResults = true
    q.addsPunctuation = true
    request = q; words = ""; finished = false; failed = false
    if early { append(sound) }
    task = r.recognitionTask(with: q) { [weak self] result, error in
      self?.queue.async {
        guard let self, self.request === q else { return }
        if let result { self.words = result.bestTranscription.formattedString; if result.isFinal { self.finished = true } else { self.tell(["type": "partial", "text": self.words ?? ""]) } }
        if error != nil { if self.words?.isEmpty != false { self.failed = true }; self.finished = true }
        if self.finished { self.settle() }
      }
    }
  }
  private func append(_ part: [Int16]) {
    guard let request, !part.isEmpty, let b = AVAudioPCMBuffer(pcmFormat: Self.format, frameCapacity: AVAudioFrameCount(part.count)) else { return }
    b.frameLength = b.frameCapacity
    part.withUnsafeBufferPointer { b.int16ChannelData![0].update(from: $0.baseAddress!, count: part.count) }
    request.append(b)
  }
  /// The words of the utterance, nil when Apple's recogniser is not there and another way is needed.
  func finishWords(_ done: @escaping (String?) -> Void) {
    queue.async {
      guard let q = self.request else { return done(nil) }
      q.endAudio(); self.asked = done
      if self.finished { self.settle() } else { self.queue.asyncAfter(deadline: .now() + 4) { if self.request === q { self.finished = true; self.failed = self.words?.isEmpty != false; self.settle() } } }
    }
  }
  private func settle() { guard let done = asked else { return }; asked = nil; let w = failed ? nil : words; cancelWords(); done(w) }
  private func cancelWords() { let done = asked; asked = nil; task?.cancel(); task = nil; request = nil; words = nil; done?(nil) }
}

/// Two soft tones, up for "I am listening", down for "done".
final class Chime {
  private var player: AVAudioPlayer?
  func play(_ start: Bool) {
    let n = 2720
    var wav = Data("RIFF".utf8)
    func put<T: FixedWidthInteger>(_ v: T) { withUnsafeBytes(of: v.littleEndian) { wav.append(contentsOf: $0) } }
    put(UInt32(36 + n * 2)); wav.append(Data("WAVEfmt ".utf8)); put(UInt32(16)); put(UInt16(1)); put(UInt16(1)); put(UInt32(16000)); put(UInt32(32000)); put(UInt16(2)); put(UInt16(16)); wav.append(Data("data".utf8)); put(UInt32(n * 2))
    for i in 0..<n { let f = (i < n / 2) == start ? 660.0 : 880.0, k = Double(i % (n / 2)) / Double(n / 2); put(Int16(sin(2 * .pi * f * Double(i) / 16000) * sin(.pi * k) * 5200)) }
    player = try? AVAudioPlayer(data: wav)
    player?.play()
  }
}
