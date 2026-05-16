#!/usr/bin/env node

/**
 * ccd-session-repair
 *
 * Rebuild Claude Code Desktop session metadata from existing JSONL transcript files.
 *
 * Problem: CCD stores session metadata (sidebar entries) in a local session store
 * that is NOT synced across devices. Even if you sync ~/.claude/projects/ via
 * Dropbox/iCloud/Baidu/etc., the sidebar shows nothing after switching computers.
 *
 * Solution: This tool scans your synced transcript files and rebuilds the missing
 * metadata entries so CCD recognizes your sessions again.
 *
 * Usage:
 *   npx ccd-session-repair       # scan and repair
 *   npx ccd-session-repair --dry-run  # preview without writing
 *   npx ccd-session-repair --help     # show help
 */

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const readline = require('readline');

// ─── CLI Argument Parsing ───────────────────────────────────────────

const args = process.argv.slice(2);
const flags = {
  help: args.includes('--help') || args.includes('-h'),
  dryRun: args.includes('--dry-run') || args.includes('-n'),
  quiet: args.includes('--quiet') || args.includes('-q'),
  projects: getArg('--projects', '-p'),
  store: getArg('--store', '-s'),
};

if (flags.help) {
  console.log(`
ccd-session-repair — Rebuild CCD session index from transcript files

USAGE:
  npx ccd-session-repair [options]

OPTIONS:
  --help, -h       Show this help
  --dry-run, -n    Scan and report without writing any files
  --quiet, -q      Minimal output (useful for scripting)
  --projects, -p   Custom path to ~/.claude/projects/
  --store, -s      Custom path to CCD session store

DESCRIPTION:
  Claude Code Desktop stores session metadata (what you see in the
  sidebar) separately from the actual conversation transcripts. When
  you sync ~/.claude/ via cloud storage, the transcripts arrive but
  the sidebar index does not. This tool rebuilds that index.

  No configuration. No accounts. No data leaves your machine.
`);
  process.exit(0);
}

function getArg(long, short) {
  const i = args.findIndex(a => a === long || a === short);
  if (i >= 0 && i + 1 < args.length) return args[i + 1];
  return null;
}

// ─── Path Detection ─────────────────────────────────────────────────

/**
 * Find the CCD session store directory.
 *
 * Layout:
 *   Windows: %LOCALAPPDATA%/Claude-3p/claude-code-sessions/{uuid}/0000...0001/
 *   macOS:   ~/Library/Application Support/Claude/claude-code-sessions/{uuid}/0000...0001/
 *   Linux:   ~/.config/Claude/claude-code-sessions/{uuid}/0000...0001/
 */
function findSessionStore() {
  if (flags.store) return flags.store;

  const base = detectSessionStoreBase();
  if (!base) return null;

  try {
    const entries = fs.readdirSync(base, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const subDir = path.join(base, entry.name, '00000000-0000-4000-8000-000000000001');
      if (fs.existsSync(subDir) && fs.statSync(subDir).isDirectory()) {
        return subDir;
      }
    }
  } catch (_) {
    // Permission or read error
  }
  return null;
}

function detectSessionStoreBase() {
  const platform = os.platform();
  if (platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'Claude-3p', 'claude-code-sessions');
  }
  if (platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'Claude', 'claude-code-sessions');
  }
  // Linux / other Unix
  const xdgData = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  // Try XDG first, then fallback to possible locations
  const candidates = [
    path.join(xdgData, 'Claude', 'claude-code-sessions'),
    path.join(os.homedir(), '.config', 'Claude', 'claude-code-sessions'),
    path.join(os.homedir(), '.local', 'share', 'Claude', 'claude-code-sessions'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return candidates[0]; // Default guess even if it doesn't exist yet
}

/**
 * Find the projects directory containing JSONL transcript files.
 *
 * Default: ~/.claude/projects/
 */
function findProjectsDir() {
  if (flags.projects) return flags.projects;
  return path.join(os.homedir(), '.claude', 'projects');
}

// ─── Directory Name Decoding ────────────────────────────────────────

/**
 * Decode a projects/ directory name back into a cwd path.
 *
 * Encoding rules observed from CCD:
 *   Windows: C--Users-alice  →  C:\Users\alice
 *            (drive letter + "--" for ":\", then "-" for "\")
 *   Unix:    -Users-alice    →  /Users/alice
 *            -home-alice     →  /home/alice
 *            (leading "-" for "/", then "-" for "/")
 *
 * We detect the Windows pattern by checking for a single letter
 * followed by "--" at the start (e.g. "C--", "D--").
 */
function decodeCwd(dirname) {
  // Windows: C--Users-alice → C:\Users\alice
  const winMatch = dirname.match(/^([A-Za-z])--(.+)$/);
  if (winMatch) {
    const drive = winMatch[1];
    const rest = winMatch[2].replace(/-/g, '\\');
    return `${drive}:\\${rest}`;
  }

  // Unix: -Users-alice → /Users/alice
  //       -home-alice  → /home/alice
  if (dirname.startsWith('-')) {
    return '/' + dirname.slice(1).replace(/-/g, '/');
  }

  // Fallback: treat all hyphens as path separators
  return '/' + dirname.replace(/-/g, '/');
}

// ─── JSONL Parsing ──────────────────────────────────────────────────

/**
 * Parse a JSONL session file and extract metadata.
 *
 * Returns: { title, createdAt, lastActivityAt, completedTurns }
 *
 * Reads the file line by line to avoid loading huge sessions into memory.
 */
async function parseJsonlFile(filePath) {
  let firstTs = null;
  let lastTs = null;
  let title = '';
  let turnCount = 0;
  let firstUserMsg = '';

  const rl = readline.createInterface({
    input: fs.createReadStream(filePath, { encoding: 'utf-8' }),
    crlfDelay: Infinity,
  });

  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    let obj;
    try {
      obj = JSON.parse(trimmed);
    } catch (_) {
      continue; // Skip malformed lines
    }

    // Track timestamps
    if (obj.timestamp) {
      if (!firstTs) firstTs = obj.timestamp;
      lastTs = obj.timestamp;
    }

    // AI-generated title (written at end of session)
    if (obj.aiTitle) {
      title = obj.aiTitle;
    }

    // Count user messages and capture first one as fallback title
    if (obj.type === 'user' && obj.message) {
      turnCount++;
      if (!firstUserMsg) {
        const content = obj.message.content;
        if (typeof content === 'string') {
          firstUserMsg = content;
        } else if (Array.isArray(content)) {
          // Find first text block
          const textBlock = content.find(c => typeof c === 'string' || (c && c.type === 'text'));
          if (textBlock) {
            firstUserMsg = typeof textBlock === 'string' ? textBlock : (textBlock.text || '');
          }
        }
      }
    }
  }

  // Use AI title if available, otherwise first user message
  if (!title && firstUserMsg) {
    title = firstUserMsg.replace(/[\r\n]+/g, ' ').trim();
    if (title.length > 80) {
      title = title.slice(0, 80);
    }
  }
  if (!title) {
    title = 'Untitled';
  }

  return {
    title,
    createdAt: isoToEpochMs(firstTs),
    lastActivityAt: isoToEpochMs(lastTs),
    completedTurns: turnCount,
  };
}

/**
 * Convert an ISO 8601 timestamp string to epoch milliseconds.
 */
function isoToEpochMs(isoString) {
  if (!isoString) return 0;
  try {
    const ms = new Date(isoString).getTime();
    return Number.isNaN(ms) ? 0 : ms;
  } catch (_) {
    return 0;
  }
}

// ─── Metadata File Creation ─────────────────────────────────────────

/**
 * Build and write a session metadata JSON file in CCD's expected format.
 */
function writeMetadata(storeDir, sessionId, cliSessionId, cwd, meta) {
  const data = {
    sessionId: `local_${sessionId}`,
    cliSessionId: cliSessionId,
    cwd: cwd,
    originCwd: cwd,
    createdAt: meta.createdAt,
    lastActivityAt: meta.lastActivityAt,
    model: 'claude-4',
    effort: 'medium',
    isArchived: false,
    title: meta.title,
    titleSource: meta.title ? 'auto' : '__none__',
    permissionMode: 'default',
    remoteMcpServersConfig: [],
    completedTurns: meta.completedTurns,
    alwaysAllowedReasons: [],
    sessionPermissionUpdates: [],
  };

  const fileName = `local_${sessionId}.json`;
  const filePath = path.join(storeDir, fileName);
  const json = JSON.stringify(data); // Single-line, CCD format

  fs.writeFileSync(filePath, json, { encoding: 'utf-8', mode: 0o644 });
  return filePath;
}

// ─── Main Repair Logic ──────────────────────────────────────────────

async function main() {
  const startTime = Date.now();

  if (!flags.quiet) {
    console.log('');
    console.log('  ccd-session-repair');
    console.log('  ─────────────────');
    if (flags.dryRun) {
      console.log('  DRY RUN — no files will be written');
    }
    console.log('');
  }

  // 1. Locate session store
  const storeDir = findSessionStore();
  if (!storeDir) {
    console.error('✗ Cannot find CCD session store.');
    console.error('  Make sure Claude Code Desktop is installed and has been run at least once.');
    console.error('');
    console.error('  Expected locations:');
    console.error(`    Windows: %LOCALAPPDATA%\\Claude-3p\\claude-code-sessions\\{id}\\0000...0001\\`);
    console.error(`    macOS:   ~/Library/Application Support/Claude/claude-code-sessions/{id}/0000...0001/`);
    console.error(`    Linux:   ~/.config/Claude/claude-code-sessions/{id}/0000...0001/`);
    console.error('');
    console.error('  Or specify manually: npx ccd-session-repair --store <path>');
    process.exit(1);
  }
  if (!flags.quiet) {
    console.log(`  Session store: ${storeDir}`);
  }

  // 2. Locate projects directory
  const projectsDir = findProjectsDir();
  if (!fs.existsSync(projectsDir)) {
    console.error(`✗ Projects directory not found: ${projectsDir}`);
    console.error('  Use --projects to specify a custom path.');
    process.exit(1);
  }
  if (!flags.quiet) {
    console.log(`  Projects dir:  ${projectsDir}`);
    console.log('');
  }

  // 3. Scan and repair
  let created = 0;
  let skipped = 0;
  let errors = 0;
  const createdList = [];

  try {
    const userDirs = fs.readdirSync(projectsDir, { withFileTypes: true })
      .filter(d => d.isDirectory());

    if (userDirs.length === 0) {
      console.log('  No user directories found in projects/. Nothing to do.');
      process.exit(0);
    }

    for (const userDir of userDirs) {
      const userDirPath = path.join(projectsDir, userDir.name);
      const cwd = decodeCwd(userDir.name);

      if (!flags.quiet) {
        console.log(`  ${userDir.name}/`);
      }

      let jsonlFiles;
      try {
        jsonlFiles = fs.readdirSync(userDirPath)
          .filter(f => f.endsWith('.jsonl'));
      } catch (_) {
        if (!flags.quiet) console.log(`    (cannot read directory, skipping)`);
        continue;
      }

      if (jsonlFiles.length === 0) {
        if (!flags.quiet) console.log(`    (no session files)`);
        continue;
      }

      for (const file of jsonlFiles) {
        const sessionId = file.replace(/\.jsonl$/, '');
        const metaFile = path.join(storeDir, `local_${sessionId}.json`);

        if (fs.existsSync(metaFile)) {
          skipped++;
          if (!flags.quiet) {
            console.log(`    ${sessionId}  ✓ (already indexed)`);
          }
          continue;
        }

        // Parse JSONL and create metadata
        const jsonlPath = path.join(userDirPath, file);
        try {
          if (!flags.quiet) {
            process.stdout.write(`    ${sessionId}  ⠏ parsing...`);
          }

          const meta = await parseJsonlFile(jsonlPath);

          if (flags.dryRun) {
            if (!flags.quiet) {
              process.stdout.write('\r\x1b[K'); // Clear line
              console.log(`    ${sessionId}  → would create index (title: "${meta.title}", ${meta.completedTurns} messages)`);
            }
            created++;
            createdList.push({ sessionId, meta, cwd });
          } else {
            writeMetadata(storeDir, sessionId, sessionId, cwd, meta);
            created++;
            if (!flags.quiet) {
              process.stdout.write('\r\x1b[K'); // Clear line
              console.log(`    ${sessionId}  ✔ indexed (title: "${meta.title}", ${meta.completedTurns} msgs)`);
            }
            createdList.push({ sessionId, meta, cwd });
          }
        } catch (err) {
          errors++;
          if (!flags.quiet) {
            process.stdout.write('\r\x1b[K');
            console.log(`    ${sessionId}  ✗ error: ${err.message}`);
          }
        }
      }
      if (!flags.quiet) console.log('');
    }
  } catch (err) {
    console.error(`✗ Failed to read projects directory: ${err.message}`);
    process.exit(1);
  }

  // 4. Report
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log('  ─────────────────────────────────────────────');
  if (flags.dryRun) {
    console.log(`  DRY RUN — ${created} would be created, ${skipped} already indexed, ${errors} errors`);
  } else {
    console.log(`  Created: ${created}  |  Already indexed: ${skipped}  |  Errors: ${errors}`);
  }
  console.log(`  Completed in ${elapsed}s`);
  console.log('');

  if (!flags.dryRun && created > 0) {
    console.log('  Restart Claude Code Desktop to see the restored sessions.');
    console.log('');
  }

  if (errors > 0) {
    process.exitCode = 1;
  }
}

main().catch(err => {
  console.error(`Fatal error: ${err.message}`);
  process.exit(1);
});
