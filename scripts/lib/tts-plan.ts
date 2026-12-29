import { mkdir, readdir, rename, stat } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs as parseCliArgs } from "node:util";

import { SUPERTONIC_TRACK_ID } from "../../src/shared/audio-timings";
import { BIBLE_BOOKS, getBookByUsfm } from "../../src/shared/books";
import type { BookMeta } from "../../src/shared/types";
import {
	atomicWriteFile,
	atomicWriteJson,
	isFileNonEmpty,
	KRV_AUDIO_REL_DIR,
	KRV_REPORT_REL_PATH,
	KRV_TIMINGS_REL_DIR,
	parseCommaList,
	parseNumberInRange,
	readJsonIfExists,
	resolveBookList,
} from "./common";

export const THUNDER_VM_SPEC = {
	mode: "prototyping",
	gpu: "a6000",
	vcpus: 8,
	template: "cuda12-8",
	diskSizeGb: 100,
	hourlyRateUsd: 0.35,
} as const;

export const MIN_VALID_MP3_BYTES = 1025;
const DEFAULT_REMOTE_DIR = "~/logos2rhema-krv-tts";
const MAX_SHARDS = 8;
const STAGING_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
const VALID_USFM_SET = new Set(BIBLE_BOOKS.map((b) => b.usfm));
const MP3_NAME_RE = /^([1-9]\d*)\.mp3$/;
const POSITIVE_INT_KEY_RE = /^[1-9]\d*$/;
const TIMINGS_FILE_RE = /^([A-Z0-9]+)\.json$/;

const SYNTH_NUMBER_SPECS = [
	{ opt: "speed", flag: "--speed", min: 0.7, max: 2.0, isInt: false },
	{ opt: "steps", flag: "--steps", min: 1, max: 20, isInt: true },
	{ opt: "mp3-quality", flag: "--mp3-quality", min: 0, max: 9, isInt: true },
	{ opt: "bitrate", flag: "--bitrate", min: 32, max: 320, isInt: true },
	{ opt: "pause", flag: "--pause", min: 0, max: 5, isInt: false },
	{ opt: "header-pause", flag: "--header-pause", min: 0, max: 5, isInt: false },
] as const;

export interface RemoteOptions {
	thunder?: string;
	create: boolean;
	shards?: number;
	keepVms: boolean;
	deleteAfter: boolean;
}

export interface CliOptions {
	books?: string[];
	testament?: "OT" | "NT";
	all: boolean;
	chapters?: number[];
	force: boolean;
	dryRun: boolean;
	staging?: string;
	synthArgs: string[];
	remote?: RemoteOptions;
}

export interface OutputPaths {
	mode: "production" | "staging";
	stagingName?: string;
	localAudioDir: string;
	localTimingsDir: string;
	localReportPath: string;
	remoteBaseDir: string;
	remoteRunDir: string;
	remoteAudioDir: string;
	remoteTimingsDir: string;
	remoteReportPath: string;
}

export interface JobPlan {
	books: BookMeta[];
	chaptersByBook: Record<string, number[]>;
	totalSelectedChapters: number;
	pendingChapters: number;
	skippedChapters: number;
}

export interface JobManifestPayload {
	books: Record<string, { bookKo: string; chapters: number[] }>;
}

interface WeightedChapter {
	book: BookMeta;
	chapter: number;
	weight: number;
}

export function normalizePreArgs(argv: readonly string[]): string[] {
	const out: string[] = [];
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "--staging") {
			const next = argv[i + 1];
			if (!next || next.startsWith("-")) {
				out.push("--staging=default");
			} else {
				out.push("--staging", next);
				i++;
			}
			continue;
		}
		out.push(arg);
	}
	return out;
}

function parseChapterList(raw: string): number[] {
	const seen = new Set<number>();
	const chapters: number[] = [];
	for (const token of parseCommaList(raw)) {
		const ch = parseNumberInRange(token, "--chapters", 1, 150, true);
		if (!seen.has(ch)) {
			seen.add(ch);
			chapters.push(ch);
		}
	}
	if (chapters.length === 0) {
		throw new Error("Expected at least one chapter number for --chapters.");
	}
	return chapters;
}

export function getUsageText(): string {
	return `Usage: bun run audio:generate-krv [options]

Book & Chapter Scope:
  --book, --books <LIST>    Book name(s) or USFM codes (e.g. RUT or RUT,PHM or "룻기")
  --testament <OT|NT>       Generate all Old or New Testament books
  --all                     Generate all 66 books (default when no scope flag is passed)
  --chapters <LIST>         Optional comma-separated chapter numbers (e.g. 1,3)

Thunder Compute Multi-GPU (1x ${THUNDER_VM_SPEC.gpu.toUpperCase()}, ${THUNDER_VM_SPEC.vcpus} vCPUs, ${THUNDER_VM_SPEC.mode}):
  --create                  Provision fresh Thunder VM(s) if needed (auto-sized 1/2/4 shards, auto-deleted on clean sync)
  --shards <N>              Override parallel Thunder VM shards (1-${MAX_SHARDS}; implies remote)
  --thunder <ID[,ID...]>    Use specific existing Thunder instance ID/name(s) via tnr CLI
  --remote                  Use THUNDER_INSTANCE from .dev.vars/env or single running tnr instance
  --keep-vms                Keep newly created --create VM(s) running after sync instead of auto-deleting
  --delete-after            Delete pre-existing --thunder/--remote VM(s) after clean sync

Run Control & Isolation:
  --staging [NAME]          Isolate remote (<remote-dir>/staging/<NAME>) and local (.cache/krv-supertonic-staging/<NAME>) outputs
  --force                   Regenerate chapters even if outputs already exist
  --dry-run                 Validate scope and preview shard/cost plan without provisioning or synthesizing

Optional Audio Overrides (Python defaults tuned to matrix sweet spot):
  --voice <NAME>            Voice style name or alias (default: Daniel -> M5)
  --speed <FLOAT>           Speech speed 0.7-2.0 (default: 0.95)
  --steps <INT>             Flow-matching inference steps 1-20 (default: 10)
  --mp3-quality <INT>       LAME MP3 quality 0 (best/slowest) to 9 (fastest) (default: 5)
  --bitrate <INT>           CBR MP3 bitrate in kbps 32-320 (default: 96)
  --pause <FLOAT>           Inter-verse silence pause in seconds 0-5 (default: 0.30)
  --header-pause <FLOAT>    Pause after chapter header in seconds 0-5 (default: 0.60)
  --verbose                 Show ONNX Runtime startup warnings
  -h, --help                Show this help message`;
}

export function parseCliOptions(
	argv: readonly string[],
	env: Record<string, string | undefined> = process.env,
): CliOptions | null {
	const { values } = parseCliArgs({
		args: normalizePreArgs(argv),
		options: {
			help: { type: "boolean", short: "h" },
			book: { type: "string", multiple: true },
			books: { type: "string", multiple: true },
			testament: { type: "string" },
			all: { type: "boolean" },
			chapters: { type: "string" },
			chapter: { type: "string" },
			voice: { type: "string" },
			speed: { type: "string" },
			steps: { type: "string" },
			pause: { type: "string" },
			"header-pause": { type: "string" },
			bitrate: { type: "string" },
			"mp3-quality": { type: "string" },
			verbose: { type: "boolean" },
			force: { type: "boolean" },
			"dry-run": { type: "boolean" },
			remote: { type: "boolean" },
			thunder: { type: "string" },
			create: { type: "boolean" },
			shards: { type: "string" },
			"keep-vms": { type: "boolean" },
			"delete-after": { type: "boolean" },
			staging: { type: "string" },
		},
		strict: true,
		allowPositionals: false,
	});

	if (values.help) return null;

	const rawBooks = [...(values.book ?? []), ...(values.books ?? [])];
	const books = rawBooks.length > 0 ? resolveBookList(rawBooks).map((b) => b.usfm) : undefined;

	let testament: "OT" | "NT" | undefined;
	if (values.testament !== undefined) {
		const norm = values.testament.trim().toUpperCase();
		if (norm !== "OT" && norm !== "NT") {
			throw new Error(`Invalid --testament value: "${values.testament}" (expected OT or NT)`);
		}
		testament = norm;
	}

	const all = Boolean(values.all);
	if (Number(Boolean(books)) + Number(Boolean(testament)) + Number(all) > 1) {
		throw new Error("Options --book/--books, --testament, and --all are mutually exclusive.");
	}

	if (values.chapters !== undefined && values.chapter !== undefined) {
		throw new Error("Pass either --chapters or --chapter, not both.");
	}
	const rawChapters = values.chapters ?? values.chapter;
	const chapters = rawChapters !== undefined ? parseChapterList(rawChapters) : undefined;

	const staging = values.staging !== undefined ? values.staging.trim() : undefined;
	if (staging !== undefined && !STAGING_NAME_RE.test(staging)) {
		throw new Error(
			`Invalid --staging name "${staging}". Start with a letter or digit and use only letters, digits, '.', '_', or '-'.`,
		);
	}

	const synthArgs: string[] = [];
	if (values.voice !== undefined) {
		const voice = values.voice.trim();
		if (!voice || voice.startsWith("-")) {
			throw new Error("Expected a non-empty voice name (not starting with '-') for --voice.");
		}
		synthArgs.push("--voice", voice);
	}
	for (const spec of SYNTH_NUMBER_SPECS) {
		const raw = values[spec.opt];
		if (raw !== undefined) {
			const num = parseNumberInRange(raw, spec.flag, spec.min, spec.max, spec.isInt);
			synthArgs.push(spec.flag, String(num));
		}
	}
	if (values.verbose) synthArgs.push("--verbose");

	const explicitRemote = Boolean(
		values.remote || values.thunder !== undefined || values.create || values.shards !== undefined,
	);
	if ((values["delete-after"] || values["keep-vms"]) && !explicitRemote) {
		throw new Error(
			"Options --delete-after and --keep-vms require --create, --shards <N>, --thunder <ID>, or --remote.",
		);
	}
	if (values["keep-vms"] && values["delete-after"]) {
		throw new Error("Options --keep-vms and --delete-after are mutually exclusive.");
	}

	let remote: RemoteOptions | undefined;
	if (explicitRemote) {
		if (values.thunder !== undefined && parseCommaList(values.thunder).length === 0) {
			throw new Error("Expected at least one instance ID/name after --thunder.");
		}
		const shards =
			values.shards !== undefined
				? parseNumberInRange(values.shards, "--shards", 1, MAX_SHARDS, true)
				: undefined;
		const thunder =
			values.thunder?.trim() ||
			(!values.create && shards === undefined
				? env.THUNDER_INSTANCE?.trim() || undefined
				: undefined);
		const thunderTargets = thunder ? parseCommaList(thunder) : [];
		if (shards !== undefined && thunderTargets.length > shards) {
			throw new Error(
				`Received ${thunderTargets.length} --thunder instance(s), which exceeds --shards ${shards}.`,
			);
		}
		remote = {
			thunder,
			create: Boolean(values.create),
			shards,
			keepVms: Boolean(values["keep-vms"]),
			deleteAfter: Boolean(values["delete-after"]),
		};
	}

	return {
		books,
		testament,
		all,
		chapters,
		force: Boolean(values.force),
		dryRun: Boolean(values["dry-run"]),
		staging,
		synthArgs,
		remote,
	};
}

export function makeRemoteRunPaths(
	remoteBaseDir: string,
	remoteRunDir: string,
): Pick<
	OutputPaths,
	"remoteBaseDir" | "remoteRunDir" | "remoteAudioDir" | "remoteTimingsDir" | "remoteReportPath"
> {
	return {
		remoteBaseDir,
		remoteRunDir,
		remoteAudioDir: `${remoteRunDir}/out/audio`,
		remoteTimingsDir: `${remoteRunDir}/out/timings`,
		remoteReportPath: `${remoteRunDir}/out/report.json`,
	};
}

export function resolveOutputPaths(options: CliOptions, rootDir: string): OutputPaths {
	if (options.staging !== undefined) {
		const localStageRoot = join(rootDir, ".cache", "krv-supertonic-staging", options.staging);
		return {
			mode: "staging",
			stagingName: options.staging,
			localAudioDir: join(localStageRoot, "audio"),
			localTimingsDir: join(localStageRoot, "timings"),
			localReportPath: join(localStageRoot, "report.json"),
			...makeRemoteRunPaths(DEFAULT_REMOTE_DIR, `${DEFAULT_REMOTE_DIR}/staging/${options.staging}`),
		};
	}
	return {
		mode: "production",
		localAudioDir: join(rootDir, KRV_AUDIO_REL_DIR),
		localTimingsDir: join(rootDir, KRV_TIMINGS_REL_DIR),
		localReportPath: join(rootDir, KRV_REPORT_REL_PATH),
		...makeRemoteRunPaths(DEFAULT_REMOTE_DIR, `${DEFAULT_REMOTE_DIR}/prod`),
	};
}

export function chooseOptimalShards(pendingChapters: number): number {
	if (pendingChapters <= 25) return 1;
	if (pendingChapters <= 150) return 2;
	return 4;
}

export function buildJobManifestPayload(jobPlan: JobPlan): JobManifestPayload {
	const bookMap = new Map(jobPlan.books.map((b) => [b.usfm, b]));
	const books: JobManifestPayload["books"] = {};
	for (const [usfm, chapters] of Object.entries(jobPlan.chaptersByBook)) {
		if (chapters.length === 0) continue;
		const meta = bookMap.get(usfm) ?? getBookByUsfm(usfm);
		if (!meta) throw new Error(`Unknown USFM book code in manifest: "${usfm}"`);
		books[usfm] = { bookKo: meta.ko, chapters: [...chapters] };
	}
	return { books };
}

function selectBooksForOptions(options: CliOptions): BookMeta[] {
	if (options.testament) return BIBLE_BOOKS.filter((b) => b.testament === options.testament);
	if (options.books && options.books.length > 0) {
		return options.books.map((usfm) => {
			const found = getBookByUsfm(usfm);
			if (!found) throw new Error(`Unknown USFM book code: "${usfm}"`);
			return found;
		});
	}
	return [...BIBLE_BOOKS];
}

async function loadExistingTimingsChapters(path: string): Promise<Set<string>> {
	const parsed = await readJsonIfExists<{ chapters?: Record<string, unknown> }>(path);
	const valid = new Set<string>();
	if (parsed && typeof parsed.chapters === "object" && parsed.chapters !== null) {
		for (const [key, val] of Object.entries(parsed.chapters)) {
			if (val && typeof val === "object" && !Array.isArray(val) && Object.keys(val).length > 0) {
				valid.add(key);
			}
		}
	}
	return valid;
}

export async function buildPendingJobPlan(
	options: CliOptions,
	paths: OutputPaths,
): Promise<JobPlan> {
	const books = selectBooksForOptions(options);
	const chapterSet = options.chapters ? new Set(options.chapters) : null;
	const chaptersByBook: Record<string, number[]> = {};
	let totalSelectedChapters = 0;
	let pendingChapters = 0;
	let skippedChapters = 0;

	for (const book of books) {
		const timingPath = join(paths.localTimingsDir, `${book.usfm}.json`);
		const existingChapters = options.force
			? new Set<string>()
			: await loadExistingTimingsChapters(timingPath);
		const pendingForBook: number[] = [];

		for (let ch = 1; ch <= book.chapters; ch++) {
			if (chapterSet && !chapterSet.has(ch)) continue;
			totalSelectedChapters++;
			if (!options.force) {
				const mp3Path = join(paths.localAudioDir, book.usfm, `${ch}.mp3`);
				if (
					(await isFileNonEmpty(mp3Path, MIN_VALID_MP3_BYTES)) &&
					existingChapters.has(String(ch))
				) {
					skippedChapters++;
					continue;
				}
			}
			pendingForBook.push(ch);
			pendingChapters++;
		}

		if (pendingForBook.length > 0) chaptersByBook[book.usfm] = pendingForBook;
	}

	return { books, chaptersByBook, totalSelectedChapters, pendingChapters, skippedChapters };
}

async function loadBookChapterWeights(
	usfm: string,
	rootDir?: string,
): Promise<Map<number, number>> {
	const weights = new Map<number, number>();
	if (!rootDir) return weights;
	const raw = await readJsonIfExists<{ chapters?: Record<string, Array<{ text?: string }>> }>(
		join(rootDir, "public", "data", "bibles", "krv", `${usfm}.json`),
	);
	if (raw && typeof raw.chapters === "object" && raw.chapters !== null) {
		for (const [chKey, verses] of Object.entries(raw.chapters)) {
			const ch = Number.parseInt(chKey, 10);
			if (!Number.isFinite(ch) || !Array.isArray(verses)) continue;
			let chars = 0;
			for (const v of verses) {
				if (typeof v?.text === "string") chars += v.text.length;
			}
			weights.set(ch, Math.max(100, chars));
		}
	}
	return weights;
}

export async function partitionJobPlan(
	jobPlan: JobPlan,
	shardCount: number,
	rootDir?: string,
): Promise<JobPlan[]> {
	const bookByUsfm = new Map(jobPlan.books.map((b) => [b.usfm, b]));
	const items: WeightedChapter[] = [];

	for (const book of jobPlan.books) {
		const chapters = jobPlan.chaptersByBook[book.usfm];
		if (!chapters || chapters.length === 0) continue;
		const weights = await loadBookChapterWeights(book.usfm, rootDir);
		for (const ch of chapters) items.push({ book, chapter: ch, weight: weights.get(ch) ?? 1 });
	}

	if (items.length === 0) return [];
	const effectiveShards = Math.max(1, Math.min(shardCount, items.length));
	if (effectiveShards === 1) return [jobPlan];

	const totalWeight = items.reduce((sum, item) => sum + item.weight, 0);
	const buckets: WeightedChapter[][] = Array.from({ length: effectiveShards }, () => []);
	let shardIdx = 0;
	let cumWeight = 0;

	for (let i = 0; i < items.length; i++) {
		const item = items[i];
		const remainingItems = items.length - i;
		const remainingShardsAfterCurrent = effectiveShards - 1 - shardIdx;
		if (
			shardIdx < effectiveShards - 1 &&
			buckets[shardIdx].length > 0 &&
			(remainingItems <= remainingShardsAfterCurrent ||
				cumWeight + item.weight / 2 >= ((shardIdx + 1) * totalWeight) / effectiveShards)
		) {
			shardIdx++;
		}
		buckets[shardIdx].push(item);
		cumWeight += item.weight;
	}

	return buckets
		.filter((bucket) => bucket.length > 0)
		.map((bucket) => {
			const chaptersByBook: Record<string, number[]> = {};
			const books: BookMeta[] = [];
			const seenBooks = new Set<string>();
			for (const entry of bucket) {
				const usfm = entry.book.usfm;
				if (!seenBooks.has(usfm)) {
					seenBooks.add(usfm);
					books.push(bookByUsfm.get(usfm) ?? entry.book);
					chaptersByBook[usfm] = [];
				}
				chaptersByBook[usfm].push(entry.chapter);
			}
			return {
				books,
				chaptersByBook,
				totalSelectedChapters: bucket.length,
				pendingChapters: bucket.length,
				skippedChapters: 0,
			};
		});
}

export function formatShardSummary(shard: JobPlan): string {
	const usfms = Object.keys(shard.chaptersByBook);
	if (usfms.length === 0) return "0 chapters";
	if (usfms.length === 1) {
		const usfm = usfms[0];
		const chs = shard.chaptersByBook[usfm];
		const range = chs.length === 1 ? `${chs[0]}` : `${chs[0]}-${chs[chs.length - 1]}`;
		return `${shard.pendingChapters} ch (${usfm} ${range})`;
	}
	const firstUsfm = usfms[0];
	const lastUsfm = usfms[usfms.length - 1];
	const firstChs = shard.chaptersByBook[firstUsfm];
	const lastChs = shard.chaptersByBook[lastUsfm];
	return `${shard.pendingChapters} ch across ${usfms.length} book(s) (${firstUsfm}:${firstChs[0]}..${lastUsfm}:${lastChs[lastChs.length - 1]})`;
}

export function mergeBookTimingsPayload(
	existing: Record<string, unknown> | null,
	incoming: Record<string, unknown>,
	usfm: string,
): Record<string, unknown> {
	const existingChapters =
		existing && typeof existing.chapters === "object" && existing.chapters !== null
			? (existing.chapters as Record<string, unknown>)
			: {};
	const incomingChapters =
		typeof incoming.chapters === "object" && incoming.chapters !== null
			? (incoming.chapters as Record<string, unknown>)
			: {};
	const maxChapter = getBookByUsfm(usfm)?.chapters ?? Number.POSITIVE_INFINITY;
	const mergedChapters: Record<string, unknown> = { ...existingChapters };
	for (const [key, value] of Object.entries(incomingChapters)) {
		if (!POSITIVE_INT_KEY_RE.test(key)) continue;
		const ch = Number.parseInt(key, 10);
		if (ch >= 1 && ch <= maxChapter) mergedChapters[key] = value;
	}
	const sortedChapters: Record<string, unknown> = {};
	for (const key of Object.keys(mergedChapters).sort((a, b) => Number(a) - Number(b))) {
		sortedChapters[key] = mergedChapters[key];
	}
	return {
		translationId: "krv",
		audioSource: SUPERTONIC_TRACK_ID,
		usfm,
		chapters: sortedChapters,
	};
}

export function mergeGenerationReportPayload(
	existing: Record<string, unknown> | null,
	incoming: Record<string, unknown>,
	aggregateSummary = false,
): Record<string, unknown> {
	const base = existing && typeof existing === "object" ? { ...existing } : {};
	const existingChapters =
		typeof base.chapters === "object" && base.chapters !== null
			? (base.chapters as Record<string, unknown>)
			: {};
	const incomingChapters =
		typeof incoming.chapters === "object" && incoming.chapters !== null
			? (incoming.chapters as Record<string, unknown>)
			: {};
	const merged: Record<string, unknown> = {
		...base,
		chapters: { ...existingChapters, ...incomingChapters },
	};
	if (incoming.summary !== undefined) {
		const prevSum =
			aggregateSummary && base.summary && typeof base.summary === "object"
				? (base.summary as Record<string, unknown>)
				: null;
		const nextSum =
			incoming.summary && typeof incoming.summary === "object"
				? (incoming.summary as Record<string, unknown>)
				: null;
		if (prevSum && nextSum) {
			const num = (obj: Record<string, unknown>, k: string) => {
				const v = obj[k];
				return typeof v === "number" && Number.isFinite(v) ? v : 0;
			};
			merged.summary = {
				...prevSum,
				...nextSum,
				completedInRun: num(prevSum, "completedInRun") + num(nextSum, "completedInRun"),
				errorsInRun: num(prevSum, "errorsInRun") + num(nextSum, "errorsInRun"),
				totalSeconds: Number(
					Math.max(num(prevSum, "totalSeconds"), num(nextSum, "totalSeconds")).toFixed(1),
				),
				shards: num(prevSum, "shards") ? num(prevSum, "shards") + 1 : 2,
			};
		} else {
			merged.summary = incoming.summary;
		}
	}
	return merged;
}

async function moveFileFast(srcPath: string, dstPath: string): Promise<void> {
	await mkdir(join(dstPath, ".."), { recursive: true });
	try {
		await rename(srcPath, dstPath);
	} catch (err) {
		if ((err as NodeJS.ErrnoException)?.code === "EXDEV") {
			await atomicWriteFile(dstPath, Bun.file(srcPath));
			return;
		}
		throw err;
	}
}

async function readDirEntriesIfExists(dir: string) {
	try {
		return await readdir(dir, { withFileTypes: true });
	} catch (err) {
		if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return [];
		throw err;
	}
}

export async function mergePulledOutputs(
	pullRoot: string,
	paths: OutputPaths,
	allowedUsfms: ReadonlySet<string>,
	mergeExistingReport: boolean,
): Promise<{ mp3Count: number; timingCount: number; mergedReport: boolean }> {
	let mp3Count = 0;
	let timingCount = 0;
	let mergedReport = false;

	const pulledAudioDir = join(pullRoot, "audio");
	for (const entry of await readDirEntriesIfExists(pulledAudioDir)) {
		if (entry.isSymbolicLink() || !entry.isDirectory()) continue;
		const usfm = entry.name.toUpperCase();
		if (!VALID_USFM_SET.has(usfm) || !allowedUsfms.has(usfm)) continue;
		const bookMeta = getBookByUsfm(usfm);
		if (!bookMeta) continue;
		const srcBookDir = join(pulledAudioDir, entry.name);
		const dstBookDir = join(paths.localAudioDir, usfm);
		for (const fileEntry of await readdir(srcBookDir, { withFileTypes: true })) {
			if (fileEntry.isSymbolicLink() || !fileEntry.isFile()) continue;
			const match = MP3_NAME_RE.exec(fileEntry.name);
			if (!match) continue;
			const chNum = Number.parseInt(match[1], 10);
			if (chNum < 1 || chNum > bookMeta.chapters) continue;
			await moveFileFast(join(srcBookDir, fileEntry.name), join(dstBookDir, `${match[1]}.mp3`));
			mp3Count++;
		}
	}

	const pulledTimingsDir = join(pullRoot, "timings");
	for (const entry of await readDirEntriesIfExists(pulledTimingsDir)) {
		if (entry.isSymbolicLink() || !entry.isFile()) continue;
		const match = TIMINGS_FILE_RE.exec(entry.name);
		if (!match) continue;
		const usfm = match[1];
		if (!VALID_USFM_SET.has(usfm) || !allowedUsfms.has(usfm)) continue;
		const incoming = (await Bun.file(join(pulledTimingsDir, entry.name)).json()) as Record<
			string,
			unknown
		>;
		const dstPath = join(paths.localTimingsDir, `${usfm}.json`);
		const existing = await readJsonIfExists<Record<string, unknown>>(dstPath);
		await atomicWriteJson(dstPath, mergeBookTimingsPayload(existing, incoming, usfm), false);
		timingCount++;
	}

	const incomingReport = await readJsonIfExists<Record<string, unknown>>(
		join(pullRoot, "report.json"),
	);
	if (incomingReport) {
		const existingReport =
			paths.mode === "production" || mergeExistingReport
				? await readJsonIfExists<Record<string, unknown>>(paths.localReportPath)
				: null;
		await atomicWriteJson(
			paths.localReportPath,
			mergeGenerationReportPayload(existingReport, incomingReport, mergeExistingReport),
			true,
		);
		mergedReport = true;
	}

	return { mp3Count, timingCount, mergedReport };
}

async function printStagingComparison(
	jobPlan: JobPlan,
	paths: OutputPaths,
	rootDir: string,
): Promise<void> {
	const prodTimingsDir = join(rootDir, KRV_TIMINGS_REL_DIR);
	const prodAudioDir = join(rootDir, KRV_AUDIO_REL_DIR);
	console.log(
		`\nStaging Parity Summary (${paths.stagingName ?? "staging"}) — production untouched:`,
	);
	for (const [usfm, chapters] of Object.entries(jobPlan.chaptersByBook)) {
		const readChapters = async (dir: string) =>
			(
				await readJsonIfExists<{ chapters?: Record<string, Record<string, number>> }>(
					join(dir, `${usfm}.json`),
				)
			)?.chapters ?? {};
		const [stagedMap, prodMap] = await Promise.all([
			readChapters(paths.localTimingsDir),
			readChapters(prodTimingsDir),
		]);
		for (const ch of chapters) {
			const stagedCh = stagedMap[String(ch)] ?? {};
			const prodCh = prodMap[String(ch)];
			const stagedCount = Object.keys(stagedCh).length;
			const stagedV1 = stagedCh["1"];
			const readSize = async (dir: string) => {
				try {
					return (await stat(join(dir, usfm, `${ch}.mp3`))).size;
				} catch {
					return 0;
				}
			};
			const stagedBytes = await readSize(paths.localAudioDir);
			if (prodCh) {
				const prodCount = Object.keys(prodCh).length;
				const prodV1 = prodCh["1"];
				const prodBytes = await readSize(prodAudioDir);
				const v1Delta =
					typeof stagedV1 === "number" && typeof prodV1 === "number"
						? `${(stagedV1 - prodV1).toFixed(3)}s`
						: "n/a";
				console.log(
					`  ${usfm}:${ch} — verses=${stagedCount}/${prodCount}, v1=${stagedV1 ?? "?"}s (delta ${v1Delta}), size=${Math.round(stagedBytes / 1024)} KB (prod ${Math.round(prodBytes / 1024)} KB)`,
				);
			} else {
				console.log(
					`  ${usfm}:${ch} — verses=${stagedCount}, v1=${stagedV1 ?? "?"}s, size=${Math.round(stagedBytes / 1024)} KB (no prod baseline)`,
				);
			}
		}
	}
}

export async function verifyAndSummarizeOutputs(
	jobPlan: JobPlan,
	paths: OutputPaths,
	rootDir: string,
	options?: { skipStagingSummary?: boolean },
): Promise<{ ok: boolean; errors: string[] }> {
	const errors: string[] = [];
	for (const [usfm, chapters] of Object.entries(jobPlan.chaptersByBook)) {
		const timingPath = join(paths.localTimingsDir, `${usfm}.json`);
		const parsed = await readJsonIfExists<{
			chapters?: Record<string, Record<string, number>>;
		}>(timingPath);
		if (!parsed) {
			errors.push(`Missing or unreadable timing file: ${timingPath}`);
			continue;
		}
		const timingChapters = parsed.chapters ?? {};
		for (const ch of chapters) {
			const mp3Path = join(paths.localAudioDir, usfm, `${ch}.mp3`);
			if (!(await isFileNonEmpty(mp3Path, MIN_VALID_MP3_BYTES))) {
				errors.push(`Missing or too-small MP3: ${mp3Path}`);
			}
			const chTimings = timingChapters[String(ch)];
			if (!chTimings || Object.keys(chTimings).length === 0) {
				errors.push(`Missing verse timings for ${usfm}:${ch} in ${timingPath}`);
				continue;
			}
			let prev = -1;
			for (const verseKey of Object.keys(chTimings).sort((a, b) => Number(a) - Number(b))) {
				const sec = chTimings[verseKey];
				if (typeof sec !== "number" || !Number.isFinite(sec) || sec <= prev) {
					errors.push(`Non-monotonic timing in ${usfm}:${ch} v.${verseKey}: ${sec}`);
					break;
				}
				prev = sec;
			}
		}
	}
	if (paths.mode === "staging" && !options?.skipStagingSummary) {
		await printStagingComparison(jobPlan, paths, rootDir);
	}
	return { ok: errors.length === 0, errors };
}
