// Argument parsing for the `redline` CLI (src/cli.ts). Each command lists the flags it takes;
// anything else is an error, so a typo or `--help` never runs the command for real.

export interface CommandSpec {
  /** Flags that take a value: `--agents=claude` or `--agents claude`. */
  valued: string[];
  /** Flags that take none: `--yes`. */
  bool: string[];
}

export const COMMANDS: Record<string, CommandSpec> = {
  init: { valued: ['--agents'], bool: ['--here', '--claude-md', '--mcp', '--dry-run', '--yes'] },
  mcp: { valued: ['--url', '--dir'], bool: ['--here'] },
};

export type Parsed =
  | { kind: 'help' }
  | { kind: 'error'; message: string }
  | { kind: 'run'; cmd: string; flags: Map<string, string>; dir: string | undefined };

/**
 * `redline <cmd> [dir] [flags]`. No command, `help`, `--help` or `-h` anywhere asks for the usage.
 * A flag given without a value reads as '' (so `--agents` alone still means "none listed").
 */
export function parseArgs(argv: string[]): Parsed {
  const [cmd, ...rest] = argv;
  if (cmd === undefined || cmd === 'help' || cmd === '--help' || cmd === '-h') return { kind: 'help' };
  const spec = COMMANDS[cmd];
  if (!spec) return { kind: 'error', message: `Unknown command: ${cmd}` };
  if (rest.includes('--help') || rest.includes('-h')) return { kind: 'help' };

  const flags = new Map<string, string>();
  const positional: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (!a.startsWith('-')) { positional.push(a); continue; }
    const eq = a.indexOf('=');
    const name = eq < 0 ? a : a.slice(0, eq);
    if (spec.valued.includes(name)) {
      if (eq >= 0) flags.set(name, a.slice(eq + 1));
      else if (rest[i + 1] !== undefined && !rest[i + 1].startsWith('-')) flags.set(name, rest[++i]);
      else flags.set(name, '');
    } else if (spec.bool.includes(name)) {
      if (eq >= 0) return { kind: 'error', message: `${name} takes no value` };
      flags.set(name, '');
    } else return { kind: 'error', message: `Unknown option for redline ${cmd}: ${name}` };
  }
  if (positional.length > 1) return { kind: 'error', message: `redline ${cmd} takes one folder, got: ${positional.join(' ')}` };
  return { kind: 'run', cmd, flags, dir: positional[0] };
}
