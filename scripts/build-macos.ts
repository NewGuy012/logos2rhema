import { cp, mkdir, mkdtemp, readdir, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";

import { BIBLE_BOOKS } from "../src/shared/books";
import { createDefaultCommandRunner, pathExists, ROOT_DIR } from "./lib/common";

const MACOS_DIR = join(ROOT_DIR, "macos");
const CANON_JSON_PATH = join(MACOS_DIR, "Sources", "Logos2RhemaCore", "Resources", "canon.json");
const PUBLIC_DATA_DIR = join(ROOT_DIR, "public", "data");
const PUBLIC_ESV_DIR = join(PUBLIC_DATA_DIR, "bibles", "esv");
const KRV_SRC_DIR = join(PUBLIC_DATA_DIR, "bibles", "krv");
const TIMINGS_SRC_DIR = join(PUBLIC_DATA_DIR, "timings", "krv-supertonic");
const DIST_MACOS_DIR = join(ROOT_DIR, "dist", "macos");
const APP_NAME = "Logos2Rhema.app";
const APP_BUNDLE_PATH = join(DIST_MACOS_DIR, APP_NAME);
const XCODE_DEVELOPER_DIR = "/Applications/Xcode.app/Contents/Developer";
const RESOURCE_BUNDLE_NAME = "Logos2Rhema_Logos2RhemaCore.bundle";

const ICON_RENDER_SWIFT = String.raw`
import AppKit

let args = CommandLine.arguments
guard args.count == 2 else {
	fputs("usage: render-icon <iconset-dir>\n", stderr)
	exit(1)
}
let outDir = URL(fileURLWithPath: args[1])
try FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)

func renderIcon(pixelSize: Int) -> Data {
	let rep = NSBitmapImageRep(
		bitmapDataPlanes: nil,
		pixelsWide: pixelSize,
		pixelsHigh: pixelSize,
		bitsPerSample: 8,
		samplesPerPixel: 4,
		hasAlpha: true,
		isPlanar: false,
		colorSpaceName: .deviceRGB,
		bytesPerRow: 0,
		bitsPerPixel: 0
	)!
	NSGraphicsContext.saveGraphicsState()
	NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
	let ctx = NSGraphicsContext.current!.cgContext
	let scale = CGFloat(pixelSize) / 64.0
	ctx.scaleBy(x: scale, y: scale)
	ctx.translateBy(x: 0, y: 64)
	ctx.scaleBy(x: 1, y: -1)

	let card = CGPath(roundedRect: CGRect(x: 2, y: 2, width: 60, height: 60), cornerWidth: 13, cornerHeight: 13, transform: nil)
	ctx.addPath(card)
	ctx.setFillColor(CGColor(srgbRed: 0.980, green: 0.973, blue: 0.957, alpha: 1))
	ctx.fillPath()
	ctx.addPath(card)
	ctx.setStrokeColor(CGColor(srgbRed: 0.545, green: 0.353, blue: 0.235, alpha: 1))
	ctx.setLineWidth(2.5)
	ctx.strokePath()

	ctx.setLineWidth(2.5)
	ctx.setLineJoin(.round)
	ctx.setLineCap(.round)

	// Left page (#1C1A17)
	ctx.beginPath()
	ctx.move(to: CGPoint(x: 18, y: 17))
	ctx.addLine(to: CGPoint(x: 30, y: 17))
	ctx.addCurve(to: CGPoint(x: 36, y: 23), control1: CGPoint(x: 33.5, y: 17), control2: CGPoint(x: 36, y: 19.5))
	ctx.addLine(to: CGPoint(x: 36, y: 47))
	ctx.addCurve(to: CGPoint(x: 28.5, y: 44), control1: CGPoint(x: 34, y: 45), control2: CGPoint(x: 31.5, y: 44))
	ctx.addLine(to: CGPoint(x: 18, y: 44))
	ctx.closePath()
	ctx.setStrokeColor(CGColor(srgbRed: 0.110, green: 0.102, blue: 0.090, alpha: 1))
	ctx.strokePath()

	// Right page (#8B5A3C)
	ctx.beginPath()
	ctx.move(to: CGPoint(x: 46, y: 17))
	ctx.addLine(to: CGPoint(x: 34, y: 17))
	ctx.addCurve(to: CGPoint(x: 28, y: 23), control1: CGPoint(x: 30.5, y: 17), control2: CGPoint(x: 28, y: 19.5))
	ctx.addLine(to: CGPoint(x: 28, y: 47))
	ctx.addCurve(to: CGPoint(x: 35.5, y: 44), control1: CGPoint(x: 30, y: 45), control2: CGPoint(x: 32.5, y: 44))
	ctx.addLine(to: CGPoint(x: 46, y: 44))
	ctx.closePath()
	ctx.setStrokeColor(CGColor(srgbRed: 0.545, green: 0.353, blue: 0.235, alpha: 1))
	ctx.strokePath()

	NSGraphicsContext.restoreGraphicsState()
	return rep.representation(using: .png, properties: [:])!
}

let specs: [(String, Int)] = [
	("icon_16x16.png", 16),
	("icon_16x16@2x.png", 32),
	("icon_32x32.png", 32),
	("icon_32x32@2x.png", 64),
	("icon_128x128.png", 128),
	("icon_128x128@2x.png", 256),
	("icon_256x256.png", 256),
	("icon_256x256@2x.png", 512),
	("icon_512x512.png", 512),
	("icon_512x512@2x.png", 1024),
]
for (name, px) in specs {
	try renderIcon(pixelSize: px).write(to: outDir.appendingPathComponent(name))
}
`;

function parseFlags(argv: readonly string[]): Set<string> {
	return new Set(argv.filter((arg) => arg.startsWith("--")));
}

function buildInfoPlist(version: string): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>CFBundleDevelopmentRegion</key>
	<string>en</string>
	<key>CFBundleDisplayName</key>
	<string>Logos2Rhema</string>
	<key>CFBundleExecutable</key>
	<string>Logos2Rhema</string>
	<key>CFBundleIconFile</key>
	<string>AppIcon</string>
	<key>CFBundleIdentifier</key>
	<string>dev.logos2rhema.macos</string>
	<key>CFBundleInfoDictionaryVersion</key>
	<string>6.0</string>
	<key>CFBundleName</key>
	<string>Logos2Rhema</string>
	<key>CFBundlePackageType</key>
	<string>APPL</string>
	<key>CFBundleShortVersionString</key>
	<string>${version}</string>
	<key>CFBundleVersion</key>
	<string>1</string>
	<key>LSMinimumSystemVersion</key>
	<string>14.0</string>
	<key>LSUIElement</key>
	<true/>
	<key>NSAppTransportSecurity</key>
	<dict>
		<key>NSAllowsLocalNetworking</key>
		<true/>
	</dict>
	<key>NSHighResolutionCapable</key>
	<true/>
	<key>NSHumanReadableCopyright</key>
	<string>Logos2Rhema · KRV 1961 (대한성서공회) · AI Narration (Supertonic 3) · ESV® (Crossway)</string>
</dict>
</plist>
`;
}

async function resolveSwiftEnv(): Promise<Record<string, string | undefined>> {
	if (process.env.DEVELOPER_DIR) return { DEVELOPER_DIR: process.env.DEVELOPER_DIR };
	if (await pathExists(XCODE_DEVELOPER_DIR)) return { DEVELOPER_DIR: XCODE_DEVELOPER_DIR };
	return {};
}

async function runChecked(
	runner: ReturnType<typeof createDefaultCommandRunner>,
	cmd: string,
	args: string[],
	opts?: { env?: Record<string, string | undefined>; cwd?: string },
): Promise<string> {
	const result = await runner.run(cmd, args, opts);
	if (result.exitCode !== 0) {
		throw new Error(
			`${cmd} ${args.join(" ")} failed (exit ${result.exitCode}):\n${result.stderr || result.stdout}`,
		);
	}
	return result.stdout.trim();
}

async function compressJsonDir(srcDir: string, dstDir: string): Promise<number> {
	await mkdir(dstDir, { recursive: true });
	const files = (await readdir(srcDir)).filter((name) => name.endsWith(".json")).sort();
	let totalBytes = 0;
	for (const file of files) {
		const raw = new Uint8Array(await Bun.file(join(srcDir, file)).arrayBuffer());
		// Raw RFC 1951 deflate matches Foundation's NSData.decompressed(using: .zlib).
		const compressed = deflateRawSync(raw, { level: 9 });
		await Bun.write(join(dstDir, `${file}.zlib`), compressed);
		totalBytes += compressed.byteLength;
	}
	return totalBytes;
}

async function generateAppIcon(
	runner: ReturnType<typeof createDefaultCommandRunner>,
	swiftEnv: Record<string, string | undefined>,
	outIcnsPath: string,
): Promise<void> {
	const tmpRoot = await mkdtemp(join(tmpdir(), "logos2rhema-icon-"));
	try {
		const scriptPath = join(tmpRoot, "render-icon.swift");
		const iconsetDir = join(tmpRoot, "AppIcon.iconset");
		await Bun.write(scriptPath, ICON_RENDER_SWIFT);
		await runChecked(runner, "swift", [scriptPath, iconsetDir], { env: swiftEnv });
		await runChecked(runner, "iconutil", ["-c", "icns", iconsetDir, "-o", outIcnsPath]);
	} finally {
		await rm(tmpRoot, { recursive: true, force: true });
	}
}

async function syncOrVerifyCanon(sync: boolean): Promise<void> {
	if (sync) {
		await Bun.write(CANON_JSON_PATH, `${JSON.stringify(BIBLE_BOOKS, null, "\t")}\n`);
		console.log(`Synced canon.json (${BIBLE_BOOKS.length} books)`);
		return;
	}
	const current: unknown = await Bun.file(CANON_JSON_PATH).json();
	if (JSON.stringify(current) !== JSON.stringify(BIBLE_BOOKS)) {
		throw new Error(
			"macos/Sources/Logos2RhemaCore/Resources/canon.json is out of sync with src/shared/books.ts. Run with --sync-canon.",
		);
	}
}

async function main(): Promise<void> {
	const flags = parseFlags(process.argv.slice(2));
	if (await pathExists(PUBLIC_ESV_DIR)) {
		throw new Error(
			`Refusing to build macOS bundle: ${PUBLIC_ESV_DIR} must not exist in static public assets.`,
		);
	}

	await syncOrVerifyCanon(flags.has("--sync-canon"));
	if (flags.has("--sync-canon") && flags.size === 1) return;

	const runner = createDefaultCommandRunner();
	const swiftEnv = await resolveSwiftEnv();
	const version = process.env.APP_VERSION?.trim() || "1.0.0";

	console.log("Building Logos2Rhema (release)...");
	await runChecked(runner, "swift", ["build", "-c", "release", "--package-path", MACOS_DIR], {
		env: swiftEnv,
	});
	const binDir = await runChecked(
		runner,
		"swift",
		["build", "-c", "release", "--package-path", MACOS_DIR, "--show-bin-path"],
		{ env: swiftEnv },
	);

	const executableSrc = join(binDir, "Logos2Rhema");
	const resourceBundleSrc = join(binDir, RESOURCE_BUNDLE_NAME);
	if (!(await pathExists(executableSrc))) {
		throw new Error(`Release binary not found at ${executableSrc}`);
	}

	const contentsDir = join(APP_BUNDLE_PATH, "Contents");
	const macOSBinDir = join(contentsDir, "MacOS");
	const resourcesDir = join(contentsDir, "Resources");

	await rm(APP_BUNDLE_PATH, { recursive: true, force: true });
	await mkdir(macOSBinDir, { recursive: true });
	await mkdir(resourcesDir, { recursive: true });

	await cp(executableSrc, join(macOSBinDir, "Logos2Rhema"), { preserveTimestamps: true });
	await runChecked(runner, "chmod", ["+x", join(macOSBinDir, "Logos2Rhema")]);
	if (await pathExists(resourceBundleSrc)) {
		await cp(resourceBundleSrc, join(resourcesDir, RESOURCE_BUNDLE_NAME), { recursive: true });
	} else {
		await cp(CANON_JSON_PATH, join(resourcesDir, "canon.json"));
	}

	await Bun.write(join(contentsDir, "Info.plist"), buildInfoPlist(version));
	await generateAppIcon(runner, swiftEnv, join(resourcesDir, "AppIcon.icns"));

	const krvBytes = await compressJsonDir(KRV_SRC_DIR, join(resourcesDir, "data", "krv"));
	const timingBytes = await compressJsonDir(TIMINGS_SRC_DIR, join(resourcesDir, "data", "timings"));
	console.log(
		`Bundled compressed KRV (${(krvBytes / 1024 / 1024).toFixed(2)} MB) + timings (${(timingBytes / 1024).toFixed(0)} KB)`,
	);

	const signingIdentity = process.env.CODESIGN_IDENTITY?.trim();
	if (signingIdentity) {
		await runChecked(runner, "codesign", [
			"--force",
			"--deep",
			"--options",
			"runtime",
			"--timestamp",
			"--sign",
			signingIdentity,
			APP_BUNDLE_PATH,
		]);
		console.log(`Signed ${APP_NAME} with Developer ID: ${signingIdentity}`);
	} else {
		await runChecked(runner, "codesign", ["--force", "--deep", "--sign", "-", APP_BUNDLE_PATH]);
		console.log(`Ad-hoc signed ${APP_NAME}`);
	}
	await runChecked(runner, "codesign", ["--verify", "--deep", "--strict", APP_BUNDLE_PATH]);

	const sizeOut = await runChecked(runner, "du", ["-sh", APP_BUNDLE_PATH]);
	console.log(`Built bundle: ${sizeOut}`);

	if (flags.has("--dmg")) {
		const dmgPath = join(DIST_MACOS_DIR, "Logos2Rhema.dmg");
		const zipPath = join(DIST_MACOS_DIR, "Logos2Rhema.zip");
		await rm(dmgPath, { force: true });
		await rm(zipPath, { force: true });

		const stageDir = await mkdtemp(join(tmpdir(), "logos2rhema-dmg-"));
		try {
			await runChecked(runner, "ditto", [APP_BUNDLE_PATH, join(stageDir, APP_NAME)]);
			await symlink("/Applications", join(stageDir, "Applications"));
			await runChecked(runner, "hdiutil", [
				"create",
				"-volname",
				"Logos2Rhema",
				"-srcfolder",
				stageDir,
				"-ov",
				"-format",
				"UDZO",
				dmgPath,
			]);
		} finally {
			await rm(stageDir, { recursive: true, force: true });
		}
		await runChecked(runner, "ditto", ["-c", "-k", "--keepParent", APP_BUNDLE_PATH, zipPath]);

		const notaryProfile = process.env.NOTARY_PROFILE?.trim();
		if (notaryProfile && signingIdentity) {
			await runChecked(runner, "xcrun", [
				"notarytool",
				"submit",
				dmgPath,
				"--keychain-profile",
				notaryProfile,
				"--wait",
			]);
			await runChecked(runner, "xcrun", ["stapler", "staple", dmgPath]);
			console.log(`Notarized and stapled ${dmgPath}`);
		}
		const artifacts = await runChecked(runner, "ls", ["-lh", dmgPath, zipPath]);
		console.log(`Packaged release artifacts:\n${artifacts}`);
	}

	if (flags.has("--install")) {
		const installPath = join("/Applications", APP_NAME);
		await rm(installPath, { recursive: true, force: true });
		await runChecked(runner, "ditto", [APP_BUNDLE_PATH, installPath]);
		console.log(`Installed to ${installPath}`);
	}

	if (flags.has("--run")) {
		await runChecked(runner, "open", [APP_BUNDLE_PATH]);
	}
}

await main();
