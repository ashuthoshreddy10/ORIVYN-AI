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

    AsyncFunction("speak") { text: String, language: String, promise: Promise -> voice.speak(text, language, promise) }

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

    OnDestroy { voice.close() }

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
