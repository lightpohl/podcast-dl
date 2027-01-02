# AGENTS.md

`podcast-dl` is a Node CLI for downloading and archiving podcasts from RSS feeds. It is plain JavaScript (ES modules), published to npm and as standalone binaries.

## Commands

```bash
npm ci
npm test                             # all tests
npx vitest run bin/util.test.js      # one file
npm run lint
npm run format                       # CI runs format:check
node bin/bin.js --file feed.xml --list   # run locally without downloading
```

CI runs lint, format check and tests. Run all three before calling a change done.

## Layout

- `bin/bin.js`: entry point; reads options and runs the whole flow
- `bin/commander.js`, `bin/validate.js`: option definitions and validation
- `bin/util.js`: feed fetching and parsing, MIME/extension maps, temp files, shell escaping
- `bin/items.js`: filters episodes and builds the list to download
- `bin/async.js`: downloads, retries, concurrency and per-episode post-processing
- `bin/ffmpeg.js`, `bin/exec.js`: ffmpeg conversion/metadata and the `--exec` hook
- `bin/name-limit.js`: shortens names the filesystem can't store; fit complete paths, after any extension change
- `bin/naming.js`, `bin/archive.js`, `bin/meta.js`: filename templates, archive file, metadata JSON
- `lib/rss-parser/`: local fork of rss-parser; edit it directly. New feed tags go in `fields.js`.

Tests sit next to the source as `bin/*.test.js`.

## Adding or changing an option

1. Define it in `bin/commander.js`.
2. Destructure it in `bin/bin.js` and pass it to the functions that need it.
3. Add tests, including `bin/commander.test.js`.
4. Update the options table in `README.md`, and `docs/examples.md` if an example helps.

## Things to preserve

- **Existing users' files:** changing default filenames or archive keys makes people re-download episodes. Treat either as a breaking change.
- **Safe writes:** download to a `getTempPath` file, then use `publishTempFile`. It never replaces an existing file unless `--override` is set, including with concurrent `--threads`.
- **Untrusted feeds:** feed values can be missing or malformed. Pass them through `getSafeName` for filenames and `escapeArgForShell` for `--exec`; give ffmpeg an argument array, not a shell string.
- **Output:** log through `bin/logger.js`, not `console`, so `LOG_LEVEL` is respected.
- **Compatibility:** support Node 18.17+ on Linux, macOS and Windows. `build.cjs` bundles to CommonJS, so avoid top-level `await`.

Tests should not need the network or a real ffmpeg: mock modules, or start a local HTTP server as `bin/feed.test.js` does.

## Commits and releases

Use Conventional Commits (`fix:`, `feat:`, `chore:`). release-please uses them to set the version and write the changelog, so don't edit `CHANGELOG.md` or the `package.json` version by hand.
