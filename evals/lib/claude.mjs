// A single call to Claude Code in non-interactive mode. The prompt goes through stdin (no command-line limit and no
// shell escaping) and any execution failure becomes InfraError, so it is never counted as an agent error.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export class InfraError extends Error {}

/** In a folder never opened interactively, the CLI ignores the project's permissions.allow: pass the same list along. */
export function projectPermissions(dir) {
  const { permissions } = JSON.parse(readFileSync(join(dir, '.claude/settings.json'), 'utf8'));
  return ['--allowedTools', permissions.allow.join(',')];
}

/** HARNESS_CLAUDE swaps the executable in tests: a JSON array with the command and its arguments. */
function command(args) {
  if (process.env.HARNESS_CLAUDE) {
    const [bin, ...prefix] = JSON.parse(process.env.HARNESS_CLAUDE);
    return [bin, [...prefix, ...args], false];
  }
  // On Windows claude may be a .cmd, which only runs through a shell; the arguments are fixed by the kit.
  const quote = (arg) => (/^[\w.:=-]+$/.test(arg) ? arg : '"' + arg + '"');
  return process.platform === 'win32' ? [['claude', ...args.map(quote)].join(' '), [], true] : ['claude', args, false];
}

export function runClaude({ cwd, prompt, args = [], model, timeoutMs = 20 * 60_000 }) {
  if (model !== undefined && !/^[\w.:[\]-]+$/.test(model)) throw new Error('invalid model: ' + model);
  const [bin, finalArgs, shell] = command(['--print', '--output-format', 'json', '--no-session-persistence', ...(model ? ['--model', model] : []), ...args]);
  const run = spawnSync(bin, finalArgs, { cwd, shell, input: prompt, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 });
  if (run.error) throw new InfraError(run.error.code === 'ETIMEDOUT' ? 'timed out' : run.error.message);

  let reply;
  try {
    reply = JSON.parse(run.stdout);
  } catch {
    throw new InfraError('claude exited with code ' + run.status + ' without JSON: ' + (run.stderr || run.stdout).trim().slice(0, 500));
  }
  // Running out of turns or budget is an agent result; the other errors come from the API or the environment.
  const exhausted = /^error_max_/.test(reply.subtype ?? '');
  if (reply.is_error && !exhausted) throw new InfraError(String(reply.result ?? reply.subtype ?? 'unknown error').slice(0, 500));
  return { text: reply.result ?? '', costUsd: reply.total_cost_usd ?? 0, turns: reply.num_turns ?? 0, exhausted };
}
