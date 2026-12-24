package app.orivyn.nativekit

import android.graphics.Rect
import kotlin.math.abs

internal class Piece(val text: String, val confidence: Float, val box: Rect)

/** Joins pieces that sit on the same row, so "Total" and "$701.00" at opposite edges of a receipt stay together. */
internal fun readingOrder(pieces: List<Piece>): List<Map<String, Any?>> {
  val rows = mutableListOf<MutableList<Piece>>()
  for (p in pieces.sortedBy { it.box.centerY() }) {
    val row = rows.lastOrNull()
    val near = row != null && row.none { overlapX(it.box, p.box) > 0.2 } &&
      abs(row.map { it.box.centerY() }.average() - p.box.centerY()) < 0.5 * minOf(p.box.height(), row.minOf { it.box.height() })
    if (near) row!!.add(p) else rows.add(mutableListOf(p))
  }
  return rows.map { r ->
    val sorted = r.sortedBy { it.box.left }
    mapOf("text" to sorted.joinToString(if (sorted.size > 1) " | " else "") { it.text }, "confidence" to sorted.minOf { it.confidence }.toDouble())
  }
}

private fun overlapX(a: Rect, b: Rect): Double =
  (minOf(a.right, b.right) - maxOf(a.left, b.left)).coerceAtLeast(0).toDouble() / minOf(a.width(), b.width()).coerceAtLeast(1)
