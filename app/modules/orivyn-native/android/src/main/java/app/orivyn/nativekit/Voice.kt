package app.orivyn.nativekit

import android.content.Context
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import java.util.Locale

/** Reads text aloud with a voice that is installed on the phone. Voices that send the text to a server are never used. */
class Voice(private val context: Context) {
  private var tts: TextToSpeech? = null
  private var ready = false
  private var open: Promise? = null
  private var last = ""
  private var turn = 0
  private var wish: String? = null
  private var pace = 1f

  /** `name` is one of `voices`, `rate` 1 is normal. */
  @Synchronized fun speak(text: String, language: String, name: String?, rate: Float, promise: Promise) {
    stop()
    wish = name; pace = rate
    open = promise
    if (ready) return begin(text, language)
    tts?.shutdown()
    tts = TextToSpeech(context) { status ->
      synchronized(this) {
        ready = status == TextToSpeech.SUCCESS
        if (open === promise) { if (ready) begin(text, language) else fail("NO_SPEECH", "This phone has no working text-to-speech.") }
      }
    }
  }

  private fun begin(text: String, language: String) {
    val engine = tts ?: return
    val iso3 = Locale.forLanguageTag(language).isO3Language
    // Some engines, Samsung's among them, name languages with three letters.
    val usable = here(engine, iso3)
    val chosen = runCatching { engine.voice ?: engine.defaultVoice }.getOrNull()
    val voice = usable.find { it.name == wish } ?: usable.find { it.name == chosen?.name } ?: usable.find { it.locale.country == Locale.getDefault().country } ?: usable.maxByOrNull { it.quality }
      ?: return fail("NO_VOICE", "No voice for this language is installed yet. Android may be fetching it now, so try again in a minute. You can also add one in Android's settings, under Text-to-speech.")
    engine.voice = voice
    engine.setSpeechRate(pace.coerceIn(0.5f, 2f))
    engine.setAudioAttributes(Orivy.SPOKEN)
    engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
      override fun onStart(id: String) {}
      override fun onDone(id: String) { finish(id) }
      @Deprecated("Deprecated in Java") override fun onError(id: String) { finish(id) }
    })
    val parts = pieces(text)
    turn++
    last = "$turn-${parts.size - 1}"
    if (parts.isEmpty()) return finish(last)
    parts.forEachIndexed { i, p -> engine.speak(p, if (i == 0) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD, null, "$turn-$i") }
  }

  private fun here(engine: TextToSpeech, iso3: String) = runCatching { engine.voices }.getOrNull().orEmpty().filter {
    runCatching { it.locale.isO3Language }.getOrNull() == iso3 && !it.isNetworkConnectionRequired && !it.features.orEmpty().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)
  }

  /** The voices of a language that work without a network. */
  @Synchronized fun voices(language: String, promise: Promise) {
    val list = { e: TextToSpeech -> promise.resolve(here(e, Locale.forLanguageTag(language).isO3Language).sortedBy { it.name }.map { mapOf("name" to it.name, "region" to it.locale.displayCountry) }) }
    tts?.takeIf { ready }?.let { return list(it) }
    val fresh = arrayOfNulls<TextToSpeech>(1)
    fresh[0] = TextToSpeech(context) { status -> val e = fresh[0]; if (status == TextToSpeech.SUCCESS && e != null) list(e) else promise.resolve(emptyList<Any>()); e?.shutdown() }
  }

  @Synchronized private fun finish(id: String) { if (id == last) { open?.resolve(true); open = null } }
  private fun fail(code: String, message: String) { open?.reject(CodedException(code, message, null)); open = null }

  @Synchronized fun stop() {
    last = ""
    tts?.stop()
    open?.resolve(false)
    open = null
  }

  @Synchronized fun close() { stop(); tts?.shutdown(); tts = null; ready = false }
}

/** Android refuses long texts, so they are read sentence by sentence. The danda ends a sentence in Hindi. */
internal fun pieces(text: String): List<String> = text.split(Regex("(?<=[.!?।])\\s+|\\n+")).flatMap { it.chunked(1500) }.map { it.trim() }.filter { it.isNotEmpty() }
