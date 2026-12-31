// Tests the parts of the iOS module that do not need a phone. Run on a Mac: bash scripts/ios.sh test
import AVFoundation
import CoreText
import Foundation
import ImageIO
import UniformTypeIdentifiers

if CommandLine.arguments[1] == "read" { // prints the text in a picture, for the simulator check
  for line in try recognizeLines(at: URL(fileURLWithPath: CommandLine.arguments[2])) { print(line.text) }
  exit(0)
}

var failures = 0
func check(_ ok: Bool, _ what: String) { print(ok ? "ok    \(what)" : "FAIL  \(what)"); if !ok { failures += 1 } }
let folder = FileManager.default.temporaryDirectory.appendingPathComponent("orivyn-\(UUID().uuidString)")
try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
let speech = URL(fileURLWithPath: CommandLine.arguments[1]) // a 16 kHz mono recording as .wav
let compressed = URL(fileURLWithPath: CommandLine.arguments[2]) // the same as .m4a

func write(_ text: String, at p: CGPoint, size: CGFloat, in c: CGContext) {
  let font = CTFontCreateWithName("Helvetica" as CFString, size, nil)
  let line = CTLineCreateWithAttributedString(NSAttributedString(string: text, attributes: [NSAttributedString.Key(kCTFontAttributeName as String): font]))
  c.textPosition = p
  CTLineDraw(line, c)
}
func pdf(_ name: String, options: [CFString: Any] = [:], page: [CFString: Any] = [:], draw: (CGContext) -> Void) -> URL {
  let url = folder.appendingPathComponent(name)
  var box = CGRect(x: 0, y: 0, width: 595, height: 842)
  let c = CGContext(url as CFURL, mediaBox: &box, options as CFDictionary)!
  for _ in 0..<2 { c.beginPDFPage(page as CFDictionary); draw(c); c.endPDFPage() }
  c.closePDF()
  return url
}
func size(_ url: URL) -> (Int, Int, Int) {
  let s = CGImageSourceCreateWithURL(url as CFURL, nil)!, p = CGImageSourceCopyPropertiesAtIndex(s, 0, nil) as! [CFString: Any]
  return (p[kCGImagePropertyPixelWidth] as! Int, p[kCGImagePropertyPixelHeight] as! Int, p[kCGImagePropertyOrientation] as? Int ?? 1)
}

// The wake phrase engine gives the answers the network gave in training (wakeword/export.py)
let native = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
let heardWant = try JSONSerialization.jsonObject(with: Data(contentsOf: native.appendingPathComponent("wake-test/expected.json"))) as! [String: [Double]]
let pcm = try Data(contentsOf: native.appendingPathComponent("wake-test/sound.pcm")).withUnsafeBytes { Array($0.bindMemory(to: Int16.self)) }
let wakeModel = try Data(contentsOf: native.appendingPathComponent("ios/hey_orivy.bin"))
let listener = try OrivyWakeEngine(model: wakeModel)
var wakes = [Double](), speeches = [Double]()
let began = Date()
for at in stride(from: 0, to: pcm.count, by: 777) { pcm[at..<min(at + 777, pcm.count)].withUnsafeBufferPointer { p in listener.feed(p) { wakes.append(Double($0.wake)); speeches.append(Double($0.speech)) } } }
let took = Date().timeIntervalSince(began)
func near(_ a: [Double], _ b: [Double]) -> Bool { a.count == b.count && zip(a, b).allSatisfy { abs($0 - $1) < 0.004 } }
check(near(wakes, heardWant["wake"]!) && near(speeches, heardWant["speech"]!), "the wake phrase engine agrees with the training (\(wakes.count) steps)")
check(took < 1, "the wake phrase engine keeps up with speech (\(Int(took * 1000)) ms for \(String(format: "%.1f", Double(pcm.count) / 16000)) s of sound)")
check((try? OrivyWakeEngine(model: wakeModel.dropLast(4))) == nil, "a damaged wake phrase model is refused")

// When a request is over: the same cases as CareTest.kt
func ends(_ parts: [(Double, Float, Double)]) -> Double? {
  var e = Endpointer(), t = 0.0
  for (seconds, speech, db) in parts { for _ in 0..<Int(seconds * 50) { t += 0.02; if e.hear(speech: speech, db: db, endSilence: 900) == .ended { return t } } }
  return nil
}
let quietEnd = ends([(0.5, 0, -70), (2, 1, -25), (4, 0, -70)]) ?? 99, tvEnd = ends([(2, 1, -25), (20, 1, -42)]) ?? 99
check((3.2...3.8).contains(quietEnd) && ends([(1, 1, -25), (0.6, 0, -70), (1, 1, -25)]) == nil, "a request ends with silence and not with a short pause (\(quietEnd) s)")
check(tvEnd < 4, "a television does not hold a request open (\(tvEnd) s)")

// Reading order
let rows = readingOrder([
  Piece(text: "$701.00", confidence: 0.9, box: CGRect(x: 0.8, y: 0.501, width: 0.1, height: 0.02)),
  Piece(text: "Terms", confidence: 1, box: CGRect(x: 0.1, y: 0.7, width: 0.2, height: 0.02)),
  Piece(text: "Total", confidence: 1, box: CGRect(x: 0.1, y: 0.5, width: 0.1, height: 0.02)),
])
check(rows.map(\.text) == ["Total | $701.00", "Terms"] && rows[0].confidence == 0.9, "a row stays together, rows go from top to bottom")
check(readingOrder([]).isEmpty, "an empty page has no lines")

// PDF pages and text recognition
let invoice = pdf("invoice.pdf") { c in
  write("Invoice INV-2041", at: CGPoint(x: 60, y: 760), size: 24, in: c)
  write("Total", at: CGPoint(x: 60, y: 600), size: 16, in: c)
  write("$701.00", at: CGPoint(x: 440, y: 600), size: 16, in: c)
}
check(try openPdf(invoice).pageCount == 2, "pages are counted")
let picture = folder.appendingPathComponent("page.jpg")
try renderPage(of: invoice, index: 0, width: 1600, to: picture)
let (w, h, _) = size(picture)
check(w == 1600 && abs(h - 2264) <= 1, "a page keeps its proportions (\(w) x \(h))")
let text = try recognizeLines(at: picture).map(\.text)
check(text.first == "Invoice INV-2041" && text.contains("Total | $701.00"), "text is read from the page: \(text)")
do { try renderPage(of: invoice, index: 9, width: 800, to: picture); check(false, "a missing page is refused") } catch { check(true, "a missing page is refused") }

// The same page stored sideways, as scanners often do
let turned = PDFFile.turned(invoice, to: folder.appendingPathComponent("turned.pdf"))
try renderPage(of: turned, index: 0, width: 1600, to: picture)
let (tw, th, _) = size(picture)
check(tw == 1600 && th < 1600, "a turned page is wider than it is high (\(tw) x \(th))")

let locked = pdf("locked.pdf", options: [kCGPDFContextUserPassword: "letmein", kCGPDFContextOwnerPassword: "letmein"]) { _ in }
do { _ = try openPdf(locked); check(false, "a locked PDF says so") } catch ReadingError.locked { check(true, "a locked PDF says so") }
let broken = folder.appendingPathComponent("broken.pdf")
try Data("%PDF-1.7\nnot really".utf8).write(to: broken)
do { _ = try openPdf(broken); check(false, "a damaged PDF is refused") } catch ReadingError.unreadable { check(true, "a damaged PDF is refused") }

// iPhone photos
try renderPage(of: invoice, index: 0, width: 800, to: picture)
let heic = folder.appendingPathComponent("photo.heic"), jpeg = folder.appendingPathComponent("photo.jpg")
let source = CGImageSourceCreateWithURL(picture as CFURL, nil)!
if let to = CGImageDestinationCreateWithURL(heic as CFURL, UTType.heic.identifier as CFString, 1, nil) {
  CGImageDestinationAddImage(to, CGImageSourceCreateImageAtIndex(source, 0, nil)!, [kCGImagePropertyOrientation: 6] as CFDictionary)
  check(CGImageDestinationFinalize(to), "a HEIC sample was made")
  try convertToJpeg(heic, to: jpeg)
  let start = try Data(contentsOf: jpeg).prefix(3)
  check(start == Data([0xFF, 0xD8, 0xFF]) && size(jpeg).2 == 6, "a HEIC photo becomes a JPEG and stays the right way up")
} else { check(false, "a HEIC sample was made") }

// Sound
let wav = folder.appendingPathComponent("out.wav")
func samples(_ url: URL) throws -> [Double] {
  try Data(contentsOf: url).dropFirst(44).withUnsafeBytes { p in (0..<p.count / 2).map { Double(p.loadUnaligned(fromByteOffset: $0 * 2, as: Int16.self)) } }
}
let expected = try AVAudioFile(forReading: speech)
for (name, input) in [("wav", speech), ("m4a", compressed)] {
  try await decodeToWav(input, to: wav)
  let file = try AVAudioFile(forReading: wav), s = try samples(wav), loud = (s.map { $0 * $0 }.reduce(0, +) / Double(s.count)).squareRoot()
  check(file.fileFormat.sampleRate == 16000 && file.fileFormat.channelCount == 1, "\(name) becomes 16 kHz mono")
  check(abs(Double(file.length - expected.length)) < 3200 && loud > 200, "\(name) keeps its length and sound (\(file.length) of \(expected.length) samples, level \(Int(loud)))")
}
do { try await decodeToWav(broken, to: wav); check(false, "a file without sound is refused") } catch { check(true, "a file without sound is refused") }

try? FileManager.default.removeItem(at: folder)
print(failures == 0 ? "All passed" : "\(failures) failed")
exit(failures == 0 ? 0 : 1)
