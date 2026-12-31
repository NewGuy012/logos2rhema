import Foundation
import Observation
import ServiceManagement

@MainActor
@Observable
public final class LaunchAtLoginManager {
	public private(set) var isEnabled = false
	public private(set) var needsApproval = false
	public private(set) var statusMessage: String?

	public init() {
		refresh()
	}

	public func refresh() {
		let service = SMAppService.mainApp
		switch service.status {
		case .enabled:
			isEnabled = true
			needsApproval = false
		case .requiresApproval:
			isEnabled = true
			needsApproval = true
		case .notRegistered, .notFound:
			isEnabled = false
			needsApproval = false
		@unknown default:
			isEnabled = false
			needsApproval = false
		}
	}

	public func setEnabled(_ enabled: Bool) {
		statusMessage = nil
		guard Bundle.main.bundleURL.pathExtension == "app" else {
			isEnabled = false
			statusMessage = "Install Logos2Rhema.app in /Applications to enable Launch at Login."
			return
		}
		let service = SMAppService.mainApp
		do {
			if enabled {
				try service.register()
			} else {
				try service.unregister()
			}
			refresh()
			if needsApproval {
				statusMessage = "Approve Logos2Rhema in System Settings → General → Login Items."
			}
		} catch {
			refresh()
			statusMessage = "Could not update Login Items setting."
		}
	}
}
