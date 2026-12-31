package app.orivyn.nativekit

import android.app.Activity
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.service.quicksettings.TileService
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.text.DateFormat
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/**
 * What was tapped on the widget or the quick settings tile. It travels inside the app, not in a link: a link such as
 * orivyn://record can come from any web page, and must never be able to start the microphone.
 */
object Quick {
  private var action: String? = null
  private var at = 0L

  fun set(value: String?) { action = value; at = SystemClock.elapsedRealtime() }

  /** Hands the action over once. It lapses, so that a recording cannot start long after the tap, for example behind the app lock. */
  fun take(): String? {
    val a = action
    action = null
    return if (a != null && SystemClock.elapsedRealtime() - at < 120_000) a else null
  }

  fun intent(context: Context, action: String): PendingIntent = PendingIntent.getActivity(context, 0, activity(context, action), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

  // The data makes each of these a different PendingIntent for Android.
  fun activity(context: Context, action: String): Intent =
    Intent(context, QuickActivity::class.java).setAction(action).setData(Uri.parse("orivyn-quick:$action")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
}

/** Not exported, so only this app's own widget and tile can start it. */
class QuickActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    Quick.set(intent.action)
    packageManager.getLaunchIntentForPackage(packageName)?.let { startActivity(it) }
    finish()
  }
}

class RecordTile : TileService() {
  override fun onClick() {
    if (isLocked) unlockAndRun { open() } else open()
  }

  @Suppress("DEPRECATION")
  private fun open() {
    if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(Quick.intent(this, "record")) else startActivityAndCollapse(Quick.activity(this, "record"))
  }
}

private const val STORE = "widget"
private val ROWS = listOf(R.id.row1, R.id.row2, R.id.row3, R.id.row4, R.id.row5, R.id.row6)

/**
 * Today's tasks on the home screen. The database is encrypted and a widget cannot open it, so the app leaves the next days'
 * tasks in its private storage. It does so only while a widget is placed, and only as numbers while the app lock is on.
 */
class TodayWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = ids.forEach { draw(context, manager, it) }
  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) = draw(context, manager, id)
  override fun onDisabled(context: Context) = context.getSharedPreferences(STORE, Context.MODE_PRIVATE).edit().clear().apply()

  companion object {
    fun ids(context: Context): IntArray = AppWidgetManager.getInstance(context)?.getAppWidgetIds(ComponentName(context, TodayWidget::class.java)) ?: IntArray(0)

    /** Null, or no widget on the home screen: whatever was left there before is removed. */
    fun store(context: Context, json: String?): Boolean {
      val ids = ids(context)
      val edit = context.getSharedPreferences(STORE, Context.MODE_PRIVATE).edit().clear()
      if (json != null && ids.isNotEmpty()) edit.putString("data", json)
      edit.apply()
      val manager = AppWidgetManager.getInstance(context) ?: return false
      ids.forEach { draw(context, manager, it) }
      return ids.isNotEmpty()
    }

    private fun draw(context: Context, manager: AppWidgetManager, id: Int) {
      val v = RemoteViews(context.packageName, R.layout.orivyn_today)
      v.setTextViewText(R.id.date, SimpleDateFormat(android.text.format.DateFormat.getBestDateTimePattern(Locale.getDefault(), "EEEEdMMMM"), Locale.getDefault()).format(Date()))
      v.setOnClickPendingIntent(R.id.root, Quick.intent(context, "home"))
      v.setOnClickPendingIntent(R.id.record, Quick.intent(context, "record"))
      v.setOnClickPendingIntent(R.id.write, Quick.intent(context, "note"))
      val height = manager.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 180)
      val room = ((height - 104) / 30).coerceIn(1, ROWS.size)
      ROWS.forEach { v.setViewVisibility(it, View.GONE) }

      val data = context.getSharedPreferences(STORE, Context.MODE_PRIVATE).getString("data", null)?.let { runCatching { JSONObject(it) }.getOrNull() }
      if (data == null) {
        v.setTextViewText(R.id.status, context.getString(R.string.orivyn_widget_empty))
        return manager.updateAppWidget(id, v)
      }
      val today = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
      val tasks = data.getJSONArray("tasks")
      val due = (0 until tasks.length()).map { tasks.getJSONObject(it) }.filter { it.getString("date") <= today }
      val late = due.count { it.getString("date") < today }
      v.setTextViewText(R.id.status, when {
        due.isEmpty() -> context.getString(R.string.orivyn_widget_none)
        late == 0 -> context.resources.getQuantityString(R.plurals.orivyn_widget_due, due.size, due.size)
        else -> context.resources.getQuantityString(R.plurals.orivyn_widget_due, due.size, due.size) + ", " + context.getString(R.string.orivyn_widget_late, late)
      })
      // Without titles (the app is locked) the numbers above are all there is.
      due.filter { it.has("title") }.take(room).forEachIndexed { i, t ->
        val time = t.optString("time").takeIf { it.length == 5 && t.getString("date") == today }?.let { "${clock(it)}  " } ?: ""
        v.setViewVisibility(ROWS[i], View.VISIBLE)
        v.setTextViewText(ROWS[i], time + t.getString("title"))
        v.setTextColor(ROWS[i], context.getColor(if (t.getString("date") < today) R.color.orivyn_widget_late else R.color.orivyn_widget_ink))
        v.setOnClickPendingIntent(ROWS[i], Quick.intent(context, "task/${t.getString("id")}"))
      }
      manager.updateAppWidget(id, v)
    }

    private fun clock(hhmm: String): String {
      val c = Calendar.getInstance()
      c.set(Calendar.HOUR_OF_DAY, hhmm.substring(0, 2).toInt())
      c.set(Calendar.MINUTE, hhmm.substring(3, 5).toInt())
      return DateFormat.getTimeInstance(DateFormat.SHORT).format(c.time)
    }
  }
}
