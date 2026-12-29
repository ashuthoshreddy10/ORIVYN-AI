package app.orivyn.nativekit

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioRecordingConfiguration
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import kotlin.math.log10
import kotlin.math.sqrt

/** What the ear tells the rest of the app. Words and sound are never part of it, only what happened. */
interface EarListener {
  fun onWake(score: Float)
  fun onSpeechStart()
  fun onSpeechEnd()
  fun onSilence()
  fun onLevel(level: Float)
  /** The microphone was taken away: "call", "microphone taken", "permission", "recording". */
  fun onInterrupted(why: String)
  fun onResumed()
  fun onFailed(why: String)
  /** The microphone began, or ceased, to give perfect silence. */
  fun onDeaf()
}

/**
 * The only place in Orivy Voice that opens the microphone. One thread reads it and does one of two things:
 * waiting for the phrase, when each piece of sound is looked at once and then overwritten, or taking down one utterance, which stays
 * in memory until it was turned into words. Sound is never written to a file here and never leaves this class except through `utterance`.
 */
class Ear private constructor(private val context: Context) {
  @Volatile var listener: EarListener? = null
  /** How sure the engine must be. Lower wakes more easily. */
  @Volatile var threshold = 0.5f
  /** The silence that ends an utterance. */
  @Volatile var endSilenceMs = 900
  /** Gets the sound of the utterance as it comes in, for live dictation on the phone. */
  @Volatile var tap: ((ShortArray, Int) -> Unit)? = null

  @Volatile private var armed = false
  @Volatile private var held: String? = null
  @Volatile private var running: Loop? = null
  private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private val engine: WakeWordEngine by lazy { OrivyWakeEngine(context.resources.openRawResource(R.raw.hey_orivy).use { it.readBytes() }) }
  private val watch = Handler(HandlerThread("orivy-watch").apply { start() }.looper)

  /** The microphone is open right now. */
  val open: Boolean get() = running?.recording == true
  /** It is open and gives nothing but zeros, as it does when it is switched off in quick settings. */
  val deaf: Boolean get() = running?.deaf == true
  val waiting: Boolean get() = armed && open && held == null

  /** Starts looking for the phrase. False when the phone does not give the microphone; then it is tried again by itself. */
  @Synchronized fun arm(): Boolean { armed = true; if (held != null) return false; if (ensure()) return true; later(); return false }
  @Synchronized fun disarm() { armed = false; calm(); if (running?.capturing != true) close() }
  /** Opens the microphone anew. Android may have given it only silence because the app had begun in the background. */
  @Synchronized fun reopen(): Boolean { if (running?.capturing == true) return true; close(); return arm() }
  /** Android gives the microphone to someone else, or gives this app only silence. */
  val silenced: Boolean get() = running?.silenced == true

  // --- after a failure ----------------------------------------------------------------------------------------------------

  private val retry = Retry()
  private val again = object : Runnable { override fun run() { comeBack() } }
  private fun later() { watch.removeCallbacks(again); watch.postDelayed(again, retry.next()) }
  private fun calm() { watch.removeCallbacks(again); retry.reset() }
  @Synchronized private fun comeBack() {
    if (!armed || held != null) return
    if (running?.alive == true || ensure()) listener?.onResumed() else later()
  }
  private fun broken(why: String) { listener?.onFailed(why); synchronized(this) { if (armed && held == null) later() } }

  /** A sound driver can hang without a word. A microphone that has given nothing for 20 seconds is given up and opened anew. */
  private val pulse = object : Runnable {
    override fun run() {
      val r = running ?: return
      val still = SystemClock.uptimeMillis() - r.lastRead
      if (r.alive && r.recording && still > 20_000) { r.abandon(); synchronized(this@Ear) { if (running === r) running = null }; broken("The microphone hung.") }
      else { if (r.alive && SystemClock.uptimeMillis() - r.born > 60_000) retry.reset(); watch.postDelayed(this, 10_000) }
    }
  }

  /** Takes down what is said from now on, or from the end of the phrase if that has just been heard. */
  @Synchronized fun capture(waitMs: Int): Boolean {
    if (held != null && held !in SOFT || !ensure()) return false
    running?.begin(waitMs)
    return true
  }

  /** The sound of the last utterance, 16 kHz mono. */
  fun utterance(): ShortArray = running?.kept() ?: ShortArray(0)

  /** Ends the utterance and overwrites its sound. */
  @Synchronized fun drop() { tap = null; running?.forget(); if (!armed || held != null) close() }

  /** Ends the utterance now, without waiting for silence. */
  fun enough() { running?.enough() }

  /** Hands the utterance to live dictation: what is there already, and then each new piece. */
  fun follow(to: (ShortArray, Int) -> Unit): ShortArray = running?.follow(to) ?: ShortArray(0)

  /** Lets go of the microphone: for the recorder of the app, or because the person wants to wait for the phrase only while charging. A running conversation ends first in that case. */
  @Synchronized fun hold(why: String) { if (held == why) return; held = why; if (why !in SOFT || running?.capturing != true) close() }
  @Synchronized fun release(why: String): Boolean { if (held != why) return true; held = null; return !armed || ensure() }
  val holding: String? get() = held

  @Synchronized private fun close() { watch.removeCallbacks(pulse); running?.finish(); running = null }

  private fun ensure(): Boolean {
    if (running?.alive == true) return true
    if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return false
    return try {
      running = Loop().also { it.open(); it.start() }
      watch.removeCallbacks(pulse); watch.postDelayed(pulse, 10_000)
      true
    } catch (e: Exception) { running = null; false }
  }

  private fun inCall(): Boolean = audio.mode == AudioManager.MODE_IN_CALL || audio.mode == AudioManager.MODE_IN_COMMUNICATION || audio.mode == AudioManager.MODE_RINGTONE

  /** Asks every two seconds whether the call is over. Only runs while there is one. */
  private val afterCall = object : Runnable {
    override fun run() {
      if (held != "call") return
      if (inCall()) { watch.postDelayed(this, 2000); return }
      if (release("call")) listener?.onResumed() else broken("The microphone did not come back.")
    }
  }

  private inner class Loop : Thread("orivy-ear") {
    @Volatile var alive = true
    @Volatile var recording = false
    @Volatile var capturing = false
    private lateinit var mic: AudioRecord
    private val chunk = ShortArray(1280)
    private var since = 0
    private val lock = Any()
    private var sound = ShortArray(SECOND * 8)
    private var length = 0
    /** Sound since the phrase, before anyone has asked for it. */
    private var early = false
    private val ends = Endpointer()
    private var db = -99f
    @Volatile var lastRead = SystemClock.uptimeMillis()
    val born = SystemClock.uptimeMillis()
    private var waited = 0
    private var limit = 0
    private var skip = 0
    private var high = 0
    private var pause = 0
    @Volatile var silenced = false; private set
    private var told = false
    @Volatile var deaf = false
    private var zeros = 0
    private var tries = 0

    @SuppressLint("MissingPermission")
    fun open() {
      val least = AudioRecord.getMinBufferSize(SECOND, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
      // A second of room, so that a slow moment of the phone loses nothing.
      mic = AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, SECOND, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(least, SECOND * 2))
      if (mic.state != AudioRecord.STATE_INITIALIZED) { mic.release(); throw IllegalStateException("no microphone") }
      if (Build.VERSION.SDK_INT >= 29) mic.registerAudioRecordingCallback({ it.run() }, object : AudioManager.AudioRecordingCallback() {
        override fun onRecordingConfigChanged(configs: MutableList<AudioRecordingConfiguration>) {
          silenced = configs.any { it.clientAudioSessionId == mic.audioSessionId && it.isClientSilenced }
        }
      })
      mic.startRecording()
      if (mic.recordingState != AudioRecord.RECORDSTATE_RECORDING) { mic.release(); throw IllegalStateException("microphone busy") }
      recording = true
      engine.reset()
    }

    /** Ends the loop. Returns when the microphone is closed, so nobody is told so too early. */
    fun finish() { alive = false; if (currentThread() !== this) join(1500) }

    /** For a thread that does not come back from `read`. Closing the microphone under it usually frees it. */
    fun abandon() { alive = false; runCatching { mic.stop() } }
    /** The person says that this was all. */
    fun enough() { val said = synchronized(lock) { capturing && ends.started && !ends.ended.also { ends.finish() } }; if (said) listener?.onSpeechEnd() }

    fun begin(waitMs: Int) = synchronized(lock) {
      waited = 0; limit = waitMs / STEP
      if (early) { // JavaScript took a moment to start. What was said meanwhile is there, and may be complete already.
        early = false; capturing = true
        if (ends.started) listener?.onSpeechStart()
        if (ends.ended) listener?.onSpeechEnd()
        return@synchronized
      }
      length = 0; skip = 0; ends.reset(); capturing = true
    }
    fun follow(to: (ShortArray, Int) -> Unit): ShortArray = synchronized(lock) { tap = if (ends.ended) null else to; sound.copyOf(length) }
    fun forget() = synchronized(lock) { capturing = false; early = false; ends.reset(); sound.fill(0, 0, length); length = 0 }
    fun kept(): ShortArray = synchronized(lock) { sound.copyOf(length) }

    override fun run() {
      android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_AUDIO)
      try {
        while (alive) {
          // Waiting for the phrase, the processor is woken 12 times a second. In a conversation 50 times, to answer sooner.
          val n = mic.read(chunk, 0, if (capturing || early) 320 else 1280)
          lastRead = SystemClock.uptimeMillis()
          if (n <= 0) {
            if (alive) { alive = false; broken("The microphone stopped answering ($n).") }
            break
          }
          since += n
          if (since >= SECOND / 10 && capturing) listener?.onLevel(loudness(n))
          if (since >= SECOND / 2 || capturing && since >= SECOND / 10) {
            since = 0
            if (inCall()) { held = "call"; alive = false; watch.postDelayed(afterCall, 2000); listener?.onInterrupted("call"); break }
            if (silenced != told) { told = silenced; if (silenced) { forget(); listener?.onInterrupted("microphone taken") } else { engine.reset(); listener?.onResumed() } }
          }
          if (silenced) continue
          if (dead(n)) continue
          if (capturing || early) db = decibels(n)
          engine.feed(chunk, n) { heard(it) }
          keep(n)
        }
      } catch (e: Exception) { if (alive) { alive = false; broken("The microphone failed.") } } finally {
        alive = false
        if (running === this || running == null) engine.reset() // it remembers the last second and a half
        runCatching { mic.stop() }
        mic.release()
        recording = false
        chunk.fill(0)
        forget()
      }
    }

    /**
     * A working microphone is never perfectly silent. After three seconds of zeros it is opened anew, because that is how a stuck sound
     * driver looks. If it stays like that, it is switched off: this is shown, and tried again every half minute. True when it was reopened.
     */
    private fun dead(n: Int): Boolean {
      for (i in 0 until n) if (chunk[i].toInt() != 0) { zeros = 0; if (deaf) { deaf = false; listener?.onDeaf() }; tries = 0; return false }
      zeros += n
      if (zeros < SECOND * (if (tries < 2) 3 else 30) || capturing && ends.started && !ends.ended) return false
      zeros = 0; tries++
      if (tries == 2) { deaf = true; listener?.onDeaf() }
      runCatching { mic.stop() }
      mic.release()
      recording = false
      open()
      return true
    }

    private fun decibels(n: Int): Float { var e = 0.0; for (i in 0 until n) e += chunk[i].toDouble() * chunk[i]; return (20 * log10(sqrt(e / n) / 32768 + 1e-5)).toFloat() }
    private fun loudness(n: Int): Float = ((decibels(n) + 62) / 50).coerceIn(0f, 1f)

    private fun keep(n: Int) = synchronized(lock) {
      if (!capturing && !early || ends.ended) return@synchronized
      if (!ends.started && !early && length > SECOND / 2) { // before the first word half a second is enough
        System.arraycopy(sound, length - SECOND / 4, sound, 0, SECOND / 4); length = SECOND / 4
      }
      if (length + n > sound.size && sound.size < SECOND * MAX_SECONDS) sound = sound.copyOf(minOf(sound.size * 2, SECOND * MAX_SECONDS)).also { sound.fill(0) }
      if (length + n <= sound.size) { System.arraycopy(chunk, 0, sound, length, n); length += n }
      if (early && length >= SECOND * 12) { early = false; sound.fill(0, 0, length); length = 0 } // nobody came for it
      if (capturing) tap?.invoke(chunk, n)
    }

    private fun heard(h: Heard) {
      // The phrase: sure for two steps in a row, then deaf to it for a while, so that one call wakes once.
      if (pause > 0) pause-- else if (armed || capturing) {
        high = if (h.wake >= threshold) high + 1 else 0
        if (high >= 2 && !(capturing && ends.started && !ends.ended)) {
          high = 0; pause = 2000 / STEP
          synchronized(lock) { capturing = false; early = true; ends.reset(); length = 0; skip = 200 / STEP }
          listener?.onWake(h.wake)
          return
        }
      }
      if (!capturing && !early || ends.ended) return
      if (skip > 0) { skip--; return }
      waited++
      val before = ends.started
      val now = synchronized(lock) { if (length >= SECOND * MAX_SECONDS && ends.started) { ends.finish(); Endpointer.Now.ENDED } else ends.hear(h.speech, db, endSilenceMs) }
      if (now == Endpointer.Now.BEGAN) { if (capturing) listener?.onSpeechStart() } else if (now == Endpointer.Now.ENDED) { if (capturing) listener?.onSpeechEnd() }
      else if (!before && capturing && waited > limit) { capturing = false; forget(); listener?.onSilence() }
    }
  }

  companion object {
    const val SECOND = 16_000
    const val STEP = 20
    const val MAX_SECONDS = 40
    /** Reasons that only stop the waiting for the phrase. A conversation that the person starts by hand still works. */
    val SOFT = setOf("charging", "screen", "battery saver")
    @SuppressLint("StaticFieldLeak") private var one: Ear? = null // holds the application, which lives as long as the process
    @Synchronized fun of(context: Context): Ear = one ?: Ear(context.applicationContext).also { one = it }
  }
}
