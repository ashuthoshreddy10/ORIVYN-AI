import UIKit
import VisionKit

/// Apple's document scanner. Finishes with the page images, or with an empty list when cancelled.
@MainActor
final class DocumentScan: NSObject, VNDocumentCameraViewControllerDelegate {
  private let folder: URL
  private var done: ((Result<[URL], Error>) -> Void)?

  init(folder: URL, done: @escaping (Result<[URL], Error>) -> Void) {
    self.folder = folder
    self.done = done
  }

  func open(over parent: UIViewController) {
    let camera = VNDocumentCameraViewController()
    camera.delegate = self
    camera.modalPresentationStyle = .fullScreen // cannot be swiped away without telling us
    parent.present(camera, animated: true)
  }

  func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan) {
    let result = Result {
      try (0..<scan.pageCount).map { i in
        try autoreleasepool {
          let to = folder.appendingPathComponent("scan-\(UUID().uuidString).jpg")
          guard let jpeg = scan.imageOfPage(at: i).jpegData(compressionQuality: 0.88) else { throw ReadingError.unreadable }
          try jpeg.write(to: to)
          return to
        }
      }
    }
    finish(controller, result)
  }

  func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) { finish(controller, .success([])) }

  func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFailWithError error: Error) { finish(controller, .failure(error)) }

  private func finish(_ controller: UIViewController, _ result: Result<[URL], Error>) {
    let tell = done
    done = nil
    controller.dismiss(animated: true) { tell?(result) }
  }
}
