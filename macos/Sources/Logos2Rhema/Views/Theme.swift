import Logos2RhemaCore
import SwiftUI

struct LogosPalette {
	let usesSystemMaterial: Bool
	let background: Color
	let surface: Color
	let subtle: Color
	let textPrimary: Color
	let textSecondary: Color
	let textMuted: Color
	let border: Color
	let accent: Color
	let accentSoft: Color
	let accentBorder: Color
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
				surface: isDark ? Color.white.opacity(0.06) : Color.white.opacity(0.58),
				subtle: isDark ? Color.white.opacity(0.09) : Color.black.opacity(0.05),
				textPrimary: .primary,
				textSecondary: .secondary,
				textMuted: Color.secondary.opacity(0.75),
				border: isDark ? Color.white.opacity(0.11) : Color.black.opacity(0.09),
				accent: isDark ? Color(hex: 0xC8936C) : Color(hex: 0x8B5A3C),
				accentSoft: isDark ? Color(hex: 0xC8936C, opacity: 0.16) : Color(hex: 0x8B5A3C, opacity: 0.11),
				accentBorder: isDark ? Color(hex: 0xC8936C, opacity: 0.42) : Color(hex: 0x8B5A3C, opacity: 0.35),
				ribbon: isDark ? Color(hex: 0xD46A7A) : Color(hex: 0x9F2A3E),
				danger: isDark ? Color(hex: 0xF87171) : Color(hex: 0xB91C1C),
				preferredColorScheme: nil
			)
		case .paper:
			return LogosPalette(
				usesSystemMaterial: false,
				background: Color(hex: 0xFAF8F4),
				surface: Color(hex: 0xFFFFFF),
				subtle: Color(hex: 0xF2EFE8),
				textPrimary: Color(hex: 0x1C1A17),
				textSecondary: Color(hex: 0x59544B),
				textMuted: Color(hex: 0x8A8377),
				border: Color(hex: 0x1C1A17, opacity: 0.09),
				accent: Color(hex: 0x8B5A3C),
				accentSoft: Color(hex: 0x8B5A3C, opacity: 0.11),
				accentBorder: Color(hex: 0x8B5A3C, opacity: 0.35),
				ribbon: Color(hex: 0x9F2A3E),
				danger: Color(hex: 0xB91C1C),
				preferredColorScheme: .light
			)
		case .sepia:
			return LogosPalette(
				usesSystemMaterial: false,
				background: Color(hex: 0xF3EBDC),
				surface: Color(hex: 0xFAF4E8),
				subtle: Color(hex: 0xE9DFD0),
				textPrimary: Color(hex: 0x2D2418),
				textSecondary: Color(hex: 0x5E503D),
				textMuted: Color(hex: 0x8C7A63),
				border: Color(hex: 0x2D2418, opacity: 0.11),
				accent: Color(hex: 0x8A4E28),
				accentSoft: Color(hex: 0x8A4E28, opacity: 0.12),
				accentBorder: Color(hex: 0x8A4E28, opacity: 0.36),
				ribbon: Color(hex: 0x96283A),
				danger: Color(hex: 0xB91C1C),
				preferredColorScheme: .light
			)
		case .dark:
			return LogosPalette(
				usesSystemMaterial: false,
				background: Color(hex: 0x141413),
				surface: Color(hex: 0x1D1C1A),
				subtle: Color(hex: 0x252320),
				textPrimary: Color(hex: 0xEAE6DF),
				textSecondary: Color(hex: 0xB6AFA3),
				textMuted: Color(hex: 0x7F796F),
				border: Color(hex: 0xEAE6DF, opacity: 0.11),
				accent: Color(hex: 0xC8936C),
				accentSoft: Color(hex: 0xC8936C, opacity: 0.16),
				accentBorder: Color(hex: 0xC8936C, opacity: 0.42),
				ribbon: Color(hex: 0xD46A7A),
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
