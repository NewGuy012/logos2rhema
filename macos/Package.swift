// swift-tools-version: 6.0
import PackageDescription

let package = Package(
	name: "Logos2Rhema",
	platforms: [.macOS(.v14)],
	products: [
		.library(name: "Logos2RhemaCore", targets: ["Logos2RhemaCore"]),
		.executable(name: "Logos2Rhema", targets: ["Logos2Rhema"]),
	],
	targets: [
		.target(
			name: "Logos2RhemaCore",
			resources: [.process("Resources")]
		),
		.executableTarget(
			name: "Logos2Rhema",
			dependencies: ["Logos2RhemaCore"]
		),
		.testTarget(
			name: "Logos2RhemaCoreTests",
			dependencies: ["Logos2RhemaCore"]
		),
	]
)
