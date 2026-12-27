package app.orivyn.nativekit

import android.content.Context
import android.content.Intent
import android.media.AudioFormat
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.speech.RecognitionListener
import android.speech.RecognitionSupport
import android.speech.RecognitionSupportCallback
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/**
 * Words while they are spoken, from Android's own recogniser. Only the one that Android promises to run on the phone is used, never the
 * one that may send sound to a server. It gets the sound the ear already has, so the microphone is opened once (Android 13 and newer).
 */
class Dictation(private val context: Context) {
  private val main = Handler(Looper.getMainLooper())
  private var recogniser: SpeechRecognizer? = null
  private var queue: ArrayBlockingQueue<ByteArray>? = null
  @Volatile private var best = ""
  /** Finished parts. Without them a short pause in the middle would end the recognition, and the rest would be lost. */
  @Volatile private var parts = ""
  /** Samples that came after the recogniser had already finished. */
  @Volatile private var after = 0
  @Volatile private var final: String? = null
  @Volatile private var failed = false
  private var waiting: ((String?) -> Unit)? = null

  fun available(): Boolean = Build.VERSION.SDK_INT >= 33 && SpeechRecognizer.isOnDeviceRecognitionAvailable(context)

  /** Which of these languages are installed for recognition on the phone. Others can be fetched by Android, on request. */
  fun languages(callback: (installed: List<String>, fetchable: List<String>) -> Unit) {
    if (Build.VERSION.SDK_INT < 33 || !available()) return callback(emptyList(), emptyList())
    main.post {
      val r = SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
      var done = false
      val finish = { a: List<String>, b: List<String> -> if (!done) { done = true; r.destroy(); callback(a, b) } }
      main.postDelayed({ finish(emptyList(), emptyList()) }, 4000)
      r.checkRecognitionSupport(intent("en-US"), context.mainExecutor, object : RecognitionSupportCallback {
        override fun onSupportResult(s: RecognitionSupport) = finish(s.installedOnDeviceLanguages, s.supportedOnDeviceLanguages + s.pendingOnDeviceLanguages)
        override fun onError(error: Int) = finish(emptyList(), emptyList())
      })
    }
  }
  fun fetch(language: String) { if (Build.VERSION.SDK_INT >= 33 && available()) main.post { SpeechRecognizer.createOnDeviceSpeechRecognizer(context).run { triggerModelDownload(intent(language)); main.postDelayed({ destroy() }, 10_000) } } }

  private fun intent(language: String) = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
    .putExtra(RecognizerIntent.EXTRA_LANGUAGE, language).putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true).putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true).putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.packageName)

  /** Starts to listen along. `take` has to be called with every piece of sound. */
  fun start(language: String, early: ShortArray, partial: (String) -> Unit): Boolean {
    if (Build.VERSION.SDK_INT < 33 || !available()) return false
    cancel()
    val (read, write) = ParcelFileDescriptor.createPipe()
    val q = ArrayBlockingQueue<ByteArray>(2200)
    queue = q; best = ""; parts = ""; after = 0; final = null; failed = false
    if (early.isNotEmpty()) take(early, early.size)
    // Writing waits when the recogniser is slow. That must not hold up the ear.
    thread(name = "orivy-dictation") {
      runCatching { ParcelFileDescriptor.AutoCloseOutputStream(write).use { out -> while (true) { val b = q.poll(45, TimeUnit.SECONDS) ?: break; if (b.isEmpty()) break; out.write(b) } } }
    }
    main.post {
      val r = SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
      recogniser = r
      r.setRecognitionListener(object : RecognitionListener {
        private fun words(b: Bundle?) = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()
        override fun onPartialResults(b: Bundle?) { if (recogniser === r) words(b).let { if (it.isNotBlank()) { best = "$parts $it".trim(); partial(best) } } }
        override fun onSegmentResults(b: Bundle) { if (recogniser === r) words(b).let { if (it.isNotBlank()) { parts = "$parts $it".trim(); best = parts; partial(best) } } }
        override fun onEndOfSegmentedSession() { if (recogniser === r) { final = best; settle() } }
        override fun onResults(b: Bundle?) { if (recogniser === r) {
          final = words(b).ifBlank { best }
          settle()
        } }
        override fun onError(error: Int) { if (recogniser === r) { if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) final = best else failed = true; settle() } }
        override fun onReadyForSpeech(b: Bundle?) {}
        override fun onBeginningOfSpeech() {}
        override fun onRmsChanged(v: Float) {}
        override fun onBufferReceived(b: ByteArray?) {}
        override fun onEndOfSpeech() {}
        override fun onEvent(t: Int, b: Bundle?) {}
      })
      r.startListening(intent(language).putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, read).putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1)
        .putExtra(RecognizerIntent.EXTRA_SEGMENTED_SESSION, RecognizerIntent.EXTRA_AUDIO_SOURCE)
        .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, AudioFormat.ENCODING_PCM_16BIT).putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, Ear.SECOND))
      main.postDelayed({ runCatching { read.close() } }, 1500)
    }
    return true
  }

  fun take(samples: ShortArray, n: Int) {
    if (final != null) { after += n; return }
    val b = ByteArray(n * 2)
    for (i in 0 until n) { b[2 * i] = samples[i].toByte(); b[2 * i + 1] = (samples[i].toInt() shr 8).toByte() }
    queue?.offer(b)
  }

  /** No more sound comes. Gives the words, or null when the recogniser failed and another way is needed. */
  fun finish(callback: (String?) -> Unit) = main.post {
    if (recogniser == null) return@post callback(null)
    // A recogniser that knows no parts stops at the first pause. If the person went on after it, another way has to write it all down.
    if (final != null && after > Ear.SECOND * 5 / 4) failed = true
    queue?.offer(ByteArray(0))
    waiting = callback
    if (final != null || failed) settle() else main.postDelayed({ if (waiting === callback) { if (best.isNotBlank()) final = best else failed = true; settle() } }, 4000)
  }
  private fun settle() { val w = waiting ?: return; waiting = null; val f = if (failed) null else final; cancel(); w(f) }

  fun cancel() {
    queue?.offer(ByteArray(0)); queue = null
    val r = recogniser ?: return
    recogniser = null
    main.post { runCatching { r.cancel(); r.destroy() } }
  }
}
