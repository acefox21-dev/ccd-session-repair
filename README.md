# ccd-session-repair

Rebuild Claude Code Desktop session index from existing transcript files.

## The Problem

You sync `~/.claude/` across computers via Dropbox, iCloud, Syncthing, or any other cloud storage. The conversation transcripts (`.jsonl` files) arrive just fine. But when you open Claude Code Desktop, the sidebar is empty — **all your history sessions are missing**.

This happens because CCD stores session data in **two layers**:

| Layer | What | Synced? |
|-------|------|---------|
| Transcript files (`.jsonl`) | Your actual conversations | ✅ Yes (in `~/.claude/projects/`) |
| Session metadata (`.json`) | Sidebar index entries | ❌ No (in `AppData` / `Application Support`) |

When only the transcripts arrive without the metadata, CCD doesn't know the sessions exist.

## The Solution

**This tool rebuilds the missing metadata from the transcripts you already have.**

No accounts. No cloud services. No configuration. Just run it.

## Quick Start

```bash
npx ccd-session-repair
```

That's it. Restart Claude Code Desktop and your sessions are back.

### What it actually does

1. Scans `~/.claude/projects/` for all JSONL transcript files
2. Reads each file to extract the session title, timestamps, and message count
3. Checks if matching metadata exists in the CCD session store
4. Creates missing metadata entries so CCD recognizes the sessions
5. Skips files that are already properly indexed

## Options

```
npx ccd-session-repair --help        Show help
npx ccd-session-repair --dry-run     Preview without writing files
npx ccd-session-repair --quiet       Minimal output (for scripts)
npx ccd-session-repair --projects <path>   Custom projects directory
npx ccd-session-repair --store <path>      Custom session store path
```

## Supported Platforms

| Platform | Auto-detected session store location |
|----------|--------------------------------------|
| **Windows** | `%LOCALAPPDATA%\Claude-3p\claude-code-sessions\{uuid}\0000...0001\` |
| **macOS** | `~/Library/Application Support/Claude/claude-code-sessions/{uuid}/0000...0001/` |
| **Linux** | `~/.config/Claude/claude-code-sessions/{uuid}/0000...0001/` |

## Requirements

- **Node.js >= 16** (comes pre-installed on most developer machines)
- **Claude Code Desktop** installed and run at least once
- Transcript files present in `~/.claude/projects/`

## How It Works

### Session storage architecture

```
~/.claude/projects/                      ← Synced by you (Dropbox, iCloud, etc.)
  C--Users-alice/                        ← Encoded cwd path
    3f14d994-....jsonl                   ← Full conversation transcript
    7cd9f77f-....jsonl                   ← Another session

%LOCALAPPDATA%/Claude-3p/                ← NOT synced (local only)
  claude-code-sessions/
    {device-uuid}/
      00000000-0000-4000-8000-000000000001/
        local_3f14d994-....json          ← Sidebar index entry (metadata)
        local_7cd9f77f-....json          ← Another index entry
```

### What the metadata looks like

Each `local_{uuid}.json` file is a single-line JSON object:

```json
{"sessionId":"local_3f14d994-5f7a-4124-b27a-55089c2fa733","cliSessionId":"3f14d994-5f7a-4124-b27a-55089c2fa733","cwd":"C:\\Users\\alice","createdAt":1778471962447,"lastActivityAt":1778665695257,"title":"Building a React dashboard","completedTurns":42,...}
```

This tool reconstructs these from the corresponding `.jsonl` transcript.

## FAQ

### Do I need to run this every time I switch computers?

Yes. The session metadata is local to each machine. Run `npx ccd-session-repair` after syncing your files to a new computer.

### Is it safe to run multiple times?

Absolutely. It only creates metadata for sessions that don't already have it. Already-indexed sessions are skipped.

### What if my sessions are in a custom location?

Use the `--projects` flag:

```bash
npx ccd-session-repair --projects /mnt/d/BaiduSyncdisk/ClaudeCloud/.claude-data/projects
```

### Does this modify my conversation data?

No. It only reads the `.jsonl` transcript files. It never writes to them. New files are only created in the session store.

### Can this recover deleted sessions?

Only if the `.jsonl` transcript file still exists in `~/.claude/projects/`. This tool does not recover deleted files — it rebuilds the index for files that are already there.

## Related

- [Claude Code Desktop](https://claude.com/download) — Official download
- [Issue #29172](https://github.com/anthropics/claude-code/issues/29172) — "Sessions disappear from sidebar after restart" (acknowledged bug)
- [Issue #26452](https://github.com/anthropics/claude-code/issues/26452) — "Session disappeared after logout/restart"

## License

MIT
