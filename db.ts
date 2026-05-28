import { sql } from "drizzle-orm";
import { songsTable, DBSelectSong } from "./schema.ts";
import { SongMetadata } from "./parseSong.ts";

/**
 * Batch insert or update (upsert) parsed songs in the database.
 * Conflicted paths will trigger a metadata overwrite to ensure records stay synchronized.
 * 
 * This function is pure and requires a Drizzle database client instance to be passed in.
 * 
 * @param db Drizzle database client
 * @param songs Array of SongMetadata records to save
 */
export async function insertSongs(
  db: any,
  songs: SongMetadata[],
  chunkSize = 1000 // Safely below PostgreSQL parameter limits (1000 songs * 15 columns = 15,000 params)
): Promise<void> {
  if (songs.length === 0) return;

  for (let i = 0; i < songs.length; i += chunkSize) {
    const chunk = songs.slice(i, i + chunkSize);
    const values = chunk.map((song) => ({
      path: song.path,
      title: song.title,
      album: song.album,
      performers: song.performers,
      albumArtists: song.albumArtists,
      genres: song.genres,
      year: song.year,
      track: song.track,
      trackCount: song.trackCount,
      disc: song.disc,
      discCount: song.discCount,
      durationSeconds: song.durationSeconds,
      audioBitrate: song.audioBitrate,
      audioSampleRate: song.audioSampleRate,
      audioChannels: song.audioChannels,
    }));

    await db
      .insert(songsTable)
      .values(values)
      .onConflictDoUpdate({
        target: songsTable.path,
        set: {
          title: sql`excluded.title`,
          album: sql`excluded.album`,
          performers: sql`excluded.performers`,
          albumArtists: sql`excluded.album_artists`,
          genres: sql`excluded.genres`,
          year: sql`excluded.year`,
          track: sql`excluded.track`,
          trackCount: sql`excluded.track_count`,
          disc: sql`excluded.disc`,
          discCount: sql`excluded.disc_count`,
          durationSeconds: sql`excluded.duration_seconds`,
          audioBitrate: sql`excluded.audio_bitrate`,
          audioSampleRate: sql`excluded.audio_sample_rate`,
          audioChannels: sql`excluded.audio_channels`,
        },
      });
  }
}

/**
 * Retrieve all songs currently stored in the database.
 * 
 * This function is pure and requires a Drizzle database client instance to be passed in.
 * 
 * @param db Drizzle database client
 * @returns Array of DBSelectSong records
 */
export async function getSongs(db: any): Promise<DBSelectSong[]> {
  return await db.select().from(songsTable);
}
