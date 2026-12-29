import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import {
	type CommandResult,
	type CommandRunner,
	isFileNonEmpty,
	parseCommaList,
	resolveExecutable,
} from "./common";
import { type RemoteOptions, THUNDER_VM_SPEC } from "./tts-plan";

export interface ThunderInstanceInfo {
	id: string;
	uuid?: string;
	name?: string;
	status: string;
	gpuType?: string;
	ip?: string;
	port?: number;
}

export interface SshEndpoint {
	target: string;
	port?: number;
	keyPath?: string;
}

export interface RemoteHardwareProbe {
	os: string;
	arch: string;
	cpuCount: number;
	gpuName?: string;
	cudaMajor?: number;
	hasNvidiaGpu: boolean;
	hasRsync: boolean;
}

export interface RemoteSession {
	endpoint: SshEndpoint;
	exec(script: string): Promise<CommandResult>;
	execStreaming(
		script: string,
		opts?: { onChild?: (kill: () => void) => void; logPrefix?: string },
	): Promise<{ exitCode: number }>;
	probe(): Promise<RemoteHardwareProbe>;
	uploadDir(localDir: string, remoteDir: string): Promise<void>;
	downloadDir(remoteDir: string, localDir: string, opts?: { compress?: boolean }): Promise<void>;
}

const TERMINAL_FAILED_STATUSES = new Set(["FAILED", "ERROR", "DELETED", "TERMINATED"]);
const SAFE_INSTANCE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
const SAFE_UUID_RE = /^[a-zA-Z0-9-]+$/;
const SAFE_HOST_RE = /^[a-zA-Z0-9][a-zA-Z0-9.:-]*$/;
const FRESH_VM_SSH_MAX_ATTEMPTS = 12;
const RSYNC_MAX_ATTEMPTS = 3;

export function quotePosix(value: string): string {
	return `'${value.replace(/'/g, `'"'"'`)}'`;
}

export function remoteDirBashExpr(remotePath: string): string {
	if (remotePath === "~") return `"$HOME"`;
	if (remotePath.startsWith("~/")) return `"$HOME"/${quotePosix(remotePath.slice(2))}`;
	return quotePosix(remotePath);
}

export function remoteDirTransferPath(remotePath: string): string {
	if (remotePath === "~") return ".";
	if (remotePath.startsWith("~/")) return remotePath.slice(2);
	return remotePath;
}

function asOptionalString(value: unknown): string | undefined {
	if (typeof value === "string" && value.trim()) return value.trim();
	if (typeof value === "number" && Number.isFinite(value)) return String(value);
	return undefined;
}

function asOptionalPort(value: unknown): number | undefined {
	if (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 65535) {
		return value;
	}
	if (typeof value === "string" && /^\d+$/.test(value.trim())) {
		const p = Number.parseInt(value.trim(), 10);
		if (p >= 1 && p <= 65535) return p;
	}
	return undefined;
}

function extractJsonValue(rawText: string): unknown {
	const trimmed = rawText.trim();
	if (!trimmed) throw new Error("Empty JSON output from tnr CLI.");
	try {
		return JSON.parse(trimmed);
	} catch {
		const candidates = [trimmed.indexOf("["), trimmed.indexOf("{")]
			.filter((idx) => idx >= 0)
			.sort((a, b) => a - b);
		for (const idx of candidates) {
			try {
				return JSON.parse(trimmed.slice(idx));
			} catch {
				/* try next JSON start offset */
			}
		}
		throw new Error(`Failed to parse JSON output from tnr CLI: ${trimmed.slice(0, 200)}`);
	}
}

function normalizeThunderRecord(raw: Record<string, unknown>): ThunderInstanceInfo {
	const id = asOptionalString(raw.id) ?? asOptionalString(raw.index) ?? asOptionalString(raw.uuid);
	if (!id) throw new Error("Thunder instance record is missing an id, index, or uuid field.");
	if (!SAFE_INSTANCE_ID_RE.test(id)) throw new Error(`Unsafe Thunder instance ID: "${id}"`);
	const rawUuid = asOptionalString(raw.uuid);
	return {
		id,
		uuid: rawUuid && SAFE_UUID_RE.test(rawUuid) ? rawUuid : undefined,
		name: asOptionalString(raw.name),
		status: (asOptionalString(raw.status) ?? "UNKNOWN").toUpperCase(),
		gpuType: asOptionalString(raw.gpuType ?? raw.gpu_type ?? raw.gpu),
		ip: asOptionalString(raw.ip ?? raw.address ?? raw.host),
		port: asOptionalPort(raw.port ?? raw.sshPort ?? raw.ssh_port),
	};
}

export function parseThunderStatusOutput(stdout: string): ThunderInstanceInfo[] {
	const parsed = extractJsonValue(stdout);
	const list = Array.isArray(parsed)
		? parsed
		: parsed &&
			  typeof parsed === "object" &&
			  Array.isArray((parsed as { instances?: unknown }).instances)
			? (parsed as { instances: unknown[] }).instances
			: null;
	if (!list) throw new Error("Unexpected JSON shape from `tnr --json status --no-wait`.");
	return list
		.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
		.map(normalizeThunderRecord);
}

export function requireTnrBinary(runner: CommandRunner): string {
	const tnrBin = resolveExecutable(runner, "tnr", [
		"/usr/local/bin/tnr",
		"/opt/homebrew/bin/tnr",
		"~/.local/bin/tnr",
	]);
	if (!tnrBin) {
		throw new Error(
			"Thunder Compute CLI (`tnr`) not found in PATH.\n" +
				"Install it with `brew tap Thunder-Compute/tnr && brew install tnr` and run `tnr login`.",
		);
	}
	return tnrBin;
}

export function buildTnrCreateArgs(): string[] {
	return [
		"--json",
		"-y",
		"create",
		"--mode",
		THUNDER_VM_SPEC.mode,
		"--gpu",
		THUNDER_VM_SPEC.gpu,
		"--vcpus",
		String(THUNDER_VM_SPEC.vcpus),
		"--template",
		THUNDER_VM_SPEC.template,
		"--disk-size-gb",
		String(THUNDER_VM_SPEC.diskSizeGb),
	];
}

function findMatchingInstance(
	instances: readonly ThunderInstanceInfo[],
	selector: string,
): ThunderInstanceInfo | undefined {
	const lower = selector.trim().toLowerCase();
	return instances.find(
		(inst) =>
			inst.id.toLowerCase() === lower ||
			inst.uuid?.toLowerCase() === lower ||
			inst.name?.toLowerCase() === lower,
	);
}

export async function persistCreatedThunderKey(
	rawCreateStdout: string,
	homeDir = homedir(),
): Promise<{ uuid?: string; id?: string }> {
	try {
		const parsed = extractJsonValue(rawCreateStdout) as {
			uuid?: unknown;
			identifier?: unknown;
			id?: unknown;
			key?: unknown;
		} | null;
		const rawUuid = typeof parsed?.uuid === "string" ? parsed.uuid.trim() : "";
		const uuid = SAFE_UUID_RE.test(rawUuid) ? rawUuid : undefined;
		const rawId = parsed?.identifier ?? parsed?.id;
		const idStr =
			typeof rawId === "number" || typeof rawId === "string" ? String(rawId).trim() : "";
		const id = idStr && SAFE_INSTANCE_ID_RE.test(idStr) ? idStr : undefined;
		if (uuid && typeof parsed?.key === "string" && parsed.key.includes("PRIVATE KEY")) {
			const keysDir = join(homeDir, ".thunder", "keys");
			await mkdir(keysDir, { recursive: true, mode: 0o700 });
			const keyPath = join(keysDir, uuid);
			const keyBody = parsed.key.endsWith("\n") ? parsed.key : `${parsed.key}\n`;
			try {
				await writeFile(keyPath, keyBody, { mode: 0o600 });
				await chmod(keyPath, 0o600);
			} catch (err) {
				console.warn(
					`Warning: could not persist SSH key to ${keyPath}: ${err instanceof Error ? err.message : String(err)}`,
				);
			}
		}
		return { uuid, id };
	} catch {
		return {};
	}
}

async function fetchThunderInstances(
	tnrBin: string,
	runner: CommandRunner,
): Promise<ThunderInstanceInfo[]> {
	const res = await runner.run(tnrBin, ["--json", "status", "--no-wait"]);
	if (res.exitCode !== 0) {
		const msg = res.stderr.trim() || res.stdout.trim();
		throw new Error(
			`\`tnr --json status --no-wait\` failed (exit ${res.exitCode}): ${msg}\nRun \`tnr login\` if you are not signed in.`,
		);
	}
	return parseThunderStatusOutput(res.stdout);
}

async function waitForThunderInstancesRunning(
	tnrBin: string,
	initialTargets: ThunderInstanceInfo[],
	runner: CommandRunner,
	isInterrupted?: () => boolean,
): Promise<ThunderInstanceInfo[]> {
	let targets = [...initialTargets];
	const deadline = Date.now() + 240_000;
	while (targets.some((t) => t.status !== "RUNNING" || !t.ip) && Date.now() < deadline) {
		if (isInterrupted?.()) {
			throw new Error("Interrupted while waiting for Thunder instance(s) to start.");
		}
		const failed = targets.filter((t) => TERMINAL_FAILED_STATUSES.has(t.status));
		if (failed.length > 0) {
			const summary = failed.map((t) => `${t.id}(${t.status})`).join(", ");
			throw new Error(`Thunder instance(s) entered terminal failure state: ${summary}`);
		}
		const pending = targets
			.filter((t) => t.status !== "RUNNING" || !t.ip)
			.map((t) => `${t.id}(${t.status})`)
			.join(", ");
		console.log(`Waiting for Thunder instance(s) to become RUNNING: ${pending}...`);
		await Bun.sleep(4_000);
		const latest = await fetchThunderInstances(tnrBin, runner);
		const vanished: string[] = [];
		targets = targets.map((t) => {
			const match =
				(t.uuid ? findMatchingInstance(latest, t.uuid) : undefined) ??
				findMatchingInstance(latest, t.id);
			if (!match) vanished.push(t.id);
			return match ?? t;
		});
		if (vanished.length > 0) {
			throw new Error(
				`Thunder instance(s) disappeared from \`tnr status\`: ${vanished.join(", ")}`,
			);
		}
	}

	const unready = targets.filter((t) => t.status !== "RUNNING" || !t.ip);
	if (unready.length > 0) {
		const summary = unready
			.map((t) => `${t.id} (status=${t.status}, ip=${t.ip ?? "none"})`)
			.join(", ");
		throw new Error(`Thunder instance(s) did not become ready in time: ${summary}.`);
	}
	return targets;
}

export async function deleteThunderInstance(
	tnrBin: string,
	instanceId: string,
	runner: CommandRunner,
	reason = "auto-cleanup",
): Promise<boolean> {
	if (!SAFE_INSTANCE_ID_RE.test(instanceId)) {
		throw new Error(`Invalid Thunder instance ID: "${instanceId}"`);
	}
	console.log(`Deleting Thunder Compute instance ${instanceId} (${reason})...`);
	const delRes = await runner.run(tnrBin, ["--json", "-y", "delete", instanceId]);
	if (delRes.exitCode !== 0) {
		console.error(
			`Warning: \`tnr delete ${instanceId}\` failed: ${delRes.stderr.trim() || delRes.stdout.trim()}`,
		);
		return false;
	}
	return true;
}

async function cleanupPartialCreatedVms(
	tnrBin: string,
	hints: ReadonlyArray<{ uuid?: string; id?: string }>,
	preExistingKeys: ReadonlySet<string>,
	keepVms: boolean,
	runner: CommandRunner,
): Promise<string[]> {
	const unresolved: string[] = [];
	const toDeleteIds: string[] = [];
	try {
		const latest = await fetchThunderInstances(tnrBin, runner);
		const matchedKeys = new Set<string>();
		for (const hint of hints) {
			const match =
				(hint.uuid ? findMatchingInstance(latest, hint.uuid) : undefined) ??
				(hint.id ? findMatchingInstance(latest, hint.id) : undefined) ??
				latest.find((inst) => {
					const key = inst.uuid || inst.id;
					return !preExistingKeys.has(key) && !matchedKeys.has(key);
				});
			if (match) {
				matchedKeys.add(match.uuid || match.id);
				toDeleteIds.push(match.id);
			} else if (hint.id || hint.uuid) {
				unresolved.push(hint.id ?? hint.uuid ?? "unknown");
			}
		}
	} catch {
		for (const hint of hints) {
			if (hint.id) toDeleteIds.push(hint.id);
			else if (hint.uuid) unresolved.push(hint.uuid);
		}
	}

	if (keepVms) return [...toDeleteIds, ...unresolved];

	const remaining: string[] = [...unresolved];
	for (const id of toDeleteIds) {
		const deleted = await deleteThunderInstance(tnrBin, id, runner, "cleanup after create error");
		if (!deleted) remaining.push(id);
	}
	return remaining;
}

export async function resolveThunderInstances(
	tnrBin: string,
	remote: RemoteOptions,
	neededCount: number,
	runner: CommandRunner,
	hooks?: {
		isInterrupted?: () => boolean;
		homeDir?: string;
	},
): Promise<{ instances: ThunderInstanceInfo[]; createdIds: Set<string> }> {
	let instances = await fetchThunderInstances(tnrBin, runner);
	const explicitSelectors = remote.thunder ? parseCommaList(remote.thunder) : [];
	const selected: ThunderInstanceInfo[] = [];
	const seenKeys = new Set<string>();
	const createdIds = new Set<string>();
	const instanceKey = (inst: ThunderInstanceInfo) => inst.uuid || inst.id;

	for (const selector of explicitSelectors) {
		const match = findMatchingInstance(instances, selector);
		if (!match) {
			const available = instances
				.map((i) => `${i.id} (${i.status}${i.gpuType ? `, ${i.gpuType}` : ""})`)
				.join(", ");
			throw new Error(
				`Thunder instance "${selector}" not found. Available: ${available || "none"}`,
			);
		}
		const key = instanceKey(match);
		if (seenKeys.has(key)) {
			throw new Error(`Duplicate Thunder instance "${selector}" in --thunder list.`);
		}
		seenKeys.add(key);
		selected.push(match);
	}

	const shortfall = neededCount - selected.length;
	const createdHints: Array<{ uuid?: string; id?: string }> = [];
	const preExistingKeys = new Set(instances.map(instanceKey));

	try {
		if (shortfall > 0) {
			if (remote.create) {
				const args = buildTnrCreateArgs();
				for (let i = 0; i < shortfall; i++) {
					if (hooks?.isInterrupted?.()) {
						throw new Error("Interrupted before provisioning remaining Thunder VM(s).");
					}
					const label = shortfall > 1 ? `shard VM ${i + 1}/${shortfall}` : "instance";
					console.log(`Provisioning Thunder Compute ${label}: tnr ${args.join(" ")}`);
					const res = await runner.run(tnrBin, args);
					if (res.exitCode !== 0) {
						const errDetail = res.stderr.trim() || res.stdout.trim();
						throw new Error(
							`\`tnr create\` failed for ${label} (exit ${res.exitCode}): ${errDetail}`,
						);
					}
					createdHints.push(await persistCreatedThunderKey(res.stdout, hooks?.homeDir));
				}

				instances = await fetchThunderInstances(tnrBin, runner);
				for (const hint of createdHints) {
					const match =
						(hint.uuid ? findMatchingInstance(instances, hint.uuid) : undefined) ??
						(hint.id ? findMatchingInstance(instances, hint.id) : undefined) ??
						instances.find(
							(inst) => !preExistingKeys.has(instanceKey(inst)) && !seenKeys.has(instanceKey(inst)),
						);
					if (!match) {
						throw new Error(
							"Created a Thunder instance via `tnr create`, but could not locate it in `tnr --json status --no-wait`.",
						);
					}
					seenKeys.add(instanceKey(match));
					createdIds.add(match.id);
					selected.push(match);
				}
			} else if (explicitSelectors.length === 0) {
				const running = instances.filter((i) => i.status === "RUNNING");
				if (running.length === neededCount) {
					for (const inst of running) {
						seenKeys.add(instanceKey(inst));
						selected.push(inst);
					}
					console.log(
						neededCount === 1
							? `Auto-selected Thunder instance ${running[0].id} (${running[0].gpuType ?? "GPU"}, ${running[0].status}).`
							: `Auto-selected ${running.length} running Thunder instance(s): ${running.map((i) => i.id).join(", ")}.`,
					);
				} else if (neededCount === 1 && instances.length === 1) {
					selected.push(instances[0]);
				} else if (instances.length === 0) {
					throw new Error(
						"No Thunder Compute instances found (`tnr --json status --no-wait` returned []). Pass `--create` to auto-provision.",
					);
				} else {
					const available = instances.map((i) => `${i.id} (${i.status})`).join(", ");
					throw new Error(
						neededCount === 1
							? `Multiple Thunder instances found (${available}). Specify one with --thunder <id> or set THUNDER_INSTANCE in .dev.vars.`
							: `${neededCount} Thunder shard(s) needed, found ${running.length} running (${available}). Pass --create or --thunder id1,id2,...`,
					);
				}
			} else {
				throw new Error(
					`Specified ${explicitSelectors.length} --thunder instance(s), but ${neededCount} shard(s) needed. Pass --create to provision the remaining ${shortfall} VM(s).`,
				);
			}
		}

		const ready = await waitForThunderInstancesRunning(
			tnrBin,
			selected,
			runner,
			hooks?.isInterrupted,
		);
		return { instances: ready, createdIds };
	} catch (err) {
		if (createdHints.length > 0) {
			const remaining = await cleanupPartialCreatedVms(
				tnrBin,
				createdHints,
				preExistingKeys,
				remote.keepVms,
				runner,
			);
			if (remaining.length > 0 && err instanceof Error) {
				err.message += ` Remaining VM(s) to check/delete: ${remaining.join(", ")} (\`tnr --json status --no-wait\`).`;
			}
		}
		throw err;
	}
}

function buildSshBaseArgs(endpoint: SshEndpoint, controlPath?: string): string[] {
	// Ephemeral known-hosts avoids host-key mismatch errors when Thunder recycles dynamic IPs.
	const args: string[] = [
		"-o",
		"BatchMode=yes",
		"-o",
		"StrictHostKeyChecking=no",
		"-o",
		"UserKnownHostsFile=/dev/null",
		"-o",
		"LogLevel=ERROR",
		"-o",
		"ServerAliveInterval=30",
		"-o",
		"ServerAliveCountMax=6",
		"-o",
		"ConnectTimeout=15",
	];
	if (controlPath) args.push("-o", `ControlPath=${controlPath}`);
	if (endpoint.port !== undefined) args.push("-p", String(endpoint.port));
	if (endpoint.keyPath) args.push("-i", endpoint.keyPath, "-o", "IdentitiesOnly=yes");
	return args;
}

export function buildRsyncRshCommand(endpoint: SshEndpoint, controlPath?: string): string {
	return ["ssh", ...buildSshBaseArgs(endpoint, controlPath)].map(quotePosix).join(" ");
}

export async function resolveThunderEndpoint(
	instance: ThunderInstanceInfo,
	homeDir = homedir(),
): Promise<SshEndpoint> {
	if (!instance.ip) {
		throw new Error(
			`Could not resolve IP address for Thunder instance ${instance.id}. Run \`tnr connect ${instance.id}\` first.`,
		);
	}
	if (!SAFE_HOST_RE.test(instance.ip)) {
		throw new Error(`Unsafe host address reported for Thunder instance ${instance.id}`);
	}

	const keyCandidates: string[] = [];
	if (instance.uuid && SAFE_UUID_RE.test(instance.uuid)) {
		keyCandidates.push(join(homeDir, ".thunder", "keys", instance.uuid));
	}
	keyCandidates.push(join(homeDir, ".ssh", "id_ed25519"), join(homeDir, ".ssh", "id_rsa"));

	let keyPath: string | undefined;
	for (const candidate of keyCandidates) {
		if (await isFileNonEmpty(candidate)) {
			keyPath = candidate;
			break;
		}
	}

	return { target: `ubuntu@${instance.ip}`, port: instance.port, keyPath };
}

export function parseProbeOutput(stdout: string): RemoteHardwareProbe {
	const map = new Map<string, string>();
	for (const line of stdout.split(/\r?\n/)) {
		const eqIdx = line.indexOf("=");
		if (eqIdx <= 0) continue;
		map.set(line.slice(0, eqIdx).trim(), line.slice(eqIdx + 1).trim());
	}
	const cudaMatch = /(\d+)\./.exec(map.get("CUDA_VER") ?? "");
	const cpuRaw = map.get("CPUS") ?? "1";
	const cpuCount = /^\d+$/.test(cpuRaw) ? Math.max(1, Number.parseInt(cpuRaw, 10)) : 1;
	const gpuName = map.get("GPU") || undefined;
	return {
		os: map.get("OS") || "Linux",
		arch: map.get("ARCH") || "x86_64",
		cpuCount,
		gpuName,
		cudaMajor: cudaMatch ? Number.parseInt(cudaMatch[1], 10) : undefined,
		hasNvidiaGpu: Boolean(gpuName),
		hasRsync: map.get("HAS_RSYNC") === "1",
	};
}

export function selectOnnxGpuSpec(cudaMajor?: number): string {
	// ONNX Runtime >=1.27 targets CUDA 13; <=1.26 targets CUDA 12 (Thunder cuda12-8/cuda12-9).
	if (cudaMajor !== undefined && cudaMajor >= 13) return "onnxruntime-gpu[cuda,cudnn]>=1.27.0";
	return "onnxruntime-gpu[cuda,cudnn]>=1.24.0,<1.27";
}

async function openSshControlMasterWithRetry(
	runner: CommandRunner,
	endpoint: SshEndpoint,
	controlPath: string,
	instanceId: string,
	maxAttempts: number,
	logPrefix: string,
): Promise<void> {
	let lastErr = "";
	for (let attempt = 1; attempt <= maxAttempts; attempt++) {
		const masterRes = await runner.run("ssh", [
			...buildSshBaseArgs(endpoint),
			"-M",
			"-N",
			"-f",
			"-o",
			`ControlPath=${controlPath}`,
			"-o",
			"ControlPersist=60",
			endpoint.target,
		]);
		if (masterRes.exitCode === 0) return;
		lastErr = masterRes.stderr.trim() || masterRes.stdout.trim();
		const retryable =
			attempt < maxAttempts &&
			/Connection refused|Connection closed|Operation timed out|Connection reset/i.test(lastErr);
		if (!retryable) break;
		console.log(
			`${logPrefix}SSH not ready yet on ${endpoint.target} (attempt ${attempt}/${maxAttempts}), retrying in 4s...`,
		);
		await Bun.sleep(4_000);
	}
	throw new Error(
		`${logPrefix}Failed to establish SSH connection to ${endpoint.target}: ${lastErr}. ` +
			`If needed, run \`tnr connect ${instanceId}\` once or attach your SSH key via \`tnr ssh-keys add\`.`,
	);
}

async function runRsyncWithRetry(
	runner: CommandRunner,
	args: string[],
	label: string,
): Promise<void> {
	let lastErr = "";
	for (let attempt = 1; attempt <= RSYNC_MAX_ATTEMPTS; attempt++) {
		const res = await runner.run("rsync", args);
		if (res.exitCode === 0) return;
		lastErr = res.stderr.trim() || res.stdout.trim();
		if (attempt < RSYNC_MAX_ATTEMPTS) await Bun.sleep(attempt * 1_500);
	}
	throw new Error(`${label} failed after ${RSYNC_MAX_ATTEMPTS} attempts: ${lastErr}`);
}

const PROBE_SCRIPT = `
set -e
echo "OS=$(uname -s)"
echo "ARCH=$(uname -m)"
echo "CPUS=$(nproc 2>/dev/null || getconf _NPROCESSORS_ONLN || echo 1)"
if command -v nvidia-smi >/dev/null 2>&1; then
  GPU_LINE=$(nvidia-smi --query-gpu=name,memory.total --format=csv,noheader 2>/dev/null | head -n1 || true)
  CUDA_LINE=$(nvidia-smi 2>/dev/null | sed -n 's/.*CUDA[^:]*Version: *\\([0-9][0-9.]*\\).*/\\1/p' | head -n1 || true)
  echo "GPU=$GPU_LINE"
  echo "CUDA_VER=$CUDA_LINE"
else
  echo "GPU="
  echo "CUDA_VER="
fi
echo "HAS_RSYNC=$(command -v rsync >/dev/null 2>&1 && echo 1 || echo 0)"
`;

export async function withRemoteSession<T>(
	params: {
		runner: CommandRunner;
		endpoint: SshEndpoint;
		instanceId: string;
		freshVm: boolean;
		logPrefix?: string;
	},
	fn: (session: RemoteSession) => Promise<T>,
): Promise<T> {
	const { runner, endpoint, instanceId, freshVm, logPrefix = "" } = params;
	// Short socket path under /tmp to stay well within macOS 104-byte Unix socket limit.
	const socketParent = await mkdtemp("/tmp/l2r-ssh-");
	const controlPath = join(socketParent, "cm");
	let controlOpen = false;

	const sshExec = (script: string) =>
		runner.run("ssh", [
			...buildSshBaseArgs(endpoint, controlPath),
			endpoint.target,
			`bash -c ${quotePosix(script)}`,
		]);

	const session: RemoteSession = {
		endpoint,
		exec: sshExec,
		execStreaming(script, opts) {
			return runner.runStreaming(
				"ssh",
				[
					...buildSshBaseArgs(endpoint, controlPath),
					endpoint.target,
					`bash -c ${quotePosix(script)}`,
				],
				opts,
			);
		},
		async probe() {
			const res = await sshExec(PROBE_SCRIPT);
			if (res.exitCode !== 0) {
				throw new Error(
					`SSH probe failed for ${endpoint.target} (exit ${res.exitCode}): ${res.stderr.trim() || res.stdout.trim()}`,
				);
			}
			const hw = parseProbeOutput(res.stdout);
			if (!hw.hasRsync) {
				throw new Error(`Remote host ${endpoint.target} does not have rsync installed.`);
			}
			return hw;
		},
		async uploadDir(localDir, remoteDir) {
			const rsh = buildRsyncRshCommand(endpoint, controlPath);
			const dest = `${endpoint.target}:${remoteDirTransferPath(remoteDir)}/`;
			await runRsyncWithRetry(
				runner,
				["-az", "-s", "--no-links", "-e", rsh, `${localDir}/`, dest],
				"rsync upload",
			);
		},
		async downloadDir(remoteDir, localDir, opts) {
			await mkdir(localDir, { recursive: true });
			const remoteExpr = remoteDirBashExpr(remoteDir);
			const existsCheck = await sshExec(`[ -d ${remoteExpr} ] && echo PRESENT || echo MISSING`);
			if (existsCheck.exitCode === 0 && existsCheck.stdout.trim() === "MISSING") return;
			const compress = opts?.compress ?? true;
			const rsh = buildRsyncRshCommand(endpoint, controlPath);
			const src = `${endpoint.target}:${remoteDirTransferPath(remoteDir)}/`;
			await runRsyncWithRetry(
				runner,
				[compress ? "-az" : "-a", "-s", "--no-links", "--partial", "-e", rsh, src, `${localDir}/`],
				`rsync download for ${remoteDir}`,
			);
		},
	};

	try {
		console.log(
			`${logPrefix}Opening SSH ControlMaster to ${endpoint.target}${endpoint.port ? `:${endpoint.port}` : ""}...`,
		);
		await openSshControlMasterWithRetry(
			runner,
			endpoint,
			controlPath,
			instanceId,
			freshVm ? FRESH_VM_SSH_MAX_ATTEMPTS : 1,
			logPrefix,
		);
		controlOpen = true;
		return await fn(session);
	} finally {
		if (controlOpen) {
			await runner
				.run("ssh", ["-o", `ControlPath=${controlPath}`, "-O", "exit", endpoint.target])
				.catch(() => {});
		}
		await rm(socketParent, { recursive: true, force: true }).catch(() => {});
	}
}
