import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { chmod, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const INSTALLER_PATH = join(import.meta.dir, "..", "scripts", "install-macos.sh");

async function runCmd(cmd: string[], env?: Record<string, string | undefined>) {
	const proc = Bun.spawn(cmd, {
		env: { ...process.env, ...env },
		stdout: "pipe",
		stderr: "pipe",
	});
	const [exitCode, stdout, stderr] = await Promise.all([
		proc.exited,
		new Response(proc.stdout).text(),
		new Response(proc.stderr).text(),
	]);
	return { exitCode, stdout, stderr };
}

function sha256(bytes: Uint8Array): string {
	const hasher = new Bun.CryptoHasher("sha256");
	hasher.update(bytes);
	return hasher.digest("hex");
}

describe.skipIf(process.platform !== "darwin")("scripts/install-macos.sh", () => {
	let fixtureDir = "";
	let zipBytes: Uint8Array<ArrayBuffer> = new Uint8Array(0);
	let validChecksums = "";
	let servedChecksums = "";
	let server: ReturnType<typeof Bun.serve> | null = null;

	beforeAll(async () => {
		fixtureDir = await mkdtemp(join(tmpdir(), "logos2rhema-installer-test-"));
		const appDir = join(fixtureDir, "Logos2Rhema.app");
		const macosDir = join(appDir, "Contents", "MacOS");
		await mkdir(macosDir, { recursive: true });

		const exePath = join(macosDir, "Logos2Rhema");
		await Bun.write(exePath, "#!/bin/sh\nexit 0\n");
		await chmod(exePath, 0o755);
		await Bun.write(
			join(appDir, "Contents", "Info.plist"),
			`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>Logos2Rhema</string>
<key>CFBundleIdentifier</key><string>dev.logos2rhema.macos</string>
<key>CFBundleName</key><string>Logos2Rhema</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.2.3</string>
</dict></plist>
`,
		);

		const sign = await runCmd(["codesign", "--force", "--deep", "--sign", "-", appDir]);
		if (sign.exitCode !== 0) {
			throw new Error(`Fixture codesign failed: ${sign.stderr}`);
		}

		const zipPath = join(fixtureDir, "Logos2Rhema.zip");
		const zip = await runCmd(["ditto", "-c", "-k", "--keepParent", appDir, zipPath]);
		if (zip.exitCode !== 0) {
			throw new Error(`Fixture ditto zip failed: ${zip.stderr}`);
		}

		zipBytes = new Uint8Array(await Bun.file(zipPath).arrayBuffer());
		validChecksums = `${"0".repeat(64)}  Logos2Rhema.dmg\n${sha256(zipBytes)}  Logos2Rhema.zip\n`;
		servedChecksums = validChecksums;

		server = Bun.serve({
			hostname: "127.0.0.1",
			port: 0,
			fetch(req) {
				const pathname = new URL(req.url).pathname;
				if (pathname === "/Logos2Rhema.zip") return new Response(zipBytes);
				if (pathname === "/SHA256SUMS.txt") return new Response(servedChecksums);
				return new Response("Not Found", { status: 404 });
			},
		});
	});

	afterAll(async () => {
		await server?.stop(true);
		if (fixtureDir) await rm(fixtureDir, { recursive: true, force: true });
	});

	it("installs a verified bundle cleanly and upgrades an existing install", async () => {
		const installDir = await mkdtemp(join(tmpdir(), "logos2rhema-apps-"));
		try {
			servedChecksums = validChecksums;
			const baseUrl = `http://127.0.0.1:${server!.port}`;

			const first = await runCmd(["/bin/sh", INSTALLER_PATH], {
				LOGOS2RHEMA_RELEASE_BASE_URL: baseUrl,
				LOGOS2RHEMA_INSTALL_DIR: installDir,
				LOGOS2RHEMA_NO_OPEN: "1",
			});
			expect(first.exitCode).toBe(0);
			expect(first.stdout).toContain("Installed Logos2Rhema 1.2.3");

			const installedApp = join(installDir, "Logos2Rhema.app");
			const verify = await runCmd(["codesign", "--verify", "--deep", "--strict", installedApp]);
			expect(verify.exitCode).toBe(0);

			// Re-run to verify in-place upgrade leaves no temp/backup folders behind.
			const second = await runCmd(["/bin/sh", INSTALLER_PATH, "v1.2.3"], {
				LOGOS2RHEMA_RELEASE_BASE_URL: baseUrl,
				LOGOS2RHEMA_INSTALL_DIR: installDir,
				LOGOS2RHEMA_NO_OPEN: "1",
			});
			expect(second.exitCode).toBe(0);
			expect(await readdir(installDir)).toEqual(["Logos2Rhema.app"]);
		} finally {
			await rm(installDir, { recursive: true, force: true });
		}
	});

	it("rejects SHA-256 mismatch without clobbering an existing installation", async () => {
		const installDir = await mkdtemp(join(tmpdir(), "logos2rhema-apps-badsha-"));
		try {
			const existingMarker = join(installDir, "Logos2Rhema.app", "Contents", "existing.txt");
			await mkdir(join(installDir, "Logos2Rhema.app", "Contents"), { recursive: true });
			await Bun.write(existingMarker, "keep-me");

			servedChecksums = `${"f".repeat(64)}  Logos2Rhema.zip\n`;
			const res = await runCmd(["/bin/sh", INSTALLER_PATH], {
				LOGOS2RHEMA_RELEASE_BASE_URL: `http://127.0.0.1:${server!.port}`,
				LOGOS2RHEMA_INSTALL_DIR: installDir,
				LOGOS2RHEMA_NO_OPEN: "1",
			});

			expect(res.exitCode).not.toBe(0);
			expect(res.stderr).toContain("SHA-256 checksum mismatch");
			expect(await Bun.file(existingMarker).text()).toBe("keep-me");
		} finally {
			servedChecksums = validChecksums;
			await rm(installDir, { recursive: true, force: true });
		}
	});

	it("rejects invalid version arguments and non-HTTPS remote URLs", async () => {
		const badVersion = await runCmd(["/bin/sh", INSTALLER_PATH, "../v1.0.0"], {
			LOGOS2RHEMA_NO_OPEN: "1",
		});
		expect(badVersion.exitCode).not.toBe(0);
		expect(badVersion.stderr).toContain("Invalid version");

		const badScheme = await runCmd(["/bin/sh", INSTALLER_PATH], {
			LOGOS2RHEMA_RELEASE_BASE_URL: "http://example.com/releases",
			LOGOS2RHEMA_NO_OPEN: "1",
		});
		expect(badScheme.exitCode).not.toBe(0);
		expect(badScheme.stderr).toContain("Unsupported release URL");
	});
});
