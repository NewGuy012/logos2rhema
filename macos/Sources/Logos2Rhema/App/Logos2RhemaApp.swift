import AppKit

@main
@MainActor
enum Logos2RhemaMain {
	static func main() {
		let app = NSApplication.shared
		let delegate = AppDelegate()
		app.delegate = delegate
		app.setActivationPolicy(.accessory)
		withExtendedLifetime(delegate) {
			app.run()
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

	func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
		menuBarController?.showFromReopen()
		return true
	}

	func applicationWillTerminate(_ notification: Notification) {
		appState?.shutdown()
	}
}
