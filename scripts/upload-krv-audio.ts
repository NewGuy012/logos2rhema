import { stat } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs as parseCliArgs } from "node:util";

import { AUDIO_CACHE_CONTROL } from "../src/shared/audio-timings";
import { BIBLE_BOOKS } from "../src/shared/books";
import {
	atomicWriteJson,
	AUDIO_CACHE_DIR,
	CACHE_DIR,
	type CommandRunner,
	createDefaultCommandRunner,
	createSerialLock,
	parseNumberInRange,
	resolveBookList,
	resolveBunxInvocation,
	ROOT_DIR,
} from "./lib/common";
import { MIN_VALID_MP3_BYTES } from "./lib/tts-plan";

const CHECKPOINT_PATH = join(CACHE_DIR, "krv-r2-uploaded.json");
const DEFAULT_BUCKET = "logos-krv-audio";
const DEFAULT_CONCURRENCY = 6;
const DEFAULT_RETRIES = 2;
const BUCKET_NAME_RE = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;

interface UploadOptions {
	bucket: string;
	books?: string[];
	concurrency: number;
	retries: number;
	dryRun: boolean;
	force: boolean;
}

interface AudioUploadItem {
	key: string;
	filePath: string;
	size: number;
	mtimeMs: number;
}

interface CheckpointEntry {
	size: number;
	mtimeMs: number;
	uploadedAt: string;
}

interface CheckpointData {
	version: 1;
	buckets: Record<string, Record<string, CheckpointEntry>>;
}

function printUsage(): void {
	console.log(`Usage: bun run audio:upload-krv [options]

Options:
  --dry-run             Show what would be uploaded without calling Wrangler
  --book <USFM>         Upload a single canonical book (repeatable or comma-separated)
  --books <USFM,...>    Upload multiple books (e.g. RUT,PHM,JUD)
  --bucket <name>       Target R2 bucket name (default: ${DEFAULT_BUCKET})
  --concurrency <N>     Max parallel wrangler uploads, 1-32 (default: ${DEFAULT_CONCURRENCY})
  --retries <N>         Retries per failed upload, 0-10 (default: ${DEFAULT_RETRIES})
  --force               Re-upload files even if recorded in ${CHECKPOINT_PATH}
  -h, --help            Show this help message`);
}

export function parseUploadArgs(argv: readonly string[]): UploadOptions | null {
	const { values } = parseCliArgs({
		args: [...argv],
		options: {
			help: { type: "boolean", short: "h" },
			"dry-run": { type: "boolean" },
			force: { type: "boolean" },
			book: { type: "string", multiple: true },
			books: { type: "string", multiple: true },
			bucket: { type: "string" },
			concurrency: { type: "string" },
			retries: { type: "string" },
		},
		strict: true,
		allowPositionals: false,
	});
	if (values.help) {
		printUsage();
		return null;
	}

	const rawBookInputs = [...(values.book ?? []), ...(values.books ?? [])];
	const books =
		rawBookInputs.length > 0 ? resolveBookList(rawBookInputs).map((b) => b.usfm) : undefined;
	const bucket = values.bucket !== undefined ? values.bucket.trim() : DEFAULT_BUCKET;
	if (!BUCKET_NAME_RE.test(bucket)) throw new Error(`Invalid R2 bucket name: "${bucket}"`);

	return {
		bucket,
		books,
		concurrency:
			values.concurrency !== undefined
				? parseNumberInRange(values.concurrency, "--concurrency", 1, 32, true)
				: DEFAULT_CONCURRENCY,
		retries:
			values.retries !== undefined
				? parseNumberInRange(values.retries, "--retries", 0, 10, true)
				: DEFAULT_RETRIES,
		dryRun: Boolean(values["dry-run"]),
		force: Boolean(values.force),
	};
}

function formatBytes(bytes: number): string {
	if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
	if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
	if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${bytes} B`;
}

async function scanAudioFiles(
	audioDir: string,
	bookFilter?: readonly string[],
): Promise<{ items: AudioUploadItem[]; expectedCount: number; missingKeys: string[] }> {
	const allowed = bookFilter && bookFilter.length > 0 ? new Set(bookFilter) : null;
	const books = allowed ? BIBLE_BOOKS.filter((b) => allowed.has(b.usfm)) : BIBLE_BOOKS;
	const items: AudioUploadItem[] = [];
	const missingKeys: string[] = [];
	let expectedCount = 0;

	for (const book of books) {
		for (let chapter = 1; chapter <= book.chapters; chapter++) {
			expectedCount++;
			const key = `${book.usfm}/${chapter}.mp3`;
			const filePath = join(audioDir, book.usfm, `${chapter}.mp3`);
			try {
				const info = await stat(filePath);
				if (info.isFile() && info.size >= MIN_VALID_MP3_BYTES) {
					items.push({ key, filePath, size: info.size, mtimeMs: Math.trunc(info.mtimeMs) });
					continue;
				}
			} catch {
				/* ignore missing or unreadable MP3 */
			}
			missingKeys.push(key);
		}
	}
	return { items, expectedCount, missingKeys };
}

async function loadCheckpoint(checkpointPath: string): Promise<CheckpointData> {
	const file = Bun.file(checkpointPath);
	if (!(await file.exists())) return { version: 1, buckets: {} };
	let parsed: Partial<CheckpointData>;
	try {
		parsed = (await file.json()) as Partial<CheckpointData>;
	} catch {
		throw new Error(
			`Refusing to overwrite corrupt checkpoint at ${checkpointPath}. Move or fix it before re-running.`,
		);
	}
	if (
		!parsed ||
		parsed.version !== 1 ||
		!parsed.buckets ||
		typeof parsed.buckets !== "object" ||
		Array.isArray(parsed.buckets)
	) {
		throw new Error(
			`Refusing to overwrite invalid checkpoint schema at ${checkpointPath}. Move or fix it before re-running.`,
		);
	}
	return { version: 1, buckets: parsed.buckets };
}

function buildWranglerPutArgs(bucket: string, item: AudioUploadItem): string[] {
	return [
		"r2",
		"object",
		"put",
		`${bucket}/${item.key}`,
		"--file",
		item.filePath,
		"--remote",
		"--content-type",
		"audio/mpeg",
		"--cache-control",
		AUDIO_CACHE_CONTROL,
	];
}

function isAuthError(output: string): boolean {
	const lower = output.toLowerCase();
	return (
		lower.includes("wrangler login") ||
		lower.includes("not authenticated") ||
		lower.includes("not logged in") ||
		lower.includes("authentication error")
	);
}

async function putObjectWithRetries(
	exec: CommandRunner,
	bin: string,
	prefixArgs: string[],
	env: Record<string, string>,
	rootDir: string,
	bucket: string,
	item: AudioUploadItem,
	retries: number,
	shouldStop: () => boolean,
	retryDelayMs: number,
): Promise<{
	ok: boolean;
	attempts: number;
	output: string;
	authError: boolean;
	aborted: boolean;
}> {
	let lastOutput = "";
	for (let attempt = 1; attempt <= retries + 1; attempt++) {
		if (shouldStop()) {
			return {
				ok: false,
				attempts: attempt - 1,
				output: lastOutput,
				authError: false,
				aborted: true,
			};
		}
		const res = await exec.run(bin, [...prefixArgs, ...buildWranglerPutArgs(bucket, item)], {
			cwd: rootDir,
			env,
		});
		const output = [res.stderr.trim(), res.stdout.trim()].filter(Boolean).join("\n");
		if (res.exitCode === 0) {
			return { ok: true, attempts: attempt, output, authError: false, aborted: false };
		}
		lastOutput = output;
		if (isAuthError(lastOutput)) {
			return { ok: false, attempts: attempt, output: lastOutput, authError: true, aborted: false };
		}
		if (attempt <= retries && !shouldStop() && retryDelayMs > 0) {
			await Bun.sleep(attempt * retryDelayMs);
		}
	}
	return {
		ok: false,
		attempts: retries + 1,
		output: lastOutput,
		authError: false,
		aborted: shouldStop(),
	};
}

export async function runUpload(
	argv: readonly string[],
	deps?: {
		rootDir?: string;
		audioDir?: string;
		checkpointPath?: string;
		runner?: CommandRunner;
		retryDelayMs?: number;
	},
): Promise<number> {
	const rootDir = deps?.rootDir ?? ROOT_DIR;
	const audioDir = deps?.audioDir ?? AUDIO_CACHE_DIR;
	const checkpointPath = deps?.checkpointPath ?? CHECKPOINT_PATH;
	const exec = deps?.runner ?? createDefaultCommandRunner();
	const retryDelayMs = deps?.retryDelayMs ?? 500;

	let options: UploadOptions | null;
	try {
		options = parseUploadArgs(argv);
	} catch (err) {
		console.error(err instanceof Error ? err.message : String(err));
		printUsage();
		return 1;
	}
	if (!options) return 0;

	const { items, expectedCount, missingKeys } = await scanAudioFiles(audioDir, options.books);
	if (items.length === 0) {
		console.error(`No valid MP3 files (>${MIN_VALID_MP3_BYTES - 1}B) found under ${audioDir}.`);
		return 1;
	}

	let checkpoint: CheckpointData;
	try {
		checkpoint = await loadCheckpoint(checkpointPath);
	} catch (err) {
		console.error(err instanceof Error ? err.message : String(err));
		return 1;
	}

	const existingBucket = Object.hasOwn(checkpoint.buckets, options.bucket)
		? checkpoint.buckets[options.bucket]
		: undefined;
	const bucketMap =
		existingBucket && typeof existingBucket === "object" && !Array.isArray(existingBucket)
			? existingBucket
			: (checkpoint.buckets[options.bucket] = {});

	const pending = options.force
		? items
		: items.filter((item) => {
				const recorded = Object.hasOwn(bucketMap, item.key) ? bucketMap[item.key] : undefined;
				return !recorded || recorded.size !== item.size || recorded.mtimeMs !== item.mtimeMs;
			});

	const skippedCount = items.length - pending.length;
	const pendingBytes = pending.reduce((sum, item) => sum + item.size, 0);
	const totalBytes = items.reduce((sum, item) => sum + item.size, 0);
	console.log(
		`Bucket: ${options.bucket} | Found: ${items.length}/${expectedCount} MP3s (${formatBytes(totalBytes)}) | Skipped (checkpoint): ${skippedCount} | Pending: ${pending.length} (${formatBytes(pendingBytes)})`,
	);
	if (missingKeys.length > 0) {
		console.warn(
			`Warning: ${missingKeys.length} expected chapter(s) missing locally (first: ${missingKeys.slice(0, 5).join(", ")})`,
		);
	}
	if (pending.length === 0) {
		console.log("All found chapters are already uploaded in the local checkpoint.");
		return 0;
	}
	if (options.dryRun) {
		const sampleCount =
			options.books && options.books.length > 0
				? Math.min(25, pending.length)
				: Math.min(5, pending.length);
		console.log(
			`Dry run (concurrency=${options.concurrency}, retries=${options.retries}). Sample command(s):`,
		);
		for (const item of pending.slice(0, sampleCount)) {
			const formattedArgs = buildWranglerPutArgs(options.bucket, item).map((part) =>
				/\s/.test(part) ? JSON.stringify(part) : part,
			);
			console.log(`  bunx wrangler ${formattedArgs.join(" ")}`);
		}
		if (pending.length > sampleCount) {
			console.log(`  ...and ${pending.length - sampleCount} more file(s).`);
		}
		return 0;
	}

	const bunx = await resolveBunxInvocation(exec);
	const prefixArgs = [...bunx.prefixArgs, "wrangler"];
	const saveLock = createSerialLock();
	const saveCheckpoint = () => saveLock(() => atomicWriteJson(checkpointPath, checkpoint, true));

	let nextIdx = 0;
	let uploadedCount = 0;
	let failedCount = 0;
	let stopRequested = false;
	let authAborted = false;

	const handleSignal = () => {
		if (!stopRequested) {
			stopRequested = true;
			console.warn("\nStopping gracefully after in-flight uploads and saving checkpoint...");
		}
	};
	process.on("SIGINT", handleSignal);
	process.on("SIGTERM", handleSignal);

	const runWorker = async () => {
		while (!stopRequested) {
			const idx = nextIdx++;
			if (idx >= pending.length) return;
			const item = pending[idx];
			const result = await putObjectWithRetries(
				exec,
				bunx.bin,
				prefixArgs,
				bunx.env,
				rootDir,
				options.bucket,
				item,
				options.retries,
				() => stopRequested,
				retryDelayMs,
			);
			if (result.aborted) return;
			if (result.ok) {
				uploadedCount++;
				bucketMap[item.key] = {
					size: item.size,
					mtimeMs: item.mtimeMs,
					uploadedAt: new Date().toISOString(),
				};
				if (uploadedCount % 10 === 0) await saveCheckpoint();
				console.log(
					`[${uploadedCount + failedCount}/${pending.length}] Uploaded ${item.key} (${formatBytes(item.size)})`,
				);
			} else {
				failedCount++;
				console.error(
					`[${uploadedCount + failedCount}/${pending.length}] Failed ${item.key} after ${result.attempts} attempt(s):\n${result.output}`,
				);
				if (result.authError) {
					authAborted = true;
					stopRequested = true;
					return;
				}
			}
		}
	};

	try {
		const workerCount = Math.min(options.concurrency, pending.length);
		await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
	} finally {
		process.off("SIGINT", handleSignal);
		process.off("SIGTERM", handleSignal);
		if (uploadedCount > 0) await saveCheckpoint();
	}

	console.log(
		`Done: ${uploadedCount} uploaded, ${failedCount} failed, ${skippedCount} skipped via checkpoint.`,
	);
	if (authAborted) {
		console.error("Run `bunx wrangler login` first, then re-run `bun run audio:upload-krv`.");
	}
	return failedCount > 0 || stopRequested ? 1 : 0;
}

if (import.meta.main) {
	process.exitCode = await runUpload(process.argv.slice(2));
}
