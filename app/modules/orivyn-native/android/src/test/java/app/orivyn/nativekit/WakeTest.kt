package app.orivyn.nativekit

import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The Kotlin engine must hear exactly what the network heard in training. The expected numbers come from wakeword/export.py. */
class WakeTest {
  private val folder = File("../wake-test")
  private val model = File("src/main/res/raw/hey_orivy.bin").readBytes()
  private val sound = File(folder, "sound.pcm").readBytes().let { b -> ShortArray(b.size / 2).also { ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().get(it) } }
  private fun expected(name: String): List<Float> = Regex("\"$name\": \\[([^]]*)]").find(File(folder, "expected.json").readText())!!.groupValues[1].split(",").map { it.trim().toFloat() }

  private fun run(engine: WakeWordEngine, piece: Int): Pair<List<Float>, List<Float>> {
    val wake = mutableListOf<Float>()
    val speech = mutableListOf<Float>()
    var at = 0
    while (at < sound.size) { val n = minOf(piece, sound.size - at); engine.feed(sound.copyOfRange(at, at + n), n) { wake += it.wake; speech += it.speech }; at += n }
    return wake to speech
  }
  private fun close(a: List<Float>, b: List<Float>, by: Float) { assertEquals(a.size, b.size); a.indices.forEach { assertTrue("step $it: ${a[it]} and ${b[it]}", abs(a[it] - b[it]) <= by) } }

  @Test fun `the front end gives the numbers of the training`() {
    var i = 0
    FrontEnd().feed(sound, sound.size) { f -> if (i++ == 50) close(expected("frame50"), f.toList(), 0.002f) }
    assertEquals(1 + (sound.size - 400) / 160, i)
  }

  @Test fun `the network gives the answers of the training, however the sound is cut up`() {
    val engine = OrivyWakeEngine(model)
    for (piece in listOf(320, 1280, 77)) { engine.reset(); val (w, s) = run(engine, piece); close(expected("wake"), w, 0.004f); close(expected("speech"), s, 0.004f) }
  }

  @Test fun `the phrase is still heard after a long quiet time`() {
    val engine = OrivyWakeEngine(model)
    val random = java.util.Random(1)
    val quiet = ShortArray(16_000 * 30) { (random.nextGaussian() * 4).toInt().toShort() }
    var before = 0f
    engine.feed(quiet, quiet.size) { before = maxOf(before, it.wake) }
    val most = run(engine, 1280).first.max()
    println("Quiet: $before. The phrase after 30 s: $most, at once: ${expected("wake").max()}")
    assertTrue(before < 0.3f && most > 0.8f)
  }

  @Test fun `a damaged model is refused`() {
    assertTrue(runCatching { OrivyWakeEngine(model.copyOf(model.size - 4)) }.isFailure)
    assertTrue(runCatching { OrivyWakeEngine(model + ByteArray(4)) }.isFailure)
    assertTrue(runCatching { OrivyWakeEngine(ByteArray(100)) }.isFailure)
  }

  @Test fun `it is quick enough to run all day`() {
    val engine = OrivyWakeEngine(model)
    repeat(5) { run(engine, 1280) }
    val t0 = System.nanoTime()
    repeat(20) { run(engine, 1280) }
    val share = (System.nanoTime() - t0) / 1e9 / (20 * sound.size / 16000.0)
    println("The engine needs ${"%.2f".format(share * 100)} % of one core of this computer.")
    assertTrue(share < 0.2)
  }
}
