package app.orivyn.nativekit

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** When a request is over, and when a lost microphone is tried again. */
class CareTest {
  /** Seconds of sound: how much it is speech, how loud in dB. Returns when the end was found, in seconds, or null. */
  private fun ends(vararg parts: Triple<Double, Float, Float>, silence: Int = 900): Double? {
    val e = Endpointer(); var t = 0.0
    for ((seconds, speech, db) in parts) repeat((seconds * 50).toInt()) { t += 0.02; if (e.hear(speech, db, silence) == Endpointer.Now.ENDED) return t }
    return null
  }

  @Test fun `a request ends when nobody speaks any more`() {
    val at = ends(Triple(0.5, 0f, -70f), Triple(2.0, 1f, -25f), Triple(4.0, 0f, -70f))!!
    assertTrue("$at", at in 3.2..3.8)
  }
  @Test fun `a short pause does not end it`() = assertEquals(null, ends(Triple(1.0, 1f, -25f), Triple(0.6, 0f, -70f), Triple(1.0, 1f, -25f), Triple(0.6, 0f, -70f), Triple(1.0, 1f, -25f)))
  @Test fun `a television that goes on talking does not hold it open`() {
    val at = ends(Triple(2.0, 1f, -25f), Triple(20.0, 1f, -42f))!!
    assertTrue("$at", at < 4.0)
  }
  /** The limit of the rule, written down on purpose: noticing it as well would cut people off (wakeword/endpoint.py). The button "That was all" is for this. */
  @Test fun `a steady television almost as loud as the person is not told apart`() = assertEquals(null, ends(Triple(3.0, 1f, -25f), Triple(20.0, 1f, -34f)))
  @Test fun `speaking a little more quietly does not end it`() = assertEquals(null, ends(Triple(1.5, 1f, -25f), Triple(1.5, 1f, -32f)))
  @Test fun `noise alone does not begin it`() { val e = Endpointer(); repeat(500) { e.hear(0.2f, -20f, 900) }; assertFalse(e.started) }
  @Test fun `nothing comes after the end, and a new request begins anew`() {
    val e = Endpointer()
    repeat(100) { e.hear(1f, -25f, 900) }; e.finish()
    repeat(100) { assertEquals(Endpointer.Now.NOTHING, e.hear(1f, -25f, 900)) }
    e.reset(); assertFalse(e.started || e.ended)
    assertTrue((0 until 50).any { e.hear(1f, -25f, 900) == Endpointer.Now.BEGAN })
  }
  @Test fun `the person decides how long a pause may be`() { assertTrue(ends(Triple(2.0, 1f, -25f), Triple(4.0, 0f, -70f), silence = 600)!! < ends(Triple(2.0, 1f, -25f), Triple(4.0, 0f, -70f), silence = 1500)!!) }

  @Test fun `a lost microphone is tried again, ever more rarely, and always`() {
    val r = Retry(); val waits = List(8) { r.next() }
    assertEquals(waits.sorted(), waits); assertTrue(waits.first() <= 2_000 && waits.last() == 300_000L)
    r.reset(); assertEquals(waits.first(), r.next())
  }
}
