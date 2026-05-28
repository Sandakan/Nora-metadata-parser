import { assert, assertEquals } from "@std/assert";
import {
  buildSongRecord,
  collectAudioFiles,
  createArtworkFilePaths,
  createArtworksFolderPath,
  isAudioFilePath,
  parseLibraryMetadata,
} from "./main.ts";

Deno.test("isAudioFilePath detects supported song extensions", () => {
  assert(isAudioFilePath("song.mp3"));
  assert(isAudioFilePath("song.FLAC"));
  assert(!isAudioFilePath("notes.txt"));
});

Deno.test("collectAudioFiles walks nested directories and filters by extension", async () => {
  const tempDir = await Deno.makeTempDir();

  try {
    await Deno.mkdir(`${tempDir}/nested`, { recursive: true });
    await Deno.writeTextFile(`${tempDir}/track-one.mp3`, "placeholder");
    await Deno.writeTextFile(`${tempDir}/nested/track-two.flac`, "placeholder");
    await Deno.writeTextFile(`${tempDir}/nested/readme.txt`, "placeholder");

    const files = await collectAudioFiles(tempDir);

    assertEquals(
      files.sort(),
      [
        `${tempDir}/nested/track-two.flac`,
        `${tempDir}/track-one.mp3`,
      ].sort(),
    );
  } finally {
    await Deno.remove(tempDir, { recursive: true });
  }
});

Deno.test("buildSongRecord maps taglib data into the JSON shape", () => {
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
  });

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

Deno.test("createArtworkFilePaths derives stable output names", () => {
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

Deno.test("createArtworksFolderPath appends a timestamp", () => {
  const folderPath = createArtworksFolderPath(
    new Date("2026-05-17T12:34:56.789Z"),
  );

  assertEquals(folderPath, "./artworks-2026-05-17T12-34-56-789Z");
});

Deno.test("parseLibraryMetadata returns timing data even for empty folders", async () => {
  const tempDir = await Deno.makeTempDir();

  try {
    const result = await parseLibraryMetadata(tempDir);

    assertEquals(result.sourceFolder, tempDir);
    assert(result.artworksFolder.startsWith("./artworks-"));
    assertEquals(result.filesScanned, 0);
    assertEquals(result.songsFound, 0);
    assert(result.durationMs >= 0);
  } finally {
    await Deno.remove(tempDir, { recursive: true });
  }
});
