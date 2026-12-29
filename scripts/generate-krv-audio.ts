import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";

import {
	atomicWriteJson,
	type CommandRunner,
	createDefaultCommandRunner,
	loadDevVarsRecord,
	resolveUvBinary,
	ROOT_DIR,
} from "./lib/common";
import { runRemoteWorkflow } from "./lib/remote-tts";
import {
	buildJobManifestPayload,
	buildPendingJobPlan,
	type CliOptions,
	getUsageText,
	parseCliOptions,
	resolveOutputPaths,
} from "./lib/tts-plan";

export async function runCli(
	argv: readonly string[],
	rootDir = ROOT_DIR,
	runner: CommandRunner = createDefaultCommandRunner(),
): Promise<number> {
	const devVars = await loadDevVarsRecord(join(rootDir, ".dev.vars"));
	const mergedEnv: Record<string, string | undefined> = { ...devVars, ...process.env };

	let options: CliOptions | null;
	try {
		options = parseCliOptions(argv, mergedEnv);
	} catch (err) {
		console.error(err instanceof Error ? err.message : String(err));
		console.error("");
		console.error(getUsageText());
		return 1;
	}

	if (!options) {
		console.log(getUsageText());
		return 0;
	}

	if (options.remote) {
		try {
			return await runRemoteWorkflow(options, rootDir, runner);
		} catch (err) {
			console.error(err instanceof Error ? err.message : String(err));
			return 1;
		}
	}

	const paths = resolveOutputPaths(options, rootDir);
	const jobPlan = await buildPendingJobPlan(options, paths);
	console.log(
		`Plan [${paths.mode}${paths.stagingName ? `:${paths.stagingName}` : ""}]: ` +
			`${jobPlan.books.length} book(s), ${jobPlan.totalSelectedChapters} chapter(s) ` +
			`(${jobPlan.pendingChapters} pending, ${jobPlan.skippedChapters} already local).`,
	);
	if (jobPlan.totalSelectedChapters === 0) {
		console.error("No matching chapters found for the selected --book/--chapters filters.");
		return 1;
	}
	if (jobPlan.pendingChapters === 0) {
		console.log("All selected chapters are already generated locally. Use --force to regenerate.");
		return 0;
	}

	const uvBin = resolveUvBinary(runner);
	if (!uvBin) {
		console.error("`uv` not found in PATH. Install uv (e.g. `brew install uv`) first.");
		return 1;
	}

	const cacheParent = join(rootDir, ".cache");
	await mkdir(cacheParent, { recursive: true });
	const tmpDir = await mkdtemp(join(cacheParent, ".local-manifest-"));
	const manifestPath = join(tmpDir, "job-manifest.json");
	try {
		await atomicWriteJson(manifestPath, buildJobManifestPayload(jobPlan), true);
		const args = [
			"run",
			join(rootDir, "scripts", "generate-krv-audio.py"),
			"--job-manifest",
			manifestPath,
			"--audio-dir",
			paths.localAudioDir,
			"--timings-dir",
			paths.localTimingsDir,
			"--report-path",
			paths.localReportPath,
			"--device",
			"cpu",
			...options.synthArgs,
			...(options.force ? ["--force"] : []),
			...(options.dryRun ? ["--dry-run"] : []),
		];
		const res = await runner.runStreaming(uvBin, args, { cwd: rootDir });
		return res.exitCode;
	} finally {
		await rm(tmpDir, { recursive: true, force: true }).catch(() => {});
	}
}

if (import.meta.main) {
	process.exitCode = await runCli(process.argv.slice(2));
}
