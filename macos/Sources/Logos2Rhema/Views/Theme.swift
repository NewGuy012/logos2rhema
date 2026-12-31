import Logos2RhemaCore
import SwiftUI

struct LogosPalette {
	let usesSystemMaterial: Bool
	let background: Color
	let surface: Color
	let controlFill: Color
	let hoverFill: Color
	let activeRowFill: Color
	let textPrimary: Color
	let textSecondary: Color
	let textMuted: Color
	let border: Color
	let accent: Color
	let accentSoft: Color
	let playButtonFill: Color
	let playButtonForeground: Color
	let scrubberTrack: Color
	let scrubberFill: Color
	let ribbon: Color
	let danger: Color
	let preferredColorScheme: ColorScheme?

	static func resolve(theme: ReaderTheme, systemScheme: ColorScheme) -> LogosPalette {
		switch theme {
		case .system:
			let isDark = systemScheme == .dark
			return LogosPalette(
				usesSystemMaterial: true,
				background: .clear,
				surface: isDark ? Color.white.opacity(0.065) : Color.white.opacity(0.62),
				controlFill: isDark ? Color.white.opacity(0.09) : Color.black.opacity(0.06),
				hoverFill: isDark ? Color.white.opacity(0.11) : Color.black.opacity(0.065),
				activeRowFill: isDark ? Color.white.opacity(0.065) : Color(hex: 0x8B5A3C, opacity: 0.08),
				textPrimary: .primary,
				textSecondary: .secondary,
				textMuted: isDark ? Color.white.opacity(0.45) : Color.black.opacity(0.45),
				border: isDark ? Color.white.opacity(0.11) : Color.black.opacity(0.09),
				accent: isDark ? Color(hex: 0xD4A373) : Color(hex: 0x8B5A3C),
				accentSoft: isDark ? Color(hex: 0xD4A373, opacity: 0.16) : Color(hex: 0x8B5A3C, opacity: 0.11),
				playButtonFill: isDark ? Color.white.opacity(0.92) : Color(hex: 0x1C1A17),
				playButtonForeground: isDark ? Color(hex: 0x141413) : .white,
				scrubberTrack: isDark ? Color.white.opacity(0.18) : Color.black.opacity(0.14),
				scrubberFill: isDark ? Color.white.opacity(0.88) : Color(hex: 0x1C1A17),
				ribbon: isDark ? Color(hex: 0xD96B7B) : Color(hex: 0x9F2A3E),
				danger: isDark ? Color(hex: 0xF87171) : Color(hex: 0xB91C1C),
				preferredColorScheme: nil
			)
		case .paper:
			return LogosPalette(
				usesSystemMaterial: false,
				background: Color(hex: 0xFAF8F4),
				surface: Color(hex: 0xFFFFFF),
				controlFill: Color(hex: 0x1C1A17, opacity: 0.055),
				hoverFill: Color(hex: 0x1C1A17, opacity: 0.06),
				activeRowFill: Color(hex: 0x8B5A3C, opacity: 0.075),
				textPrimary: Color(hex: 0x1C1A17),
				textSecondary: Color(hex: 0x57524A),
				textMuted: Color(hex: 0x8A8377),
				border: Color(hex: 0x1C1A17, opacity: 0.09),
				accent: Color(hex: 0x8B5A3C),
				accentSoft: Color(hex: 0x8B5A3C, opacity: 0.11),
				playButtonFill: Color(hex: 0x1C1A17),
				playButtonForeground: Color(hex: 0xFAF8F4),
				scrubberTrack: Color(hex: 0x1C1A17, opacity: 0.14),
				scrubberFill: Color(hex: 0x1C1A17),
				ribbon: Color(hex: 0x9F2A3E),
				danger: Color(hex: 0xB91C1C),
				preferredColorScheme: .light
			)
		case .sepia:
			return LogosPalette(
				usesSystemMaterial: false,
				background: Color(hex: 0xF3EBDC),
				surface: Color(hex: 0xFAF4E8),
				controlFill: Color(hex: 0x2D2418, opacity: 0.065),
				hoverFill: Color(hex: 0x2D2418, opacity: 0.07),
				activeRowFill: Color(hex: 0x8A4E28, opacity: 0.085),
				textPrimary: Color(hex: 0x2D2418),
				textSecondary: Color(hex: 0x5D4F3C),
				textMuted: Color(hex: 0x8C7A63),
				border: Color(hex: 0x2D2418, opacity: 0.11),
				accent: Color(hex: 0x8A4E28),
				accentSoft: Color(hex: 0x8A4E28, opacity: 0.12),
				playButtonFill: Color(hex: 0x2D2418),
				playButtonForeground: Color(hex: 0xFAF4E8),
				scrubberTrack: Color(hex: 0x2D2418, opacity: 0.15),
				scrubberFill: Color(hex: 0x2D2418),
				ribbon: Color(hex: 0x96283A),
				danger: Color(hex: 0xB91C1C),
				preferredColorScheme: .light
			)
		case .dark:
			return LogosPalette(
				usesSystemMaterial: false,
				background: Color(hex: 0x161616),
				surface: Color(hex: 0x212121),
				controlFill: Color.white.opacity(0.08),
				hoverFill: Color.white.opacity(0.11),
				activeRowFill: Color.white.opacity(0.06),
				textPrimary: Color(hex: 0xF0EDE8),
				textSecondary: Color(hex: 0xB2ABA1),
				textMuted: Color(hex: 0x7A756D),
				border: Color.white.opacity(0.1),
				accent: Color(hex: 0xD4A373),
				accentSoft: Color(hex: 0xD4A373, opacity: 0.16),
				playButtonFill: Color(hex: 0xF0EDE8),
				playButtonForeground: Color(hex: 0x161616),
				scrubberTrack: Color.white.opacity(0.18),
				scrubberFill: Color(hex: 0xF0EDE8),
				ribbon: Color(hex: 0xD96B7B),
				danger: Color(hex: 0xF87171),
				preferredColorScheme: .dark
			)
		}
	}
}

extension Color {
	init(hex: UInt32, opacity: Double = 1.0) {
		let r = Double((hex >> 16) & 0xFF) / 255.0
		let g = Double((hex >> 8) & 0xFF) / 255.0
		let b = Double(hex & 0xFF) / 255.0
		self.init(.sRGB, red: r, green: g, blue: b, opacity: opacity)
	}
}

extension Font {
	static func englishVerse(size: CGFloat, style: FontStyle) -> Font {
		.system(size: size, weight: .regular, design: style == .serif ? .serif : .default)
	}

	static func koreanVerse(size: CGFloat, style: FontStyle) -> Font {
		style == .serif
			? .custom("AppleMyungjo", size: size)
			: .system(size: size, weight: .regular, design: .default)
	}

	static func chapterTitle(size: CGFloat, style: FontStyle) -> Font {
		style == .serif
			? .custom("AppleMyungjo", size: size)
			: .system(size: size, weight: .semibold, design: .default)
	}
}

struct HairlineDivider: View {
	let color: Color

	var body: some View {
		Rectangle()
			.fill(color)
			.frame(height: 0.5)
	}
}

struct DrillDownHeader: View {
	let title: String
	var backLabel: String = "Back"
	let isDetached: Bool
	let palette: LogosPalette
	let onBack: () -> Void

	var body: some View {
		ZStack {
			Text(title)
				.font(.system(size: 13, weight: .semibold))
				.foregroundStyle(palette.textPrimary)
				.lineLimit(1)

			HStack {
				Button(action: onBack) {
					HStack(spacing: 3) {
						Image(systemName: "chevron.left")
							.font(.system(size: 11, weight: .semibold))
						Text(backLabel)
							.font(.system(size: 12, weight: .medium))
					}
					.foregroundStyle(palette.textSecondary)
				}
				.buttonStyle(HoverButtonStyle.pill(hoverFill: palette.hoverFill, horizontal: 6, vertical: 4))

				Spacer()
			}
		}
		.padding(.horizontal, 10)
		.padding(.leading, isDetached ? WindowMetrics.detachedHeaderLeading : 0)
		.frame(height: 42)
	}
}

struct HoverButtonStyle: ButtonStyle {
	enum Sizing {
		case square(CGFloat)
		case pill(horizontal: CGFloat, vertical: CGFloat)
	}

	let hoverFill: Color
	let sizing: Sizing
	let cornerRadius: CGFloat
	let pressedScale: CGFloat

	static func icon(hoverFill: Color, size: CGFloat = 26, cornerRadius: CGFloat = 6) -> Self {
		Self(hoverFill: hoverFill, sizing: .square(size), cornerRadius: cornerRadius, pressedScale: 0.94)
	}

	static func pill(
		hoverFill: Color,
		horizontal: CGFloat = 8,
		vertical: CGFloat = 5,
		cornerRadius: CGFloat = 7
	) -> Self {
		Self(
			hoverFill: hoverFill,
			sizing: .pill(horizontal: horizontal, vertical: vertical),
			cornerRadius: cornerRadius,
			pressedScale: 0.97
		)
	}

	func makeBody(configuration: Configuration) -> some View {
		HoverButtonBody(
			configuration: configuration,
			hoverFill: hoverFill,
			sizing: sizing,
			cornerRadius: cornerRadius,
			pressedScale: pressedScale
		)
	}
}

private struct HoverButtonBody: View {
	let configuration: ButtonStyleConfiguration
	let hoverFill: Color
	let sizing: HoverButtonStyle.Sizing
	let cornerRadius: CGFloat
	let pressedScale: CGFloat
	@State private var isHovered = false

	var body: some View {
		sizedLabel
			.background(
				RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
					.fill(isHovered || configuration.isPressed ? hoverFill : .clear)
			)
			.scaleEffect(configuration.isPressed ? pressedScale : 1.0)
			.contentShape(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
			.onHover { isHovered = $0 }
			.animation(.easeOut(duration: 0.12), value: isHovered)
	}

	@ViewBuilder
	private var sizedLabel: some View {
		switch sizing {
		case .square(let size):
			configuration.label.frame(width: size, height: size)
		case .pill(let horizontal, let vertical):
			configuration.label
				.padding(.horizontal, horizontal)
				.padding(.vertical, vertical)
		}
	}
}
