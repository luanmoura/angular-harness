// Chamada única ao Claude Code em modo não interativo. O prompt vai por stdin (sem limite de linha de comando nem
// escape de shell) e qualquer falha de execução vira InfraError, para nunca ser contada como erro do agente.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export class InfraError extends Error {}

/** Em pasta nunca aberta de forma interativa, o CLI ignora o permissions.allow do projeto: repassa a mesma lista. */
export function projectPermissions(dir) {
  const { permissions } = JSON.parse(readFileSync(join(dir, '.claude/settings.json'), 'utf8'));
  return ['--allowedTools', permissions.allow.join(',')];
}

/** HARNESS_CLAUDE troca o executável nos testes: um array JSON com comando e argumentos. */
function command(args) {
  if (process.env.HARNESS_CLAUDE) {
    const [bin, ...prefix] = JSON.parse(process.env.HARNESS_CLAUDE);
    return [bin, [...prefix, ...args], false];
  }
  // No Windows o claude pode ser um .cmd, que só roda via shell; os argumentos são fixos do kit.
  const quote = (arg) => (/^[\w.:=-]+$/.test(arg) ? arg : '"' + arg + '"');
  return process.platform === 'win32' ? [['claude', ...args.map(quote)].join(' '), [], true] : ['claude', args, false];
}

export function runClaude({ cwd, prompt, args = [], model, timeoutMs = 20 * 60_000 }) {
  if (model !== undefined && !/^[\w.:[\]-]+$/.test(model)) throw new Error('modelo inválido: ' + model);
  const [bin, finalArgs, shell] = command(['--print', '--output-format', 'json', '--no-session-persistence', ...(model ? ['--model', model] : []), ...args]);
  const run = spawnSync(bin, finalArgs, { cwd, shell, input: prompt, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 });
  if (run.error) throw new InfraError(run.error.code === 'ETIMEDOUT' ? 'tempo esgotado' : run.error.message);

  let reply;
  try {
    reply = JSON.parse(run.stdout);
  } catch {
    throw new InfraError('claude saiu com código ' + run.status + ' sem JSON: ' + (run.stderr || run.stdout).trim().slice(0, 500));
  }
  // Estourar turnos ou orçamento é resultado do agente; o resto dos erros é da API ou do ambiente.
  const exhausted = /^error_max_/.test(reply.subtype ?? '');
  if (reply.is_error && !exhausted) throw new InfraError(String(reply.result ?? reply.subtype ?? 'erro desconhecido').slice(0, 500));
  return { text: reply.result ?? '', costUsd: reply.total_cost_usd ?? 0, turns: reply.num_turns ?? 0, exhausted };
}
