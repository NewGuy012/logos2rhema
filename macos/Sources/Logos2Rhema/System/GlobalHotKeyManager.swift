import Carbon.HIToolbox
import Foundation

/// Global hotkey manager using Carbon HIToolbox (`⌥⌘B`), requiring no Accessibility permission.
@MainActor
final class GlobalHotKeyManager {
	var onTrigger: (() -> Void)?

	// Mutated on MainActor; nonisolated(unsafe) allows deinit cleanup so Carbon never holds a dangling self pointer.
	nonisolated(unsafe) private var hotKeyRef: EventHotKeyRef?
	nonisolated(unsafe) private var eventHandlerRef: EventHandlerRef?

	private static let hotKeySignature: OSType = 0x4C32_524D // "L2RM"
	private static let hotKeyID: UInt32 = 1

	deinit {
		if let hotKeyRef { UnregisterEventHotKey(hotKeyRef) }
		if let eventHandlerRef { RemoveEventHandler(eventHandlerRef) }
	}

	func setEnabled(_ enabled: Bool) {
		enabled ? register() : unregister()
	}

	func register() {
		guard hotKeyRef == nil else { return }

		var eventType = EventTypeSpec(
			eventClass: OSType(kEventClassKeyboard),
			eventKind: UInt32(kEventHotKeyPressed)
		)

		let selfPointer = Unmanaged.passUnretained(self).toOpaque()
		let installStatus = InstallEventHandler(
			GetEventDispatcherTarget(),
			{ _, event, userData -> OSStatus in
				guard let event, let userData else { return OSStatus(eventNotHandledErr) }
				var hkID = EventHotKeyID()
				let status = GetEventParameter(
					event,
					EventParamName(kEventParamDirectObject),
					EventParamType(typeEventHotKeyID),
					nil,
					MemoryLayout<EventHotKeyID>.size,
					nil,
					&hkID
				)
				guard status == noErr,
					hkID.signature == GlobalHotKeyManager.hotKeySignature,
					hkID.id == GlobalHotKeyManager.hotKeyID
				else {
					return OSStatus(eventNotHandledErr)
				}
				let manager = Unmanaged<GlobalHotKeyManager>.fromOpaque(userData).takeUnretainedValue()
				Task { @MainActor in
					manager.onTrigger?()
				}
				return noErr
			},
			1,
			&eventType,
			selfPointer,
			&eventHandlerRef
		)
		guard installStatus == noErr else { return }

		let hkID = EventHotKeyID(signature: Self.hotKeySignature, id: Self.hotKeyID)
		let registerStatus = RegisterEventHotKey(
			UInt32(kVK_ANSI_B),
			UInt32(optionKey | cmdKey),
			hkID,
			GetEventDispatcherTarget(),
			0,
			&hotKeyRef
		)
		if registerStatus != noErr {
			unregister()
		}
	}

	func unregister() {
		if let hotKeyRef {
			UnregisterEventHotKey(hotKeyRef)
			self.hotKeyRef = nil
		}
		if let eventHandlerRef {
			RemoveEventHandler(eventHandlerRef)
			self.eventHandlerRef = nil
		}
	}
}
