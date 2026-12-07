import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from '../../src/cli-args.ts';

const CLI = fileURLToPath(new URL('../../src/cli.ts', import.meta.url));
const run = (cwd: string, ...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const emptyRepo = async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'redline-cli-'));
  await fs.mkdir(path.join(root, '.git'));
  return root;
};

test('cli args: --help or -h anywhere asks for the usage, before anything runs', () => {
  for (const argv of [[], ['help'], ['--help'], ['-h'], ['init', '--help'], ['init', '-h'], ['init', '.', '--yes', '-h'], ['mcp', '--help'], ['init', '--bogus', '--help']])
    assert.deepEqual(parseArgs(argv), { kind: 'help' }, argv.join(' '));
});

test('cli args: unknown commands, unknown flags, values on boolean flags and extra folders are errors', () => {
  const err = (argv: string[]) => { const p = parseArgs(argv); return p.kind === 'error' ? p.message : `not an error: ${p.kind}`; };
  assert.match(err(['inti']), /Unknown command: inti/);
  assert.match(err(['init', '--dryrun']), /Unknown option for redline init: --dryrun/);
  assert.match(err(['init', '-y']), /Unknown option for redline init: -y/);
  assert.match(err(['init', '--url=http://x']), /Unknown option for redline init: --url/);   // mcp's flag, not init's
  assert.match(err(['mcp', '--yes']), /Unknown option for redline mcp: --yes/);
  assert.match(err(['init', '--yes=no']), /--yes takes no value/);
  assert.match(err(['init', 'a', 'b']), /takes one folder, got: a b/);
});

test('cli args: values with = or a space, flags without a value, the folder in any position', () => {
  const ok = (argv: string[]) => { const p = parseArgs(argv); assert.equal(p.kind, 'run', argv.join(' ')); return p as Extract<typeof p, { kind: 'run' }>; };
  let p = ok(['init', '--agents=claude,gemini', 'apps/web', '--yes']);
  assert.deepEqual([...p.flags], [['--agents', 'claude,gemini'], ['--yes', '']]);
  assert.equal(p.dir, 'apps/web');
  p = ok(['init', '--agents', 'claude', '--dry-run']);
  assert.deepEqual([...p.flags], [['--agents', 'claude'], ['--dry-run', '']]);
  assert.equal(p.dir, undefined);
  p = ok(['init', '--agents', '--mcp']);                                          // no list given: '' as before
  assert.equal(p.flags.get('--agents'), '');
  p = ok(['mcp', 'site', '--url', 'http://localhost:5173', '--dir=.notes']);
  assert.deepEqual([p.dir, p.flags.get('--url'), p.flags.get('--dir')], ['site', 'http://localhost:5173', '.notes']);
});

test('cli: `init --help` prints the usage, exits 0 and writes nothing (it used to run init)', async () => {
  const root = await emptyRepo();
  for (const h of ['--help', '-h']) {
    const r = run(root, 'init', h);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^Usage: redline init/);
    assert.deepEqual(await fs.readdir(root), ['.git'], h);
  }
});

test('cli: an unknown flag exits 1 with the usage on stderr and writes nothing', async () => {
  const root = await emptyRepo();
  const r = run(root, 'init', '--yse');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Unknown option for redline init: --yse\n\nUsage:/);
  assert.equal(r.stdout, '');
  assert.deepEqual(await fs.readdir(root), ['.git']);
  assert.equal(run(root, 'nope').status, 1);
});

test('cli: init with known flags still writes (not a TTY, so it does not ask)', async () => {
  const root = await emptyRepo();
  const r = run(root, 'init', '--agents=none');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual((await fs.readdir(root)).sort(), ['.agents', '.git', '.gitignore', 'AGENTS.md']);
});
