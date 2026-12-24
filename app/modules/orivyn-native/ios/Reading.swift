// Nothing here needs UIKit, so scripts/ios.sh can test it on a Mac without a phone.
import CoreGraphics
import Foundation
import ImageIO
import PDFKit
import UniformTypeIdentifiers
import Vision

enum ReadingError: Error {
  case unreadable
  case locked
  case audio
}

private func loadImage(_ url: URL) throws -> (CGImage, CGImagePropertyOrientation) {
  guard let source = CGImageSourceCreateWithURL(url as CFURL, nil), let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { throw ReadingError.unreadable }
  let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
  let turned = (properties?[kCGImagePropertyOrientation] as? NSNumber).flatMap { CGImagePropertyOrientation(rawValue: $0.uint32Value) }
  return (image, turned ?? .up)
}

/// Apple's recogniser runs on the phone. Nothing is sent anywhere.
func recognizeLines(at url: URL) throws -> [Piece] {
  try autoreleasepool {
    let (image, orientation) = try loadImage(url)
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.automaticallyDetectsLanguage = true
    try VNImageRequestHandler(cgImage: image, orientation: orientation).perform([request])
    let pieces = (request.results ?? []).compactMap { found -> Piece? in
      guard let best = found.topCandidates(1).first else { return nil }
      let b = found.boundingBox // origin at the bottom left
      return Piece(text: best.string, confidence: Double(best.confidence), box: CGRect(x: b.minX, y: 1 - b.maxY, width: b.width, height: b.height))
    }
    return readingOrder(pieces)
  }
}

func openPdf(_ url: URL) throws -> PDFDocument {
  guard let pdf = PDFDocument(url: url) else { throw ReadingError.unreadable }
  if pdf.isLocked { throw ReadingError.locked }
  return pdf
}

/// Draws one page (0-based) on white, with filled-in form fields, and stores it as a JPEG.
func renderPage(of url: URL, index: Int, width: Int, to out: URL) throws {
  try autoreleasepool {
    let pdf = try openPdf(url)
    guard let page = pdf.page(at: index) else { throw ReadingError.unreadable }
    let bounds = page.bounds(for: .cropBox), sideways = page.rotation % 180 != 0
    let size = sideways ? CGSize(width: bounds.height, height: bounds.width) : bounds.size
    guard size.width > 0, size.height > 0 else { throw ReadingError.unreadable }
    let w = min(max(width, 200), 2600), h = Int(min(max(CGFloat(w) * size.height / size.width, 1), 5200))
    guard let space = CGColorSpace(name: CGColorSpace.sRGB),
      let context = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
    else { throw ReadingError.unreadable }
    context.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
    context.fill(CGRect(x: 0, y: 0, width: w, height: h))
    context.interpolationQuality = .high
    context.scaleBy(x: CGFloat(w) / size.width, y: CGFloat(h) / size.height)
    withExtendedLifetime(pdf) { page.draw(with: .cropBox, to: context) } // a page does not keep its document open
    guard let image = context.makeImage() else { throw ReadingError.unreadable }
    try writeJpeg(image, orientation: .up, to: out)
  }
}

/// iPhones store photos as HEIC, which the hub and other phones cannot read.
func convertToJpeg(_ url: URL, to out: URL) throws {
  try autoreleasepool {
    let (image, orientation) = try loadImage(url)
    try writeJpeg(image, orientation: orientation, to: out)
  }
}

private func writeJpeg(_ image: CGImage, orientation: CGImagePropertyOrientation, to out: URL) throws {
  guard let file = CGImageDestinationCreateWithURL(out as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else { throw ReadingError.unreadable }
  CGImageDestinationAddImage(file, image, [kCGImageDestinationLossyCompressionQuality: 0.88, kCGImagePropertyOrientation: orientation.rawValue] as CFDictionary)
  guard CGImageDestinationFinalize(file) else { throw ReadingError.unreadable }
}
