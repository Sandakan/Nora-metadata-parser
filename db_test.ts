import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { insertSongs, getSongs } from "./db.ts";
import { SongMetadata } from "./parseSong.ts";

const assertEquals = (actual: any, expected: any, message?: string) => assert.deepEqual(actual, expected, message);

/**
 * Helper to bootstrap an in-memory PGlite instance and run dynamic schema setup.
 */
async function setupTestDb() {
  const pglite = new PGlite();
  const db = drizzle(pglite);

  // Dynamically initialize the songs table for the in-memory context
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

test("DB Persistence - insertSongs and getSongs work correctly with PGlite", async () => {
  const { pglite, db } = await setupTestDb();

  try {
    const mockSong: SongMetadata = {
      path: "/Music/test_track.mp3",
      title: "Drizzle In-Memory Test",
      album: "PGlite Session",
      performers: ["Drizzle Team", "PGlite Team"],
      albumArtists: ["Electric SQL"],
      genres: ["Database Tech", "TypeScript"],
      year: 2026,
      track: 1,
      trackCount: 12,
      disc: 1,
      discCount: 1,
      durationSeconds: 180.45,
      audioBitrate: 320,
      audioSampleRate: 44100,
      audioChannels: 2,
    };

    // 1. Verify retrieval is empty initially
    const initialSongs = await getSongs(db);
    assertEquals(initialSongs.length, 0);

    // 2. Perform insert using pure function
    await insertSongs(db, [mockSong]);

    // 3. Retrieve and verify contents
    const savedSongs = await getSongs(db);
    assertEquals(savedSongs.length, 1);
    assertEquals(savedSongs[0].path, mockSong.path);
    assertEquals(savedSongs[0].title, mockSong.title);
    assertEquals(savedSongs[0].album, mockSong.album);
    assertEquals(savedSongs[0].performers, mockSong.performers);
    assertEquals(savedSongs[0].albumArtists, mockSong.albumArtists);
    assertEquals(savedSongs[0].genres, mockSong.genres);
    assertEquals(savedSongs[0].year, mockSong.year);
    assertEquals(savedSongs[0].track, mockSong.track);
    assertEquals(savedSongs[0].trackCount, mockSong.trackCount);
    assertEquals(savedSongs[0].disc, mockSong.disc);
    assertEquals(savedSongs[0].discCount, mockSong.discCount);
    assertEquals(savedSongs[0].durationSeconds, mockSong.durationSeconds);
    assertEquals(savedSongs[0].audioBitrate, mockSong.audioBitrate);
    assertEquals(savedSongs[0].audioSampleRate, mockSong.audioSampleRate);
    assertEquals(savedSongs[0].audioChannels, mockSong.audioChannels);
  } finally {
    await pglite.close();
  }
});

test("DB Persistence - insertSongs performs upsert on duplicate path conflict", async () => {
  const { pglite, db } = await setupTestDb();

  try {
    const songPath = "/Music/duplicate_track.mp3";
    const initialSong: SongMetadata = {
      path: songPath,
      title: "Original Version",
      album: "First Press",
      performers: ["Original Artist"],
      albumArtists: ["Label"],
      genres: ["Pop"],
      year: 2024,
      track: 3,
      trackCount: 10,
      disc: 1,
      discCount: 1,
      durationSeconds: 200,
      audioBitrate: 192,
      audioSampleRate: 44100,
      audioChannels: 2,
    };

    const updatedSong: SongMetadata = {
      path: songPath,
      title: "Remastered Version",
      album: "Second Edition",
      performers: ["Original Artist", "Remix Artist"],
      albumArtists: ["Label"],
      genres: ["Dance", "Pop"],
      year: 2026,
      track: 3,
      trackCount: 10,
      disc: 1,
      discCount: 1,
      durationSeconds: 205.5,
      audioBitrate: 320,
      audioSampleRate: 48000,
      audioChannels: 2,
    };

    // Insert original song
    await insertSongs(db, [initialSong]);

    // Insert updated song (triggers upsert conflict on primary key 'path')
    await insertSongs(db, [updatedSong]);

    // Verify there is still only 1 record, and its metadata is fully updated
    const savedSongs = await getSongs(db);
    assertEquals(savedSongs.length, 1);
    assertEquals(savedSongs[0].path, songPath);
    assertEquals(savedSongs[0].title, "Remastered Version");
    assertEquals(savedSongs[0].album, "Second Edition");
    assertEquals(savedSongs[0].performers, ["Original Artist", "Remix Artist"]);
    assertEquals(savedSongs[0].genres, ["Dance", "Pop"]);
    assertEquals(savedSongs[0].year, 2026);
    assertEquals(savedSongs[0].durationSeconds, 205.5);
    assertEquals(savedSongs[0].audioBitrate, 320);
    assertEquals(savedSongs[0].audioSampleRate, 48000);
  } finally {
    await pglite.close();
  }
});

test("DB Persistence - insertSongs handles empty arrays gracefully", async () => {
  const { pglite, db } = await setupTestDb();

  try {
    // Should run successfully without throwing
    await insertSongs(db, []);
    const songs = await getSongs(db);
    assertEquals(songs.length, 0);
  } finally {
    await pglite.close();
  }
});
