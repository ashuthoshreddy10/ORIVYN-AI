package app.orivyn.nativekit

import android.Manifest
import android.app.Activity
import android.app.ActivityManager
import android.app.AlarmManager
import android.app.StatusBarManager
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.drawable.Icon
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.Build
import android.os.ParcelFileDescriptor
import android.provider.CalendarContract
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream

private const val SCAN_REQUEST = 48213

class OrivynNativeModule : Module() {
  private var scan: Promise? = null
  private val voice by lazy { Voice(context.applicationContext) }
  private val context: Context get() = requireNotNull(appContext.reactContext)

  override fun definition() = ModuleDefinition {
    Name("OrivynNative")

    AsyncFunction("recognizeText") { uri: String ->
      val image = InputImage.fromFilePath(context, Uri.parse(uri))
      val client = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
      try {
        val result = Tasks.await(client.process(image))
        val lines = result.textBlocks.flatMap { it.lines }.filter { it.boundingBox != null }
        readingOrder(lines.map { Piece(it.text, it.confidence, it.boundingBox!!) })
      } finally {
        client.close()
      }
    }

    AsyncFunction("pdfPageCount") { uri: String -> open(uri).use { fd -> PdfRenderer(fd).use { it.pageCount } } }

    AsyncFunction("renderPdfPage") { uri: String, page: Int, width: Int ->
      open(uri).use { fd ->
        PdfRenderer(fd).use { pdf ->
          pdf.openPage(page).use { p ->
            val w = width.coerceIn(200, 2600)
            val h = (w.toLong() * p.height / p.width).toInt().coerceIn(1, 5200)
            val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            try {
              bitmap.eraseColor(Color.WHITE)
              p.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
              val out = temp("page", ".jpg")
              FileOutputStream(out).use { bitmap.compress(Bitmap.CompressFormat.JPEG, 88, it) }
              Uri.fromFile(out).toString()
            } finally {
              bitmap.recycle()
            }
          }
        }
      }
    }

    AsyncFunction("scanDocument") { maxPages: Int, promise: Promise ->
      val activity = appContext.currentActivity ?: return@AsyncFunction promise.reject(CodedException("NO_ACTIVITY", "The app is not in the foreground.", null))
      if (scan != null) return@AsyncFunction promise.reject(CodedException("BUSY", "A scan is already open.", null))
      scan = promise
      val options = GmsDocumentScannerOptions.Builder().setGalleryImportAllowed(true).setPageLimit(maxPages.coerceIn(1, 50))
        .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG).setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL).build()
      GmsDocumentScanning.getClient(options).getStartScanIntent(activity)
        .addOnSuccessListener { activity.startIntentSenderForResult(it, SCAN_REQUEST, null, 0, 0, 0) }
        .addOnFailureListener { scan = null; promise.reject(CodedException("SCANNER_UNAVAILABLE", "The document scanner is not available on this phone.", it)) }
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode == SCAN_REQUEST) {
        val p = scan
        scan = null
        val pages = if (payload.resultCode == Activity.RESULT_OK) GmsDocumentScanningResult.fromActivityResultIntent(payload.data)?.pages else null
        p?.resolve(pages?.map { it.imageUri.toString() } ?: emptyList<String>())
      }
    }

    AsyncFunction("toWav16k") { uri: String ->
      val out = temp("speech", ".wav")
      try {
        decodeToWav(context, Uri.parse(uri), out)
      } catch (e: Exception) {
        out.delete()
        throw CodedException("AUDIO_UNREADABLE", "This recording could not be read.", e)
      }
      Uri.fromFile(out).toString()
    }

    Function("memory") {
      val info = ActivityManager.MemoryInfo()
      (context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).getMemoryInfo(info)
      mapOf("totalMb" to (info.totalMem shr 20).toInt(), "availableMb" to (info.availMem shr 20).toInt())
    }

    Function("takeQuickAction") { Quick.take() }

    Function("setWidget") { json: String? -> TodayWidget.store(context, json) }

    Function("hasWidget") { TodayWidget.ids(context).isNotEmpty() }

    /** Android asks the person whether to place it. False where the home screen does not support that. */
    Function("offerWidget") {
      val manager = AppWidgetManager.getInstance(context)
      manager != null && manager.isRequestPinAppWidgetSupported && manager.requestPinAppWidget(ComponentName(context, TodayWidget::class.java), null, null)
    }

    AsyncFunction("offerRecordTile") { promise: Promise ->
      if (Build.VERSION.SDK_INT < 33) return@AsyncFunction promise.resolve(false)
      (context.getSystemService(Context.STATUS_BAR_SERVICE) as StatusBarManager).requestAddTileService(
        ComponentName(context, RecordTile::class.java), context.getString(R.string.orivyn_tile), Icon.createWithResource(context, R.drawable.orivyn_mic), context.mainExecutor,
      ) { result -> promise.resolve(result == StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED || result == StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED) }
    }

    AsyncFunction("speak") { text: String, language: String, name: String?, rate: Float?, promise: Promise -> voice.speak(text, language, name, rate ?: 1f, promise) }

    AsyncFunction("voices") { language: String, promise: Promise -> voice.voices(language, promise) }

    Function("stopSpeaking") { voice.stop() }

    /** Events of all visible calendars that touch the given time. Read when needed and never stored. */
    AsyncFunction("calendarEvents") { from: Double, to: Double ->
      if (context.checkSelfPermission(Manifest.permission.READ_CALENDAR) != PackageManager.PERMISSION_GRANTED) throw CodedException("NOT_ALLOWED", "ORIVYN may not read the calendar.", null)
      val uri = CalendarContract.Instances.CONTENT_URI.buildUpon().also { ContentUris.appendId(it, from.toLong()); ContentUris.appendId(it, to.toLong()) }.build()
      val columns = arrayOf(CalendarContract.Instances.TITLE, CalendarContract.Instances.BEGIN, CalendarContract.Instances.END, CalendarContract.Instances.ALL_DAY, CalendarContract.Instances.EVENT_LOCATION)
      val wanted = "${CalendarContract.Instances.VISIBLE} = 1 AND ${CalendarContract.Instances.STATUS} IS NOT ${CalendarContract.Instances.STATUS_CANCELED} AND ${CalendarContract.Instances.SELF_ATTENDEE_STATUS} IS NOT ${CalendarContract.Attendees.ATTENDEE_STATUS_DECLINED}"
      val out = mutableListOf<Map<String, Any?>>()
      context.contentResolver.query(uri, columns, wanted, null, "${CalendarContract.Instances.BEGIN} ASC")?.use {
        while (it.moveToNext() && out.size < 300) out += mapOf("title" to (it.getString(0) ?: ""), "start" to it.getLong(1).toDouble(), "end" to it.getLong(2).toDouble(), "allDay" to (it.getInt(3) == 1), "place" to (it.getString(4) ?: ""))
      }
      out
    }

    // --- Orivy Voice ---------------------------------------------------------------------------------------------------

    Events("orivy")

    OnCreate { Orivy.init(context); Orivy.connect { runCatching { sendEvent("orivy", it) } } }

    OnDestroy { voice.close(); Orivy.connect(null) }

    /** What happened before JavaScript was ready. */
    Function("voiceTake") { Orivy.take() }

    /** What Android allows and what is really running, never what is only wished for. */
    Function("voiceStatus") {
      val roles = if (Build.VERSION.SDK_INT >= 29) context.getSystemService(android.app.role.RoleManager::class.java) else null
      mapOf(
        "microphone" to (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED),
        "background" to Orivy.settings.background, "service" to ListenService.on, "waiting" to Orivy.ear.waiting, "open" to Orivy.ear.open, "deaf" to Orivy.ear.deaf, "silenced" to Orivy.ear.silenced, "paused" to (Orivy.ear.holding ?: Orivy.paused),
        "assistant" to Orivy.isAssistant(context), "assistantOffered" to (roles?.isRoleAvailable(android.app.role.RoleManager.ROLE_ASSISTANT) == true),
        "locked" to Orivy.locked(context), "dictation" to Orivy.dictation.available(),
        "unrestricted" to (context.getSystemService(Context.POWER_SERVICE) as android.os.PowerManager).isIgnoringBatteryOptimizations(context.packageName),
      )
    }

    Function("voiceConfigure") { c: Map<String, Any?> ->
      Orivy.settings.run {
        (c["threshold"] as? Number)?.let { threshold = it.toFloat() }
        (c["endSilence"] as? Number)?.let { endSilence = it.toInt() }
        (c["times"] as? String)?.let { times = it }
        (c["saver"] as? Boolean)?.let { saver = it }
        (c["chime"] as? Boolean)?.let { chime = it }
        (c["language"] as? String)?.let { language = it }
      }
      Orivy.reread()
    }

    /** Turns listening in the background on or off. Called only from the switch in the settings and from "stop listening". */
    Function("voiceBackground") { on: Boolean ->
      Orivy.settings.background = on
      if (on) ListenService.start(context) else { ListenService.stop(context); true }
    }

    /** How long it listened, what interrupted it and what ended it. No words. */
    Function("voiceRecord") { Orivy.record.all() }
    Function("clearVoiceRecord") { Orivy.record.clear() }

    /** The person says that the request is complete. */
    Function("earEnough") { Orivy.ear.enough() }
    Function("earArm") { Orivy.ear.arm() }
    Function("earDisarm") { if (!ListenService.on) Orivy.ear.disarm() }

    /** Takes down one utterance. With `live`, Android's own recogniser on the phone listens along. */
    AsyncFunction("earCapture") { waitMs: Int, live: Boolean ->
      if (!Orivy.ear.capture(waitMs)) throw CodedException("NO_MICROPHONE", "The microphone is not available.", null)
      Orivy.dictation.cancel()
      if (live && Orivy.dictation.available()) {
        val early = Orivy.ear.follow { s, n -> Orivy.dictation.take(s, n) }
        Orivy.dictation.start(Orivy.settings.language, early) { sendEvent("orivy", mapOf("type" to "partial", "text" to it)) }
      }
    }

    AsyncFunction("earWords") { promise: Promise -> Orivy.dictation.finish { promise.resolve(it) } }

    /** The utterance as 16-bit sound at 16 kHz, for a recogniser of ours. It exists only in memory. */
    AsyncFunction("earSound") {
      val s = Orivy.ear.utterance()
      val b = java.nio.ByteBuffer.allocate(s.size * 2).order(java.nio.ByteOrder.LITTLE_ENDIAN)
      b.asShortBuffer().put(s); s.fill(0)
      b.array()
    }

    AsyncFunction("earDrop") { Orivy.dictation.cancel(); Orivy.ear.drop() }
    Function("earHold") { why: String -> Orivy.ear.hold(why) }
    Function("earRelease") { why: String -> Orivy.ear.release(why); ListenService.weigh(context) }
    Function("chime") { start: Boolean -> Orivy.chime(start) }

    Function("voiceShow") { state: String, heard: String, say: String, question: String, yes: String, options: List<String>, ask: Double -> Orivy.show(Shown(state, heard, say, question, yes, options, ask)) }

    AsyncFunction("dictationLanguages") { promise: Promise -> Orivy.dictation.languages { a, b -> promise.resolve(mapOf("installed" to a, "fetchable" to b)) } }
    Function("fetchDictation") { language: String -> Orivy.dictation.fetch(language) }

    /** Opens Android's own page for the assistant. Only the person can change it there. */
    Function("openAssistantSettings") {
      listOf(android.provider.Settings.ACTION_VOICE_INPUT_SETTINGS, "android.settings.MANAGE_DEFAULT_APPS_SETTINGS", android.provider.Settings.ACTION_SETTINGS)
        .any { runCatching { context.startActivity(android.content.Intent(it).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)) }.isSuccess }
    }

    /** A timer in the phone's clock app. False when it has none that takes one. */
    Function("setTimer") { seconds: Int, label: String ->
      runCatching {
        context.startActivity(android.content.Intent(android.provider.AlarmClock.ACTION_SET_TIMER).putExtra(android.provider.AlarmClock.EXTRA_LENGTH, seconds.coerceIn(1, 86_400))
          .putExtra(android.provider.AlarmClock.EXTRA_MESSAGE, label).putExtra(android.provider.AlarmClock.EXTRA_SKIP_UI, true).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
      }.isSuccess
    }

    /** Brings ORIVYN to the front with something to open. False when Android does not allow that at this moment. */
    Function("bringForward") { action: String -> Quick.set(action); runCatching { context.startActivity(Quick.activity(context, action)) }.isSuccess }

    Function("is64Bit") { android.os.Process.is64Bit() }

    Function("canScheduleExactAlarms") {
      Build.VERSION.SDK_INT < 31 || (context.getSystemService(Context.ALARM_SERVICE) as AlarmManager).canScheduleExactAlarms()
    }
  }

  private fun temp(prefix: String, suffix: String): File = File.createTempFile(prefix, suffix, File(context.cacheDir, "work").apply { mkdirs() })

  private fun open(uri: String): ParcelFileDescriptor =
    try {
      requireNotNull(context.contentResolver.openFileDescriptor(Uri.parse(uri), "r"))
    } catch (e: Exception) {
      throw CodedException("FILE_UNREADABLE", "This file could not be opened.", e)
    }
}
