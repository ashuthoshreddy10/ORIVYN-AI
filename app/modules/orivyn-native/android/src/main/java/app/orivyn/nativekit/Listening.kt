package app.orivyn.nativekit

import android.Manifest
import android.annotation.SuppressLint
import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.app.role.RoleManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import java.util.concurrent.CopyOnWriteArraySet
import kotlin.math.PI
import kotlin.math.sin

/** What the person has chosen. Kept outside the encrypted database, which cannot be opened while the app is not running. Holds nothing personal. */
class VoiceSettings(context: Context) {
  private val p = context.applicationContext.getSharedPreferences("voice", Context.MODE_PRIVATE)
  /** Listens for the phrase also when ORIVYN is not on the screen. Off until the person turns it on. */
  var background: Boolean get() = p.getBoolean("background", false); set(v) = p.edit().putBoolean("background", v).apply()
  var threshold: Float get() = p.getFloat("threshold", 0.5f); set(v) = p.edit().putFloat("threshold", v).apply()
  var endSilence: Int get() = p.getInt("endSilence", 900); set(v) = p.edit().putInt("endSilence", v).apply()
  /** "always", "charging" or "screen". */
  var times: String get() = p.getString("times", null) ?: "always"; set(v) = p.edit().putString("times", v).apply()
  var saver: Boolean get() = p.getBoolean("saver", true); set(v) = p.edit().putBoolean("saver", v).apply()
  var chime: Boolean get() = p.getBoolean("chime", true); set(v) = p.edit().putBoolean("chime", v).apply()
  var language: String get() = p.getString("language", null) ?: "en-US"; set(v) = p.edit().putString("language", v).apply()
}

/** What is going on, for the notification and for the panel of the assistant. JavaScript decides it, this only shows it. */
data class Shown(val state: String = "IDLE", val heard: String = "", val say: String = "", val question: String = "", val yes: String = "", val options: List<String> = emptyList(), /** The number of the open question. JavaScript counts in Double. */ val ask: Double = 0.0)

/**
 * Between the ear and JavaScript. Events wait here until JavaScript runs, because a phone may have put the app to sleep long ago:
 * the phrase then starts it, while the ear already keeps what is being said.
 */
@SuppressLint("StaticFieldLeak") // holds the application only
object Orivy : EarListener {
  private lateinit var app: Context
  private val main = Handler(Looper.getMainLooper())
  private var sink: ((Map<String, Any?>) -> Unit)? = null
  private val waiting = ArrayDeque<Pair<Long, Map<String, Any?>>>()
  private var focus: AudioFocusRequest? = null
  private var chimed = 0L
  @Volatile var shown = Shown(); private set
  /** Why nothing is heard at the moment, if that is so. */
  @Volatile var paused: String? = null; private set
  val watchers = CopyOnWriteArraySet<() -> Unit>()
  val dictation by lazy { Dictation(app) }
  val settings by lazy { VoiceSettings(app) }
  val record by lazy { Record(app).also { it.ended(settings.background) } }
  val ear by lazy { Ear.of(app).also { it.listener = this; apply(it) } }

  fun init(context: Context) { if (!::app.isInitialized) app = context.applicationContext }
  private fun apply(e: Ear) { e.threshold = settings.threshold; e.endSilenceMs = settings.endSilence }
  fun reread() { apply(ear); ListenService.weigh(app) }

  @Synchronized fun connect(to: ((Map<String, Any?>) -> Unit)?) { sink = to }
  @Synchronized fun take(): List<Map<String, Any?>> { val now = SystemClock.elapsedRealtime(); return waiting.filter { now - it.first < 12_000 }.map { it.second }.also { waiting.clear() } }
  @Synchronized private fun tell(type: String, vararg x: Pair<String, Any?>) {
    val e = mapOf("type" to type, *x)
    sink?.invoke(e) ?: run { if (type != "level" && type != "speaking") waiting.addLast(SystemClock.elapsedRealtime() to e) }
  }
  private fun watch() = main.post { watchers.forEach { it() } }

  override fun onWake(score: Float) {
    paused = null
    record.woke()
    chime(true)
    shown = Shown("WAKE_WORD_DETECTED"); watch()
    tell("wake", "score" to score)
    main.post { TaskService.run(app) }
  }
  /** The assistant gesture, or the button in the notification. */
  fun activate() { shown = Shown(); tell("activate"); main.post { TaskService.run(app) } }
  fun cancel() = tell("cancel")
  fun answer(text: String) = tell("answer", "text" to text)
  /** The button that agrees, or a name under "Which one?". It names the question it stood under; if another one is open by now, nothing happens. */
  fun approve(ask: Double, option: Int = 0) = tell("approve", "id" to ask, "option" to option)
  override fun onSpeechStart() = tell("speechStart")
  override fun onSpeechEnd() = tell("speechEnd")
  override fun onSilence() = tell("silence")
  override fun onLevel(level: Float) = tell("level", "level" to level)
  override fun onInterrupted(why: String) {
    // Android silences an app that it started again by itself, until the person has opened it once. That is not another app's doing.
    val cause = if (why == "microphone taken" && ListenService.revived) "restarted" else why
    paused = cause; record.interrupted(cause); dictation.cancel(); tell("interrupted", "why" to cause); watch()
  }
  override fun onResumed() { if (paused != null) record.recovered(); paused = null; tell("resumed"); watch(); ListenService.weigh(app) }
  override fun onFailed(why: String) { if (paused != "failed") record.interrupted("failed"); paused = "failed"; tell("failed", "why" to why); watch() }
  /** The phone's voice speaks, and how loud. */
  fun speaking(on: Boolean, level: Float) = tell("speaking", "on" to on, "level" to level)
  override fun onDeaf() { tell("status"); watch() }
  /** Waiting for the phrase began or paused. */
  fun changed() = tell("status")
  /** The microphone listens again without anybody having said so: a failure that is still shown would be untrue. */
  fun well() { if (paused == "failed" && ear.waiting && !ear.silenced) onResumed() }
  fun closed() { paused = null; tell("closed"); watch() }

  /** JavaScript says what it does. Music is turned down for as long as a conversation runs. */
  fun show(s: Shown) { shown = s; duck(s.state !in RESTING); watch() }
  private val RESTING = setOf("DISABLED", "IDLE", "ARMED", "STOPPED", "INTERRUPTED", "ERROR")
  private fun duck(on: Boolean) {
    val audio = app.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    if (on && focus == null) focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE).setAudioAttributes(SPOKEN).build().also { audio.requestAudioFocus(it) }
    else if (!on) focus?.let { audio.abandonAudioFocusRequest(it); focus = null }
  }

  /** Two soft tones, up for "I am listening", down for "done". Made here, so there is no file to load when it has to be quick. */
  fun chime(start: Boolean) {
    val now = SystemClock.elapsedRealtime()
    if (!settings.chime || start && now - chimed < 2500) return
    if (start) chimed = now
    val n = 16_000 * 17 / 100
    val tone = ShortArray(n) { i -> val f = if ((i < n / 2) == start) 660.0 else 880.0; val k = i % (n / 2) / (n / 2.0); (sin(2 * PI * f * i / 16_000) * sin(PI * k) * 5200).toInt().toShort() }
    runCatching {
      val t = AudioTrack.Builder().setAudioAttributes(SPOKEN).setAudioFormat(AudioFormat.Builder().setSampleRate(16_000).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
        .setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(n * 2).build()
      t.write(tone, 0, n); t.play()
      main.postDelayed({ runCatching { t.release() } }, 600)
    }
  }
  val SPOKEN: AudioAttributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANT).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()

  fun locked(context: Context): Boolean = (context.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager).isKeyguardLocked
  fun isAssistant(context: Context): Boolean = Build.VERSION.SDK_INT >= 29 && context.getSystemService(RoleManager::class.java)?.isRoleHeld(RoleManager.ROLE_ASSISTANT) == true
}

/** Keeps JavaScript, and its clocks, running for one conversation while the app is not on the screen. */
class TaskService : HeadlessJsTaskService() {
  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig = HeadlessJsTaskConfig("OrivyVoice", Arguments.createMap(), 10 * 60_000L, true)
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int { super.onStartCommand(intent, flags, startId); return START_NOT_STICKY }
  companion object { fun run(context: Context) { runCatching { context.startService(Intent(context, TaskService::class.java)) } } }
}

/**
 * Listens for "Hey Orivy" while ORIVYN is not on the screen. Runs only after the person has turned it on, always with a notification that
 * says whether the microphone is on, and ends with one tap there. Android shows its own green microphone dot as well.
 */
class ListenService : Service() {
  private val watcher: () -> Unit = { draw() }
  private var last = ""

  private val clock = Handler(Looper.getMainLooper())
  private val beat = object : Runnable { override fun run() { Orivy.record.beat(Orivy.ear.waiting && !Orivy.ear.silenced && !Orivy.ear.deaf, SystemClock.elapsedRealtime()); Orivy.well(); draw(); clock.postDelayed(this, 60_000) } }

  private val changes = object : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) = weigh() }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    Orivy.init(this)
    running = this
    val f = IntentFilter().apply { listOf(Intent.ACTION_POWER_CONNECTED, Intent.ACTION_POWER_DISCONNECTED, Intent.ACTION_SCREEN_ON, Intent.ACTION_SCREEN_OFF, PowerManager.ACTION_POWER_SAVE_MODE_CHANGED).forEach { addAction(it) } }
    if (Build.VERSION.SDK_INT >= 33) registerReceiver(changes, f, RECEIVER_NOT_EXPORTED) else registerReceiver(changes, f)
    Orivy.watchers.add(watcher)
    Orivy.record.begin(); clock.post(beat)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      STOP -> { VoiceSettings(this).background = false; end(); Orivy.closed(); return START_NOT_STICKY }
      TALK -> { Orivy.activate(); return START_STICKY }
      CANCEL -> { Orivy.cancel(); return START_STICKY }
    }
    if (!VoiceSettings(this).background) { end(); return START_NOT_STICKY }
    try {
      if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) throw SecurityException("no microphone permission")
      val n = notification()
      if (Build.VERSION.SDK_INT >= 30) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE) else startForeground(ID, n)
      last = words(n) // this one is on the screen now, whatever was there before
    } catch (e: Exception) {
      // Android does not let an app take the microphone from the background. The person is told, instead of believing that it listens.
      off(this); end(); return START_NOT_STICKY
    }
    getSystemService(NotificationManager::class.java).cancel(OFF_ID)
    // Without an intent it was Android that started this again. The assistant of the phone gets the microphone even then.
    revived = intent == null && !Orivy.isAssistant(this)
    // Started from the screen while it already ran: what was silenced is opened anew, now that Android allows it.
    if (intent != null && Orivy.ear.silenced) Orivy.ear.reopen()
    weigh()
    draw()
    return START_STICKY
  }

  /** Applies the chosen times and the battery saver. */
  private fun weigh() {
    val s = Orivy.settings
    val ear = Orivy.ear
    val charging = registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0
    val power = getSystemService(PowerManager::class.java)
    val why = when {
      s.saver && power.isPowerSaveMode && !charging -> "battery saver"
      s.times == "charging" && !charging -> "charging"
      s.times == "screen" && !power.isInteractive -> "screen"
      else -> null
    }
    val now = ear.holding
    if (now != null && now !in Ear.SOFT) return draw() // a call or a recording has the microphone
    if (why == now) { if (why == null) { if (ear.arm()) Orivy.well() else if (Orivy.paused == null) Orivy.onFailed("The microphone is not available.") }; return draw() }
    if (now != null) ear.release(now)
    if (why != null) ear.hold(why) else if (!ear.arm()) Orivy.onFailed("The microphone is not available.")
    Orivy.changed()
    draw()
  }

  private fun words(n: Notification) = n.extras.getCharSequence(Notification.EXTRA_TITLE).toString() + n.extras.getCharSequence(Notification.EXTRA_TEXT)

  private fun draw() {
    val n = notification()
    val text = words(n)
    if (text == last) return
    last = text
    getSystemService(NotificationManager::class.java).notify(ID, n)
  }

  private fun notification(): Notification {
    channel(this)
    val s = Orivy.shown
    val ear = Orivy.ear
    val busy = s.state !in setOf("DISABLED", "IDLE", "ARMED", "STOPPED", "INTERRUPTED", "ERROR")
    // Always from what the microphone really does, never from what it should do.
    val (title, text) = when {
      busy -> getString(when (s.state) { "LISTENING", "WAKE_WORD_DETECTED", "ACTIVATION_FEEDBACK", "FOLLOW_UP" -> R.string.orivy_listening; "AWAITING_CONFIRMATION" -> R.string.orivy_confirm; "RESPONDING" -> R.string.orivy_answering; else -> R.string.orivy_working }) to
        if (Orivy.locked(this)) "" else s.question.ifBlank { s.say.ifBlank { s.heard } }
      ear.holding in Ear.SOFT -> getString(R.string.orivy_paused) to getString(when (ear.holding) { "charging" -> R.string.orivy_paused_charging; "screen" -> R.string.orivy_paused_screen; else -> R.string.orivy_paused_saver })
      ear.holding != null || Orivy.paused != null -> getString(R.string.orivy_paused) to getString(when (ear.holding ?: Orivy.paused) { "call" -> R.string.orivy_paused_call; "recording" -> R.string.orivy_paused_recording; "microphone taken" -> R.string.orivy_paused_taken; "restarted" -> R.string.orivy_off_text; else -> R.string.orivy_paused_failed })
      ear.waiting && ear.deaf -> getString(R.string.orivy_paused) to getString(R.string.orivy_deaf)
      ear.waiting -> getString(R.string.orivy_on) to getString(R.string.orivy_on_text)
      else -> getString(R.string.orivy_paused) to getString(R.string.orivy_paused_failed)
    }
    fun act(a: String) = PendingIntent.getService(this, a.hashCode(), Intent(this, ListenService::class.java).setAction(a), PendingIntent.FLAG_IMMUTABLE)
    val b = Notification.Builder(this, CHANNEL).setSmallIcon(R.drawable.orivyn_mic).setContentTitle(title).setContentText(text).setOngoing(true).setShowWhen(false)
      .setCategory(Notification.CATEGORY_SERVICE).setVisibility(Notification.VISIBILITY_PUBLIC).setContentIntent(Quick.intent(this, "voice-settings"))
    if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
    if (busy) b.addAction(Notification.Action.Builder(null, getString(R.string.orivy_cancel), act(CANCEL)).build()) else b.addAction(Notification.Action.Builder(null, getString(R.string.orivy_talk), act(TALK)).build())
    return b.addAction(Notification.Action.Builder(null, getString(R.string.orivy_stop), act(STOP)).build()).build()
  }

  private fun end() { Orivy.ear.disarm(); stopForeground(STOP_FOREGROUND_REMOVE); stopSelf() }

  override fun onDestroy() {
    running = null
    clock.removeCallbacks(beat); Orivy.record.pause()
    unregisterReceiver(changes)
    Orivy.watchers.remove(watcher)
    Orivy.ear.holding?.takeIf { it in Ear.SOFT }?.let { Orivy.ear.disarm(); Orivy.ear.release(it) }
    Orivy.ear.disarm()
    super.onDestroy()
  }

  companion object {
    private const val CHANNEL = "orivy-listening"
    private const val ID = 48_301
    private const val OFF_ID = 48_302
    const val STOP = "stop"
    const val TALK = "talk"
    const val CANCEL = "cancel"
    @Volatile private var running: ListenService? = null
    val on: Boolean get() = running != null
    /** Android itself has started the service again, in the background. */
    @Volatile var revived = false; private set

    fun start(context: Context): Boolean = try {
      // Android ends an app whose service was started for the foreground and then does not go there, so this is asked before.
      if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) throw SecurityException("no microphone permission")
      context.startForegroundService(Intent(context, ListenService::class.java)); true } catch (e: Exception) { off(context); false }
    fun stop(context: Context) { context.stopService(Intent(context, ListenService::class.java)) }
    fun weigh(context: Context) { running?.let { s -> Handler(Looper.getMainLooper()).post { s.weigh() } } }

    private fun channel(context: Context) = context.getSystemService(NotificationManager::class.java)
      .createNotificationChannel(NotificationChannel(CHANNEL, context.getString(R.string.orivy_channel), NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })

    /** Says that it is off although the person wants it on. */
    fun off(context: Context) {
      channel(context)
      context.getSystemService(NotificationManager::class.java).notify(OFF_ID, Notification.Builder(context, CHANNEL).setSmallIcon(R.drawable.orivyn_mic).setContentTitle(context.getString(R.string.orivy_off))
        .setContentText(context.getString(R.string.orivy_off_text)).setAutoCancel(true).setContentIntent(Quick.intent(context, "voice-start")).build())
    }
  }
}

/** After a restart of the phone Android gives an app the microphone only if it is the assistant. Otherwise the person has to open it once. */
class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
    if (VoiceSettings(context).background && !ListenService.on && !Orivy.isAssistant(context)) ListenService.off(context)
  }
}
