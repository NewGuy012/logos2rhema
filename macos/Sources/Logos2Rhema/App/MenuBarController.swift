import AppKit
import Logos2RhemaCore
import SwiftUI

@MainActor
final class MenuBarController: NSObject, NSWindowDelegate {
	private let appState: AppState
	private let statusItem: NSStatusItem
	private let popover = NSPopover()
	private let hostingController: NSHostingController<MainPopoverView>
	private var detachedPanel: NSPanel?

	init(appState: AppState) {
		self.appState = appState
		self.statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
		self.hostingController = NSHostingController(rootView: MainPopoverView(state: appState))
		super.init()

		configureStatusButton()
		popover.behavior = .transient
		popover.animates = true
		popover.contentSize = preferredContentSize()
		popover.contentViewController = hostingController

		appState.onLayoutNeedsUpdate = { [weak self] in
			self?.applySizeForMode()
		}
		appState.onResizeExpanded = { [weak self] size in
			guard let self, !self.appState.isDetached else { return }
			self.popover.contentSize = size
		}
		appState.onToggleDetached = { [weak self] in
			self?.toggleDetached()
		}
		appState.onPinnedChanged = { [weak self] pinned in
			self?.detachedPanel?.level = pinned ? .floating : .normal
		}
		appState.onPlaybackIconChanged = { [weak self] isPlaying in
			self?.updateStatusButton(isPlaying: isPlaying)
		}
		appState.onToggleWindowHotKey = { [weak self] in
			self?.toggleFromHotKey()
		}
	}

	func showFromReopen() {
		if appState.isDetached, let panel = detachedPanel {
			NSApp.activate(ignoringOtherApps: true)
			panel.makeKeyAndOrderFront(nil)
		} else if !popover.isShown {
			showPopover()
		}
	}

	func toggleFromHotKey() {
		if let panel = detachedPanel, panel.isVisible {
			if NSApp.isActive && panel.isKeyWindow {
				panel.orderOut(nil)
			} else {
				NSApp.activate(ignoringOtherApps: true)
				panel.makeKeyAndOrderFront(nil)
			}
			return
		}
		togglePopover()
	}

	@objc private func statusButtonClicked(_ sender: NSStatusBarButton) {
		guard let event = NSApp.currentEvent else {
			toggleFromHotKey()
			return
		}
		if event.type == .rightMouseUp || event.modifierFlags.contains(.control) {
			showContextMenu()
			return
		}
		if appState.isDetached, let panel = detachedPanel {
			NSApp.activate(ignoringOtherApps: true)
			panel.makeKeyAndOrderFront(nil)
			return
		}
		togglePopover()
	}

	private func togglePopover() {
		if popover.isShown {
			popover.performClose(nil)
		} else {
			showPopover()
		}
	}

	private func showPopover() {
		guard let button = statusItem.button else { return }
		if popover.contentViewController !== hostingController {
			popover.contentViewController = hostingController
		}
		popover.contentSize = preferredContentSize()
		NSApp.activate(ignoringOtherApps: true)
		popover.show(relativeTo: button.bounds, of: button, preferredEdge: .minY)
		popover.contentViewController?.view.window?.makeKey()
	}

	private func showContextMenu() {
		let menu = NSMenu()
		let header = NSMenuItem(title: appState.currentRefLabel, action: nil, keyEquivalent: "")
		header.isEnabled = false
		menu.addItem(header)
		menu.addItem(.separator())

		addMenuItem(to: menu, title: appState.audio.isPlaying ? "Pause" : "Play", action: #selector(menuTogglePlay))
		addMenuItem(
			to: menu,
			title: "Previous Chapter",
			action: #selector(menuPrevChapter),
			enabled: appState.canGoPreviousChapter
		)
		addMenuItem(
			to: menu,
			title: "Next Chapter",
			action: #selector(menuNextChapter),
			enabled: appState.canGoNextChapter
		)
		menu.addItem(.separator())

		addMenuItem(
			to: menu,
			title: appState.isDetached ? "Dock to Menu Bar" : "Pop Out Window",
			action: #selector(menuToggleDetach)
		)
		addMenuItem(to: menu, title: "Open in Web", action: #selector(menuOpenInWeb))
		menu.addItem(.separator())
		addMenuItem(to: menu, title: "Quit Logos2Rhema", action: #selector(menuQuit), keyEquivalent: "q")

		statusItem.menu = menu
		statusItem.button?.performClick(nil)
		statusItem.menu = nil
	}

	private func addMenuItem(
		to menu: NSMenu,
		title: String,
		action: Selector,
		keyEquivalent: String = "",
		enabled: Bool = true
	) {
		let item = NSMenuItem(title: title, action: action, keyEquivalent: keyEquivalent)
		item.target = self
		item.isEnabled = enabled
		menu.addItem(item)
	}

	@objc private func menuTogglePlay() { appState.togglePlayPause() }
	@objc private func menuPrevChapter() { appState.stepChapter(-1) }
	@objc private func menuNextChapter() { appState.stepChapter(1) }
	@objc private func menuToggleDetach() { toggleDetached() }
	@objc private func menuOpenInWeb() { appState.openInWeb() }
	@objc private func menuQuit() { NSApp.terminate(nil) }

	func toggleDetached() {
		if appState.isDetached {
			dockToMenuBar()
		} else {
			detachToPanel()
		}
	}

	private func detachToPanel() {
		popover.performClose(nil)
		popover.contentViewController = nil
		appState.isDetached = true

		let panel = detachedPanel ?? makeDetachedPanel()
		detachedPanel = panel
		panel.contentViewController = hostingController
		panel.level = appState.prefs.isPinnedOnTop ? .floating : .normal

		if let saved = appState.prefs.detachedFrameString,
			case let rect = NSRectFromString(saved),
			Self.isUsableDetachedFrame(rect)
		{
			panel.setFrame(rect, display: true)
		} else {
			panel.setContentSize(preferredContentSize())
			panel.center()
		}

		NSApp.activate(ignoringOtherApps: true)
		panel.makeKeyAndOrderFront(nil)
	}

	private func dockToMenuBar() {
		if let panel = detachedPanel {
			saveDetachedFrame(panel)
			panel.orderOut(nil)
			panel.contentViewController = nil
		}
		appState.isDetached = false
		popover.contentViewController = hostingController
		popover.contentSize = preferredContentSize()
	}

	private func makeDetachedPanel() -> NSPanel {
		let panel = NSPanel(
			contentRect: NSRect(origin: .zero, size: preferredContentSize()),
			styleMask: [.titled, .closable, .resizable, .fullSizeContentView],
			backing: .buffered,
			defer: false
		)
		panel.title = "Logos2Rhema"
		panel.titleVisibility = .hidden
		panel.titlebarAppearsTransparent = true
		panel.isMovableByWindowBackground = true
		panel.isFloatingPanel = true
		panel.hidesOnDeactivate = false
		panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
		panel.minSize = WindowMetrics.detachedMinSize
		panel.isReleasedWhenClosed = false
		panel.delegate = self
		return panel
	}

	private func applySizeForMode() {
		let target = preferredContentSize()
		if appState.isDetached, let panel = detachedPanel {
			var frame = panel.frame
			let topY = frame.maxY
			frame.size.width = max(WindowMetrics.detachedMiniWidth, frame.width)
			frame.size.height = appState.isCompactPresentation
				? WindowMetrics.attachedMini.height
				: max(appState.expandedSize.height, frame.height)
			frame.origin.y = topY - frame.size.height
			panel.setFrame(frame, display: true, animate: true)
		} else {
			popover.contentSize = target
		}
	}

	private func preferredContentSize() -> NSSize {
		guard appState.isCompactPresentation else {
			return appState.expandedSize
		}
		return NSSize(
			width: appState.isDetached ? WindowMetrics.detachedMiniWidth : WindowMetrics.attachedMini.width,
			height: WindowMetrics.attachedMini.height
		)
	}

	private func configureStatusButton() {
		guard let button = statusItem.button else { return }
		button.imagePosition = .imageOnly
		button.target = self
		button.action = #selector(statusButtonClicked(_:))
		button.sendAction(on: [.leftMouseUp, .rightMouseUp])
		updateStatusButton(isPlaying: false)
	}

	private func updateStatusButton(isPlaying: Bool) {
		guard let button = statusItem.button else { return }
		button.image = Self.makeMenuBarIcon(isPlaying: isPlaying)
		button.toolTip = isPlaying ? "Logos2Rhema — Playing" : "Logos2Rhema"
	}

	private func saveDetachedFrame(_ panel: NSPanel) {
		appState.prefs.detachedFrameString = NSStringFromRect(panel.frame)
	}

	func windowWillClose(_ notification: Notification) {
		guard let closed = notification.object as? NSPanel, closed === detachedPanel else { return }
		saveDetachedFrame(closed)
		closed.contentViewController = nil
		appState.isDetached = false
		popover.contentViewController = hostingController
	}

	func windowDidMove(_ notification: Notification) {
		guard let panel = notification.object as? NSPanel, panel === detachedPanel else { return }
		saveDetachedFrame(panel)
	}

	func windowDidResize(_ notification: Notification) {
		guard let panel = notification.object as? NSPanel, panel === detachedPanel else { return }
		saveDetachedFrame(panel)
	}

	private static func isUsableDetachedFrame(_ rect: NSRect) -> Bool {
		guard rect.origin.x.isFinite, rect.origin.y.isFinite,
			rect.width.isFinite, rect.height.isFinite,
			rect.width >= WindowMetrics.detachedMinSize.width,
			rect.height >= WindowMetrics.detachedMinSize.height
		else {
			return false
		}
		return NSScreen.screens.contains { $0.visibleFrame.intersects(rect) }
	}

	private static func makeMenuBarIcon(isPlaying: Bool) -> NSImage {
		let symbolName = isPlaying ? "waveform" : "book.closed.fill"
		let description = isPlaying ? "Logos2Rhema — Playing" : "Logos2Rhema"
		let config = NSImage.SymbolConfiguration(pointSize: 14.5, weight: .medium)
		let image = NSImage(systemSymbolName: symbolName, accessibilityDescription: description)?
			.withSymbolConfiguration(config) ?? NSImage(size: NSSize(width: 18, height: 18))
		image.isTemplate = true
		return image
	}
}
