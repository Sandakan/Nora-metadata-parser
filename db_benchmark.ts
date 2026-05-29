import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { insertSongs, getSongs } from "./db.ts";
import { SongMetadata } from "./parseSong.ts";

const NUM_SONGS = 5000;
const BATCH_SIZES = [100, 500, 1000, 5000];

/**
 * Bootstrap an in-memory database instance.
 */
async function setupDb() {
  const pglite = new PGlite();
  const db = drizzle(pglite);

  await pglite.query(`
    CREATE TABLE IF NOT EXISTS songs (
      path TEXT PRIMARY KEY,
      title TEXT,
      album TEXT,
      performers TEXT[] NOT NULL,
      album_artists TEXT[] NOT NULL,
      genres TEXT[] NOT NULL,
      year INTEGER,
      track INTEGER,
      track_count INTEGER,
      disc INTEGER,
      disc_count INTEGER,
      duration_seconds DOUBLE PRECISION,
      audio_bitrate INTEGER,
      audio_sample_rate INTEGER,
      audio_channels INTEGER
    );
  `);

  return { pglite, db };
}

/**
 * Generate highly-structured mock song metadata records for testing database loads.
 */
function generateMockSongs(count: number, prefix = "mock"): SongMetadata[] {
  const songs: SongMetadata[] = [];
  for (let i = 0; i < count; i++) {
    songs.push({
      path: `/Music/${prefix}_track_${i}.mp3`,
      title: `Mock Song Title ${i}`,
      album: `Benchmark Album ${Math.floor(i / 10)}`,
      performers: [`Artist ${i}`, `Feat Artist ${i + 1}`],
      albumArtists: [`Album Artist ${Math.floor(i / 10)}`],
      genres: ["Electronic", "Synthwave", "Data"],
      year: 2026,
      track: (i % 12) + 1,
      trackCount: 12,
      disc: 1,
      discCount: 1,
      durationSeconds: 180 + (i % 60),
      audioBitrate: 320,
      audioSampleRate: 44100,
      audioChannels: 2,
    });
  }
  return songs;
}

async function runDatabaseBenchmark() {
  console.log("========================================================");
  console.log("     Drizzle ORM + PGlite Write Speed Benchmark         ");
  console.log("========================================================\n");

  const { pglite, db } = await setupDb();

  try {
    // 1. Warmup run
    const warmupSongs = generateMockSongs(50, "warmup");
    await insertSongs(db, warmupSongs);

    // 2. Batch write speed test
    console.log("--- 1. Bulk Insertion Performance (Various Batch Sizes) ---");
    for (const batchSize of BATCH_SIZES) {
      const mockSongs = generateMockSongs(batchSize, `batch_${batchSize}`);

      const start = performance.now();
      await insertSongs(db, mockSongs);
      const durationMs = performance.now() - start;

      const writesPerSec = (batchSize / durationMs) * 1000;
      console.log(
        `  Batch Size: ${batchSize.toString().padEnd(6)} | Duration: ${durationMs.toFixed(2).padStart(8)} ms | Speed: ${writesPerSec.toFixed(0).padStart(7)} songs/sec`
      );
    }

    // 3. Upsert conflict speed test
    console.log("\n--- 2. Upsert (On Conflict Update) Performance ---");
    const upsertSongsOriginal = generateMockSongs(1000, "upsert_test");
    const upsertSongsUpdates = generateMockSongs(1000, "upsert_test");
    // Modify metadata slightly to trigger updates
    upsertSongsUpdates.forEach(s => s.title = s.title + " (Remastered)");

    // Insert originals
    await insertSongs(db, upsertSongsOriginal);

    // Time the conflict update
    const startUpsert = performance.now();
    await insertSongs(db, upsertSongsUpdates);
    const durationUpsertMs = performance.now() - startUpsert;
    const upsertPerSec = (1000 / durationUpsertMs) * 1000;
    console.log(
      `  Upsert 1,000 Records | Duration: ${durationUpsertMs.toFixed(2).padStart(8)} ms | Speed: ${upsertPerSec.toFixed(0).padStart(7)} upserts/sec`
    );

    // 4. Query speed test
    console.log("\n--- 3. Query Read Performance ---");
    const startQuery = performance.now();
    const allRecords = await getSongs(db);
    const durationQueryMs = performance.now() - startQuery;
    const readsPerSec = (allRecords.length / durationQueryMs) * 1000;
    console.log(
      `  Retrieved ${allRecords.length.toString().padEnd(6)} Records | Duration: ${durationQueryMs.toFixed(2).padStart(8)} ms | Speed: ${readsPerSec.toFixed(0).padStart(7)} records/sec`
    );

  } finally {
    await pglite.close();
  }
  console.log("\n========================================================");
}

import { fileURLToPath } from "node:url";
import fsSync from "node:fs";

const isMain = process.argv[1] && fsSync.realpathSync(fileURLToPath(import.meta.url)) === fsSync.realpathSync(process.argv[1]);

if (isMain) {
  await runDatabaseBenchmark();
}
