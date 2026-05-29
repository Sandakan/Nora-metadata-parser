import test from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import { checkReadAccess, parseSong } from "./parseSong.ts";

const assertEquals = (actual: any, expected: any, message?: string) => assert.deepEqual(actual, expected, message);
const assertGreater = (actual: number, expected: number, message?: string) => assert.ok(actual > expected, message || `${actual} is not greater than ${expected}`);

test("checkReadAccess identifies existing and non-existing files", async () => {
  const tempFile = "./temp_test_read_access_file.txt";
  await fs.writeFile(tempFile, "temp content", "utf-8");
  try {
    // Should return true for existing file
    const exists = await checkReadAccess(tempFile);
    assert(exists, "Expected temp file to be readable");

    // Should return false for non-existing file
    const nonExistent = await checkReadAccess("./non_existent_file.mp3");
    assertEquals(nonExistent, false, "Expected non-existing file to not be readable");
  } finally {
    try {
      await fs.rm(tempFile, { force: true });
    } catch {}
  }
});

test("parseSong handles empty inputs and returns clear metrics", async () => {
  const result = await parseSong([]);

  assertEquals(result.songs, []);
  assertEquals(result.errors, []);
  assertEquals(result.metrics.totalPaths, 0);
  assertEquals(result.metrics.readableCount, 0);
  assertEquals(result.metrics.parsedCount, 0);
  assertEquals(result.metrics.failedCount, 0);
  assert(result.metrics.timings.totalDurationMs >= 0);
  assert(result.metrics.timings.readCheckDurationMs >= 0);
  assertEquals(result.metrics.timings.metadataParseDurationMs, 0);
});

test("parseSong handles non-existent files at read_check stage", async () => {
  const fakePath = "./this_file_does_not_exist_at_all.mp3";
  const result = await parseSong([fakePath]);

  assertEquals(result.songs.length, 0);
  assertEquals(result.errors.length, 1);
  assertEquals(result.errors[0].path, fakePath);
  assertEquals(result.errors[0].stage, "read_check");
  assert(result.errors[0].error.includes("not readable"));
  
  assertEquals(result.metrics.totalPaths, 1);
  assertEquals(result.metrics.readableCount, 0);
  assertEquals(result.metrics.parsedCount, 0);
  assertEquals(result.metrics.failedCount, 1);
  assertGreater(result.metrics.timings.totalDurationMs, 0);
  assertGreater(result.metrics.timings.readCheckDurationMs, 0);
  assertEquals(result.metrics.timings.metadataParseDurationMs, 0);
});

test("parseSong handles invalid audio files at metadata_parse stage", async () => {
  const tempFile = "./temp_test_invalid_audio.mp3";
  await fs.writeFile(tempFile, "not a real mp3 file contents", "utf-8");

  try {
    const result = await parseSong([tempFile]);

    assertEquals(result.songs.length, 0);
    assertEquals(result.errors.length, 1);
    assertEquals(result.errors[0].path, tempFile);
    assertEquals(result.errors[0].stage, "metadata_parse");
    
    assertEquals(result.metrics.totalPaths, 1);
    assertEquals(result.metrics.readableCount, 1);
    assertEquals(result.metrics.parsedCount, 0);
    assertEquals(result.metrics.failedCount, 1);
    assertGreater(result.metrics.timings.totalDurationMs, 0);
    assertGreater(result.metrics.timings.readCheckDurationMs, 0);
    assertGreater(result.metrics.timings.metadataParseDurationMs, 0);
  } finally {
    try {
      await fs.rm(tempFile, { force: true });
    } catch {}
  }
});

test("parseSong handles unreadable files gracefully", async () => {
  const tempFile = "./temp_test_unreadable.mp3";
  await fs.writeFile(tempFile, "unreadable test data", "utf-8");
  
  try {
    // Revoke all permissions on Unix/macOS to simulate an unreadable file
    await fs.chmod(tempFile, 0o000);

    const result = await parseSong([tempFile]);

    assertEquals(result.songs.length, 0);
    assertEquals(result.errors.length, 1);
    assertEquals(result.errors[0].path, tempFile);
    assertEquals(result.errors[0].stage, "read_check");
    assert(result.errors[0].error.includes("not readable"));

    assertEquals(result.metrics.readableCount, 0);
    assertEquals(result.metrics.failedCount, 1);
  } finally {
    try {
      // Restore permissions before deleting to clean up properly
      await fs.chmod(tempFile, 0o600);
      await fs.rm(tempFile, { force: true });
    } catch {}
  }
});

test("parseSong handles actively written / incomplete audio files safely", async () => {
  const tempFile = "./temp_test_incomplete_write.mp3";
  
  // Open file with write capability
  const fileHandle = await fs.open(tempFile, "w");
  
  try {
    // Write partial corrupted header representing an active incomplete write stream
    const partialData = Buffer.from("ID3 incomplete audio data...");
    await fileHandle.write(partialData);

    const result = await parseSong([tempFile]);

    // Active/corrupted files should fail gracefully at parsing stage
    assertEquals(result.songs.length, 0);
    assertEquals(result.errors.length, 1);
    assertEquals(result.errors[0].path, tempFile);
    assertEquals(result.errors[0].stage, "metadata_parse");

    assertEquals(result.metrics.readableCount, 1);
    assertEquals(result.metrics.parsedCount, 0);
    assertEquals(result.metrics.failedCount, 1);
  } finally {
    await fileHandle.close();
    try {
      await fs.rm(tempFile, { force: true });
    } catch {}
  }
});

test("parseSong handles mixed inputs (valid songs + all edge cases) correctly without blocking", async () => {
  // Try to locate one real song from the Music folder for testing correct path handling
  let validSongPath = "";
  try {
    const { collectAudioFiles } = await import("./main.ts");
    const files = await collectAudioFiles("/Users/sandakannipunajith/Downloads/Music");
    if (files.length > 0) {
      validSongPath = files[0];
    }
  } catch {
    // Graceful fallback if permission or files are unavailable in this environment
  }

  // 1. Create unreadable file
  const unreadableFile = "./temp_mixed_unreadable.mp3";
  await fs.writeFile(unreadableFile, "unreadable", "utf-8");
  await fs.chmod(unreadableFile, 0o000);

  // 2. Create corrupted / written file
  const corruptedFile = "./temp_mixed_corrupted.mp3";
  await fs.writeFile(corruptedFile, "corrupted file contents", "utf-8");

  // 3. Define a non-existent file
  const nonExistentFile = "./temp_mixed_non_existent.mp3";

  // Assemble batch
  const batchPaths = [unreadableFile, corruptedFile, nonExistentFile];
  if (validSongPath) {
    batchPaths.push(validSongPath);
  }

  try {
    const result = await parseSong(batchPaths);

    // Verify error categorization for edge cases
    const unreadableErr = result.errors.find(e => e.path === unreadableFile);
    const nonExistentErr = result.errors.find(e => e.path === nonExistentFile);
    const corruptedErr = result.errors.find(e => e.path === corruptedFile);

    assert(unreadableErr && unreadableErr.stage === "read_check");
    assert(nonExistentErr && nonExistentErr.stage === "read_check");
    assert(corruptedErr && corruptedErr.stage === "metadata_parse");

    if (validSongPath) {
      // Confirms valid song was parsed successfully in the same batch
      const parsedSong = result.songs.find(s => s.path === validSongPath);
      assert(parsedSong, "Expected the correct song path to be parsed successfully");
      assertEquals(result.metrics.parsedCount, 1);
    }
  } finally {
    try {
      await fs.chmod(unreadableFile, 0o600);
      await fs.rm(unreadableFile, { force: true });
    } catch {}
    try {
      await fs.rm(corruptedFile, { force: true });
    } catch {}
  }
});
