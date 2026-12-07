// Monta o app de referência com o harness instalado, do jeito que um projeto real receberia.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkFiles } from '../../scripts/lib/project.mjs';

export const KIT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const NOT_KIT_CONTENT = new Set(['node_modules', '.git', 'dist', '.angular', 'results', 'summaries', 'settings.local.json', 'plans', 'worktrees', 'agent-memory', 'agent-memory-local']);

/** Versão e resumo do conteúdo (1.1.0+3f2a...): duas medições só se comparam se o kit era o mesmo, com ou sem VERSION novo. */
export function kitVersion(root = KIT) {
  const hash = createHash('sha256');
  for (const file of walkFiles(root, '', NOT_KIT_CONTENT)) {
    hash.update(file + '\0' + readFileSync(join(root, file), 'utf8').replaceAll('\r\n', '\n') + '\0');
  }
  return readFileSync(join(root, 'kit/VERSION'), 'utf8').trim() + '+' + hash.digest('hex').slice(0, 12);
}

/**
 * Opcional, mas recomendado: lockfile do package.json já mesclado pelo instalador (por isso mora fora da fixture).
 * Com ele a montagem é reproduzível (npm ci); sem ele, o npm resolve as dependências transitivas na hora.
 */
const LOCK = join(KIT, 'fixtures/app.package-lock.json');

/** npm é um .cmd no Windows e só roda via shell; por isso os argumentos aqui são sempre fixos do kit. */
export function npm(cwd, args, options = {}) {
  const env = { ...process.env, CI: 'true', NO_COLOR: '1', NG_CLI_ANALYTICS: 'false', ...options.env };
  delete env.NODE_TEST_CONTEXT; // senão um node --test filho acha que é worker do pai e não relata falhas
  const [command, argv, shell] = process.platform === 'win32' ? [['npm', ...args].join(' '), [], true] : ['npm', args, false];
  return spawnSync(command, argv, {
    cwd,
    encoding: 'utf8',
    shell,
    maxBuffer: 64 * 1024 * 1024,
    ...options,
    env,
  });
}

/** Recria `dir` a partir da fixture e do kit atuais. Reaproveita node_modules quando as dependências não mudaram. */
export function assemble(dir) {
  mkdirSync(dir, { recursive: true });
  for (const entry of readdirSync(dir)) {
    if (entry !== 'node_modules') rmSync(join(dir, entry), { recursive: true, force: true, maxRetries: 5 });
  }
  cpSync(join(KIT, 'fixtures/app'), dir, { recursive: true });

  const install = spawnSync(process.execPath, [join(KIT, 'kit/install.mjs'), dir, '--apply'], { encoding: 'utf8' });
  if (install.status !== 0) throw new Error('kit/install.mjs falhou:\n' + install.stdout + install.stderr);

  const locked = existsSync(LOCK);
  if (locked) copyFileSync(LOCK, join(dir, 'package-lock.json'));
  const wanted = readFileSync(locked ? LOCK : join(dir, 'package.json'), 'utf8');
  const stamp = join(dir, 'node_modules/.harness-stamp');
  if (existsSync(stamp) && readFileSync(stamp, 'utf8') === wanted) return dir;

  const run = npm(dir, [locked ? 'ci' : 'install', '--no-audit', '--no-fund']);
  if (run.status !== 0) throw new Error('npm falhou ao instalar a fixture:\n' + run.stdout + run.stderr);
  writeFileSync(stamp, wanted);
  return dir;
}

/** Escreve arquivos, executa `action` e devolve o projeto ao estado anterior. */
export function withFiles(dir, files, action) {
  const previous = new Map();
  for (const [name, content] of Object.entries(files)) {
    const path = join(dir, name);
    previous.set(path, existsSync(path) ? readFileSync(path) : null);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  try {
    return action();
  } finally {
    for (const [path, content] of previous) {
      if (content === null) rmSync(path, { force: true });
      else writeFileSync(path, content);
    }
  }
}
