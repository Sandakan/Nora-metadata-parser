import { pgTable, text, integer, doublePrecision } from "drizzle-orm/pg-core";

/**
 * Drizzle schema for the "songs" table.
 * Maps exact SongMetadata fields to native PostgreSQL types.
 */
export const songsTable = pgTable("songs", {
  path: text("path").primaryKey(),
  title: text("title"),
  album: text("album"),
  performers: text("performers").array().notNull(),
  albumArtists: text("album_artists").array().notNull(),
  genres: text("genres").array().notNull(),
  year: integer("year"),
  track: integer("track"),
  trackCount: integer("track_count"),
  disc: integer("disc"),
  discCount: integer("disc_count"),
  durationSeconds: doublePrecision("duration_seconds"),
  audioBitrate: integer("audio_bitrate"),
  audioSampleRate: integer("audio_sample_rate"),
  audioChannels: integer("audio_channels"),
});

export type DBInsertSong = typeof songsTable.$inferInsert;
export type DBSelectSong = typeof songsTable.$inferSelect;
