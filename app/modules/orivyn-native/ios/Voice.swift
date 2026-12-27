import AVFoundation
import ExpoModulesCore

/// Reads text aloud. Apple's voices run on the phone.
final class Voice: NSObject, AVSpeechSynthesizerDelegate {
  private let speaker = AVSpeechSynthesizer()
  private var open: Promise?
  private var current: AVSpeechUtterance?

  override init() {
    super.init()
    speaker.delegate = self
  }

  func speak(_ text: String, language: String, promise: Promise) {
    stop()
    guard let voice = AVSpeechSynthesisVoice(language: language) else {
      return promise.reject(Exception(name: "NoVoice", description: "No voice for this language is installed on this phone."))
    }
    // Heard even when the phone is set to silent: the person has just asked for it.
    try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio, options: .duckOthers)
    let utterance = AVSpeechUtterance(string: text)
    utterance.voice = voice
    current = utterance
    open = promise
    speaker.speak(utterance)
  }

  func stop() {
    current = nil
    open?.resolve(false)
    open = nil
    if speaker.isSpeaking { speaker.stopSpeaking(at: .immediate) }
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
    guard utterance === current else { return }
    current = nil
    open?.resolve(true)
    open = nil
  }
}
