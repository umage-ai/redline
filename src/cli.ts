#!/usr/bin/env node
// redline init [dir] [--agents=claude,gemini,copilot|all|none] [--claude-md] [--mcp] [--dry-run] [--yes]
//   Sets a repo up for Redline with any coding agent; see src/init.ts for what is written.
// redline mcp [dir] [--url <dev server>] [--dir .redline]
//   MCP server (stdio) with the notes as tools; see src/mcp.ts.
// Flags are checked per command (src/cli-args.ts): --help/-h prints the usage, unknown flags exit 1.

import { promises as fs } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { BASELINE_AGENTS, detect, GUIDE, HARNESSES, initRepo, type Harness } from './init.ts';
import { parseArgs } from './cli-args.ts';
import { findRoot } from './server/root.ts';
import { runMcp } from './mcp.ts';

const USAGE = `Usage: redline init [dir] [--agents=<list>] [--here] [--claude-md] [--mcp] [--dry-run] [--yes]
       redline mcp [dir] [--url <dev server url>] [--dir .redline]
       redline [init|mcp] --help   (or -h) print this and change nothing

Always writes ${GUIDE} and an AGENTS.md section (Codex, Cursor, Copilot,
Windsurf, Zed, Amp, Jules, OpenCode, …) and gitignores .redline/.

  --agents=<list>  extras: ${HARNESSES.join(', ')}, "all" or "none" (${BASELINE_AGENTS.slice(1).join(', ')}
                   need nothing extra and are accepted too). Default: the ones found in the repo
                   (CLAUDE.md or .claude/, GEMINI.md or .gemini/, .github/copilot-instructions.md …).
                   Listed harnesses also get a CLAUDE.md / GEMINI.md if the repo has none.
  --here           install in [dir] itself, not at its repo root (only when the plugin's \`root\` option
                   points there too).
  --claude-md      same as --agents=claude (kept for older setups).
  --mcp            also register the redline MCP server (.mcp.json, plus VS Code, Gemini, Cursor configs).
  --dry-run        list what would change, change nothing.
  --yes            don't ask before writing (in a terminal, init lists the changes and asks first).

In a monorepo, run it anywhere: it installs at the repo root (nearest .git), where every app's notes go.

redline mcp serves the notes to agents as MCP tools (list_notes, get_note, update_note). It uses the
running dev server (found via .redline/servers.json, or --url), so any note store works; with none
running it reads and writes .redline/ directly.`;

const parsed = parseArgs(process.argv.slice(2));
if (parsed.kind === 'help') { console.log(USAGE); process.exit(0); }
if (parsed.kind === 'error') { console.error(`${parsed.message}\n\n${USAGE}`); process.exit(1); }
const { cmd, flags } = parsed;
const flag = (name: string) => flags.get(name);
const given = path.resolve(parsed.dir ?? '.');

// Notes live at the repo root (nearest .git), so the guide goes there too, even when run inside apps/web.
const target = flag('--here') !== undefined ? given : findRoot(given);

async function init() {
  const list = flag('--agents');
  let harnesses: Harness[] | undefined;
  if (list !== undefined) {
    const names = list.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    const bad = names.filter(n => n !== 'all' && n !== 'none' && !HARNESSES.includes(n as Harness) && !BASELINE_AGENTS.includes(n));
    if (bad.length) { console.error(`Unknown agent(s): ${bad.join(', ')}\n\n${USAGE}`); process.exit(1); }
    harnesses = names.includes('all') ? [...HARNESSES] : names.filter((n): n is Harness => HARNESSES.includes(n as Harness));
  }
  if (flag('--claude-md') !== undefined) harnesses = [...new Set([...(harnesses ?? detect(target)), 'claude' as const])];

  if (target !== given) console.log(`Monorepo: setting up the repo root ${target} (notes from every app go to its .redline/).
`);
  const skill = await fs.readFile(fileURLToPath(new URL('../skill/SKILL.md', import.meta.url)), 'utf8');
  const opts = { skill, harnesses, createMissing: harnesses !== undefined, mcp: flag('--mcp') !== undefined ? mcpCommand(target) : undefined };
  const ask = process.stdin.isTTY && process.stdout.isTTY && flag('--yes') === undefined;
  if (flag('--dry-run') !== undefined || ask) {
    const plan = await initRepo(target, { ...opts, dryRun: true });
    for (const l of plan) console.log(l);
    if (!plan.some(l => l.startsWith('✓'))) return;
    if (!ask) { console.log('\nDry run: nothing written.'); return; }
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = (await rl.question('\nWrite these (✓) changes? [Y/n] ')).trim().toLowerCase();
    rl.close();
    if (answer && !answer.startsWith('y')) { console.log('Nothing written.'); return; }
  }
  const log = await initRepo(target, opts);
  if (!ask) for (const l of log) console.log(l);
  const used = harnesses ?? detect(target);
  console.log(`\nAgents: AGENTS.md + Agent Skills${used.length ? ', ' + used.join(', ') : ''}.`);
  console.log('Next: add the plugin to your dev server (see README), run dev, press Alt+Shift+R.');
}

/** How agents should start the MCP server: this install via node when it's inside the repo, else npx. */
function mcpCommand(root: string) {
  const cli = path.relative(root, fileURLToPath(import.meta.url)).replace(/\\/g, '/');
  return !cli.startsWith('..') && !path.isAbsolute(cli) && cli.endsWith('.js')
    ? { command: 'node', args: [cli, 'mcp'] }
    : { command: 'npx', args: ['-y', '@umage.ai/redline', 'mcp'] };
}

async function mcp() {
  const pkg = JSON.parse(await fs.readFile(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'));
  await runMcp({ root: target, dir: flag('--dir') || undefined, url: flag('--url') || process.env.REDLINE_URL || undefined, version: pkg.version });
}

if (cmd === 'init') await init();
else await mcp();
