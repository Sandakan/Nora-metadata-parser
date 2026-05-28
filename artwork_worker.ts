import sharp from "sharp";
import { parentPort } from "node:worker_threads";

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

// 🏎️ CRITICAL: Forces each worker to use exactly 1 thread.
// 6 workers = 6 clean threads total, eliminating context switching.
sharp.concurrency(1);

if (!parentPort) {
  throw new Error("This module must be run as a worker thread");
}

const workerPort = parentPort;

workerPort.on("message", async (task: ArtworkWorkerTask) => {
  const { id, artworkBytes, originalPath, optimizedPath } = task;

  try {
    await Promise.all([
      sharp(artworkBytes, { animated: true }).webp().toFile(originalPath),
      sharp(artworkBytes)
        .webp({ quality: 50, effort: 0 })
        .resize(50, 50)
        .toFile(optimizedPath),
    ]);

    const message: ArtworkWorkerResult = {
      id,
      ok: true,
    };

    workerPort.postMessage(message);
  } catch (error) {
    const message: ArtworkWorkerResult = {
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
    workerPort.postMessage(message);
  }
});

export {};
