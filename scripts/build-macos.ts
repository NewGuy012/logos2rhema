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
import CoreGraphics

let args = CommandLine.arguments
guard args.count == 2 else {
	fputs("usage: render-icon <iconset-dir>\n", stderr)
	exit(1)
}
let outDir = URL(fileURLWithPath: args[1])
try FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)

func makeSquirclePath(rect: CGRect, exponent: CGFloat = 4.6, segments: Int = 200) -> CGPath {
	let path = CGMutablePath()
	let cx = rect.midX
	let cy = rect.midY
	let rx = rect.width / 2.0
	let ry = rect.height / 2.0
	let inv = 2.0 / exponent
	for i in 0..<segments {
		let theta = (CGFloat(i) / CGFloat(segments)) * 2.0 * .pi
		let ct = cos(theta)
		let st = sin(theta)
		let x = cx + rx * (ct >= 0 ? 1 : -1) * pow(abs(ct), inv)
		let y = cy + ry * (st >= 0 ? 1 : -1) * pow(abs(st), inv)
		if i == 0 {
			path.move(to: CGPoint(x: x, y: y))
		} else {
			path.addLine(to: CGPoint(x: x, y: y))
		}
	}
	path.closeSubpath()
	return path
}

func makeGradient(_ colors: [CGColor], locations: [CGFloat]) -> CGGradient {
	let space = CGColorSpace(name: CGColorSpace.sRGB)!
	return CGGradient(colorsSpace: space, colors: colors as CFArray, locations: locations)!
}

func rgba(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat, _ a: CGFloat = 1.0) -> CGColor {
	CGColor(srgbRed: r / 255.0, green: g / 255.0, blue: b / 255.0, alpha: a)
}

func makeLeftPagePath(yOffset: CGFloat = 0) -> CGPath {
	let p = CGMutablePath()
	p.move(to: CGPoint(x: 274, y: 654 + yOffset))
	p.addCurve(
		to: CGPoint(x: 512, y: 626 + yOffset),
		control1: CGPoint(x: 356, y: 690 + yOffset),
		control2: CGPoint(x: 454, y: 682 + yOffset)
	)
	p.addLine(to: CGPoint(x: 512, y: 382 + yOffset))
	p.addCurve(
		to: CGPoint(x: 274, y: 404 + yOffset),
		control1: CGPoint(x: 452, y: 432 + yOffset),
		control2: CGPoint(x: 358, y: 436 + yOffset)
	)
	p.closeSubpath()
	return p
}

func makeRightPagePath(yOffset: CGFloat = 0) -> CGPath {
	let p = CGMutablePath()
	p.move(to: CGPoint(x: 750, y: 654 + yOffset))
	p.addCurve(
		to: CGPoint(x: 512, y: 626 + yOffset),
		control1: CGPoint(x: 668, y: 690 + yOffset),
		control2: CGPoint(x: 570, y: 682 + yOffset)
	)
	p.addLine(to: CGPoint(x: 512, y: 382 + yOffset))
	p.addCurve(
		to: CGPoint(x: 750, y: 404 + yOffset),
		control1: CGPoint(x: 572, y: 432 + yOffset),
		control2: CGPoint(x: 666, y: 436 + yOffset)
	)
	p.closeSubpath()
	return p
}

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
	ctx.setShouldAntialias(true)
	ctx.setAllowsAntialiasing(true)
	let scale = CGFloat(pixelSize) / 1024.0
	ctx.scaleBy(x: scale, y: scale)

	// Apple HIG squircle grid: 824x824 centered in 1024x1024 canvas.
	let squircleRect = CGRect(x: 100, y: 100, width: 824, height: 824)
	let squircle = makeSquirclePath(rect: squircleRect)

	// Soft layered icon drop shadow
	ctx.saveGState()
	ctx.setShadow(offset: CGSize(width: 0, height: -20), blur: 34, color: rgba(0, 0, 0, 0.34))
	ctx.addPath(squircle)
	ctx.setFillColor(rgba(22, 18, 16))
	ctx.fillPath()
	ctx.restoreGState()

	// Clip to squircle interior
	ctx.saveGState()
	ctx.addPath(squircle)
	ctx.clip()

	// Dark obsidian-espresso background gradient
	let bgGrad = makeGradient(
		[rgba(48, 39, 33), rgba(26, 22, 19), rgba(14, 12, 10)],
		locations: [0.0, 0.55, 1.0]
	)
	ctx.drawLinearGradient(
		bgGrad,
		start: CGPoint(x: 512, y: 924),
		end: CGPoint(x: 512, y: 100),
		options: []
	)

	// Warm ambient radial glow behind the open book
	let glowGrad = makeGradient(
		[rgba(154, 102, 62, 0.30), rgba(120, 74, 42, 0.08), rgba(0, 0, 0, 0)],
		locations: [0.0, 0.5, 1.0]
	)
	ctx.drawRadialGradient(
		glowGrad,
		startCenter: CGPoint(x: 512, y: 545),
		startRadius: 20,
		endCenter: CGPoint(x: 512, y: 545),
		endRadius: 430,
		options: []
	)

	// Crimson reading ribbon hanging cleanly below spine-right
	ctx.saveGState()
	ctx.setShadow(offset: CGSize(width: 0, height: -10), blur: 18, color: rgba(0, 0, 0, 0.42))
	let ribbon = CGMutablePath()
	ribbon.move(to: CGPoint(x: 544, y: 416))
	ribbon.addLine(to: CGPoint(x: 586, y: 416))
	ribbon.addLine(to: CGPoint(x: 586, y: 264))
	ribbon.addLine(to: CGPoint(x: 565, y: 292))
	ribbon.addLine(to: CGPoint(x: 544, y: 264))
	ribbon.closeSubpath()
	ctx.addPath(ribbon)
	ctx.clip()
	let ribbonGrad = makeGradient(
		[rgba(166, 38, 56), rgba(208, 64, 82), rgba(146, 32, 48)],
		locations: [0.0, 0.55, 1.0]
	)
	ctx.drawLinearGradient(
		ribbonGrad,
		start: CGPoint(x: 565, y: 416),
		end: CGPoint(x: 565, y: 264),
		options: []
	)
	ctx.restoreGState()

	// Warm bronze cover cradle peeking beneath page edges
	ctx.saveGState()
	ctx.setShadow(offset: CGSize(width: 0, height: -18), blur: 32, color: rgba(0, 0, 0, 0.50))
	let cover = CGMutablePath()
	cover.move(to: CGPoint(x: 244, y: 632))
	cover.addLine(to: CGPoint(x: 244, y: 374))
	cover.addQuadCurve(to: CGPoint(x: 472, y: 368), control: CGPoint(x: 356, y: 400))
	cover.addQuadCurve(to: CGPoint(x: 512, y: 344), control: CGPoint(x: 494, y: 350))
	cover.addQuadCurve(to: CGPoint(x: 552, y: 368), control: CGPoint(x: 530, y: 350))
	cover.addQuadCurve(to: CGPoint(x: 780, y: 374), control: CGPoint(x: 668, y: 400))
	cover.addLine(to: CGPoint(x: 780, y: 632))
	cover.addLine(to: CGPoint(x: 750, y: 632))
	cover.addLine(to: CGPoint(x: 274, y: 632))
	cover.closeSubpath()
	ctx.addPath(cover)
	ctx.clip()
	let coverGrad = makeGradient(
		[rgba(164, 114, 76), rgba(112, 74, 46), rgba(82, 52, 32)],
		locations: [0.0, 0.55, 1.0]
	)
	ctx.drawLinearGradient(
		coverGrad,
		start: CGPoint(x: 512, y: 632),
		end: CGPoint(x: 512, y: 344),
		options: []
	)
	ctx.restoreGState()

	// Subtle stacked page thickness layer beneath primary pages
	let stackLeft = makeLeftPagePath(yOffset: -18)
	let stackRight = makeRightPagePath(yOffset: -18)
	ctx.addPath(stackLeft)
	ctx.setFillColor(rgba(196, 183, 164))
	ctx.fillPath()
	ctx.addPath(stackRight)
	ctx.setFillColor(rgba(186, 173, 154))
	ctx.fillPath()

	// Left sculptural ivory page
	ctx.saveGState()
	let leftPage = makeLeftPagePath()
	ctx.addPath(leftPage)
	ctx.clip()
	let leftGrad = makeGradient(
		[rgba(246, 240, 230), rgba(252, 248, 242), rgba(232, 222, 206), rgba(196, 182, 164)],
		locations: [0.0, 0.48, 0.85, 1.0]
	)
	ctx.drawLinearGradient(
		leftGrad,
		start: CGPoint(x: 274, y: 520),
		end: CGPoint(x: 512, y: 520),
		options: []
	)
	ctx.restoreGState()

	// Right sculptural ivory page
	ctx.saveGState()
	let rightPage = makeRightPagePath()
	ctx.addPath(rightPage)
	ctx.clip()
	let rightGrad = makeGradient(
		[rgba(188, 174, 156), rgba(234, 224, 209), rgba(251, 247, 240), rgba(242, 234, 222)],
		locations: [0.0, 0.16, 0.56, 1.0]
	)
	ctx.drawLinearGradient(
		rightGrad,
		start: CGPoint(x: 512, y: 520),
		end: CGPoint(x: 750, y: 520),
		options: []
	)
	ctx.restoreGState()

	// Subtle ink line texture on pages (skipped at tiny sizes for crispness)
	if pixelSize >= 64 {
		ctx.saveGState()
		ctx.setStrokeColor(rgba(128, 110, 92, 0.24))
		ctx.setLineWidth(10)
		ctx.setLineCap(.round)
		for row in 0..<5 {
			let y = 468 + CGFloat(row) * 34
			ctx.move(to: CGPoint(x: 318, y: y + 8))
			ctx.addQuadCurve(to: CGPoint(x: 472, y: y + 2), control: CGPoint(x: 396, y: y + 22))
			ctx.move(to: CGPoint(x: 552, y: y + 2))
			ctx.addQuadCurve(to: CGPoint(x: 706, y: y + 8), control: CGPoint(x: 628, y: y + 22))
		}
		ctx.strokePath()
		ctx.restoreGState()
	}

	// Crisp central spine crease
	ctx.saveGState()
	ctx.setStrokeColor(rgba(96, 80, 64, 0.38))
	ctx.setLineWidth(2.5)
	ctx.move(to: CGPoint(x: 512, y: 382))
	ctx.addLine(to: CGPoint(x: 512, y: 626))
	ctx.strokePath()
	ctx.restoreGState()

	// Subtle inner top specular rim on the squircle glass
	ctx.saveGState()
	ctx.addPath(squircle)
	ctx.setLineWidth(5)
	ctx.replacePathWithStrokedPath()
	ctx.clip()
	let rimGrad = makeGradient(
		[rgba(255, 255, 255, 0.24), rgba(255, 255, 255, 0.05), rgba(0, 0, 0, 0.22)],
		locations: [0.0, 0.35, 1.0]
	)
	ctx.drawLinearGradient(
		rimGrad,
		start: CGPoint(x: 512, y: 924),
		end: CGPoint(x: 512, y: 100),
		options: []
	)
	ctx.restoreGState()

	ctx.restoreGState() // end squircle clip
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

function buildInfoPlist(version: string, buildNumber: string): string {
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
	<string>${buildNumber}</string>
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

async function sha256File(filePath: string): Promise<string> {
	const hasher = new Bun.CryptoHasher("sha256");
	hasher.update(await Bun.file(filePath).arrayBuffer());
	return hasher.digest("hex");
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
	const buildNumber = process.env.APP_BUILD?.trim() || "1";
	const universal = flags.has("--universal") || flags.has("--dmg");
	const archArgs = universal ? ["--arch", "arm64", "--arch", "x86_64"] : [];

	console.log(`Building Logos2Rhema (release${universal ? ", universal" : ""})...`);
	await runChecked(
		runner,
		"swift",
		["build", "-c", "release", ...archArgs, "--package-path", MACOS_DIR],
		{ env: swiftEnv },
	);
	const binDir = await runChecked(
		runner,
		"swift",
		["build", "-c", "release", ...archArgs, "--package-path", MACOS_DIR, "--show-bin-path"],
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

	const executableDst = join(macOSBinDir, "Logos2Rhema");
	await cp(executableSrc, executableDst, { preserveTimestamps: true });
	await runChecked(runner, "chmod", ["+x", executableDst]);
	if (universal) {
		const archs = (await runChecked(runner, "lipo", ["-archs", executableDst])).split(/\s+/);
		if (!archs.includes("arm64") || !archs.includes("x86_64")) {
			throw new Error(`Expected universal binary (arm64 + x86_64), got: ${archs.join(" ")}`);
		}
	}
	if (await pathExists(resourceBundleSrc)) {
		await cp(resourceBundleSrc, join(resourcesDir, RESOURCE_BUNDLE_NAME), { recursive: true });
	} else {
		await cp(CANON_JSON_PATH, join(resourcesDir, "canon.json"));
	}

	await Bun.write(join(contentsDir, "Info.plist"), buildInfoPlist(version, buildNumber));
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
		const checksumPath = join(DIST_MACOS_DIR, "SHA256SUMS.txt");
		const [dmgSha, zipSha] = await Promise.all([sha256File(dmgPath), sha256File(zipPath)]);
		await Bun.write(checksumPath, `${dmgSha}  Logos2Rhema.dmg\n${zipSha}  Logos2Rhema.zip\n`);
		const artifacts = await runChecked(runner, "ls", ["-lh", dmgPath, zipPath, checksumPath]);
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
