import Foundation

public enum SleepTimerPreset: Equatable, Hashable, Sendable, Identifiable {
	case off
	case minutes(Int)
	case endOfChapter

	public static let allPresets: [SleepTimerPreset] = [
		.off,
		.minutes(15),
		.minutes(30),
		.minutes(45),
		.minutes(60),
		.endOfChapter,
	]

	public var id: String {
		switch self {
		case .off: "off"
		case .minutes(let m): "m:\(m)"
		case .endOfChapter: "eoc"
		}
	}

	public var label: String {
		switch self {
		case .off: "Off"
		case .minutes(let m): "\(m) min"
		case .endOfChapter: "End of Chapter"
		}
	}

	public var durationSeconds: TimeInterval? {
		switch self {
		case .minutes(let m) where m > 0: TimeInterval(m * 60)
		default: nil
		}
	}
}

public struct SleepTimerState: Equatable, Sendable {
	public static let fadeDuration: TimeInterval = 3.0

	public private(set) var preset: SleepTimerPreset = .off
	public private(set) var remainingSeconds: TimeInterval?

	public init(preset: SleepTimerPreset = .off, remainingSeconds: TimeInterval? = nil) {
		self.preset = preset
		self.remainingSeconds = remainingSeconds ?? preset.durationSeconds
	}

	public var isActive: Bool {
		preset != .off
	}

	public var isExpired: Bool {
		if let remainingSeconds { return remainingSeconds <= 0 }
		return false
	}

	public var formattedBadge: String? {
		switch preset {
		case .off:
			return nil
		case .endOfChapter:
			return "Ch. End"
		case .minutes:
			guard let remainingSeconds else { return nil }
			let total = max(0, Int(remainingSeconds.rounded(.up)))
			let mins = total / 60
			let secs = total % 60
			return String(format: "%d:%02d", mins, secs)
		}
	}

	public func fadeVolume(baseVolume: Float = 1.0) -> Float {
		guard let remainingSeconds, remainingSeconds <= Self.fadeDuration else {
			return baseVolume
		}
		let factor = max(0.0, min(1.0, remainingSeconds / Self.fadeDuration))
		return baseVolume * Float(factor)
	}

	public mutating func set(_ newPreset: SleepTimerPreset) {
		preset = newPreset
		remainingSeconds = newPreset.durationSeconds
	}

	/// Advances countdown; returns true on the tick when timer expires.
	public mutating func tick(by seconds: TimeInterval = 1.0) -> Bool {
		guard let current = remainingSeconds, current > 0 else { return false }
		let next = max(0, current - max(0, seconds))
		remainingSeconds = next
		return next == 0
	}

	public mutating func reset() {
		preset = .off
		remainingSeconds = nil
	}
}
