import AVFoundation
import ExpoModulesCore

/// Reads text aloud. Apple's voices run on the phone.
final class Voice: NSObject, AVSpeechSynthesizerDelegate {
  private let speaker = AVSpeechSynthesizer()
  private var open: Promise?
  private var current: AVSpeechUtterance?
  /// Whether it speaks, and one beat for every word: Apple does not hand out the sound itself while it is played.
  var speaking: (Bool, Double) -> Void = { _, _ in }

  override init() {
    super.init()
    speaker.delegate = self
  }

  /// `name` is the identifier of one of `voices`, `rate` 1 is normal.
  func speak(_ text: String, language: String, name: String?, rate: Float, promise: Promise) {
    stop()
    let wish = name.flatMap(AVSpeechSynthesisVoice.init(identifier:)).flatMap { $0.language.hasPrefix(language.prefix(2)) ? $0 : nil }
    guard let voice = wish ?? AVSpeechSynthesisVoice(language: language) else {
      return promise.reject(Exception(name: "NoVoice", description: "No voice for this language is installed on this phone."))
    }
    // Heard even when the phone is set to silent: the person has just asked for it.
    // With the microphone open, the session belongs to the ear and allows both.
    if AVAudioSession.sharedInstance().category != .playAndRecord { try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio, options: .duckOthers) }
    let utterance = AVSpeechUtterance(string: text)
    utterance.voice = voice
    utterance.rate = min(AVSpeechUtteranceMaximumSpeechRate, max(AVSpeechUtteranceMinimumSpeechRate, AVSpeechUtteranceDefaultSpeechRate * (rate > 1 ? 1 + (rate - 1) * 0.4 : rate)))
    current = utterance
    open = promise
    speaker.speak(utterance)
  }

  func stop() {
    if current != nil { speaking(false, 0) }
    current = nil
    open?.resolve(false)
    open = nil
    if speaker.isSpeaking { speaker.stopSpeaking(at: .immediate) }
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
    guard utterance === current else { return }
    speaking(false, 0)
    current = nil
    open?.resolve(true)
    open = nil
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didStart utterance: AVSpeechUtterance) { if utterance === current { speaking(true, 0.3) } }
  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, willSpeakRangeOfSpeechString characterRange: NSRange, utterance: AVSpeechUtterance) {
    if utterance === current { speaking(true, min(1, 0.45 + Double(characterRange.length) * 0.05)) }
  }
}
