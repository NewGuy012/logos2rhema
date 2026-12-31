import AppKit
import Logos2RhemaCore
import SwiftUI

@MainActor
public final class MenuBarController: NSObject, NSWindowDelegate, NSPopoverDelegate {
	private let appState: AppState
	private let statusItem: NSStatusItem
	private let popover = NSPopover()
	private let hostingController: NSHostingController<MainPopoverView>
	private var detachedPanel: NSPanel?

	private static let expandedSize = NSSize(width: 400, height: 560)
	private static let miniSize = NSSize(width: 380, height: 178)

	public init(appState: AppState) {
		self.appState = appState
		self.statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
		self.hostingController = NSHostingController(rootView: MainPopoverView(state: appState))
		super.init()

		configureStatusButton(isPlaying: false)
		popover.behavior = .transient
		popover.animates = true
		popover.delegate = self
		popover.contentSize = preferredContentSize()
		popover.contentViewController = hostingController

		appState.onMiniPlayerChanged = { [weak self] _ in
			self?.applySizeForMode()
		}
		appState.onToggleDetached = { [weak self] in
			self?.toggleDetached()
		}
		appState.onPinnedChanged = { [weak self] pinned in
			self?.detachedPanel?.level = pinned ? .floating : .normal
		}
		appState.onPlaybackIconChanged = { [weak self] isPlaying in
			self?.configureStatusButton(isPlaying: isPlaying)
		}
		appState.onToggleWindowHotKey = { [weak self] in
			self?.toggleFromHotKey()
		}
	}

	public func toggleFromHotKey() {
		appState.bootstrapIfNeeded()
		if let panel = detachedPanel, panel.isVisible {
			if NSApp.isActive && panel.isKeyWindow {
				panel.orderOut(nil)
			} else {
				NSApp.activate(ignoringOtherApps: true)
				panel.makeKeyAndOrderFront(nil)
			}
			return
		}
		if popover.isShown {
			popover.performClose(nil)
		} else {
			showPopover()
		}
	}

	@objc private func statusButtonClicked(_ sender: NSStatusBarButton) {
		appState.bootstrapIfNeeded()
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

		let playTitle = appState.audio.isPlaying ? "Pause" : "Play"
		let playItem = NSMenuItem(title: playTitle, action: #selector(menuTogglePlay), keyEquivalent: "")
		playItem.target = self
		menu.addItem(playItem)

		let prevItem = NSMenuItem(title: "Previous Chapter", action: #selector(menuPrevChapter), keyEquivalent: "")
		prevItem.target = self
		prevItem.isEnabled = appState.canGoPreviousChapter
		menu.addItem(prevItem)

		let nextItem = NSMenuItem(title: "Next Chapter", action: #selector(menuNextChapter), keyEquivalent: "")
		nextItem.target = self
		nextItem.isEnabled = appState.canGoNextChapter
		menu.addItem(nextItem)

		menu.addItem(.separator())

		let detachTitle = appState.isDetached ? "Dock to Menu Bar" : "Pop Out Window"
		let detachItem = NSMenuItem(title: detachTitle, action: #selector(menuToggleDetach), keyEquivalent: "")
		detachItem.target = self
		menu.addItem(detachItem)

		let webItem = NSMenuItem(title: "Open in Web", action: #selector(menuOpenInWeb), keyEquivalent: "")
		webItem.target = self
		menu.addItem(webItem)

		menu.addItem(.separator())

		let quitItem = NSMenuItem(title: "Quit Logos2Rhema", action: #selector(menuQuit), keyEquivalent: "q")
		quitItem.target = self
		menu.addItem(quitItem)

		statusItem.menu = menu
		statusItem.button?.performClick(nil)
		statusItem.menu = nil
	}

	@objc private func menuTogglePlay() { appState.togglePlayPause() }
	@objc private func menuPrevChapter() { appState.stepChapter(-1) }
	@objc private func menuNextChapter() { appState.stepChapter(1) }
	@objc private func menuToggleDetach() { toggleDetached() }
	@objc private func menuOpenInWeb() { appState.openInWeb() }
	@objc private func menuQuit() { NSApp.terminate(nil) }

	public func toggleDetached() {
		if appState.isDetached {
			dockToMenuBar(reopenPopover: false)
		} else {
			detachToPanel()
		}
	}

	private func detachToPanel() {
		popover.performClose(nil)
		popover.contentViewController = nil

		let panel = detachedPanel ?? makeDetachedPanel()
		detachedPanel = panel
		panel.contentViewController = hostingController
		panel.level = appState.prefs.isPinnedOnTop ? .floating : .normal

		if let saved = appState.prefs.detachedFrameString {
			let rect = NSRectFromString(saved)
			if rect.width >= 320 && rect.height >= 160 {
				panel.setFrame(rect, display: true)
			}
		} else {
			let size = preferredContentSize()
			panel.setContentSize(size)
			panel.center()
		}

		appState.setDetached(true)
		NSApp.activate(ignoringOtherApps: true)
		panel.makeKeyAndOrderFront(nil)
	}

	private func dockToMenuBar(reopenPopover: Bool) {
		if let panel = detachedPanel {
			appState.prefs.detachedFrameString = NSStringFromRect(panel.frame)
			panel.orderOut(nil)
			panel.contentViewController = nil
		}
		popover.contentViewController = hostingController
		popover.contentSize = preferredContentSize()
		appState.setDetached(false)
		if reopenPopover {
			showPopover()
		}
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
		panel.minSize = NSSize(width: 340, height: 170)
		panel.isReleasedWhenClosed = false
		panel.delegate = self
		return panel
	}

	private func applySizeForMode() {
		let target = preferredContentSize()
		if appState.isDetached, let panel = detachedPanel {
			var frame = panel.frame
			let topY = frame.maxY
			frame.size.width = max(340, frame.width)
			frame.size.height = appState.prefs.isMiniPlayer ? Self.miniSize.height : max(Self.expandedSize.height, frame.height)
			frame.origin.y = topY - frame.size.height
			panel.setFrame(frame, display: true, animate: true)
		} else {
			popover.contentSize = target
		}
	}

	private func preferredContentSize() -> NSSize {
		appState.prefs.isMiniPlayer ? Self.miniSize : Self.expandedSize
	}

	private func configureStatusButton(isPlaying: Bool) {
		guard let button = statusItem.button else { return }
		button.image = Self.makeMenuBarIcon(isPlaying: isPlaying)
		button.imagePosition = .imageOnly
		button.toolTip = isPlaying ? "Logos2Rhema — Playing" : "Logos2Rhema"
		button.target = self
		button.action = #selector(statusButtonClicked(_:))
		button.sendAction(on: [.leftMouseUp, .rightMouseUp])
	}

	public func windowWillClose(_ notification: Notification) {
		guard let closed = notification.object as? NSPanel, closed === detachedPanel else { return }
		appState.prefs.detachedFrameString = NSStringFromRect(closed.frame)
		closed.contentViewController = nil
		popover.contentViewController = hostingController
		appState.setDetached(false)
	}

	public func windowDidMove(_ notification: Notification) {
		guard let panel = notification.object as? NSPanel, panel === detachedPanel else { return }
		appState.prefs.detachedFrameString = NSStringFromRect(panel.frame)
	}

	public func windowDidResize(_ notification: Notification) {
		guard let panel = notification.object as? NSPanel, panel === detachedPanel else { return }
		appState.prefs.detachedFrameString = NSStringFromRect(panel.frame)
	}

	private static func makeMenuBarIcon(isPlaying: Bool) -> NSImage {
		let size = NSSize(width: 18, height: 18)
		let image = NSImage(size: size, flipped: false) { _ in
			NSColor.black.setStroke()
			NSColor.black.setFill()

			// Open book silhouette echoing public/favicon.svg
			let book = NSBezierPath()
			book.lineWidth = 1.4
			book.lineJoinStyle = .round
			book.lineCapStyle = .round

			book.move(to: NSPoint(x: 2.2, y: 13.5))
			book.line(to: NSPoint(x: 6.2, y: 13.5))
			book.curve(to: NSPoint(x: 9.0, y: 11.4), controlPoint1: NSPoint(x: 7.7, y: 13.5), controlPoint2: NSPoint(x: 9.0, y: 12.6))
			book.line(to: NSPoint(x: 9.0, y: 4.1))
			book.curve(to: NSPoint(x: 6.2, y: 5.3), controlPoint1: NSPoint(x: 8.1, y: 4.9), controlPoint2: NSPoint(x: 7.2, y: 5.3))
			book.line(to: NSPoint(x: 2.2, y: 5.3))
			book.close()
			book.stroke()

			let right = NSBezierPath()
			right.lineWidth = 1.4
			right.lineJoinStyle = .round
			right.lineCapStyle = .round
			right.move(to: NSPoint(x: 15.8, y: 13.5))
			right.line(to: NSPoint(x: 11.8, y: 13.5))
			right.curve(to: NSPoint(x: 9.0, y: 11.4), controlPoint1: NSPoint(x: 10.3, y: 13.5), controlPoint2: NSPoint(x: 9.0, y: 12.6))
			right.line(to: NSPoint(x: 9.0, y: 4.1))
			right.curve(to: NSPoint(x: 11.8, y: 5.3), controlPoint1: NSPoint(x: 9.9, y: 4.9), controlPoint2: NSPoint(x: 10.8, y: 5.3))
			right.line(to: NSPoint(x: 15.8, y: 5.3))
			right.close()
			right.stroke()

			if isPlaying {
				let dot = NSBezierPath(ovalIn: NSRect(x: 13.4, y: 13.0, width: 3.4, height: 3.4))
				dot.fill()
			}
			return true
		}
		image.isTemplate = true
		return image
	}
}
