# Nora Application: Optimized Metadata Parsing

This repository is designed to test, benchmark, and demonstrate parsing and database synchronization improvements for the **Nora** application. It implements robust, parallelized song metadata extraction, multi-threaded artwork processing, and high-performance database upserts.

---

## 🚀 Key Features

- **Parallel File Checking**: Employs parallelized read access checks via `Promise.all` before initiating sequential tag extraction, preventing I/O blocking.
- **Robust Tag Parsing**: Utilizes `node-taglib-sharp` to extract rich audio properties (bitrate, sample rate, channels, track and disc details, duration, etc.) across diverse formats.
- **Worker Thread Pool for Artworks**: Offloads image decoding and optimization (scaling down to 50x50 WebP thumbnails) to a dynamic worker pool using `sharp`.
  - Workers run with restricted concurrency (`sharp.concurrency(1)`) to avoid CPU trashing and minimize context-switching overhead.
- **In-Memory database with PGlite & Drizzle ORM**: Integrates `@electric-sql/pglite` and `drizzle-orm` for fast, lightweight in-memory SQL persistence.
- **Efficient Chunked Upserts**: Includes batching implementations (`insertSongs`) with native `ON CONFLICT DO UPDATE` behavior to sync metadata on I/O changes cleanly.

---

## 📁 Repository Structure

- 📜 **`main.ts`**: The main entry point. Coordinates directory scanning, worker pool management, and catalog output (`songs-metadata.json`).
- 📜 **`artwork_worker.ts`**: Worker script that isolates heavy CPU operations for extracting, resizing, and optimizing artwork to WebP formats using `sharp`.
- 📜 **`parseSong.ts`**: Contains the core logic for the file checks and high-resolution timing metrics during metadata parsing.
- 📜 **`db.ts` / `schema.ts`**: Defines the `songs` table Postgres schema and database insertion/upsert operations using Drizzle ORM.
- 🧪 **Benchmarks**:
  - `benchmark.ts`: Measures performance improvements between sequential and parallel read-check workflows.
  - `db_benchmark.ts`: Evaluates bulk insertion rates, upsert speeds, and query performance using in-memory PGlite.
- 🧪 **Tests**: `main_test.ts`, `parseSong_test.ts`, `db_test.ts` provide unit tests for validating parser resilience, database functionality, and directory scanning.

---

## 🛠️ Deno Tasks & Commands

Deno tasks are configured in [`deno.json`](file:///Users/sandakannipunajith/Documents/Developments/Tests/optimized-metadata-parsing/deno.json) for easy execution.

### 1. Run Library Parsing & Artwork Optimization (CLI)
Runs the library metadata parser. Supports both an interactive configuration prompt (when run with no options) and customizable command-line flags.
```bash
# Start with interactive inputs
deno task dev

# Run with customized command-line options directly (non-interactive)
deno task dev --folder /path/to/music --output ./metadata.json --workers 8 --jobs 200
```

#### Available CLI Options:
* `-f, --folder <path>`: Path to scan for audio files (defaults to `"/Users/sandakannipunajith/Downloads/Music"`)
* `-o, --output <path>`: Path to write the output JSON (defaults to `"./songs-metadata.json"`)
* `-w, --workers <count>`: Number of concurrent artwork workers (defaults dynamically based on CPU threads)
* `-j, --jobs <capacity>`: Maximum capacity of the pending jobs queue (defaults to `workers * 25`)

### 2. Run Main Parse Performance Report
Performs parallel checks and sequentially parses audio files, outputting detailed high-resolution performance timers.
```bash
deno task parse
```

### 3. Run Parser Benchmarks
Runs comparative benchmarks measuring sequential versus parallel metadata extraction techniques.
```bash
deno task benchmark
```

### 4. Run Database Benchmarks
Measures write speeds (songs/sec), upsert conflicts, and query speeds across different batch sizes.
```bash
deno task benchmark-db
```

### 5. Run Unit Tests
Run the project's test suite to verify implementation correctness:
```bash
deno test --allow-read --allow-write --allow-env
```

---

## 📦 Compiling to a Standalone Binary

To package this tool into a single standalone executable, you **must include** the dynamic worker script (`artwork_worker.ts`) using Deno's `--include` compiler flag. Failing to specify this will cause a `Module not found` error when the binary attempts to launch background worker threads.

### Compile Command
Run the pre-configured Deno task:
```bash
deno task compile
```

Or run the underlying command directly:
```bash
deno compile --output dist/optimized-metadata-parsing --allow-read --allow-write --allow-env --allow-ffi --include artwork_worker.ts --include node_modules/@img/sharp-libvips-darwin-arm64/lib/libvips-cpp.8.17.3.dylib main.ts
```

---

## 📦 Tech Stack

- **Runtime**: [Deno](https://deno.com)
- **Metadata Tagging**: `node-taglib-sharp`
- **Image Processing**: `sharp`
- **ORM**: `drizzle-orm`
- **Database Engine**: `@electric-sql/pglite`

---

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.
