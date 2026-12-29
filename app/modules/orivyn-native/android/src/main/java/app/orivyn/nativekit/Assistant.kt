package app.orivyn.nativekit

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService
import android.speech.RecognitionListener
import android.speech.RecognitionService
import android.speech.SpeechRecognizer
import android.view.LayoutInflater
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/**
 * ORIVYN as the phone's assistant, if the person picks it in Android's settings. Android then starts this service by itself, also after a
 * restart, which is what allows listening to begin without opening the app.
 */
class OrivyInteractionService : VoiceInteractionService() {
  override fun onReady() {
    super.onReady()
    Orivy.init(this)
    if (VoiceSettings(this).background && !ListenService.on) ListenService.start(this)
  }
  override fun onLaunchVoiceAssistFromKeyguard() { Orivy.init(this); showSession(Bundle(), 0) }
}

class OrivySessionService : VoiceInteractionSessionService() {
  override fun onNewSession(args: Bundle?): VoiceInteractionSession = OrivySession(this)
}

/** The panel that comes up over other apps with the assistant gesture. It shows what ORIVYN does; it does not read what the other app shows. */
class OrivySession(context: Context) : VoiceInteractionSession(context) {
  private var view: View? = null
  private val watcher: () -> Unit = { draw() }
  private var began = false
  private var offered = emptyList<String>()

  override fun onCreate() {
    super.onCreate()
    Orivy.init(context)
    setTheme(R.style.OrivyPanel)
    disabledShowContext = SHOW_WITH_ASSIST or SHOW_WITH_SCREENSHOT // neither the text nor a picture of the screen
  }

  override fun onCreateContentView(): View = LayoutInflater.from(context).inflate(R.layout.orivy_panel, null).also { v ->
    view = v; offered = emptyList()
    @Suppress("DEPRECATION") // the new way needs Android 11
    v.findViewById<View>(R.id.orivy_panel).setOnApplyWindowInsetsListener { p, i -> p.setPadding(0, 0, 0, i.systemWindowInsetBottom); i }
    v.findViewById<View>(R.id.orivy_outside).setOnClickListener { Orivy.cancel(); hide() }
    v.findViewById<Button>(R.id.orivy_yes).setOnClickListener { Orivy.answer("yes") }
    v.findViewById<Button>(R.id.orivy_no).setOnClickListener { Orivy.answer("no") }
    v.findViewById<Button>(R.id.orivy_stop).setOnClickListener { Orivy.cancel(); hide() }
    v.findViewById<Button>(R.id.orivy_open).setOnClickListener { startAssistantActivity(Quick.activity(context, "voice")); hide() }
  }

  override fun onShow(args: Bundle?, showFlags: Int) {
    super.onShow(args, showFlags)
    began = false
    if (context.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { startAssistantActivity(Quick.activity(context, "voice-start")); hide(); return }
    Orivy.watchers.add(watcher)
    Orivy.activate()
    draw()
  }

  override fun onHide() { Orivy.watchers.remove(watcher); if (began) Orivy.cancel(); super.onHide() }

  private fun draw() {
    val v = view ?: return
    val s = Orivy.shown
    val resting = s.state in setOf("DISABLED", "IDLE", "ARMED", "STOPPED", "INTERRUPTED", "ERROR")
    if (!resting) began = true else if (began) { began = false; if (s.say.isBlank()) { hide(); return } }
    val asks = s.state == "AWAITING_CONFIRMATION"
    v.findViewById<TextView>(R.id.orivy_state).setText(when (s.state) {
      "LISTENING", "WAKE_WORD_DETECTED", "ACTIVATION_FEEDBACK", "FOLLOW_UP" -> R.string.orivy_listening
      "AWAITING_CONFIRMATION" -> R.string.orivy_confirm
      "RESPONDING" -> R.string.orivy_answering
      "ERROR" -> R.string.orivy_error
      "INTERRUPTED" -> R.string.orivy_paused
      else -> if (resting) (if (s.say.isBlank()) R.string.orivy_starting else R.string.orivy_done) else R.string.orivy_working
    })
    fun put(id: Int, text: String) = v.findViewById<TextView>(id).run { this.text = text; visibility = if (text.isBlank()) View.GONE else View.VISIBLE }
    put(R.id.orivy_heard, s.heard)
    put(R.id.orivy_say, if (asks) s.question else s.say)
    v.findViewById<View>(R.id.orivy_answers).visibility = if (asks) View.VISIBLE else View.GONE
    v.findViewById<Button>(R.id.orivy_yes).run { visibility = if (s.options.isEmpty()) View.VISIBLE else View.GONE; text = s.yes.ifBlank { context.getString(R.string.orivy_yes) } }
    v.findViewById<Button>(R.id.orivy_no).setText(if (s.options.isEmpty()) R.string.orivy_no else R.string.orivy_none)
    choices(v.findViewById(R.id.orivy_choices), if (asks) s.options else emptyList())
  }

  /** "Which one?" cannot be answered with a yes. Made anew only when the names change, so that a finger is never on a button that goes away. */
  private fun choices(box: LinearLayout, names: List<String>) {
    if (names == offered) return
    offered = names
    box.removeAllViews()
    names.zip(NTH).forEachIndexed { i, (name, said) ->
      LayoutInflater.from(context).inflate(R.layout.orivy_choice, box, false).let { b -> (b as Button).text = "${i + 1}. $name"; b.setOnClickListener { Orivy.answer(said) }; box.addView(b) }
    }
  }
  private companion object { val NTH = listOf("the first", "the second", "the third", "the fourth") } // as in src/lib/voice.ts
}

/**
 * Android makes the assistant's recogniser the one for all apps. ORIVYN does not want to hear what is dictated elsewhere, so it hands
 * every request on, unread, to the recogniser that came with the phone.
 */
class OrivyRecognition : RecognitionService() {
  private var real: SpeechRecognizer? = null

  private fun other(): ComponentName? {
    val found = packageManager.queryIntentServices(Intent(SERVICE_INTERFACE), 0).map { it.serviceInfo }.filter { it.packageName != packageName && it.exported }
    return (found.firstOrNull { it.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_SYSTEM != 0 } ?: found.firstOrNull())?.let { ComponentName(it.packageName, it.name) }
  }

  override fun onStartListening(intent: Intent, to: Callback) {
    val name = other() ?: return run { runCatching { to.error(SpeechRecognizer.ERROR_CLIENT) } }
    real?.destroy()
    real = SpeechRecognizer.createSpeechRecognizer(this, name).apply {
      setRecognitionListener(object : RecognitionListener {
        private fun pass(f: () -> Unit) { runCatching(f) } // the other app may be gone
        override fun onReadyForSpeech(b: Bundle?) = pass { to.readyForSpeech(b) }
        override fun onBeginningOfSpeech() = pass { to.beginningOfSpeech() }
        override fun onRmsChanged(v: Float) = pass { to.rmsChanged(v) }
        override fun onBufferReceived(b: ByteArray?) = pass { to.bufferReceived(b) }
        override fun onEndOfSpeech() = pass { to.endOfSpeech() }
        override fun onError(e: Int) = pass { to.error(e) }
        override fun onResults(b: Bundle?) = pass { to.results(b) }
        override fun onPartialResults(b: Bundle?) = pass { to.partialResults(b) }
        override fun onEvent(t: Int, b: Bundle?) {}
      })
      startListening(Intent(intent).setComponent(null).setPackage(null))
    }
  }
  override fun onStopListening(to: Callback) { real?.stopListening() }
  override fun onCancel(to: Callback) { real?.cancel() }
  override fun onDestroy() { real?.destroy(); real = null; super.onDestroy() }
}
