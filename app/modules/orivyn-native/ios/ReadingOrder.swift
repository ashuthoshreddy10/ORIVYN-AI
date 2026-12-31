import CoreGraphics

/// A recognised piece of text. The box has its origin at the top left; units only need to agree within one axis.
struct Piece {
  let text: String
  let confidence: Double
  let box: CGRect
}

/// Joins pieces that sit on the same row, so "Total" and "$701.00" at opposite edges of a receipt stay together.
/// Must behave like ReadingOrder.kt.
func readingOrder(_ pieces: [Piece]) -> [Piece] {
  var rows: [[Piece]] = []
  for p in pieces.sorted(by: { $0.box.midY < $1.box.midY }) {
    if let row = rows.last, !row.contains(where: { overlapX($0.box, p.box) > 0.2 }) {
      let middle = row.map(\.box.midY).reduce(0, +) / CGFloat(row.count)
      let height = min(p.box.height, row.map(\.box.height).min() ?? p.box.height)
      if abs(middle - p.box.midY) < 0.5 * height {
        rows[rows.count - 1].append(p)
        continue
      }
    }
    rows.append([p])
  }
  return rows.map { row in
    let sorted = row.sorted { $0.box.minX < $1.box.minX }
    return Piece(
      text: sorted.map(\.text).joined(separator: " | "),
      confidence: sorted.map(\.confidence).min() ?? 0,
      box: sorted.dropFirst().reduce(sorted[0].box) { $0.union($1.box) })
  }
}

private func overlapX(_ a: CGRect, _ b: CGRect) -> CGFloat {
  let narrower = min(a.width, b.width)
  return narrower > 0 ? max(0, min(a.maxX, b.maxX) - max(a.minX, b.minX)) / narrower : 0
}
