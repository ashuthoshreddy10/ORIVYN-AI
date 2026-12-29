import Foundation

/// Finds the beginning and the end of what somebody says. The same as `Endpointer` in Care.kt, with the same numbers; measured with wakeword/endpoint.py.
struct Endpointer {
  enum Now { case nothing, began, ended }
  /// dB below the loudest moment of the person, how much less with every second after the third, and the least.
  static let margin = 12.0, narrow = 1.0, least = 6.0, fall = 1.0
  private var talk: Float = 0, voiced = 0, quiet = 0, energy = 0.0, peak = -99.0, steps = 0
  private(set) var started = false, ended = false

  /// One step of 20 ms: how much it sounds like speech, and how loud it is in dB.
  mutating func hear(speech: Float, db: Double, endSilence: Int) -> Now {
    if ended { return .nothing }
    talk = talk * 0.7 + speech * 0.3
    energy = energy * 0.9 + 0.1 * pow(10, db / 10)
    let level = 10 * log10(energy + 1e-9)
    if !started {
      voiced = talk > 0.5 ? voiced + 1 : 0
      if voiced < 8 { return .nothing }
      started = true; quiet = 0; peak = level; steps = 0
      return .began
    }
    steps += 1
    peak = max(peak - Self.fall * 0.02, level)
    let margin = max(Self.least, Self.margin - Self.narrow * max(0, Double(steps) * 0.02 - 3))
    quiet = talk < 0.4 || level < peak - margin ? quiet + 1 : 0
    if quiet * 20 < endSilence { return .nothing }
    ended = true
    return .ended
  }
  mutating func finish() { ended = true }
}

/// When to try the microphone again after it failed: soon at first, then ever more rarely.
struct Retry {
  private static let waits = [2.0, 5, 15, 60, 300]
  private var n = 0
  mutating func next() -> Double { defer { n += 1 }; return Self.waits[min(n, Self.waits.count - 1)] }
  mutating func reset() { n = 0 }
}
