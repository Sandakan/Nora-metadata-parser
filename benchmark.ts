import { File } from "node-taglib-sharp";
import { checkReadAccess, SongMetadata, ParseSongError } from "./parseSong.ts";
import { collectAudioFiles } from "./main.ts";
import { promises as fs } from "node:fs";

const FOLDER_PATH = "/Users/sandakannipunajith/Downloads/Music";
const NUM_RUNS = 5;

// Implementation 1: Sequential read checks (Before)
async function parseSongSequential(songPaths: string[]) {
  const start = performance.now();
  let readCheckTotalMs = 0;
  let metadataParseTotalMs = 0;
  let readableCount = 0;
  let parsedCount = 0;

  for (const path of songPaths) {
    const checkStart = performance.now();
    const isReadable = await checkReadAccess(path);
    readCheckTotalMs += (performance.now() - checkStart);

    if (!isReadable) continue;
    readableCount++;

    const parseStart = performance.now();
    let file: File | undefined;
    try {
      file = File.createFromPath(path);
      parsedCount++;
    } catch {
      // Ignored for benchmark speed
    } finally {
      file?.dispose?.();
      metadataParseTotalMs += (performance.now() - parseStart);
    }
  }

  return {
    totalDurationMs: performance.now() - start,
    readCheckTotalMs,
    metadataParseTotalMs,
    readableCount,
    parsedCount,
  };
}

// Implementation 2: Parallel read checks (After)
async function parseSongParallel(songPaths: string[]) {
  const start = performance.now();
  let metadataParseTotalMs = 0;
  let readableCount = 0;
  let parsedCount = 0;

  const checkStart = performance.now();
  const readCheckResults = await Promise.all(
    songPaths.map(async (path) => {
      const isReadable = await checkReadAccess(path);
      return { path, isReadable };
    })
  );
  const readCheckTotalMs = performance.now() - checkStart;

  for (const { path, isReadable } of readCheckResults) {
    if (!isReadable) continue;
    readableCount++;

    const parseStart = performance.now();
    let file: File | undefined;
    try {
      file = File.createFromPath(path);
      parsedCount++;
    } catch {
      // Ignored for benchmark speed
    } finally {
      file?.dispose?.();
      metadataParseTotalMs += (performance.now() - parseStart);
    }
  }

  return {
    totalDurationMs: performance.now() - start,
    readCheckTotalMs,
    metadataParseTotalMs,
    readableCount,
    parsedCount,
  };
}

async function createMockFiles(count: number): Promise<{ tempDir: string; filePaths: string[] }> {
  const tempDir = "./temp_benchmark_dir";
  await fs.mkdir(tempDir, { recursive: true });
  const filePaths = [];
  for (let i = 0; i < count; i++) {
    const path = `${tempDir}/mock_song_${i}.mp3`;
    await fs.writeFile(path, "mock file data", "utf-8");
    filePaths.push(path);
  }
  return { tempDir, filePaths };
}

async function runBenchmark() {
  let songPaths: string[] = [];
  let isMocked = false;
  let mockFolder = "";

  try {
    console.log(`Scanning for audio files in: ${FOLDER_PATH}...`);
    songPaths = await collectAudioFiles(FOLDER_PATH);
  } catch (error) {
    console.log(`\nNote: System folder access restricted (${error instanceof Error ? error.message : String(error)}).`);
    console.log("Generating 1,000 local mock files in the workspace for benchmark comparison...");
    const mock = await createMockFiles(1000);
    songPaths = mock.filePaths;
    mockFolder = mock.tempDir;
    isMocked = true;
  }

  console.log(`Found ${songPaths.length} audio files. Starting benchmark over ${NUM_RUNS} runs...\n`);

  const sequentialRuns = [];
  const parallelRuns = [];

  // Warmup run
  console.log("Performing warmup run...");
  await parseSongParallel(songPaths.slice(0, 100));

  // 1. Benchmark Sequential (Before)
  console.log("\nRunning Sequential (Before) benchmark...");
  for (let i = 0; i < NUM_RUNS; i++) {
    console.log(`  Run ${i + 1}/${NUM_RUNS}...`);
    const stats = await parseSongSequential(songPaths);
    sequentialRuns.push(stats);
  }

  // 2. Benchmark Parallel (After)
  console.log("\nRunning Parallel (After) benchmark...");
  for (let i = 0; i < NUM_RUNS; i++) {
    console.log(`  Run ${i + 1}/${NUM_RUNS}...`);
    const stats = await parseSongParallel(songPaths);
    parallelRuns.push(stats);
  }

  // Cleanup if mocked
  if (isMocked && mockFolder) {
    try {
      await fs.rm(mockFolder, { recursive: true, force: true });
    } catch {}
  }

  // Compute averages
  const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;

  const avgSeqTotal = avg(sequentialRuns.map(r => r.totalDurationMs));
  const avgSeqCheck = avg(sequentialRuns.map(r => r.readCheckTotalMs));
  const avgSeqParse = avg(sequentialRuns.map(r => r.metadataParseTotalMs));

  const avgParTotal = avg(parallelRuns.map(r => r.totalDurationMs));
  const avgParCheck = avg(parallelRuns.map(r => r.readCheckTotalMs));
  const avgParParse = avg(parallelRuns.map(r => r.metadataParseTotalMs));

  console.log("\n========================================================");
  console.log("          BENCHMARK REPORT: BEFORE VS AFTER             ");
  console.log(`             (Average of ${NUM_RUNS} runs for ${songPaths.length} songs)`);
  console.log("========================================================");
  console.log("METRIC                    | BEFORE (Serial) | AFTER (Parallel) | IMPROVEMENT");
  console.log("--------------------------|-----------------|------------------|------------");
  console.log(`Read Check Time (Total)   | ${avgSeqCheck.toFixed(2).padEnd(15)} | ${avgParCheck.toFixed(2).padEnd(16)} | ${(avgSeqCheck / avgParCheck).toFixed(1)}x faster`);
  console.log(`Avg Read Check per Song   | ${(avgSeqCheck / songPaths.length).toFixed(4).padEnd(15)} | ${(avgParCheck / songPaths.length).toFixed(4).padEnd(16)} | ${(avgSeqCheck / avgParCheck).toFixed(1)}x faster`);
  console.log(`Metadata Parse Time       | ${avgSeqParse.toFixed(2).padEnd(15)} | ${avgParParse.toFixed(2).padEnd(16)} | ~same`);
  console.log(`Total Execution Time      | ${avgSeqTotal.toFixed(2).padEnd(15)} | ${avgParTotal.toFixed(2).padEnd(16)} | +${(avgSeqTotal - avgParTotal).toFixed(2)} ms saved`);
  console.log("========================================================\n");
}

import { fileURLToPath } from "node:url";
import fsSync from "node:fs";

const isMain = process.argv[1] && fsSync.realpathSync(fileURLToPath(import.meta.url)) === fsSync.realpathSync(process.argv[1]);

if (isMain) {
  await runBenchmark();
}
