import ExpoModulesCore
import os
import VisionKit

public final class OrivynNativeModule: Module {
  private var scan: DocumentScan?

  public func definition() -> ModuleDefinition {
    Name("OrivynNative")

    OnCreate { keepOutOfBackups() }

    AsyncFunction("recognizeText") { (uri: URL) -> [[String: Any]] in
      try explained { try recognizeLines(at: uri).map { ["text": $0.text, "confidence": $0.confidence] } }
    }

    AsyncFunction("pdfPageCount") { (uri: URL) -> Int in
      try explained { try openPdf(uri).pageCount }
    }

    AsyncFunction("renderPdfPage") { (uri: URL, page: Int, width: Int) -> String in
      try explained {
        let out = try temporary("page", "jpg")
        try renderPage(of: uri, index: page, width: width, to: out)
        return out.absoluteString
      }
    }

    AsyncFunction("toJpeg") { (uri: URL) -> String in
      try explained {
        let out = try temporary("photo", "jpg")
        try convertToJpeg(uri, to: out)
        return out.absoluteString
      }
    }

    // Apple's scanner has no page limit of its own, so every page that was scanned is returned.
    AsyncFunction("scanDocument") { (_: Int, promise: Promise) in
      MainActor.assumeIsolated {
        guard VNDocumentCameraViewController.isSupported else {
          return promise.reject(Exception(name: "ScannerUnavailable", description: "The document scanner is not available on this phone."))
        }
        guard self.scan == nil else { return promise.reject(Exception(name: "Busy", description: "A scan is already open.")) }
        guard let parent = self.appContext?.utilities?.currentViewController(), let folder = try? workFolder() else {
          return promise.reject(Exception(name: "NoActivity", description: "The app is not in the foreground."))
        }
        let scan = DocumentScan(folder: folder) { [weak self] result in
          self?.scan = nil
          switch result {
          case .success(let pages): promise.resolve(pages.map(\.absoluteString))
          case .failure(let error): promise.reject(Exception(name: "ScanFailed", description: "The scan could not be finished.").causedBy(error))
          }
        }
        self.scan = scan
        scan.open(over: parent)
      }
    }.runOnQueue(.main)

    AsyncFunction("toWav16k") { (uri: URL) async throws -> String in
      let out = try temporary("speech", "wav")
      do {
        try await decodeToWav(uri, to: out)
      } catch {
        try? FileManager.default.removeItem(at: out)
        throw Exception(name: "AudioUnreadable", description: "This recording could not be read.").causedBy(error)
      }
      return out.absoluteString
    }

    Function("memory") { () -> [String: Int] in
      // What iOS still lets this app use before it is closed, which is less than what the phone has free.
      ["totalMb": Int(ProcessInfo.processInfo.physicalMemory >> 20), "availableMb": Int(os_proc_available_memory() >> 20)]
    }

    // iOS delivers local notifications on time without a separate permission.
    Function("canScheduleExactAlarms") { () -> Bool in true }
  }
}

private func explained<T>(_ work: () throws -> T) throws -> T {
  do {
    return try work()
  } catch ReadingError.locked {
    throw Exception(name: "FileLocked", description: "This PDF is protected with a password.")
  } catch {
    throw Exception(name: "FileUnreadable", description: "This file could not be opened.").causedBy(error)
  }
}

private func workFolder() throws -> URL {
  let folder = try FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true).appendingPathComponent("work", isDirectory: true)
  try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
  return folder
}

private func temporary(_ prefix: String, _ type: String) throws -> URL {
  try workFolder().appendingPathComponent("\(prefix)-\(UUID().uuidString).\(type)")
}

/// Private data must not end up in an iCloud backup the user did not ask for. The database key never leaves this phone,
/// so such a backup could not be opened anyway. Android does the same with allowBackup="false".
private func keepOutOfBackups() {
  guard let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first else { return }
  for name in ["SQLite", "files", "models"] { // expo-sqlite's folder, and the two in src/lib/storage.ts
    var folder = documents.appendingPathComponent(name, isDirectory: true)
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    do {
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      try folder.setResourceValues(values)
    } catch {
      log.error("ORIVYN: \(name) could not be excluded from backups: \(error.localizedDescription)")
    }
  }
}
