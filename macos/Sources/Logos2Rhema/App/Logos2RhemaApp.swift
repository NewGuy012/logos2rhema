import AppKit
import SwiftUI

@main
struct Logos2RhemaApp: App {
	@NSApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

	var body: some Scene {
		Settings {
			EmptyView()
		}
	}
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
	private var appState: AppState?
	private var menuBarController: MenuBarController?

	func applicationDidFinishLaunching(_ notification: Notification) {
		NSApp.setActivationPolicy(.accessory)
		let state = AppState()
		appState = state
		menuBarController = MenuBarController(appState: state)
		state.bootstrapIfNeeded()
	}

	func applicationWillTerminate(_ notification: Notification) {
		appState?.shutdown()
	}
}
