import { File } from "node-taglib-sharp";
import { Worker as NodeWorker } from "node:worker_threads";
import { availableParallelism } from "node:os";

export let FOLDER_PATH = "/Users/sandakannipunajith/Downloads/Music";
export let OUTPUT_FILE = "./songs-metadata.json";
// Automatically detects logical CPU cores (e.g., returns 12 on your 7600X, 4 on a low-end laptop)
const SYSTEM_THREADS = availableParallelism?.() ?? 4;

// Dynamically scale worker counts based on host hardware capabilities
export let ARTWORK_WORKER_COUNT = Math.max(1, Math.floor(SYSTEM_THREADS / 2));

// Tighten queue capacity to clamp maximum memory allocation on low-RAM machines
export let ARTWORK_MAX_PENDING_JOBS = Math.min(
  200,
  ARTWORK_WORKER_COUNT * 25,
);
const PROGRESS_LOG_INTERVAL_MS = 1000;
const AUDIO_EXTENSIONS = new Set([
  ".aac",
  ".aif",
  ".aiff",
  ".ape",
  ".asf",
  ".avi",
  ".divx",
  ".flac",
  ".m2a",
  ".m2v",
  ".m4a",
  ".m4b",
  ".m4p",
  ".m4v",
  ".mkv",
  ".mp1",
  ".mp2",
  ".mp3",
  ".mp4",
  ".mpeg",
  ".mpg",
  ".mpv",
  ".mpv2",
  ".oga",
  ".ogg",
  ".ogv",
  ".opus",
  ".wav",
  ".webm",
  ".wma",
  ".wmv",
]);

export interface SongMetadataRecord {
  path: string;
  title: string | null;
  album: string | null;
  performers: string[];
  albumArtists: string[];
  genres: string[];
  year: number | null;
  track: number | null;
  trackCount: number | null;
  disc: number | null;
  discCount: number | null;
  durationSeconds: number | null;
  audioBitrate: number | null;
  audioSampleRate: number | null;
  audioChannels: number | null;
  artworkPath: string | null;
  optimizedArtworkPath: string | null;
}

export interface LibraryMetadataResult {
  sourceFolder: string;
  generatedAt: string;
  durationMs: number;
  artworksFolder: string;
  filesScanned: number;
  songsFound: number;
  songsWithArtwork: number;
  artworkFilesSaved: number;
  artworkErrors: Array<{ path: string; error: string }>;
  failedFiles: Array<{ path: string; error: string }>;
  songs: SongMetadataRecord[];
}

function getFileExtension(filePath: string): string {
  const lastSlash = Math.max(
    filePath.lastIndexOf("/"),
    filePath.lastIndexOf("\\"),
  );
  const fileName = lastSlash === -1 ? filePath : filePath.slice(lastSlash + 1);
  const lastDot = fileName.lastIndexOf(".");

  return lastDot === -1 ? "" : fileName.slice(lastDot).toLowerCase();
}

export function isAudioFilePath(filePath: string): boolean {
  return AUDIO_EXTENSIONS.has(getFileExtension(filePath));
}

export async function collectAudioFiles(folderPath: string): Promise<string[]> {
  const audioFiles: string[] = [];

  for await (const entry of Deno.readDir(folderPath)) {
    const entryPath = `${folderPath}/${entry.name}`;

    if (entry.isDirectory) {
      audioFiles.push(...await collectAudioFiles(entryPath));
      continue;
    }

    if (entry.isFile && isAudioFilePath(entry.name)) {
      audioFiles.push(entryPath);
    }
  }

  return audioFiles;
}

function normalizeStringArray(values: unknown): string[] {
  if (!Array.isArray(values)) {
    return [];
  }

  return values.filter((value): value is string =>
    typeof value === "string" && value.trim().length > 0
  );
}

function normalizeNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function readTextValue(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

type ArtworkPicture = {
  data?: {
    toByteArray?: () => Uint8Array | ArrayLike<number>;
  };
  filename?: string;
  mimeType?: string;
};

function createTimestampSuffix(date = new Date()): string {
  return date.toISOString().replace(/[:.]/g, "-");
}

export function createArtworksFolderPath(date = new Date()): string {
  return `./artworks-${createTimestampSuffix(date)}`;
}

function normalizeByteVector(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) {
    return value;
  }

  if (Array.isArray(value)) {
    return Uint8Array.from(
      value.filter((byte): byte is number => typeof byte === "number"),
    );
  }

  if (value && typeof value === "object" && Symbol.iterator in value) {
    return Uint8Array.from(value as Iterable<number>);
  }

  return null;
}

function getArtworkBytes(picture: ArtworkPicture): Uint8Array | null {
  try {
    const pictureData = picture?.data;

    if (!pictureData || typeof pictureData.toByteArray !== "function") {
      return null;
    }

    const bytes = pictureData.toByteArray();

    if (bytes instanceof Uint8Array) {
      return bytes;
    }

    return normalizeByteVector(bytes);
  } catch {
    return null;
  }
}

function createTransferableArtworkBytes(bytes: Uint8Array): Uint8Array {
  // Isolate bytes from taglib-backed memory before transferring to a worker.
  const isolatedBytes = new Uint8Array(bytes.byteLength);
  isolatedBytes.set(bytes);

  return isolatedBytes;
}

function createArtworkBaseName(songPath: string, folderPath: string): string {
  const relativePath = songPath.startsWith(folderPath)
    ? songPath.slice(folderPath.length)
    : songPath;
  const normalizedPath = relativePath.replace(/^[\\/]+/, "").replace(
    /[\\/]+/g,
    "__",
  );
  const withoutExtension = normalizedPath.replace(/\.[^.\\/]+$/, "");

  return sanitizeArtworkBaseName(withoutExtension);
}

function sanitizeArtworkBaseName(value: string): string {
  let sanitized = "";

  for (const character of value) {
    const code = character.charCodeAt(0);

    if (code < 32 || '<>:"|?*'.includes(character)) {
      sanitized += "_";
      continue;
    }

    sanitized += character;
  }

  return sanitized.replace(/\s+/g, " ").trim() || "artwork";
}

function getArtworkExtension(picture: ArtworkPicture): string {
  const filename = typeof picture?.filename === "string"
    ? picture.filename
    : "";
  const filenameExtension = getFileExtension(filename);

  if (filenameExtension) {
    return filenameExtension;
  }

  const mimeType = typeof picture?.mimeType === "string"
    ? picture.mimeType.toLowerCase()
    : "";
  const extensionByMimeType: Record<string, string> = {
    "image/bmp": ".bmp",
    "image/gif": ".gif",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/tiff": ".tiff",
    "image/webp": ".webp",
  };

  return extensionByMimeType[mimeType] ?? ".jpg";
}

export function createArtworkFilePaths(
  songPath: string,
  folderPath: string,
  artworksFolder: string,
  picture: ArtworkPicture,
): { originalPath: string; optimizedPath: string } {
  const artworkBaseName = createArtworkBaseName(songPath, folderPath);
  const artworkExtension = getArtworkExtension(picture);

  return {
    originalPath: `${artworksFolder}/${artworkBaseName}${artworkExtension}`,
    optimizedPath:
      `${artworksFolder}/${artworkBaseName}_optimized${artworkExtension}`,
  };
}

type ArtworkWorkerTask = {
  id: number;
  artworkBytes: Uint8Array;
  originalPath: string;
  optimizedPath: string;
};

type ArtworkWorkerResult = {
  id: number;
  ok: boolean;
  error?: string;
};

class ArtworkWorkerPool {
  #workers: NodeWorker[] = [];
  #idleWorkers: NodeWorker[] = [];
  #queuedTasks: Array<{
    task: ArtworkWorkerTask;
    resolve: (result: ArtworkWorkerResult) => void;
    reject: (error: Error) => void;
  }> = [];
  #pendingByWorker = new Map<NodeWorker, {
    resolve: (result: ArtworkWorkerResult) => void;
    reject: (error: Error) => void;
  }>();
  #capacityWaiters: Array<() => void> = [];
  #nextTaskId = 0;
  #maxPendingJobs: number;

  constructor(workerCount: number, maxPendingJobs = ARTWORK_MAX_PENDING_JOBS) {
    this.#maxPendingJobs = Math.max(workerCount, maxPendingJobs);

    for (let index = 0; index < workerCount; index += 1) {
      const worker = new NodeWorker(
        new URL("./artwork_worker.ts", import.meta.url),
      );

      worker.on("message", (data: ArtworkWorkerResult) => {
        const pending = this.#pendingByWorker.get(worker);

        if (!pending) {
          return;
        }

        this.#pendingByWorker.delete(worker);
        this.#idleWorkers.push(worker);
        this.#notifyCapacityAvailable();

        if (data.ok) {
          pending.resolve(data);
        } else {
          pending.reject(new Error(data.error ?? "Artwork worker failed"));
        }

        this.#dispatchNext();
      });

      worker.on("error", (err: Error) => {
        const pending = this.#pendingByWorker.get(worker);

        if (pending) {
          this.#pendingByWorker.delete(worker);
          pending.reject(new Error(err.message || "Artwork worker crashed"));
          this.#notifyCapacityAvailable();
        }

        this.#dispatchNext();
      });

      this.#workers.push(worker);
      this.#idleWorkers.push(worker);
    }
  }

  run(taskInput: Omit<ArtworkWorkerTask, "id">): Promise<ArtworkWorkerResult> {
    return new Promise((resolve, reject) => {
      this.#queuedTasks.push({
        task: {
          id: this.#nextTaskId,
          ...taskInput,
        },
        resolve,
        reject,
      });

      this.#nextTaskId += 1;
      this.#dispatchNext();
    });
  }

  waitForQueueSlot(): Promise<void> {
    return this.#waitForCapacity();
  }

  getQueuedCount(): number {
    return this.#queuedTasks.length;
  }

  getInFlightCount(): number {
    return this.#pendingByWorker.size;
  }

  getMaxPendingJobs(): number {
    return this.#maxPendingJobs;
  }

  async close(): Promise<void> {
    await Promise.all(this.#workers.map((worker) => worker.terminate()));
    this.#workers = [];
    this.#idleWorkers = [];
    this.#queuedTasks = [];
    this.#pendingByWorker.clear();
    this.#capacityWaiters = [];
  }

  #dispatchNext(): void {
    while (this.#idleWorkers.length > 0 && this.#queuedTasks.length > 0) {
      const worker = this.#idleWorkers.shift();
      const queuedTask = this.#queuedTasks.shift();

      if (!worker || !queuedTask) {
        return;
      }

      this.#pendingByWorker.set(worker, {
        resolve: queuedTask.resolve,
        reject: queuedTask.reject,
      });

      // Transfer ownership of the artwork bytes to the worker thread.
      worker.postMessage(queuedTask.task, [
        queuedTask.task.artworkBytes.buffer as ArrayBuffer,
      ]);
    }
  }

  #waitForCapacity(): Promise<void> {
    if (this.#pendingAndQueuedCount() < this.#maxPendingJobs) {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      this.#capacityWaiters.push(resolve);
    });
  }

  #notifyCapacityAvailable(): void {
    while (
      this.#capacityWaiters.length > 0 &&
      this.#pendingAndQueuedCount() < this.#maxPendingJobs
    ) {
      const waiter = this.#capacityWaiters.shift();
      waiter?.();
    }
  }

  #pendingAndQueuedCount(): number {
    return this.#pendingByWorker.size + this.#queuedTasks.length;
  }
}

export function buildSongRecord(
  filePath: string,
  file: File,
  artworkPaths: { originalPath: string; optimizedPath: string } | null = null,
): SongMetadataRecord {
  const tag = file.tag ?? {};
  const properties = file.properties ?? {};
  const metadataProperties = properties as {
    durationMilliseconds?: number;
    duration?: number;
    audioBitrate?: number;
    audioSampleRate?: number;
    audioChannels?: number;
  };
  const durationMilliseconds = normalizeNumber(
    metadataProperties.durationMilliseconds ?? metadataProperties.duration,
  );

  return {
    path: filePath,
    title: readTextValue(tag.title),
    album: readTextValue(tag.album),
    performers: normalizeStringArray(tag.performers),
    albumArtists: normalizeStringArray(tag.albumArtists),
    genres: normalizeStringArray(tag.genres),
    year: normalizeNumber(tag.year),
    track: normalizeNumber(tag.track),
    trackCount: normalizeNumber(tag.trackCount),
    disc: normalizeNumber(tag.disc),
    discCount: normalizeNumber(tag.discCount),
    durationSeconds: durationMilliseconds === null
      ? null
      : durationMilliseconds / 1000,
    audioBitrate: normalizeNumber(properties.audioBitrate),
    audioSampleRate: normalizeNumber(properties.audioSampleRate),
    audioChannels: normalizeNumber(properties.audioChannels),
    artworkPath: artworkPaths?.originalPath ?? null,
    optimizedArtworkPath: artworkPaths?.optimizedPath ?? null,
  };
}

export async function parseLibraryMetadata(
  folderPath = FOLDER_PATH,
  workerCount = ARTWORK_WORKER_COUNT,
  maxPendingJobs = ARTWORK_MAX_PENDING_JOBS,
): Promise<LibraryMetadataResult> {
  const startedAt = performance.now();
  const songPaths = await collectAudioFiles(folderPath);
  const songs: SongMetadataRecord[] = [];
  const failedFiles: Array<{ path: string; error: string }> = [];
  const artworkErrors: Array<{ path: string; error: string }> = [];
  const artworksFolder = createArtworksFolderPath();
  const artworkWorkerPool = new ArtworkWorkerPool(workerCount, maxPendingJobs);
  const artworkJobs: Promise<void>[] = [];
  let songsWithArtwork = 0;
  let artworkFilesSaved = 0;
  let filesProcessed = 0;
  let artworkJobsSubmitted = 0;
  let artworkJobsCompleted = 0;
  let lastProgressLogAt = 0;

  const logProgress = (force = false): void => {
    const now = performance.now();

    if (!force && now - lastProgressLogAt < PROGRESS_LOG_INTERVAL_MS) {
      return;
    }

    lastProgressLogAt = now;
    const totalFiles = songPaths.length;
    const scannedPercent = totalFiles === 0
      ? 100
      : (filesProcessed / totalFiles) * 100;
    const artworkPercent = artworkJobsSubmitted === 0
      ? 100
      : (artworkJobsCompleted / artworkJobsSubmitted) * 100;
    const elapsedMs = now - startedAt;

    console.log(
      `[progress] scanned ${filesProcessed}/${totalFiles} (${
        scannedPercent.toFixed(1)
      }%) | ` +
        `artwork jobs ${artworkJobsCompleted}/${artworkJobsSubmitted} (${
          artworkPercent.toFixed(1)
        }%) | ` +
        `elapsed=${elapsedMs.toFixed(0)}ms | ` +
        `queue=${artworkWorkerPool.getQueuedCount()} inFlight=${artworkWorkerPool.getInFlightCount()} ` +
        `capacity=${artworkWorkerPool.getMaxPendingJobs()}`,
    );
  };

  const enqueueArtworkJob = async (
    songPath: string,
    songRecord: SongMetadataRecord,
    artworkBytes: Uint8Array,
    artworkPaths: { originalPath: string; optimizedPath: string },
  ): Promise<void> => {
    await artworkWorkerPool.waitForQueueSlot();
    artworkJobsSubmitted += 1;

    const artworkJob = artworkWorkerPool
      .run({
        artworkBytes,
        originalPath: artworkPaths.originalPath,
        optimizedPath: artworkPaths.optimizedPath,
      })
      .then((result) => {
        if (!result.ok) {
          throw new Error(result.error ?? "Artwork worker failed");
        }

        songRecord.artworkPath = artworkPaths.originalPath;
        songRecord.optimizedArtworkPath = artworkPaths.optimizedPath;
        songsWithArtwork += 1;
        artworkFilesSaved += 2;
      })
      .catch((error) => {
        songRecord.artworkPath = null;
        songRecord.optimizedArtworkPath = null;
        artworkErrors.push({
          path: songPath,
          error: error instanceof Error ? error.message : String(error),
        });
      })
      .finally(() => {
        artworkJobsCompleted += 1;
        logProgress();
      });

    artworkJobs.push(artworkJob);
    logProgress();
  };

  await Deno.mkdir(artworksFolder, { recursive: true });
  console.log(
    `Starting scan of ${songPaths.length} files with ${workerCount} workers...`,
  );
  logProgress(true);

  try {
    for (const songPath of songPaths) {
      let file: File | undefined;

      try {
        file = File.createFromPath(songPath);

        const tagPictures = Array.isArray(file?.tag?.pictures)
          ? file.tag.pictures
          : [];
        const firstPicture = tagPictures?.at?.(0) ?? tagPictures[0];
        const artworkBytes = firstPicture
          ? (() => {
            const extractedBytes = getArtworkBytes(firstPicture);

            return extractedBytes
              ? createTransferableArtworkBytes(extractedBytes)
              : null;
          })()
          : null;
        const artworkPaths = firstPicture
          ? createArtworkFilePaths(
            songPath,
            folderPath,
            artworksFolder,
            firstPicture,
          )
          : null;

        const songRecord = buildSongRecord(songPath, file, artworkPaths);
        songs.push(songRecord);

        if (artworkBytes && artworkPaths) {
          await enqueueArtworkJob(
            songPath,
            songRecord,
            artworkBytes,
            artworkPaths,
          );
        }
      } catch (error) {
        failedFiles.push({
          path: songPath,
          error: error instanceof Error ? error.message : String(error),
        });
      } finally {
        file?.dispose?.();
        filesProcessed += 1;
        logProgress();
      }
    }

    logProgress(true);
    await Promise.all(artworkJobs);
    logProgress(true);
  } finally {
    await artworkWorkerPool.close();
  }

  const durationMs = performance.now() - startedAt;

  return {
    sourceFolder: folderPath,
    generatedAt: new Date().toISOString(),
    durationMs,
    artworksFolder,
    filesScanned: songPaths.length,
    songsFound: songs.length,
    songsWithArtwork,
    artworkFilesSaved,
    artworkErrors,
    failedFiles,
    songs,
  };
}

export async function writeLibraryMetadata(
  folderPath = FOLDER_PATH,
  outputFile = OUTPUT_FILE,
  workerCount = ARTWORK_WORKER_COUNT,
  maxPendingJobs = ARTWORK_MAX_PENDING_JOBS,
): Promise<LibraryMetadataResult> {
  const result = await parseLibraryMetadata(folderPath, workerCount, maxPendingJobs);
  await Deno.writeTextFile(outputFile, JSON.stringify(result, null, 2));

  return result;
}

/**
 * Patch helper to relocate the embedded libvips dylib in a compiled Deno binary.
 * Because the native `.node` file looks for the dylib relative to the parent of `/T/`,
 * we dynamically copy the embedded dylib to the expected temp path.
 */
async function ensureVipsDylib(): Promise<void> {
  const currentUrl = import.meta.url;
  if (!currentUrl.includes("/deno-compile-")) {
    return; // Not running in a compiled Deno binary
  }

  try {
    const appDirUrl = new URL(".", currentUrl);
    const appDirPath = appDirUrl.pathname;

    // Source dylib file path inside the unpacked Deno compile folder
    const srcDylib = `${appDirPath}node_modules/@img/sharp-libvips-darwin-arm64/lib/libvips-cpp.8.17.3.dylib`;

    // Extract the base temp folder (parent of "T")
    const tIndex = appDirPath.lastIndexOf("/T/deno-compile-");
    if (tIndex === -1) return;

    const baseTempDir = appDirPath.slice(0, tIndex);
    const destDir = `${baseTempDir}/node_modules/@img/sharp-libvips-darwin-arm64/lib`;
    const destDylib = `${destDir}/libvips-cpp.8.17.3.dylib`;

    // Ensure the destination folder exists
    await Deno.mkdir(destDir, { recursive: true });

    // Copy the dylib to the destination
    try {
      await Deno.copyFile(srcDylib, destDylib);
    } catch {
      // Ignore if file already exists or already copied
    }
  } catch {
    // Fail silently in production
  }
}

async function main(): Promise<void> {
  await ensureVipsDylib();
  const args = Deno.args;
  let folder = FOLDER_PATH;
  let outputFile = OUTPUT_FILE;
  let workers = ARTWORK_WORKER_COUNT;
  let jobs = ARTWORK_MAX_PENDING_JOBS;
  let hasOptions = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--help" || arg === "-h") {
      console.log(`Nora Audio Metadata Parser CLI`);
      console.log(`Usage:`);
      console.log(`  deno run [permissions] main.ts [options]`);
      console.log(`\nOptions:`);
      console.log(`  -f, --folder <path>     Path to scan for audio files (default: "${FOLDER_PATH}")`);
      console.log(`  -o, --output <path>     Path to output JSON file (default: "${OUTPUT_FILE}")`);
      console.log(`  -w, --workers <count>   Number of concurrent artwork workers (default: ${ARTWORK_WORKER_COUNT})`);
      console.log(`  -j, --jobs <capacity>   Maximum pending jobs queue size (default: ${ARTWORK_MAX_PENDING_JOBS})`);
      Deno.exit(0);
    }
    if (arg === "--folder" || arg === "-f") {
      const val = args[i + 1];
      if (val && !val.startsWith("-")) {
        folder = val;
        i++;
      }
      hasOptions = true;
    } else if (arg === "--output" || arg === "-o") {
      const val = args[i + 1];
      if (val && !val.startsWith("-")) {
        outputFile = val;
        i++;
      }
      hasOptions = true;
    } else if (arg === "--workers" || arg === "-w") {
      const val = args[i + 1];
      if (val && !val.startsWith("-")) {
        const parsed = parseInt(val, 10);
        if (!isNaN(parsed)) workers = parsed;
        i++;
      }
      hasOptions = true;
    } else if (arg === "--jobs" || arg === "-j") {
      const val = args[i + 1];
      if (val && !val.startsWith("-")) {
        const parsed = parseInt(val, 10);
        if (!isNaN(parsed)) jobs = parsed;
        i++;
      }
      hasOptions = true;
    }
  }

  if (hasOptions) {
    console.log("==========================================");
    console.log("          CLI Configuration Active        ");
    console.log("==========================================");
    console.log(`Music Folder:       ${folder}`);
    console.log(`Output File:        ${outputFile}`);
    console.log(`Artwork Workers:    ${workers}`);
    console.log(`Max Pending Jobs:   ${jobs}`);
    console.log("==========================================\n");
  } else {
    console.log("==========================================");
    console.log("   Interactive Metadata Parser CLI        ");
    console.log("==========================================\n");

    const folderInput = prompt(`Music Folder Path (default: ${folder}):`);
    if (folderInput && folderInput.trim().length > 0) {
      folder = folderInput.trim();
    }

    const outputInput = prompt(`Output JSON Path (default: ${outputFile}):`);
    if (outputInput && outputInput.trim().length > 0) {
      outputFile = outputInput.trim();
    }

    const workersInput = prompt(`Artwork Workers (default: ${workers}):`);
    if (workersInput) {
      const parsed = parseInt(workersInput, 10);
      if (!isNaN(parsed)) workers = parsed;
    }

    const jobsInput = prompt(`Max Pending Jobs (default: ${jobs}):`);
    if (jobsInput) {
      const parsed = parseInt(jobsInput, 10);
      if (!isNaN(parsed)) jobs = parsed;
    }
    
    console.log("\nConfigured Values:");
    console.log(`  Folder:  ${folder}`);
    console.log(`  Output:  ${outputFile}`);
    console.log(`  Workers: ${workers}`);
    console.log(`  Jobs:    ${jobs}\n`);
  }

  // Update global exported let values so other code modules are in sync
  FOLDER_PATH = folder;
  OUTPUT_FILE = outputFile;
  ARTWORK_WORKER_COUNT = workers;
  ARTWORK_MAX_PENDING_JOBS = jobs;

  const result = await writeLibraryMetadata(folder, outputFile, workers, jobs);

  console.log(
    `Processed ${result.songsFound} songs from ${result.filesScanned} files in ${
      result.durationMs.toFixed(2)
    } ms.`,
  );
  console.log(`JSON written to ${outputFile}`);
  console.log(`Artwork workers used: ${workers}`);
  console.log(`Artwork queue capacity: ${jobs}`);
  console.log(`Artworks written to ${result.artworksFolder}`);
  console.log(
    `Saved ${result.artworkFilesSaved} artwork files for ${result.songsWithArtwork} songs.`,
  );

  if (result.failedFiles.length > 0) {
    console.log(
      `Skipped ${result.failedFiles.length} files that could not be parsed.`,
    );
  }
}

if (import.meta.main) {
  await main();
}
