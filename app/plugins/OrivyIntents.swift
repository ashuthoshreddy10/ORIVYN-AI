import AppIntents
import Foundation

// "Hey Siri, talk to ORIVYN", Shortcuts and the Action Button. iOS gives an app no wake phrase of its own outside its screen, so Siri's is used.
// Both open ORIVYN, where its lock and its questions before a change apply as for anything that is spoken there.

private func hand(over action: String) {
  // Read once by takeQuickAction in OrivynNativeModule.swift, which forgets it after two minutes.
  UserDefaults.standard.set(action, forKey: "orivyn.quick")
  UserDefaults.standard.set(Date().timeIntervalSince1970, forKey: "orivyn.quick.at")
  NotificationCenter.default.post(name: Notification.Name("orivyn.quick"), object: nil)
}

struct TalkToOrivyn: AppIntent {
  static let title: LocalizedStringResource = "Talk to ORIVYN"
  static let description = IntentDescription("Opens ORIVYN and starts to listen.")
  static let openAppWhenRun = true
  @MainActor func perform() async throws -> some IntentResult { hand(over: "voice"); return .result() }
}

struct TellOrivyn: AppIntent {
  static let title: LocalizedStringResource = "Tell ORIVYN"
  static let description = IntentDescription("Gives ORIVYN one request, such as a reminder, a note or a question.")
  static let openAppWhenRun = true
  @Parameter(title: "Request", requestValueDialog: "What should I tell ORIVYN?") var text: String
  static var parameterSummary: some ParameterSummary { Summary("Tell ORIVYN \(\.$text)") }
  @MainActor func perform() async throws -> some IntentResult { hand(over: "say/" + String(text.prefix(1000))); return .result() }
}

struct OrivynShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(intent: TalkToOrivyn(), phrases: ["Talk to \(.applicationName)", "Open \(.applicationName) voice", "Hey \(.applicationName)"], shortTitle: "Talk", systemImageName: "waveform")
    AppShortcut(intent: TellOrivyn(), phrases: ["Tell \(.applicationName)", "Ask \(.applicationName)", "Remind me with \(.applicationName)"], shortTitle: "Tell ORIVYN", systemImageName: "text.bubble")
  }
}
