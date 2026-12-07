// Busca recursiva (grep -r, rg -uu) que imprimiria o conteúdo de um segredo sem citar o nome dele.

import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { isSecret, locate, matchesGlob } from './paths.mjs';

const GREPS = new Set(['grep', 'egrep', 'fgrep', 'zgrep']);
const SKIP = new Set(['.git', 'node_modules', 'dist', '.angular', 'coverage']);
const MAX_DEPTH = 4;
const MAX_ENTRIES = 20_000;
/** Opções curtas que consomem o argumento seguinte. */
const VALUED = { grep: 'efmABCdD', rg: 'efmABCgtTjMEr' };

/** Opções curtas e longas usadas, com os operandos (padrão e caminhos). */
function parse(args, valued) {
  const short = [];
  const long = [];
  const operands = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') {
      operands.push(...args.slice(i + 1));
      break;
    }
    if (arg.startsWith('--')) long.push(arg);
    else if (/^-./.test(arg)) {
      for (let c = 1; c < arg.length; c++) {
        short.push(arg[c]);
        if (!valued.includes(arg[c])) continue;
        if (c === arg.length - 1) i++;
        break;
      }
    } else operands.push(arg);
  }
  return { short, long, operands };
}

/** Caminho do primeiro segredo que a busca leria, ou null. Olha só os primeiros níveis: é um aviso, não uma fronteira. */
export function searchedSecret(name, args, ctx) {
  const grep = GREPS.has(name);
  if (!grep && name !== 'rg') return null;
  const { short, long, operands } = parse(args, VALUED[grep ? 'grep' : 'rg']);
  const recursive = grep
    ? short.some((c) => c === 'r' || c === 'R') || long.some((o) => /^--(?:dereference-)?recursive$/.test(o))
    : short.filter((c) => c === 'u').length + long.filter((o) => o === '--unrestricted').length > 1 ||
      (long.includes('--no-ignore') && (long.includes('--hidden') || short.includes('.')));
  // -l, -L, -c e -q não imprimem o conteúdo.
  if (!recursive || short.some((c) => 'lLcq'.includes(c))) return null;

  const globs = (option) => long.filter((o) => o.startsWith(option + '=')).map((o) => o.slice(option.length + 1));
  const [includes, excludes, excludedDirs] = [globs('--include'), globs('--exclude'), globs('--exclude-dir')];
  const patternGiven = short.some((c) => 'ef'.includes(c)) || long.some((o) => /^--(?:regexp|file)=/.test(o));
  const paths = patternGiven ? operands : operands.slice(1);
  let budget = MAX_ENTRIES;

  const walk = (dir, depth) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return null;
    }
    for (const entry of entries) {
      if (--budget < 0) return null;
      const path = join(dir, entry.name);
      const any = (list) => list.some((glob) => matchesGlob(entry.name, glob));
      if (entry.isDirectory()) {
        const found = depth < MAX_DEPTH && !SKIP.has(entry.name) && !any(excludedDirs) ? walk(path, depth + 1) : null;
        if (found) return found;
      } else if (isSecret(path) && !any(excludes) && (!includes.length || any(includes))) return path;
    }
    return null;
  };
  for (const path of paths.length ? paths : ['.']) {
    const { abs } = locate(path, ctx);
    const found = statSync(abs, { throwIfNoEntry: false })?.isDirectory() ? walk(abs, 0) : null;
    if (found) return relative(ctx.root, found).replaceAll('\\', '/');
  }
  return null;
}
