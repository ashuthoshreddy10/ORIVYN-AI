import Foundation
import PDFKit

enum PDFFile {
  static func turned(_ url: URL, to out: URL) -> URL {
    let pdf = PDFDocument(url: url)!
    pdf.page(at: 0)!.rotation = 90
    precondition(pdf.write(to: out))
    return out
  }
}
