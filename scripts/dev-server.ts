import { realpath, stat } from "node:fs/promises";
import { basename, join, resolve, sep } from "node:path";

import type { BookBibleData, VerseEntry } from "../src/shared/types";
import { clampByteRange } from "../src/worker/http";
import {
	createApp,
	type R2BucketLike,
	type R2ObjectBodyLike,
	type WorkerBindings,
} from "../src/worker/index";
import { AUDIO_CACHE_DIR, isDirectory, loadDevVarsRecord, ROOT_DIR } from "./lib/common";

const PUBLIC_DIR = join(ROOT_DIR, "public");
const DIST_CLIENT_DIR = join(ROOT_DIR, "dist", "client");
const DEV_VARS_PATH = join(ROOT_DIR, ".dev.vars");
const LOCAL_ESV_DIR = join(ROOT_DIR, ".cache", "esv-local");

interface HeaderRule {
	pattern: string;
	headers: Array<[string, string]>;
}

async function loadDevVars(): Promise<WorkerBindings> {
	const bindings = await loadDevVarsRecord(DEV_VARS_PATH);
	return {
		ESV_API_KEY: process.env.ESV_API_KEY ?? bindings.ESV_API_KEY,
	};
}

export async function loadStaticHeaderRules(headersPath: string): Promise<HeaderRule[]> {
	const file = Bun.file(headersPath);
	if (!(await file.exists())) return [];
	const rules: HeaderRule[] = [];
	let current: HeaderRule | null = null;
	for (const rawLine of (await file.text()).split(/\r?\n/)) {
		const trimmed = rawLine.trim();
		if (!trimmed || trimmed.startsWith("#")) continue;
		if (!rawLine.startsWith(" ") && !rawLine.startsWith("\t")) {
			current = { pattern: trimmed, headers: [] };
			rules.push(current);
			continue;
		}
		if (!current) continue;
		const colonIdx = trimmed.indexOf(":");
		if (colonIdx <= 0) continue;
		const name = trimmed.slice(0, colonIdx).trim();
		const value = trimmed.slice(colonIdx + 1).trim();
		if (name && value) current.headers.push([name, value]);
	}
	return rules;
}

function matchesHeaderPattern(pattern: string, pathname: string): boolean {
	if (pattern === pathname) return true;
	if (pattern.endsWith("/*")) {
		const prefix = pattern.slice(0, -1);
		return pathname.startsWith(prefix);
	}
	if (pattern.endsWith("*")) {
		return pathname.startsWith(pattern.slice(0, -1));
	}
	return false;
}

function headersForPath(rules: HeaderRule[], pathname: string): Array<[string, string]> {
	const merged = new Map<string, string>();
	for (const rule of rules) {
		if (!matchesHeaderPattern(rule.pattern, pathname)) continue;
		for (const [name, value] of rule.headers) {
			merged.set(name, value);
		}
	}
	return Array.from(merged.entries());
}

function applyHeaders(headers: Headers, extra: Array<[string, string]>): Headers {
	for (const [name, value] of extra) {
		headers.set(name, value);
	}
	return headers;
}

const realRootCache = new Map<string, Promise<string>>();
function getRealRoot(baseDir: string): Promise<string> {
	let cached = realRootCache.get(baseDir);
	if (!cached) {
		cached = realpath(baseDir);
		realRootCache.set(baseDir, cached);
	}
	return cached;
}

function resolveSafeStaticPath(baseDir: string, requestPath: string): string | null {
	let decoded: string;
	try {
		decoded = decodeURIComponent(requestPath);
	} catch {
		return null;
	}
	if (decoded.includes("\0")) return null;
	const rel = decoded.replace(/^\/+/, "");
	if (rel.split(/[\\/]/).some((part) => part.startsWith("."))) return null;
	const root = resolve(baseDir);
	const candidate = resolve(root, rel);
	if (candidate !== root && !candidate.startsWith(`${root}${sep}`)) {
		return null;
	}
	return candidate;
}

async function resolveSafeFile(
	baseDir: string,
	requestPath: string,
): Promise<{ path: string; size: number; mtimeMs: number } | null> {
	const candidate = resolveSafeStaticPath(baseDir, requestPath);
	if (!candidate || basename(candidate).startsWith(".")) return null;
	try {
		const [realRoot, realCandidate, info] = await Promise.all([
			getRealRoot(baseDir),
			realpath(candidate),
			stat(candidate),
		]);
		if (!info.isFile()) return null;
		if (realCandidate !== realRoot && !realCandidate.startsWith(`${realRoot}${sep}`)) {
			return null;
		}
		return { path: realCandidate, size: info.size, mtimeMs: Math.trunc(info.mtimeMs) };
	} catch {
		return null;
	}
}

async function serveStaticFile(
	baseDir: string,
	requestPath: string,
	extraHeaders: Array<[string, string]>,
	method = "GET",
	contentType?: string,
): Promise<Response | null> {
	const resolved = await resolveSafeFile(baseDir, requestPath);
	if (!resolved) return null;
	const file = Bun.file(resolved.path);
	const headers = applyHeaders(new Headers(), extraHeaders);
	if (contentType) {
		headers.set("Content-Type", contentType);
	} else if (file.type) {
		headers.set("Content-Type", file.type);
	}
	return new Response(method === "HEAD" ? null : file, { headers });
}

function createLocalAudioBucket(baseDir: string): R2BucketLike {
	async function resolveAudioFile(key: string) {
		const resolved = await resolveSafeFile(baseDir, key);
		if (!resolved) return null;
		const file = Bun.file(resolved.path);
		const contentType = resolved.path.toLowerCase().endsWith(".mp3")
			? "audio/mpeg"
			: file.type || "application/octet-stream";
		const httpEtag = `"local-${resolved.size}-${resolved.mtimeMs}"`;
		return { file, size: resolved.size, contentType, httpEtag };
	}

	return {
		async head(key): Promise<R2ObjectBodyLike | null> {
			const entry = await resolveAudioFile(key);
			if (!entry) return null;
			return {
				size: entry.size,
				httpEtag: entry.httpEtag,
				httpMetadata: { contentType: entry.contentType },
			};
		},
		async get(key, options): Promise<R2ObjectBodyLike | null> {
			const entry = await resolveAudioFile(key);
			if (!entry) return null;
			const { file, size, contentType, httpEtag } = entry;
			const range = options?.range;
			if (!range) {
				return {
					size,
					httpEtag,
					httpMetadata: { contentType },
					body: file.stream(),
				};
			}

			const { offset, length } = clampByteRange(range, size);
			const body =
				length > 0
					? file.slice(offset, offset + length).stream()
					: new ReadableStream<Uint8Array>({
							start(controller) {
								controller.close();
							},
						});

			return {
				size,
				httpEtag,
				httpMetadata: { contentType },
				range: { offset, length },
				body,
			};
		},
	};
}

function createLocalEsvLoader(
	baseDir: string,
): (usfm: string, chapter: number) => Promise<VerseEntry[] | null> {
	return async (usfm: string, chapter: number): Promise<VerseEntry[] | null> => {
		const resolved = await resolveSafeFile(baseDir, `${usfm}.json`);
		if (!resolved) return null;
		const data = (await Bun.file(resolved.path).json()) as Partial<BookBibleData>;
		const verses = data.chapters?.[String(chapter)];
		return Array.isArray(verses) ? verses : null;
	};
}

function createSubtreeHandler(
	prefix: string,
	baseDir: string,
	headerRules: HeaderRule[],
): (req: Request) => Promise<Response> {
	return async (req: Request): Promise<Response> => {
		const pathname = new URL(req.url).pathname;
		const matchedHeaders = headersForPath(headerRules, pathname);
		if (req.method !== "GET" && req.method !== "HEAD") {
			const headers = applyHeaders(new Headers({ Allow: "GET, HEAD" }), matchedHeaders);
			return new Response("Method Not Allowed", { status: 405, headers });
		}
		const relPath = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : "";
		const res = await serveStaticFile(baseDir, relPath, matchedHeaders, req.method);
		return (
			res ??
			new Response(req.method === "HEAD" ? null : "Not Found", {
				status: 404,
				headers: applyHeaders(new Headers(), matchedHeaders),
			})
		);
	};
}

if (import.meta.main) {
	const isPreview = process.argv.includes("--preview");
	const useLiveEsv = process.env.USE_LIVE_ESV === "1";
	const hostname = process.env.HOST?.trim() || "127.0.0.1";
	const rawPort = process.env.PORT?.trim();
	const parsedPort = rawPort && /^\d+$/.test(rawPort) ? Number.parseInt(rawPort, 10) : Number.NaN;
	const port =
		Number.isInteger(parsedPort) && parsedPort >= 0 && parsedPort <= 65535
			? parsedPort
			: isPreview
				? 4173
				: 5173;
	const devVars = await loadDevVars();
	if (await isDirectory(AUDIO_CACHE_DIR)) {
		devVars.AUDIO_BUCKET = createLocalAudioBucket(AUDIO_CACHE_DIR);
	}
	const localEsvLoader =
		!isPreview && !useLiveEsv && (await isDirectory(LOCAL_ESV_DIR))
			? createLocalEsvLoader(LOCAL_ESV_DIR)
			: undefined;
	const workerApp = createApp(localEsvLoader ? { localEsvLoader } : undefined);

	if (isPreview) {
		const indexExists = await Bun.file(join(DIST_CLIENT_DIR, "index.html")).exists();
		if (!indexExists) {
			throw new Error(`Missing ${join(DIST_CLIENT_DIR, "index.html")}. Run 'bun run build' first.`);
		}
		const distHeadersPath = join(DIST_CLIENT_DIR, "_headers");
		const headersPath = (await Bun.file(distHeadersPath).exists())
			? distHeadersPath
			: join(PUBLIC_DIR, "_headers");
		const headerRules = await loadStaticHeaderRules(headersPath);
		const respondIndex = async (req: Request): Promise<Response> => {
			const pathname = new URL(req.url).pathname;
			const matchedHeaders = headersForPath(headerRules, pathname);
			if (req.method !== "GET" && req.method !== "HEAD") {
				return new Response("Method Not Allowed", {
					status: 405,
					headers: applyHeaders(new Headers({ Allow: "GET, HEAD" }), matchedHeaders),
				});
			}
			const res = await serveStaticFile(
				DIST_CLIENT_DIR,
				"/index.html",
				matchedHeaders,
				req.method,
				"text/html; charset=utf-8",
			);
			return (
				res ??
				new Response(req.method === "HEAD" ? null : "Not Found", {
					status: 404,
					headers: applyHeaders(new Headers(), matchedHeaders),
				})
			);
		};
		const server = Bun.serve({
			hostname,
			port,
			routes: {
				"/api/*": (req) => workerApp.fetch(req, devVars),
				"/assets/*": createSubtreeHandler("/assets/", join(DIST_CLIENT_DIR, "assets"), headerRules),
				"/data/*": createSubtreeHandler("/data/", join(DIST_CLIENT_DIR, "data"), headerRules),
				"/": respondIndex,
				"/index.html": respondIndex,
			},
			fetch: (req) =>
				new Response(req.method === "HEAD" ? null : "Not Found", {
					status: 404,
					headers: applyHeaders(
						new Headers(),
						headersForPath(headerRules, new URL(req.url).pathname),
					),
				}),
		});
		console.log(`Preview server running at ${server.url}`);
	} else {
		const { default: indexHtml } = await import("../index.html");
		const server = Bun.serve({
			hostname,
			port,
			development: {
				hmr: true,
				console: true,
			},
			routes: {
				"/api/*": (req) => workerApp.fetch(req, devVars),
				"/data/*": createSubtreeHandler("/data/", join(PUBLIC_DIR, "data"), []),
				"/": indexHtml,
			},
			fetch: () => new Response("Not Found", { status: 404 }),
		});
		console.log(`Dev server running at ${server.url}`);
	}
}
