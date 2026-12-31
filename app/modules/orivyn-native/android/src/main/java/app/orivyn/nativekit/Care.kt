package app.orivyn.nativekit

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.pow

/** When to try the microphone again after it failed: soon at first, then ever more rarely, and never quite giving up. */
class Retry(private val waits: LongArray = longArrayOf(2_000, 5_000, 15_000, 60_000, 300_000)) {
  private var n = 0
  fun next(): Long = waits[minOf(n++, waits.size - 1)]
  fun reset() { n = 0 }
}

/**
 * Finds the beginning and the end of what somebody says. It is over when nobody speaks any more, or when what still speaks is much quieter
 * than the person was: a television goes on talking, and without the second rule it would hold the microphone open.
 * Measured with wakeword/endpoint.py. `Endpointer` in Ear.swift is the same.
 */
class Endpointer {
  enum class Now { NOTHING, BEGAN, ENDED }
  private var talk = 0f
  private var voiced = 0
  private var quiet = 0
  private var energy = 0.0
  private var peak = -99.0
  private var steps = 0
  var started = false; private set
  var ended = false; private set

  fun reset() { talk = 0f; voiced = 0; quiet = 0; energy = 0.0; peak = -99.0; steps = 0; started = false; ended = false }

  /** One step of 20 ms: how much it sounds like speech, and how loud it is in dB. */
  fun hear(speech: Float, db: Float, endSilenceMs: Int): Now {
    if (ended) return Now.NOTHING
    talk = talk * 0.7f + speech * 0.3f
    energy = energy * 0.9 + 0.1 * 10.0.pow(db / 10.0)
    val level = 10 * log10(energy + 1e-9)
    if (!started) {
      voiced = if (talk > 0.5f) voiced + 1 else 0
      if (voiced < 160 / STEP) return Now.NOTHING
      started = true; quiet = 0; peak = level; steps = 0
      return Now.BEGAN
    }
    steps++
    peak = max(peak - FALL * STEP / 1000, level)
    val margin = max(LEAST, MARGIN - NARROW * max(0.0, steps * STEP / 1000.0 - 3))
    quiet = if (talk < 0.4f || level < peak - margin) quiet + 1 else 0
    if (quiet * STEP < endSilenceMs) return Now.NOTHING
    ended = true
    return Now.ENDED
  }
  fun finish() { ended = true }

  companion object {
    private const val STEP = 20
    /** dB below the loudest moment of the person, and how much less with every second after the third. */
    const val MARGIN = 12.0
    const val NARROW = 1.0
    const val LEAST = 6.0
    /** The loudest moment is forgotten by this many dB a second, because people turn away. */
    const val FALL = 1.0
  }
}

/**
 * What became of the listening: how long, how often it woke, what interrupted it and what ended it. Numbers and dates only, never a word that was
 * said, and only on this phone. It answers "did it really listen all night?" on a real phone, where nobody watches.
 */
class Record(context: Context) {
  private val app = context.applicationContext
  private val p = app.getSharedPreferences("voice-record", Context.MODE_PRIVATE)
  private var last = 0L

  private fun add(key: String, n: Long = 1) = p.edit().putLong(key, p.getLong(key, 0) + n).apply()
  fun begin() { if (!p.contains("since")) p.edit().putLong("since", System.currentTimeMillis()).apply() }
  /** Every minute while the service runs. `now` is a clock that also runs while the phone sleeps. */
  fun beat(listening: Boolean, now: Long) {
    // A minute that took five means that Android had put the phone to sleep in between. That time is not counted as listened.
    val passed = now - last
    if (last > 0 && listening) { add("listened", minOf(passed, 90_000)); if (passed > 90_000) { add("asleep", passed - 60_000) } }
    last = now
    p.edit().putLong("seen", System.currentTimeMillis()).apply()
  }
  fun pause() { last = 0 }
  fun woke() = add("wakes")
  fun interrupted(why: String) { add("stop: $why"); p.edit().putLong("stopped", System.currentTimeMillis()).putString("why", why).apply() }
  fun recovered() = add("recovered")
  fun clear() { p.edit().clear().apply(); last = 0; begin() }

  /** Called once when the app's process begins: was it ended while it should have been listening, and by whom? */
  fun ended(wanted: Boolean) {
    val seen = p.getLong("seen", 0)
    if (!wanted || seen == 0L || Build.VERSION.SDK_INT < 30) return
    val e = runCatching { app.getSystemService(ActivityManager::class.java).getHistoricalProcessExitReasons(null, 0, 1).firstOrNull() }.getOrNull() ?: return
    if (e.timestamp <= p.getLong("exit", 0) || e.timestamp < seen - 120_000) return
    val why = when (e.reason) {
      ApplicationExitInfo.REASON_LOW_MEMORY -> "memory was needed"
      ApplicationExitInfo.REASON_USER_REQUESTED, ApplicationExitInfo.REASON_USER_STOPPED -> "the app was stopped by hand or updated"
      ApplicationExitInfo.REASON_PERMISSION_CHANGE -> "a permission was changed"
      ApplicationExitInfo.REASON_CRASH, ApplicationExitInfo.REASON_CRASH_NATIVE, ApplicationExitInfo.REASON_ANR, ApplicationExitInfo.REASON_INITIALIZATION_FAILURE -> "the app crashed"
      ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE -> "Android found that it used too much"
      ApplicationExitInfo.REASON_SIGNALED -> "the system ended it"
      else -> "the phone ended it"
    }
    p.edit().putLong("exit", e.timestamp).putString("exitWhy", why).putLong("ends", p.getLong("ends", 0) + 1).apply()
  }

  fun all(): Map<String, Any?> = mapOf(
    "since" to p.getLong("since", 0).toDouble(), "listenedMs" to p.getLong("listened", 0).toDouble(), "asleepMs" to p.getLong("asleep", 0).toDouble(), "wakes" to p.getLong("wakes", 0).toInt(), "recovered" to p.getLong("recovered", 0).toInt(),
    "interrupted" to p.all.filterKeys { it.startsWith("stop: ") }.map { (k, v) -> mapOf("why" to k.removePrefix("stop: "), "times" to (v as Long).toInt()) }.sortedByDescending { it["times"] as Int },
    "ends" to p.getLong("ends", 0).toInt(), "lastEnd" to p.getLong("exit", 0).toDouble(), "lastEndWhy" to p.getString("exitWhy", null),
  )
}
