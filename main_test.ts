import test from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  buildSongRecord,
  collectAudioFiles,
  createArtworkFilePaths,
  createArtworksFolderPath,
  isAudioFilePath,
  parseLibraryMetadata,
} from "./main.ts";

const assertEquals = (actual: any, expected: any, message?: string) => assert.deepEqual(actual, expected, message);

async function makeTempDir(): Promise<string> {
  return await fs.mkdtemp(path.join(os.tmpdir(), "temp-test-"));
}

test("isAudioFilePath detects supported song extensions", () => {
  assert(isAudioFilePath("song.mp3"));
  assert(isAudioFilePath("song.FLAC"));
  assert(!isAudioFilePath("notes.txt"));
});

test("collectAudioFiles walks nested directories and filters by extension", async () => {
  const tempDir = await makeTempDir();

  try {
    await fs.mkdir(path.join(tempDir, "nested"), { recursive: true });
    await fs.writeFile(path.join(tempDir, "track-one.mp3"), "placeholder", "utf-8");
    await fs.writeFile(path.join(tempDir, "nested", "track-two.flac"), "placeholder", "utf-8");
    await fs.writeFile(path.join(tempDir, "nested", "readme.txt"), "placeholder", "utf-8");

    const files = await collectAudioFiles(tempDir);

    // Normalize slashes for comparison
    const normalizedFiles = files.map(f => path.normalize(f));
    const expectedFiles = [
      path.join(tempDir, "nested", "track-two.flac"),
      path.join(tempDir, "track-one.mp3"),
    ].map(f => path.normalize(f));

    assertEquals(
      normalizedFiles.sort(),
      expectedFiles.sort()
    );
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test("buildSongRecord maps taglib data into the JSON shape", () => {
  const record = buildSongRecord("D:/Music/song.mp3", {
    tag: {
      title: "Test Song",
      album: "Test Album",
      performers: ["Artist 1", ""],
      albumArtists: ["Artist 2"],
      genres: ["Rock"],
      year: 2024,
      track: 3,
      trackCount: 10,
      disc: 1,
      discCount: 2,
    },
    properties: {
      durationMilliseconds: 215000,
      audioBitrate: 320,
      audioSampleRate: 44100,
      audioChannels: 2,
    },
  } as any);

  assertEquals(record, {
    path: "D:/Music/song.mp3",
    title: "Test Song",
    album: "Test Album",
    performers: ["Artist 1"],
    albumArtists: ["Artist 2"],
    genres: ["Rock"],
    year: 2024,
    track: 3,
    trackCount: 10,
    disc: 1,
    discCount: 2,
    durationSeconds: 215,
    audioBitrate: 320,
    audioSampleRate: 44100,
    audioChannels: 2,
    artworkPath: null,
    optimizedArtworkPath: null,
  });
});

test("createArtworkFilePaths derives stable output names", () => {
  const paths = createArtworkFilePaths(
    "D:/Music/Artist One/Album One/song title.mp3",
    "D:/Music",
    "./artworks-2026-05-17T12-34-56-789Z",
    {
      mimeType: "image/png",
      filename: "cover.png",
    },
  );

  assertEquals(paths, {
    originalPath:
      "./artworks-2026-05-17T12-34-56-789Z/Artist One__Album One__song title.png",
    optimizedPath:
      "./artworks-2026-05-17T12-34-56-789Z/Artist One__Album One__song title_optimized.png",
  });
});

test("createArtworksFolderPath appends a timestamp", () => {
  const folderPath = createArtworksFolderPath(
    new Date("2026-05-17T12:34:56.789Z"),
  );

  assertEquals(folderPath, "./artworks-2026-05-17T12-34-56-789Z");
});

test("parseLibraryMetadata returns timing data even for empty folders", async () => {
  const tempDir = await makeTempDir();

  try {
    const result = await parseLibraryMetadata(tempDir);

    assertEquals(result.sourceFolder, tempDir);
    assert(result.artworksFolder.startsWith("./artworks-"));
    assertEquals(result.filesScanned, 0);
    assertEquals(result.songsFound, 0);
    assert(result.durationMs >= 0);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});
