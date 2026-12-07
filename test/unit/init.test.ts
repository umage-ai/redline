import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detect, GUIDE, importsAgentsMd, initRepo, section } from '../../src/init.ts';

const skill = '---\nname: redline\n---\n# test skill\n';
const repo = () => fs.mkdtemp(path.join(os.tmpdir(), 'redline-init-'));
const read = (root: string, f: string) => fs.readFile(path.join(root, f), 'utf8');
const has = (root: string, f: string) => existsSync(path.join(root, f));

test('init: a bare repo gets the open standards only (Agent Skills + AGENTS.md)', async () => {
  const root = await repo();
  await initRepo(root, { skill });
  assert.equal(await read(root, GUIDE), skill);
  assert.match(await read(root, 'AGENTS.md'), /## UI feedback \(Redline\)[\s\S]*\.agents\/skills\/redline\/SKILL\.md/);
  assert.match(await read(root, '.gitignore'), /^\.redline\/$/m);
  for (const f of ['.claude', 'CLAUDE.md', 'GEMINI.md', '.gemini', '.github']) assert.equal(has(root, f), false, f);
});

test('init: detects Claude, Gemini and Copilot from their files and only touches what exists', async () => {
  const root = await repo();
  await fs.writeFile(path.join(root, 'CLAUDE.md'), '# App\n');
  await fs.mkdir(path.join(root, '.gemini'));
  await fs.mkdir(path.join(root, '.github'));
  await fs.writeFile(path.join(root, '.github/copilot-instructions.md'), 'Use pnpm.\n');
  assert.deepEqual(detect(root), ['claude', 'gemini', 'copilot']);
  await initRepo(root, { skill });
  assert.equal(await read(root, '.claude/skills/redline/SKILL.md'), skill);
  assert.match(await read(root, 'CLAUDE.md'), /^# App\n\n## UI feedback \(Redline\)[\s\S]*`\.claude\/skills\/redline\/SKILL\.md`/);   // the copy Claude Code loads
  assert.equal(has(root, 'GEMINI.md'), false);                       // detected via .gemini/, not created
  assert.match(await read(root, '.gemini/commands/redline.toml'), /prompt = """\nWork through[\s\S]*\{\{args\}\}/);
  assert.match(await read(root, '.github/prompts/redline.prompt.md'), /^---\ndescription: .+\n---\n[\s\S]*\(\.\.\/\.\.\/\.agents\/skills\/redline\/SKILL\.md\)/);
});

test('init: asked-for harnesses get CLAUDE.md (importing AGENTS.md) and GEMINI.md created', async () => {
  const root = await repo();
  await initRepo(root, { skill, harnesses: ['claude', 'gemini'], createMissing: true });
  assert.equal(await read(root, 'CLAUDE.md'), '# Project notes\n\n@AGENTS.md\n');   // the section lives in AGENTS.md
  assert.match(await read(root, 'GEMINI.md'), /## UI feedback \(Redline\)/);
  assert.equal(has(root, '.github'), false);
});

test('init: re-running refreshes the skill and adds each section once', async () => {
  const root = await repo();
  await fs.writeFile(path.join(root, '.gitignore'), 'node_modules');
  await initRepo(root, { skill, harnesses: ['claude'], createMissing: true });
  const log = await initRepo(root, { skill: skill + 'v2\n', harnesses: ['claude'], createMissing: true });
  await fs.appendFile(path.join(root, 'CLAUDE.md'), '\nMore notes.\n');
  await initRepo(root, { skill: skill + 'v2\n', harnesses: ['claude'], createMissing: true });   // CLAUDE.md still imports AGENTS.md: no section of its own
  assert.equal((await read(root, 'AGENTS.md')).split('## UI feedback (Redline)').length, 2);
  assert.equal(await read(root, 'CLAUDE.md'), '# Project notes\n\n@AGENTS.md\n\nMore notes.\n');
  assert.equal((await read(root, '.gitignore')).match(/\.redline\//g)?.length, 1);
  assert.match(await read(root, '.gitignore'), /^node_modules\n/);
  assert.equal(await read(root, GUIDE), skill + 'v2\n');
  assert.ok(log.some(l => l.includes('AGENTS.md already has the Redline section')));
});

test('init: a dry run lists the changes and writes nothing', async () => {
  const root = await repo();
  await fs.writeFile(path.join(root, 'CLAUDE.md'), '# App\n');
  const log = await initRepo(root, { skill, dryRun: true, mcp: { command: 'node', args: ['cli.js', 'mcp'] } });
  for (const f of [GUIDE, '.claude/skills/redline/SKILL.md', 'AGENTS.md', '.gitignore', '.mcp.json']) {
    assert.ok(log.some(l => l.startsWith('✓') && l.includes(f)), f);
    assert.equal(has(root, f), false, f);
  }
  assert.equal(await read(root, 'CLAUDE.md'), '# App\n');
  assert.ok(log.some(l => l === '✓ CLAUDE.md: added the Redline section'));
});

test('init: a CLAUDE.md that imports AGENTS.md gets no section of its own, on every run', async () => {
  for (const line of ['@AGENTS.md', '@./AGENTS.md', 'See @AGENTS.md for the rest.']) {
    const root = await repo();
    await fs.writeFile(path.join(root, 'CLAUDE.md'), `# App\n\n${line}\n`);
    const log = await initRepo(root, { skill });
    await initRepo(root, { skill });
    assert.equal(await read(root, 'CLAUDE.md'), `# App\n\n${line}\n`, line);
    assert.equal((await read(root, 'AGENTS.md')).split('## UI feedback (Redline)').length, 2, line);
    assert.equal(await read(root, '.claude/skills/redline/SKILL.md'), skill, line);
    assert.ok(log.includes('· CLAUDE.md imports AGENTS.md, which has the Redline section'), line);
  }
});

test('init: an import inside code, or of another file, is not an import of AGENTS.md', () => {
  assert.equal(importsAgentsMd('# App\n\n@AGENTS.md\n'), true);
  assert.equal(importsAgentsMd('Write `@AGENTS.md` to import it.\n'), false);
  assert.equal(importsAgentsMd('```md\n@AGENTS.md\n```\n'), false);
  assert.equal(importsAgentsMd('@docs/AGENTS.md\n@AGENTS.md.bak\nmail me@AGENTS.md\n'), false);
});

test('init: re-running on a CLAUDE.md that imports AGENTS.md takes out the section an older init appended', async () => {
  const root = await repo();
  const before = '# App\n\n@AGENTS.md\n\nUse pnpm.\n';
  await fs.writeFile(path.join(root, 'CLAUDE.md'), before + section('.claude/skills/redline/SKILL.md'));   // what 0.11.3 wrote
  const dry = await initRepo(root, { skill, dryRun: true });
  assert.ok(dry.includes('✓ CLAUDE.md: removed the Redline section (it imports AGENTS.md, which has it)'));
  assert.notEqual(await read(root, 'CLAUDE.md'), before);
  await initRepo(root, { skill });
  assert.equal(await read(root, 'CLAUDE.md'), before);
});

test('init: a hand-written Redline section next to the import is left alone and flagged', async () => {
  const root = await repo();
  const text = '# App\n\n@AGENTS.md\n\n## UI feedback (Redline)\n\nOur own words.\n';
  await fs.writeFile(path.join(root, 'CLAUDE.md'), text);
  const log = await initRepo(root, { skill });
  assert.equal(await read(root, 'CLAUDE.md'), text);
  assert.ok(log.some(l => l.startsWith('! CLAUDE.md imports AGENTS.md')));
});
