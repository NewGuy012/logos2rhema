import Foundation
import Testing
@testable import Logos2RhemaCore

@Suite("Models")
struct ModelsTests {
	@Test("FontStyle round-trips through Codable raw values")
	func fontStyleCodable() throws {
		for style in FontStyle.allCases {
			let data = try JSONEncoder().encode(style)
			let decoded = try JSONDecoder().decode(FontStyle.self, from: data)
			#expect(decoded == style)
		}
		#expect(FontStyle(rawValue: "sans") == .sans)
		#expect(FontStyle(rawValue: "serif") == .serif)
		#expect(FontStyle(rawValue: "unknown") == nil)
	}
}
