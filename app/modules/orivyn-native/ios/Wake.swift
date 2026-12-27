import Foundation

/// What was heard in the last 20 ms: how sure the engine is that the phrase just ended, and that somebody is speaking.
struct Heard { var wake: Float = 0; var speech: Float = 0 }

/// Listens for one phrase. The rest of the app knows only this, so another engine can take its place.
protocol WakeWordEngine: AnyObject {
  var phrase: String { get }
  /// 16 kHz mono sound, any number of samples. Calls back every 20 ms of sound.
  func feed(_ samples: UnsafeBufferPointer<Int16>, _ each: (Heard) -> Void)
  func reset()
}

struct WakeModelError: Error {}

/// ORIVYN's own engine, the same two networks and the same arithmetic as Wake.kt on Android (wakeword/ in the repository): a small one
/// listens all the time, and when it reacts, a larger one looks at the last second and a half again.
final class OrivyWakeEngine: WakeWordEngine {
  let phrase = "Hey Orivy"
  private let front = FrontEnd()
  private let net: Net, check: Net
  private var second = false, recent = [[Float]](repeating: [Float](repeating: 0, count: FrontEnd.bands), count: 149), at = 0, up = 0, sure: Float = 0

  init(model: Data) throws {
    let bytes = [UInt8](model)
    var at = 0
    net = try Net(bytes, &at)
    check = try Net(bytes, &at)
    guard at == bytes.count else { throw WakeModelError() }
  }

  func feed(_ samples: UnsafeBufferPointer<Int16>, _ each: (Heard) -> Void) {
    for s in samples where front.take(s) {
      let frame = front.measure()
      net.push(frame)
      recent[at] = frame
      at = (at + 1) % recent.count
      if !second {
        var h = net.step()
        up = h.wake >= 0.3 ? up + 1 : 0
        if up > 0, (up - 1) % 6 == 0, (up - 1) / 6 < 3 { look() }
        h.wake = up > 0 ? sure : 0
        each(h)
      }
      second.toggle()
    }
  }
  private func look() {
    check.reset()
    for i in 0..<recent.count { check.push(recent[(at + i) % recent.count]); if i % 2 == 0 { sure = check.step().wake } }
  }
  func reset() { front.reset(); net.reset(); second = false; at = 0; up = 0; for i in recent.indices { for b in 0..<FrontEnd.bands { recent[i][b] = 0 } } }
}

final class FrontEnd {
  static let win = 400, hop = 160, fft = 512, bands = 40
  private var history = [Float](repeating: 0, count: win)
  private var filled = 0
  private let hann = (0..<win).map { Float(0.5 - 0.5 * cos(2 * Double.pi * Double($0) / Double(win))) }
  private var re = [Float](repeating: 0, count: fft), im = [Float](repeating: 0, count: fft)
  private let turnRe = (0..<fft / 2).map { Float(cos(2 * Double.pi * Double($0) / Double(fft))) }
  private let turnIm = (0..<fft / 2).map { Float(-sin(2 * Double.pi * Double($0) / Double(fft))) }
  private let swap = (0..<fft).map { i in (0..<9).reduce(0) { $0 | ((i >> $1) & 1) << (8 - $1) } }
  private var from = [Int](), weights = [[Float]]()
  private var smooth = [Float](repeating: 0, count: bands), first = true
  private var frame = [Float](repeating: 0, count: bands)

  init() {
    func mel(_ f: Double) -> Double { 1127 * log(1 + f / 700) }
    func hz(_ m: Double) -> Double { 700 * (exp(m / 1127) - 1) }
    let low = mel(60), high = mel(7600), n = Self.bands
    let edge = (0..<n + 2).map { hz(low + (high - low) * Double($0) / Double(n + 1)) }
    for b in 0..<n {
      let all: [Float] = (0...Self.fft / 2).map { k in
        let f = Double(k) * 16000 / Double(Self.fft)
        return Float(max(0, min((f - edge[b]) / (edge[b + 1] - edge[b]), (edge[b + 2] - f) / (edge[b + 2] - edge[b + 1]))))
      }
      let start = all.firstIndex { $0 > 0 } ?? 0, end = all.lastIndex { $0 > 0 } ?? start - 1
      from.append(start)
      weights.append(end >= start ? Array(all[start...end]) : [])
    }
  }

  func reset() { filled = 0; first = true; for i in history.indices { history[i] = 0 } }
  func take(_ s: Int16) -> Bool { history[filled] = Float(s) / 32768; filled += 1; return filled == Self.win }

  func measure() -> [Float] {
    let win = Self.win, fft = Self.fft
    for i in 0..<fft { let j = swap[i]; re[i] = j < win ? history[j] * hann[j] : 0; im[i] = 0 }
    for i in 0..<win - Self.hop { history[i] = history[i + Self.hop] }
    filled = win - Self.hop
    var size = 2
    while size <= fft {
      let half = size / 2, stride = fft / size
      var block = 0
      while block < fft {
        for k in 0..<half {
          let c = turnRe[k * stride], s = turnIm[k * stride], a = block + k, b = a + half
          let x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c
          re[b] = re[a] - x; im[b] = im[a] - y
          re[a] += x; im[a] += y
        }
        block += size
      }
      size *= 2
    }
    for b in 0..<Self.bands {
      var e: Float = 0
      let w = weights[b], at = from[b]
      for k in w.indices { let j = at + k; e += w[k] * (re[j] * re[j] + im[j] * im[j]) }
      e /= Float(win)
      smooth[b] = first ? e : 0.97 * smooth[b] + 0.03 * e
      frame[b] = powf(e / powf(1e-7 + smooth[b], 0.96) + 2, 0.5) - 1.4142135
    }
    first = false
    return frame
  }
}

final class Net {
  private struct Layer { let kernel: Int, dilation: Int, span: Int; var deep = [Float](), deepBias = [Float](), point = [Float](), pointBias = [Float](), past = [Float](), at = 0 }
  private let channels: Int, firstKernel: Int
  private let firstW: [Float], firstB: [Float], outW: [Float], outB: [Float]
  private var layers: [Layer]
  private var frames: [Float], frameAt = 0, x: [Float], y: [Float]

  init(_ bytes: [UInt8], _ start: inout Int) throws {
    var at = start
    func word() throws -> UInt32 {
      guard at + 4 <= bytes.count else { throw WakeModelError() }
      defer { at += 4 }
      return UInt32(bytes[at]) | UInt32(bytes[at + 1]) << 8 | UInt32(bytes[at + 2]) << 16 | UInt32(bytes[at + 3]) << 24
    }
    func numbers(_ n: Int) throws -> [Float] { try (0..<n).map { _ in Float(bitPattern: try word()) } }
    guard try word() == 0x4b57524f, try word() == 1 else { throw WakeModelError() }
    let ch = Int(try word()), first = Int(try word()), count = Int(try word())
    guard ch <= 512, first <= 16, count <= 32 else { throw WakeModelError() }
    var ls = try (0..<count).map { _ -> Layer in let k = Int(try word()), d = Int(try word()); return Layer(kernel: k, dilation: d, span: (k - 1) * d + 1) }
    firstW = try numbers(ch * first * FrontEnd.bands)
    firstB = try numbers(ch)
    for i in ls.indices {
      ls[i].deep = try numbers(ch * ls[i].kernel); ls[i].deepBias = try numbers(ch)
      ls[i].point = try numbers(ch * ch); ls[i].pointBias = try numbers(ch)
      ls[i].past = [Float](repeating: 0, count: ls[i].span * ch)
    }
    outW = try numbers(2 * ch)
    outB = try numbers(2)
    start = at
    channels = ch; firstKernel = first; layers = ls
    frames = [Float](repeating: 0, count: first * FrontEnd.bands)
    x = [Float](repeating: 0, count: ch); y = x
  }

  func reset() {
    for i in frames.indices { frames[i] = 0 }
    frameAt = 0
    for l in layers.indices { for i in layers[l].past.indices { layers[l].past[i] = 0 }; layers[l].at = 0 }
  }

  func push(_ frame: [Float]) {
    for b in 0..<FrontEnd.bands { frames[frameAt * FrontEnd.bands + b] = frame[b] }
    frameAt = (frameAt + 1) % firstKernel
  }

  func step() -> Heard {
    let n = channels, bands = FrontEnd.bands
    for c in 0..<n {
      var sum = firstB[c], w = c * firstKernel * bands
      for k in 0..<firstKernel { // oldest first
        let f = (frameAt + k) % firstKernel * bands
        for b in 0..<bands { sum += firstW[w] * frames[f + b]; w += 1 }
      }
      x[c] = max(0, sum)
    }
    for i in layers.indices {
      let k = layers[i].kernel, d = layers[i].dilation, span = layers[i].span, at = layers[i].at
      for c in 0..<n { layers[i].past[at * n + c] = x[c]; y[c] = layers[i].deepBias[c] }
      for j in 0..<k {
        let back = (at - (k - 1 - j) * d + span) % span * n
        for c in 0..<n { y[c] += layers[i].deep[c * k + j] * layers[i].past[back + c] }
      }
      layers[i].at = (at + 1) % span
      for c in 0..<n { y[c] = max(0, y[c]) }
      layers[i].point.withUnsafeBufferPointer { p in
        y.withUnsafeBufferPointer { y in
          for c in 0..<n {
            var sum = layers[i].pointBias[c]
            let row = c * n
            for j in 0..<n { sum += p[row + j] * y[j] }
            x[c] = max(0, sum + x[c])
          }
        }
      }
    }
    var a = outB[0], b = outB[1]
    for c in 0..<n { a += outW[c] * x[c]; b += outW[n + c] * x[c] }
    return Heard(wake: 1 / (1 + exp(-a)), speech: 1 / (1 + exp(-b)))
  }
}
