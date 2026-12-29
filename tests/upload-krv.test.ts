import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { CommandRunner } from "../scripts/lib/common";
import { runUpload } from "../scripts/upload-krv-audio";

const tempDirs: string[] = [];
let consoleSpies: Array<{ mockRestore: () => void }> = [];

async function makeTempDir(prefix: string): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), prefix));
	tempDirs.push(dir);
	return dir;
}

beforeEach(() => {
	consoleSpies = [
		spyOn(console, "log").mockImplementation(() => {}),
		spyOn(console, "warn").mockImplementation(() => {}),
		spyOn(console, "error").mockImplementation(() => {}),
	];
});

afterEach(async () => {
	for (const spy of consoleSpies) spy.mockRestore();
	consoleSpies = [];
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop();
		if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
	}
});

describe("upload-krv-audio runUpload", () => {
	it("refuses to overwrite corrupt or invalid-schema checkpoints", async () => {
		const root = await makeTempDir("l2r-upload-");
		const audioDir = join(root, "audio");
		await mkdir(join(audioDir, "PHM"), { recursive: true });
		await writeFile(join(audioDir, "PHM", "1.mp3"), Buffer.alloc(1200, 0xaa));
		const checkpointPath = join(root, "checkpoint.json");
		const runner: CommandRunner = {
			which: () => "/usr/local/bin/bunx",
			run: () => Promise.resolve({ exitCode: 0, stdout: "", stderr: "" }),
			runStreaming: () => Promise.resolve({ exitCode: 0 }),
		};

		await writeFile(checkpointPath, "{corrupt json", "utf8");
		expect(
			await runUpload(["--book", "PHM"], { rootDir: root, audioDir, checkpointPath, runner }),
		).toBe(1);
		expect(await readFile(checkpointPath, "utf8")).toBe("{corrupt json");

		await writeFile(checkpointPath, JSON.stringify({ version: 2, buckets: {} }), "utf8");
		expect(
			await runUpload(["--book", "PHM"], { rootDir: root, audioDir, checkpointPath, runner }),
		).toBe(1);
		expect(JSON.parse(await readFile(checkpointPath, "utf8"))).toEqual({
			version: 2,
			buckets: {},
		});
	});

	it("filters undersized MP3s, retries transient failures, resumes from checkpoint, and aborts on auth errors", async () => {
		const root = await makeTempDir("l2r-upload-ops-");
		const audioDir = join(root, "audio");
		const checkpointPath = join(root, "checkpoint.json");
		await mkdir(join(audioDir, "PHM"), { recursive: true });
		await mkdir(join(audioDir, "JUD"), { recursive: true });
		// PHM/1.mp3 is too small (<= 1024B) and must be ignored; JUD/1.mp3 is valid
		await writeFile(join(audioDir, "PHM", "1.mp3"), Buffer.alloc(1024, 0x11));
		await writeFile(join(audioDir, "JUD", "1.mp3"), Buffer.alloc(2048, 0x22));

		let calls = 0;
		const retryRunner: CommandRunner = {
			which: () => "/usr/local/bin/bunx",
			run() {
				calls++;
				if (calls === 1) {
					return Promise.resolve({ exitCode: 1, stdout: "", stderr: "temporary network error" });
				}
				return Promise.resolve({ exitCode: 0, stdout: "ok", stderr: "" });
			},
			runStreaming: () => Promise.resolve({ exitCode: 0 }),
		};

		expect(
			await runUpload(["--books", "PHM,JUD", "--retries", "2"], {
				rootDir: root,
				audioDir,
				checkpointPath,
				runner: retryRunner,
				retryDelayMs: 0,
			}),
		).toBe(0);
		expect(calls).toBe(2);

		// Resume skips JUD/1.mp3 without invoking wrangler
		let resumeCalls = 0;
		const resumeRunner: CommandRunner = {
			which: () => "/usr/local/bin/bunx",
			run() {
				resumeCalls++;
				return Promise.resolve({ exitCode: 0, stdout: "", stderr: "" });
			},
			runStreaming: () => Promise.resolve({ exitCode: 0 }),
		};
		expect(
			await runUpload(["--books", "PHM,JUD"], {
				rootDir: root,
				audioDir,
				checkpointPath,
				runner: resumeRunner,
				retryDelayMs: 0,
			}),
		).toBe(0);
		expect(resumeCalls).toBe(0);

		// Auth error aborts without retrying and does not write a checkpoint on zero uploads
		const freshCheckpoint = join(root, "auth-cp.json");
		let authCalls = 0;
		const authRunner: CommandRunner = {
			which: () => "/usr/local/bin/bunx",
			run() {
				authCalls++;
				return Promise.resolve({
					exitCode: 1,
					stdout: "",
					stderr: "You are not authenticated. Please run `wrangler login`.",
				});
			},
			runStreaming: () => Promise.resolve({ exitCode: 0 }),
		};
		expect(
			await runUpload(["--book", "JUD", "--retries", "3"], {
				rootDir: root,
				audioDir,
				checkpointPath: freshCheckpoint,
				runner: authRunner,
				retryDelayMs: 0,
			}),
		).toBe(1);
		expect(authCalls).toBe(1);
		expect(await Bun.file(freshCheckpoint).exists()).toBe(false);
	});
});
