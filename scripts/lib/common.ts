import { randomUUID } from "node:crypto";
import { accessSync, constants } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";

import { matchBooksByQuery } from "../../src/shared/books";
import type { BookMeta } from "../../src/shared/types";

export const ROOT_DIR = join(import.meta.dir, "..", "..");
export const CACHE_DIR = join(ROOT_DIR, ".cache");
export const KRV_AUDIO_REL_DIR = join(".cache", "krv-supertonic-audio");
export const KRV_TIMINGS_REL_DIR = join("public", "data", "timings", "krv-supertonic");
export const KRV_REPORT_REL_PATH = join(".cache", "krv-supertonic-report.json");
export const AUDIO_CACHE_DIR = join(ROOT_DIR, KRV_AUDIO_REL_DIR);

export interface CommandResult {
	exitCode: number;
	stdout: string;
	stderr: string;
}

export interface CommandRunner {
	which(bin: string): string | null;
	run(
		cmd: string,
		args: string[],
		opts?: { cwd?: string; env?: Record<string, string | undefined> },
	): Promise<CommandResult>;
	runStreaming(
		cmd: string,
		args: string[],
		opts?: {
			cwd?: string;
			env?: Record<string, string | undefined>;
			onChild?: (kill: () => void) => void;
			logPrefix?: string;
		},
	): Promise<{ exitCode: number }>;
}

export function expandLocalHome(rawPath: string, homeDir = homedir()): string {
	if (rawPath === "~") return homeDir;
	if (rawPath.startsWith("~/")) return join(homeDir, rawPath.slice(2));
	return rawPath;
}

export function parseCommaList(raw: string): string[] {
	return raw
		.split(",")
		.map((part) => part.trim())
		.filter(Boolean);
}

/** Resolve a single book token (USFM, English, Korean, alias, or unambiguous prefix). */
export function resolveBookToken(rawToken: string): BookMeta {
	if (!rawToken.trim()) {
		throw new Error("Empty book identifier.");
	}
	const matches = matchBooksByQuery(rawToken);
	if (matches.length === 1) return matches[0];
	if (matches.length > 1) {
		const preview = matches
			.slice(0, 5)
			.map((b) => `${b.usfm} (${b.en})`)
			.join(", ");
		const suffix = matches.length > 5 ? ", ..." : "";
		throw new Error(`Ambiguous book identifier "${rawToken}" (matches: ${preview}${suffix})`);
	}
	throw new Error(`Unknown book identifier: "${rawToken}"`);
}

/** Parse repeatable or comma-separated `--book` / `--books` tokens into unique `BookMeta` entries. */
export function resolveBookList(rawValues: readonly string[]): BookMeta[] {
	const seen = new Set<string>();
	const resolved: BookMeta[] = [];
	for (const raw of rawValues) {
		for (const token of parseCommaList(raw)) {
			const book = resolveBookToken(token);
			if (!seen.has(book.usfm)) {
				seen.add(book.usfm);
				resolved.push(book);
			}
		}
	}
	if (resolved.length === 0) {
		throw new Error("Expected at least one book identifier after --book / --books.");
	}
	return resolved;
}

function stripOptionalQuotes(value: string): string {
	if (
		(value.startsWith('"') && value.endsWith('"')) ||
		(value.startsWith("'") && value.endsWith("'"))
	) {
		return value.slice(1, -1);
	}
	return value;
}

export async function loadDevVarsRecord(devVarsPath: string): Promise<Record<string, string>> {
	const file = Bun.file(devVarsPath);
	if (!(await file.exists())) return {};
	const bindings: Record<string, string> = {};
	for (const line of (await file.text()).split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith("#")) continue;
		const normalized = trimmed.startsWith("export ") ? trimmed.slice(7).trim() : trimmed;
		const eqIdx = normalized.indexOf("=");
		if (eqIdx <= 0) continue;
		const key = normalized.slice(0, eqIdx).trim();
		if (key) bindings[key] = stripOptionalQuotes(normalized.slice(eqIdx + 1).trim());
	}
	return bindings;
}

export function parseNumberInRange(
	raw: string,
	flag: string,
	min: number,
	max: number,
	isInt: boolean,
): number {
	const trimmed = raw.trim();
	const valid = isInt ? /^\d+$/.test(trimmed) : /^-?\d+(?:\.\d+)?$/.test(trimmed);
	if (!valid) throw new Error(`Invalid value for ${flag}: "${raw}"`);
	const parsed = isInt ? Number.parseInt(trimmed, 10) : Number.parseFloat(trimmed);
	if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
		throw new Error(`Out-of-range value for ${flag}: ${parsed} (expected ${min}..${max})`);
	}
	return parsed;
}

export async function atomicWriteFile(
	path: string,
	data: string | Uint8Array | ArrayBuffer | ReturnType<typeof Bun.file>,
): Promise<void> {
	await mkdir(dirname(path), { recursive: true });
	const tmpPath = `${path}.${process.pid}.${randomUUID()}.tmp`;
	try {
		await Bun.write(tmpPath, data);
		await rename(tmpPath, path);
	} catch (err) {
		await rm(tmpPath, { force: true }).catch(() => {});
		throw err;
	}
}

export function atomicWriteJson(path: string, data: unknown, pretty = false): Promise<void> {
	const body = pretty ? `${JSON.stringify(data, null, 2)}\n` : JSON.stringify(data);
	return atomicWriteFile(path, body);
}

export async function readJsonIfExists<T>(path: string): Promise<T | null> {
	try {
		return (await Bun.file(path).json()) as T;
	} catch {
		return null;
	}
}

export function createSerialLock(): <T>(fn: () => Promise<T>) => Promise<T> {
	let chain: Promise<void> = Promise.resolve();
	return async <T>(fn: () => Promise<T>): Promise<T> => {
		const prev = chain;
		let release!: () => void;
		chain = new Promise<void>((res) => {
			release = res;
		});
		await prev;
		try {
			return await fn();
		} finally {
			release();
		}
	};
}

export async function pathExists(path: string): Promise<boolean> {
	try {
		await stat(path);
		return true;
	} catch (err) {
		if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return false;
		throw err;
	}
}

export async function isDirectory(path: string): Promise<boolean> {
	try {
		return (await stat(path)).isDirectory();
	} catch {
		return false;
	}
}

export async function isFileNonEmpty(path: string, minBytes = 1): Promise<boolean> {
	try {
		const info = await stat(path);
		return info.isFile() && info.size >= minBytes;
	} catch {
		return false;
	}
}

export function createDefaultCommandRunner(): CommandRunner {
	return {
		which: (bin) => Bun.which(bin),
		async run(cmd, args, opts) {
			const proc = Bun.spawn([cmd, ...args], {
				cwd: opts?.cwd,
				env: opts?.env ? { ...process.env, ...opts.env } : process.env,
				stdin: "ignore",
				stdout: "pipe",
				stderr: "pipe",
			});
			const [stdout, stderr, exitCode] = await Promise.all([
				new Response(proc.stdout).text(),
				new Response(proc.stderr).text(),
				proc.exited,
			]);
			return { exitCode, stdout, stderr };
		},
		async runStreaming(cmd, args, opts) {
			const prefix = opts?.logPrefix;
			const proc = Bun.spawn([cmd, ...args], {
				cwd: opts?.cwd,
				env: opts?.env ? { ...process.env, ...opts.env } : process.env,
				stdin: "ignore",
				stdout: prefix ? "pipe" : "inherit",
				stderr: prefix ? "pipe" : "inherit",
			});
			opts?.onChild?.(() => {
				try {
					proc.kill("SIGTERM");
				} catch {
					/* process may already have exited */
				}
			});
			if (prefix && proc.stdout && proc.stderr) {
				const pump = async (
					stream: ReadableStream<Uint8Array>,
					target: NodeJS.WriteStream,
				): Promise<void> => {
					const reader = stream.getReader();
					const decoder = new TextDecoder();
					let carry = "";
					try {
						while (true) {
							const { value, done } = await reader.read();
							if (done) break;
							carry += decoder.decode(value, { stream: true });
							const lines = carry.split(/\r?\n/);
							carry = lines.pop() ?? "";
							for (const line of lines) {
								if (line.length > 0) target.write(`${prefix}${line}\n`);
							}
						}
						carry += decoder.decode();
						if (carry.length > 0) target.write(`${prefix}${carry}\n`);
					} finally {
						reader.releaseLock();
					}
				};
				const [exitCode] = await Promise.all([
					proc.exited,
					pump(proc.stdout, process.stdout),
					pump(proc.stderr, process.stderr),
				]);
				return { exitCode };
			}
			return { exitCode: await proc.exited };
		},
	};
}

export function resolveExecutable(
	runner: CommandRunner,
	name: string,
	fallbacks: readonly string[],
): string | null {
	const found = runner.which(name);
	if (found) return found;
	for (const candidate of fallbacks) {
		try {
			const expanded = expandLocalHome(candidate);
			accessSync(expanded, constants.X_OK);
			return expanded;
		} catch {
			/* candidate missing or not executable */
		}
	}
	return null;
}

export function resolveUvBinary(runner: CommandRunner): string | null {
	return resolveExecutable(runner, "uv", [
		"/opt/homebrew/bin/uv",
		"~/.local/bin/uv",
		"/usr/local/bin/uv",
	]);
}

export async function resolveBunxInvocation(
	runner: CommandRunner,
): Promise<{ bin: string; prefixArgs: string[]; env: Record<string, string> }> {
	const bunDir = dirname(process.execPath);
	const currentPath = process.env.PATH ?? "";
	const pathWithBun = currentPath.split(delimiter).includes(bunDir)
		? currentPath
		: `${bunDir}${delimiter}${currentPath}`;
	const bunxInSameDir = join(bunDir, "bunx");
	const bunxBin =
		runner.which("bunx") ?? ((await Bun.file(bunxInSameDir).exists()) ? bunxInSameDir : "");
	return {
		bin: bunxBin || process.execPath,
		prefixArgs: bunxBin ? [] : ["x"],
		env: { PATH: pathWithBun },
	};
}
