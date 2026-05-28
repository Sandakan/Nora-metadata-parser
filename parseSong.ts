import { File } from "node-taglib-sharp";

/**
 * Metadata record for a successfully parsed song.
 */
export interface SongMetadata {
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
}

/**
 * Details of a failure during the check or parsing stages.
 */
export interface ParseSongError {
  path: string;
  stage: "read_check" | "metadata_parse";
  error: string;
}

/**
 * Performance metrics for the batch parsing operation.
 */
export interface PerformanceMetrics {
  totalPaths: number;
  readableCount: number;
  parsedCount: number;
  failedCount: number;
  timings: {
    totalDurationMs: number;
    readCheckDurationMs: number;
    metadataParseDurationMs: number;
    averageReadCheckPerSongMs: number;
    averageMetadataParsePerSongMs: number;
  };
}

/**
 * Comprehensive results returned by the parseSong method.
 */
export interface ParseSongResult {
  songs: SongMetadata[];
  errors: ParseSongError[];
  metrics: PerformanceMetrics;
}

/**
 * Utility helper to check if read access is available for a file path.
 * It queries Deno permissions and attempts a stat call to verify readability.
 */
export async function checkReadAccess(filePath: string): Promise<boolean> {
  try {
    // Check Deno permission for reading this specific file path
    const permission = await Deno.permissions.query({ name: "read", path: filePath });
    if (permission.state === "denied") {
      return false;
    }
    
    // Attempt to open the file in read-only mode to verify actual read accessibility
    const file = await Deno.open(filePath, { read: true });
    file.close();
    return true;
  } catch {
    return false;
  }
}

/**
 * Parses an array of song paths, verifying read access first, extracting metadata,
 * measuring performance metrics, and handling errors gracefully.
 * 
 * @param songPaths Array of absolute or relative file paths to parse
 * @returns Comprehensive parse result containing successful metadata, errors, and timing stats
 */
export async function parseSong(songPaths: string[]): Promise<ParseSongResult> {
  const overallStart = performance.now();
  
  const songs: SongMetadata[] = [];
  const errors: ParseSongError[] = [];
  
  let readCheckTotalMs = 0;
  let metadataParseTotalMs = 0;
  
  let readableCount = 0;
  let parsedCount = 0;
  
  // 1. Check read access in parallel using Promise.all
  const readCheckStart = performance.now();
  const readCheckResults = await Promise.all(
    songPaths.map(async (path) => {
      const isReadable = await checkReadAccess(path);
      return { path, isReadable };
    })
  );
  readCheckTotalMs = performance.now() - readCheckStart;
  
  // 2. Iterate and parse valid songs sequentially
  for (const { path, isReadable } of readCheckResults) {
    if (!isReadable) {
      errors.push({
        path,
        stage: "read_check",
        error: "File is not readable or does not exist.",
      });
      continue;
    }
    
    readableCount++;
    
    // 3. Parse song metadata using node-taglib-sharp with high-resolution timing
    const parseStart = performance.now();
    let file: File | undefined;
    try {
      file = File.createFromPath(path);
      const tag = file.tag ?? {};
      const properties = file.properties ?? {};
      const metadataProperties = properties as unknown as Record<string, unknown>;
      
      const durationMilliseconds = typeof properties.durationMilliseconds === "number"
        ? properties.durationMilliseconds
        : typeof metadataProperties.duration === "number"
        ? (metadataProperties.duration as number)
        : null;

      const songRecord: SongMetadata = {
        path,
        title: typeof tag.title === "string" ? tag.title : null,
        album: typeof tag.album === "string" ? tag.album : null,
        performers: Array.isArray(tag.performers) ? tag.performers.filter(Boolean) : [],
        albumArtists: Array.isArray(tag.albumArtists) ? tag.albumArtists.filter(Boolean) : [],
        genres: Array.isArray(tag.genres) ? tag.genres.filter(Boolean) : [],
        year: typeof tag.year === "number" && Number.isFinite(tag.year) ? tag.year : null,
        track: typeof tag.track === "number" && Number.isFinite(tag.track) ? tag.track : null,
        trackCount: typeof tag.trackCount === "number" && Number.isFinite(tag.trackCount) ? tag.trackCount : null,
        disc: typeof tag.disc === "number" && Number.isFinite(tag.disc) ? tag.disc : null,
        discCount: typeof tag.discCount === "number" && Number.isFinite(tag.discCount) ? tag.discCount : null,
        durationSeconds: durationMilliseconds !== null ? durationMilliseconds / 1000 : null,
        audioBitrate: typeof properties.audioBitrate === "number" ? properties.audioBitrate : null,
        audioSampleRate: typeof properties.audioSampleRate === "number" ? properties.audioSampleRate : null,
        audioChannels: typeof properties.audioChannels === "number" ? properties.audioChannels : null,
      };
      
      songs.push(songRecord);
      parsedCount++;
    } catch (err) {
      errors.push({
        path,
        stage: "metadata_parse",
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      file?.dispose?.();
      const parseEnd = performance.now();
      metadataParseTotalMs += (parseEnd - parseStart);
    }
  }
  
  const overallEnd = performance.now();
  const totalDurationMs = overallEnd - overallStart;
  
  const metrics: PerformanceMetrics = {
    totalPaths: songPaths.length,
    readableCount,
    parsedCount,
    failedCount: errors.length,
    timings: {
      totalDurationMs,
      readCheckDurationMs: readCheckTotalMs,
      metadataParseDurationMs: metadataParseTotalMs,
      averageReadCheckPerSongMs: songPaths.length > 0 ? readCheckTotalMs / songPaths.length : 0,
      averageMetadataParsePerSongMs: readableCount > 0 ? metadataParseTotalMs / readableCount : 0,
    },
  };
  
  return {
    songs,
    errors,
    metrics,
  };
}

// Main execution block when file is run directly
if (import.meta.main) {
  const { collectAudioFiles } = await import("./main.ts");
  const FOLDER_PATH = "/Users/sandakannipunajith/Downloads/Music";

  console.log(`Scanning for audio files in: ${FOLDER_PATH}...`);
  try {
    const songPaths = await collectAudioFiles(FOLDER_PATH);
    console.log(`Found ${songPaths.length} audio files. Starting parsing...`);

    const result = await parseSong(songPaths);

    console.log("\n==========================================");
    console.log("      Song Parsing Performance Report      ");
    console.log("==========================================");
    console.log(`Total Files Checked:       ${result.metrics.totalPaths}`);
    console.log(`Readable Files:            ${result.metrics.readableCount}`);
    console.log(`Successfully Parsed:       ${result.metrics.parsedCount}`);
    console.log(`Failed Files:              ${result.metrics.failedCount}`);
    console.log("------------------------------------------");
    console.log("Timings:");
    console.log(`  Total execution time:    ${result.metrics.timings.totalDurationMs.toFixed(2)} ms`);
    console.log(`  Read check time (total): ${result.metrics.timings.readCheckDurationMs.toFixed(2)} ms`);
    console.log(`  Tag parsing time (total):${result.metrics.timings.metadataParseDurationMs.toFixed(2)} ms`);
    console.log(`  Avg read check per song: ${result.metrics.timings.averageReadCheckPerSongMs.toFixed(4)} ms`);
    console.log(`  Avg tag parse per song:  ${result.metrics.timings.averageMetadataParsePerSongMs.toFixed(4)} ms`);
    console.log("==========================================\n");

    if (result.errors.length > 0) {
      console.log(`Errors encountered (${result.errors.length}):`);
      result.errors.slice(0, 5).forEach((err, idx) => {
        console.log(`  [${idx + 1}] Stage: ${err.stage} | File: ${err.path}`);
        console.log(`      Error: ${err.error}`);
      });
      if (result.errors.length > 5) {
        console.log(`  ... and ${result.errors.length - 5} more errors.`);
      }
    }
  } catch (error) {
    console.error("Failed to run parsesong:", error);
  }
}
