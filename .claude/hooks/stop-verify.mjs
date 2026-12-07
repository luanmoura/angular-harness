#!/usr/bin/env node
// Stop: o turno só termina se o código alterado nesta sessão passar em `npm run verify:fast`.
// - Compara o conteúdo do código com a baseline da sessão (session-baseline.mjs): commitar não escapa,
//   e turnos sem mudança de código não pagam o custo.
// - Em uma worktree, verifica a worktree, e não a raiz em que a sessão começou.
// - Travar ou estourar o tempo conta como falha.
// - Anti-loop: libera se o mesmo erro se repetir ou após MAX_BLOCKS bloqueios seguidos, avisando o humano.
// Contrato: exit 0 libera; exit 2 bloqueia e devolve stderr ao agente; exit 1 avisa sem bloquear (infraestrutura).

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { projectRoot } from './lib/paths.mjs';
import { codeFingerprint, readState, writeState } from './lib/state.mjs';

const MAX_BLOCKS = 4;
const TIMEOUT_MS = Number(process.env.HARNESS_VERIFY_TIMEOUT_MS) || 540_000; // menor que o timeout do hook em settings.json
const IS_WIN = process.platform === 'win32';

function warn(message) {
  console.error('stop-verify: ' + message);
  process.exit(1);
}

/** Encerra o npm e toda a árvore de processos (ng, vitest, navegadores). */
function killTree(child) {
  if (IS_WIN) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else process.kill(-child.pid, 'SIGKILL');
}

function runScript(root, script) {
  return new Promise((done) => {
    const options = { cwd: root, env: { ...process.env, CI: 'true', NO_COLOR: '1' }, detached: !IS_WIN };
    const child = IS_WIN
      ? spawn('cmd.exe', ['/d', '/s', '/c', 'npm run --silent ' + script], options)
      : spawn('npm', ['run', '--silent', script], options);
    let output = '';
    let timedOut = false;
    const collect = (chunk) => {
      output = (output + chunk).slice(-200_000);
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, TIMEOUT_MS);
    child.on('error', (error) => {
      clearTimeout(timer);
      done({ error, output });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      done({ code, timedOut, output });
    });
  });
}

/** Remove o que varia entre execuções idênticas (cores, horários, durações, endereços) para reconhecer o mesmo erro. */
function normalize(output) {
  return output
    .replace(/\u001b\[[0-9;]*m/g, '')
    .replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z?/g, '')
    .replace(/\b\d{1,2}:\d{2}:\d{2}(?:\.\d+)?\b/g, '')
    .replace(/\b\d+(?:[.,]\d+)?\s?(?:ms|s|m|seconds?|minutes?)\b/gi, '')
    .replace(/:\d{4,5}\b/g, '')
    .replace(/0x[0-9a-f]+/gi, '')
    .replace(/[ \t]+/g, ' ');
}

async function main() {
  let event = {};
  try {
    event = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    // Sem evento não há sessão conhecida: segue e verifica.
  }

  const base = resolve(process.env.CLAUDE_PROJECT_DIR || event.cwd || process.cwd());
  const root = projectRoot(resolve(event.cwd ?? base), base);
  const worktree = root !== base;
  const manifest = join(root, 'package.json');
  if (!existsSync(manifest)) return;

  const state = readState(root, event.session_id);
  const current = codeFingerprint(root);
  if (state.verified === current) return;
  // Worktree aberta no meio da sessão não tem baseline própria: vale a da raiz, se o código é o mesmo.
  if (worktree && !state.verified && !state.failure && readState(base, event.session_id).verified === current) return;

  let pkg;
  try {
    pkg = JSON.parse(readFileSync(manifest, 'utf8'));
  } catch (error) {
    console.error('package.json inválido: ' + error.message);
    process.exit(2);
  }
  const script = ['verify:fast', 'verify'].find((name) => pkg.scripts?.[name]);
  if (!script) warn('nenhum script "verify:fast" ou "verify" em package.json.');
  let run;
  if ((pkg.dependencies || pkg.devDependencies) && !existsSync(join(root, 'node_modules'))) {
    const missing = 'dependências não instaladas; rode npm ci. O código desta sessão NÃO foi verificado.';
    if (!worktree) warn(missing);
    // Worktree nova nasce sem node_modules: só avisar faria o gate nunca rodar nela.
    run = { code: 1, output: missing + ' Pasta: ' + root };
  }

  run ??= await runScript(root, script);
  if (run.error) warn('não consegui executar npm run ' + script + ' (' + run.error.message + '). O código NÃO foi verificado.');
  if (run.code === 0 && !run.timedOut) {
    writeState(root, event.session_id, { verified: current });
    return;
  }

  const tail = run.output.trim().split(/\r?\n/).slice(-60).join('\n').slice(-4000);
  const failure = createHash('sha256').update(normalize(tail)).digest('hex');
  const blocks = event.stop_hook_active ? (state.blocks ?? 0) : 0;
  const repeated = event.stop_hook_active && state.failure === failure;

  if (repeated || blocks >= MAX_BLOCKS) {
    writeState(root, event.session_id, { ...state, failure, blocks: 0 });
    const why = repeated ? 'o mesmo erro se repetiu' : blocks + ' tentativas seguidas falharam';
    process.stdout.write(JSON.stringify({ systemMessage: 'Verificação VERMELHA: npm run ' + script + ' não passou e ' + why + '. O turno foi liberado para evitar loop; revise antes de confiar no resultado.' }));
    return;
  }

  writeState(root, event.session_id, { ...state, failure, blocks: blocks + 1 });
  const cause = run.timedOut ? 'excedeu o tempo limite de ' + TIMEOUT_MS / 1000 + ' s (teste travado ou em modo watch?)' : 'falhou (exit ' + run.code + ')';
  console.error('npm run ' + script + ' ' + cause + '. Corrija a causa antes de concluir:\n' + tail);
  process.exitCode = 2;
}

await main();
