package app.orivyn.nativekit

import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.pow
import kotlin.math.sin

/** What was heard in the last 20 ms: how sure the engine is that the phrase just ended, and that somebody is speaking. */
class Heard(@JvmField var wake: Float = 0f, @JvmField var speech: Float = 0f)

/**
 * Listens for one phrase. The rest of the app knows only this, so another engine can take its place (docs/ORIVY_VOICE_ARCHITECTURE.md).
 * It gets 16 kHz mono sound, keeps no more of it than it needs for the next moment, and has no way to send it anywhere.
 */
interface WakeWordEngine {
  val phrase: String
  /** Takes any number of samples. Calls back every 20 ms of sound. The object is reused. */
  fun feed(samples: ShortArray, count: Int, each: (Heard) -> Unit)
  /** Forgets everything that was heard. */
  fun reset()
}

/**
 * ORIVYN's own engine, trained for "Hey Orivy" (wakeword/ in the repository) and run by the code below. A small network listens all the time.
 * Only when it reacts does a larger one look at the last second and a half again, and only that one can wake ORIVYN.
 */
class OrivyWakeEngine(model: ByteArray) : WakeWordEngine {
  override val phrase = "Hey Orivy"
  private val front = FrontEnd()
  private val net: Net
  private val check: Net
  private val out = Heard()
  private val sure = Heard()
  private var second = false
  private val recent = FloatArray(WINDOW * FrontEnd.BANDS)
  private var at = 0
  /** Steps since the small network began to react. */
  private var up = 0

  init {
    val b = ByteBuffer.wrap(model).order(ByteOrder.LITTLE_ENDIAN)
    net = Net(b)
    check = Net(b)
    require(!b.hasRemaining()) { "The wake phrase model is damaged." }
  }

  override fun feed(samples: ShortArray, count: Int, each: (Heard) -> Unit) = front.feed(samples, count) { frame ->
    // The network takes every second step of 10 ms, and sees both.
    net.push(frame)
    System.arraycopy(frame, 0, recent, at * FrontEnd.BANDS, FrontEnd.BANDS)
    at = (at + 1) % WINDOW
    if (!second) {
      net.step(out)
      up = if (out.wake >= GATE) up + 1 else 0
      if (up > 0 && (up - 1) % AGAIN == 0 && (up - 1) / AGAIN < TIMES) look()
      out.wake = if (up > 0) sure.wake else 0f
      each(out)
    }
    second = !second
  }

  private fun look() {
    check.reset()
    for (i in 0 until WINDOW) { check.push(recent, (at + i) % WINDOW * FrontEnd.BANDS); if (i % 2 == 0) check.step(sure) }
  }

  override fun reset() { front.reset(); net.reset(); recent.fill(0f); at = 0; up = 0; second = false }

  /** The same numbers as in wakeword/check.py. */
  private companion object { const val WINDOW = 149; const val GATE = 0.3f; const val AGAIN = 6; const val TIMES = 3 }
}

/** Sound to 40 bands, 100 times a second, with an automatic volume for each. The same as wakeword/feat.py, number for number. */
internal class FrontEnd {
  private val history = FloatArray(WIN)
  private var filled = 0
  private val hann = FloatArray(WIN) { (0.5 - 0.5 * cos(2 * PI * it / WIN)).toFloat() }
  private val re = FloatArray(FFT)
  private val im = FloatArray(FFT)
  private val turnRe = FloatArray(FFT / 2) { cos(2 * PI * it / FFT).toFloat() }
  private val turnIm = FloatArray(FFT / 2) { -sin(2 * PI * it / FFT).toFloat() }
  private val swap = IntArray(FFT) { Integer.reverse(it) ushr (32 - 9) }
  private val from = IntArray(BANDS)
  private val weights: Array<FloatArray>
  private val smooth = FloatArray(BANDS)
  private var first = true
  private val frame = FloatArray(BANDS)

  init {
    val low = mel(60.0)
    val high = mel(7600.0)
    val edge = DoubleArray(BANDS + 2) { hz(low + (high - low) * it / (BANDS + 1)) }
    weights = Array(BANDS) { b ->
      val all = FloatArray(FFT / 2 + 1) { k ->
        val f = k * 16000.0 / FFT
        maxOf(0.0, minOf((f - edge[b]) / (edge[b + 1] - edge[b]), (edge[b + 2] - f) / (edge[b + 2] - edge[b + 1]))).toFloat()
      }
      val start = all.indexOfFirst { it > 0 }.coerceAtLeast(0)
      from[b] = start
      all.copyOfRange(start, (all.indexOfLast { it > 0 } + 1).coerceAtLeast(start))
    }
  }

  private fun mel(f: Double) = 1127 * ln(1 + f / 700)
  private fun hz(m: Double) = 700 * (exp(m / 1127) - 1)

  fun reset() { filled = 0; first = true; history.fill(0f) }

  inline fun feed(samples: ShortArray, count: Int, each: (FloatArray) -> Unit) {
    for (i in 0 until count) if (take(samples[i])) each(measure())
  }

  @PublishedApi internal fun take(s: Short): Boolean { history[filled++] = s / 32768f; return filled == WIN }

  @PublishedApi internal fun measure(): FloatArray {
    for (i in 0 until FFT) { val j = swap[i]; re[i] = if (j < WIN) history[j] * hann[j] else 0f; im[i] = 0f }
    System.arraycopy(history, HOP, history, 0, WIN - HOP)
    filled = WIN - HOP
    var size = 2
    while (size <= FFT) {
      val half = size / 2
      val stride = FFT / size
      var block = 0
      while (block < FFT) {
        for (k in 0 until half) {
          val c = turnRe[k * stride]
          val s = turnIm[k * stride]
          val a = block + k
          val b = a + half
          val x = re[b] * c - im[b] * s
          val y = re[b] * s + im[b] * c
          re[b] = re[a] - x; im[b] = im[a] - y
          re[a] += x; im[a] += y
        }
        block += size
      }
      size *= 2
    }
    for (b in 0 until BANDS) {
      var e = 0f
      val w = weights[b]
      for (k in w.indices) { val j = from[b] + k; e += w[k] * (re[j] * re[j] + im[j] * im[j]) }
      e /= WIN
      smooth[b] = if (first) e else (1 - PACE) * smooth[b] + PACE * e
      frame[b] = ((e / (FLOOR + smooth[b]).pow(0.96f) + 2f).pow(0.5f) - ROOT2)
    }
    first = false
    return frame
  }

  companion object { const val WIN = 400; const val HOP = 160; const val FFT = 512; const val BANDS = 40; const val PACE = 0.03f; const val FLOOR = 1e-7f; const val ROOT2 = 1.4142135f }
}

/** The network, one step at a time. Each layer remembers just as much of the past as it looks back. */
internal class Net(b: ByteBuffer) {
  private class Layer(val kernel: Int, val dilation: Int, channels: Int) {
    lateinit var deep: FloatArray; lateinit var deepBias: FloatArray; lateinit var point: FloatArray; lateinit var pointBias: FloatArray
    val span = (kernel - 1) * dilation + 1
    val past = FloatArray(span * channels)
    var at = 0
  }

  private val channels: Int
  private val firstKernel: Int
  private val firstW: FloatArray
  private val firstB: FloatArray
  private val layers: List<Layer>
  private val outW: FloatArray
  private val outB: FloatArray
  private val frames: FloatArray
  private var frameAt = 0
  private val x: FloatArray
  private val y: FloatArray

  init {
    require(b.int == 0x4b57524f && b.int == 1) { "This is not a wake phrase model that ORIVYN can read." }
    channels = b.int
    firstKernel = b.int
    layers = List(b.int) { Layer(b.int, b.int, channels) }
    fun numbers(n: Int) = FloatArray(n) { b.float }
    firstW = numbers(channels * firstKernel * FrontEnd.BANDS)
    firstB = numbers(channels)
    for (l in layers) { l.deep = numbers(channels * l.kernel); l.deepBias = numbers(channels); l.point = numbers(channels * channels); l.pointBias = numbers(channels) }
    outW = numbers(2 * channels)
    outB = numbers(2)
    frames = FloatArray(firstKernel * FrontEnd.BANDS)
    x = FloatArray(channels)
    y = FloatArray(channels)
  }

  fun reset() { frames.fill(0f); frameAt = 0; layers.forEach { it.past.fill(0f); it.at = 0 } }

  fun push(frame: FloatArray, from: Int = 0) { System.arraycopy(frame, from, frames, frameAt * FrontEnd.BANDS, FrontEnd.BANDS); frameAt = (frameAt + 1) % firstKernel }

  fun step(out: Heard) {
    val n = channels
    for (c in 0 until n) {
      var sum = firstB[c]
      var w = c * firstKernel * FrontEnd.BANDS
      for (k in 0 until firstKernel) { // oldest first
        var f = ((frameAt + k) % firstKernel) * FrontEnd.BANDS
        for (b in 0 until FrontEnd.BANDS) sum += firstW[w++] * frames[f++]
      }
      x[c] = if (sum > 0) sum else 0f
    }
    for (l in layers) {
      System.arraycopy(x, 0, l.past, l.at * n, n)
      for (c in 0 until n) y[c] = l.deepBias[c]
      for (k in 0 until l.kernel) {
        val back = ((l.at - (l.kernel - 1 - k) * l.dilation) % l.span + l.span) % l.span * n
        for (c in 0 until n) y[c] += l.deep[c * l.kernel + k] * l.past[back + c]
      }
      l.at = (l.at + 1) % l.span
      for (c in 0 until n) if (y[c] < 0) y[c] = 0f
      for (c in 0 until n) {
        var sum = l.pointBias[c]
        val row = c * n
        for (i in 0 until n) sum += l.point[row + i] * y[i]
        sum += x[c]
        x[c] = if (sum > 0) sum else 0f
      }
    }
    var a = outB[0]
    var b = outB[1]
    for (c in 0 until n) { a += outW[c] * x[c]; b += outW[n + c] * x[c] }
    out.wake = 1f / (1f + exp(-a))
    out.speech = 1f / (1f + exp(-b))
  }
}
