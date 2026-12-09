// Política do guard-pretool: recebe o evento PreToolUse e devolve { decision: 'deny' | 'ask', reason } ou null.
// Alcance: reduz acidentes e atalhos comuns. NÃO é fronteira de segurança — código executado por um script
// (inclusive testes) não é visível aqui. As barreiras reais são o sandbox do SO e o CI (docs/adr/0003).

import { existsSync, readFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describeMcp } from './mcp.mjs';
import { baseNames, classify, globsSecret, isInside, isSecret, isSpec, locate, projectRoot } from './paths.mjs';
import { searchedSecret } from './search.mjs';
import { parseShell } from './shell.mjs';
import { unwaivedAxeBypasses, weakenings } from './spec-analysis.mjs';

const deny = (reason) => ({ decision: 'deny', reason });
const ask = (reason) => ({ decision: 'ask', reason });

/** A decisão mais restritiva vence. */
function strictest(findings) {
  const list = findings.filter(Boolean);
  return list.find((f) => f.decision === 'deny') ?? list[0] ?? null;
}

export function evaluate(event, options = {}) {
  const root = resolve(options.root ?? event.cwd ?? process.cwd());
  const cwd = resolve(event.cwd ?? root);
  const ctx = { root, cwd: isInside(cwd, projectRoot(cwd, root)) ? cwd : root, home: homedir() };
  const input = event.tool_input ?? {};

  switch (event.tool_name) {
    case 'Bash':
      return evaluateShell(String(input.command ?? ''), 'bash', ctx);
    case 'PowerShell':
      return evaluateShell(String(input.command ?? ''), 'powershell', ctx);
    case 'Edit':
    case 'Write':
    case 'NotebookEdit':
      return evaluateFile(event.tool_name, input, ctx);
    default:
      return /^mcp__/.test(event.tool_name ?? '') ? evaluateMcp(event.tool_name, input, ctx) : null;
  }
}

/** Servidores MCP rodam fora do sandbox: o que o guard nega pelo shell também não passa por eles. */
function evaluateMcp(name, input, ctx) {
  const call = describeMcp(name, input);
  return strictest([
    call.approvesSpecs ? deny('Só uma pessoa aplica a label assertions-approved, depois de ler os specs.') : null,
    call.approvesPull ? deny('Aprovar PR é ação exclusivamente humana.') : null,
    ...call.paths.flatMap((path) => [inspectRead(path), call.writes ? inspectWrite(path, ctx) : null]),
    call.external ? ask(call.label + ' tem efeito fora desta máquina ou sem volta. Exige aprovação humana.') : null,
  ]);
}

// ---------------------------------------------------------------------------------------------- arquivos

function evaluateFile(tool, input, ctx) {
  const raw = input.file_path ?? input.notebook_path;
  if (typeof raw !== 'string' || raw === '') throw new TypeError('caminho de arquivo ausente ou inválido em ' + tool);

  const { abs, real, rels, outside } = locate(raw, ctx);
  if (outside) {
    return isClaudeWorkspace(abs, ctx) && isClaudeWorkspace(real, ctx) ? null : deny('Edição fora do diretório do projeto é proibida: ' + raw);
  }

  const protectedPath = strictest(rels.map(classify));
  if (protectedPath) return protectedPath;

  const file = rels[0];
  const current = existsSync(abs) ? readFileSync(abs, 'utf8') : '';
  const [before, after] = contents(tool, input, current);

  if (/\.characterization\.spec\.ts$/i.test(file) && current) {
    return ask(file + ' é teste de caracterização de legado. Confirme que este PR é FUNCIONAL (mudança intencional de comportamento).');
  }
  return strictest([isSpec(file) ? inspectSpec(file, before, after) : null, inspectCode(file, before, after)]);
}

/** Diretórios que o próprio Claude Code usa fora do projeto: planos, memória e scratchpad. */
function isClaudeWorkspace(abs, { home }) {
  const config = process.env.CLAUDE_CONFIG_DIR || join(home, '.claude');
  const under = (base, ...parts) => baseNames(base).some((dir) => isInside(abs, join(dir, ...parts)));
  if (under(config, 'plans') || under(tmpdir(), 'claude') || under('/tmp', 'claude')) return true;
  return under(config, 'projects') && /[\\/]projects[\\/][^\\/]+[\\/]memory[\\/]/.test(abs);
}

function contents(tool, input, current) {
  if (tool !== 'Edit') return [current, String(input.content ?? input.new_source ?? '')];
  const from = String(input.old_string ?? '');
  const to = String(input.new_string ?? '');
  const source = current.includes(from) ? from : from.replaceAll('\n', '\r\n');
  if (from === '' || !current.includes(source)) return [from, to];
  return [current, input.replace_all ? current.replaceAll(source, () => to) : current.replace(source, () => to)];
}

function inspectSpec(file, before, after) {
  const reasons = weakenings(before, after, file);
  if (unwaivedAxeBypasses(after).length > unwaivedAxeBypasses(before).length) {
    reasons.push('adiciona exceção de axe sem "// a11y-waiver: #<issue>"');
  }
  return reasons.length ? ask('Esta edição em ' + file + ' ' + reasons.join('; ') + '. Confirme que é intencional.') : null;
}

const SUPPRESSIONS = /\b(?:eslint|stylelint)-disable|@ts-(?:ignore|nocheck|expect-error)|\bStryker disable|\b(?:istanbul|v8|c8) ignore/g;
const HIGH_RISK = [
  [/\bbypassSecurityTrust\w+\s*\(/g, 'bypassSecurityTrust* (XSS)'],
  [/\beval\s*\(|\bnew\s+Function\s*\(/g, 'eval()/new Function() (quebra CSP e abre XSS)'],
  [/(?:local|session)Storage(?:\.setItem\s*\(\s*|\s*\[\s*|\s*\.\s*)[^;\n]{0,60}?(?:token|jwt|auth|secret|password|senha)/gi, 'credencial em Web Storage'],
  [/unsafe-(?:inline|eval)/g, 'diretiva CSP insegura'],
];

function inspectCode(file, before, after) {
  const grows = (re) => (after.match(re) ?? []).length > (before.match(re) ?? []).length;
  if (/\.(?:[cm]?[jt]s|html|css|scss)$/i.test(file) && grows(SUPPRESSIONS)) {
    return ask('Esta edição adiciona uma supressão de verificação em ' + file + '. Corrija a causa ou confirme.');
  }
  if (/\.(?:ts|html)$/i.test(file) && !isSpec(file)) {
    const risk = HIGH_RISK.find(([re]) => grows(re));
    if (risk) return ask('Alerta de segurança em ' + file + ': ' + risk[1] + '. Confirme explicitamente.');
  }
  return null;
}

// ------------------------------------------------------------------------------------------------- shell

const KEYWORDS = new Set(['then', 'do', 'else', 'elif', 'if', 'while', 'until', '{', '}', '!', 'time', '&', '.']);
/** Programas que executam outro programa, com as opções que consomem o argumento seguinte. */
const WRAPPERS = {
  sudo: ['-u', '-g', '-h', '-p'],
  env: ['-u', '-C'],
  command: [],
  builtin: [],
  exec: ['-a'],
  nohup: [],
  nice: ['-n'],
  timeout: ['-s', '-k'],
  stdbuf: ['-i', '-o', '-e'],
  xargs: ['-n', '-I', '-P', '-L', '-d', '-s', '-a', '-E'],
};
/** Baixam e executam um pacote se ele não estiver no projeto. */
const PACKAGE_RUNNERS = new Set(['npx', 'pnpx', 'bunx']);
const PACKAGE_MANAGERS = new Set(['npm', 'pnpm', 'yarn', 'bun']);
/** Executáveis que o harness instala: rodá-los por npx não baixa nada. */
const PROJECT_TOOLS = new Set(['ng', 'ngc', 'tsc', 'eslint', 'stylelint', 'prettier', 'vitest', 'playwright', 'stryker', 'husky', 'lint-staged', 'lhci']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh']);
const POWERSHELLS = new Set(['powershell', 'pwsh']);
const INTERPRETERS = new Set(['node', 'deno', 'bun', 'tsx', 'python', 'python3', 'py', 'perl', 'ruby', 'php']);
const TEXT_ONLY = new Set(['echo', 'printf', 'write-output', 'write-host']);

const commandName = (arg) => arg.replaceAll('\\', '/').split('/').pop().toLowerCase().replace(/\.(?:exe|cmd|bat|ps1)$/, '');
const isFlag = (arg) => arg.startsWith('-') && arg !== '-';
const operands = (args) => args.filter((a) => !isFlag(a));

/** Verdadeiro se a opção curta aparece, inclusive agrupada (-anm). `valued` = letras que consomem o resto do grupo. */
function hasShort(args, letters, valued = '') {
  return args.some((arg) => {
    if (!/^-[A-Za-z]/.test(arg)) return false;
    for (const c of arg.slice(1)) {
      if (letters.includes(c)) return true;
      if (valued.includes(c)) return false;
    }
    return false;
  });
}
const hasLong = (args, ...names) => args.some((a) => names.some((n) => a === n || a.startsWith(n + '=')));
/** O Git aceita opções longas abreviadas: --no-verif, --forc. */
const hasGitLong = (args, ...names) =>
  args.some((a) => {
    const option = a.split('=')[0];
    return option.length > 3 && option.startsWith('--') && names.some((n) => n.startsWith(option));
  });

const HOOKS_PATH = 'Redirecionar core.hooksPath desliga os hooks do Git e é proibido.';
const DOTNET_IO = /\[(?:System\.)?IO\.(?:File|FileInfo|FileStream|StreamReader|StreamWriter|Directory)\]/i;

function evaluateShell(command, dialect, ctx, depth = 0) {
  if (depth > 5) return ask('Comando com aninhamento profundo demais para analisar.');
  const findings = [];
  // Cada subshell começa no diretório do pai e não muda o dele.
  const scopes = new Map();
  const stateOf = (scope) => {
    if (!scopes.has(scope)) scopes.set(scope, { ...(scope.parent ? stateOf(scope.parent) : ctx), visited: [] });
    return scopes.get(scope);
  };
  for (const parsed of parseShell(command, dialect)) findings.push(inspectCommand(parsed, dialect, stateOf(parsed.scope), depth));
  if (dialect === 'powershell' && DOTNET_IO.test(command)) findings.push(inspectSnippet(command, /write|append|delete|move|copy|create|replace|open/i, ctx));
  return strictest(findings);
}

function unwrap(argv) {
  let args = [...argv];
  const env = [];
  for (;;) {
    while (args.length && (KEYWORDS.has(args[0]) || /^\w+=/.test(args[0]))) {
      const first = args.shift();
      if (/^\w+=/.test(first)) env.push(first);
    }
    const valued = args.length ? WRAPPERS[commandName(args[0])] : undefined;
    if (!valued) return { args, env };
    const wrapper = commandName(args.shift());
    while (args.length && isFlag(args[0])) {
      const flag = args.shift();
      const split = wrapper === 'env' ? /^(?:-[iv0]*S|--split-string(?:=|$))(.*)$/s.exec(flag) : null;
      if (split) {
        args.unshift(...(parseShell(split[1] || (args.shift() ?? ''))[0]?.argv ?? []));
        break;
      }
      if (valued.includes(flag)) args.shift();
    }
    if (wrapper === 'timeout') args.shift();
  }
}

function inspectCommand(parsed, dialect, ctx, depth) {
  const { args: full, env } = unwrap(parsed.argv);
  const findings = [];
  const line = parsed.argv.join(' ');

  if (env.some((e) => /^HUSKY=0$/.test(e)) || /^(?:export|set|setx|declare(?: -x)?)\s+HUSKY[= ]0/.test(line) || /^\$env:HUSKY\s*=\s*0/i.test(line)) {
    findings.push(deny('Desligar o Husky (HUSKY=0) é proibido. Corrija o problema apontado pelo hook.'));
  }
  if ([...env, /^(?:export|set|setx|declare|\$env:)/i.test(line) ? line : ''].some((e) => /GIT_CONFIG_(?:KEY_\d+|PARAMETERS)\W.*core\.hookspath/is.test(e))) {
    findings.push(deny(HOOKS_PATH));
  }
  for (const entry of env) findings.push(inspectRead(entry.slice(entry.indexOf('=') + 1)));
  for (const { op, target } of parsed.redirects) findings.push(op === '>' ? inspectWrite(target, ctx) : inspectRead(target));
  if (!full.length) return strictest(findings);

  const name = commandName(full[0]);
  // PowerShell: -Path:x equivale a -Path x.
  const args = full.slice(1).flatMap((a) => (dialect === 'powershell' && /^-[a-z]+:(?!\$(?:true|false)$)./i.test(a) ? [a.slice(0, a.indexOf(':')), a.slice(a.indexOf(':') + 1)] : [a]));

  if (CHANGES_DIR.has(name)) {
    changeDirectory(name, args, dialect, ctx);
    return strictest(findings);
  }

  const launched = packageRunnerArgs(name, args);
  if (launched) return strictest([...findings, inspectPackageRunner(launched, dialect, ctx, depth)]);

  // Shell dentro de shell: analisa o comando interno.
  const runsShell = SHELLS.has(name) || POWERSHELLS.has(name);
  if (runsShell) {
    const inner = POWERSHELLS.has(name) ? 'powershell' : 'bash';
    if (args.some((a) => /^-(?:e|ec|enc\w*)$/i.test(a)) && inner === 'powershell') findings.push(ask('Comando PowerShell codificado não pode ser analisado.'));
    const at = args.findIndex((a) => (inner === 'bash' ? /^-[a-z]*c$/.test(a) : /^-c(?:ommand)?$/i.test(a)));
    if (at !== -1) findings.push(evaluateShell(inner === 'bash' ? (args[at + 1] ?? '') : args.slice(at + 1).join(' '), inner, ctx, depth + 1));
    if (parsed.stdin) findings.push(evaluateShell(parsed.stdin, inner, ctx, depth + 1));
  } else if (name === 'cmd') {
    const at = args.findIndex((a) => /^\/[ck]$/i.test(a));
    if (at !== -1) findings.push(evaluateShell(args.slice(at + 1).join(' '), 'bash', ctx, depth + 1));
  } else if (name === 'eval' || name === 'invoke-expression' || name === 'iex') {
    findings.push(evaluateShell(args.join(' '), dialect, ctx, depth + 1));
  } else if (dialect === 'powershell' && ['start-process', 'saps', 'start'].includes(name)) {
    findings.push(evaluateShell(startProcessCommand(args), dialect, ctx, depth + 1));
  }

  if (INTERPRETERS.has(name)) findings.push(inspectInlineCode(args, parsed.stdin, ctx));
  if (name === 'git') findings.push(inspectGit(args, ctx));
  if (name === 'gh') findings.push(inspectGitHub(args, parsed.stdin));
  findings.push(inspectSearch(name, args, ctx), inspectExtraction(name, args, ctx));
  findings.push(inspectRemoval(name, args, dialect), inspectTooling(name, args), inspectPackageManager(name, args));
  for (const target of writeTargets(name, args)) findings.push(inspectWrite(target, ctx));
  if (!runsShell && !TEXT_ONLY.has(name)) for (const path of readCandidates(name, args)) findings.push(inspectRead(path));
  return strictest(findings);
}

const CHANGES_DIR = new Set(['cd', 'chdir', 'sl', 'set-location', 'pushd', 'push-location', 'popd', 'pop-location']);

/** ctx.visited guarda os diretórios anteriores: pushd/popd usam como pilha e cd - volta ao último. */
function changeDirectory(name, args, dialect, ctx) {
  const back = /^pop/.test(name) || args.includes('-');
  const target = args.filter((a) => !isFlag(a) && !/^\/d$/i.test(a))[0] ?? (dialect === 'bash' ? '~' : '.');
  if (back) {
    const previous = ctx.visited.at(-1) ?? ctx.cwd;
    ctx.visited = ctx.visited.slice(0, -1);
    if (args.includes('-')) ctx.visited.push(ctx.cwd);
    ctx.cwd = previous;
  } else if (!/[*]|\$(?!HOME\b|\{HOME\}|env:(?:HOME|USERPROFILE)\b)/i.test(target)) {
    const { abs } = locate(target, ctx);
    ctx.visited = [...ctx.visited, ctx.cwd];
    ctx.cwd = abs;
  }
}

/** Argumentos a partir do pacote em `npx <pacote>`, `npm exec -- <pacote>`, `pnpm dlx <pacote>`...; null se não for o caso. */
function packageRunnerArgs(name, args) {
  if (PACKAGE_RUNNERS.has(name)) return args;
  if (!PACKAGE_MANAGERS.has(name)) return null;
  const [sub, ...rest] = withoutGlobalFlags(args);
  return ['exec', 'x', 'dlx'].includes(sub) ? rest : null;
}

function inspectPackageRunner(argv, dialect, ctx, depth) {
  if (depth > 5) return ask('Comando com aninhamento profundo demais para analisar.');
  const args = [...argv];
  let download = false;
  let offline = false;
  while (args.length && isFlag(args[0])) {
    const flag = args.shift();
    if (flag === '--') break;
    if (flag === '-c' || flag === '--call') return evaluateShell(args.shift() ?? '', dialect, ctx, depth + 1);
    if (flag.startsWith('--call=')) return evaluateShell(flag.slice('--call='.length), dialect, ctx, depth + 1);
    if (flag === '-p' || flag === '--package') args.shift();
    download ||= /^(?:-p|--package)(?:=|$)/.test(flag);
    offline ||= flag === '--no' || flag === '--no-install';
  }
  if (!args.length) return null;
  const [tool] = args;
  const installed = !/.@/.test(tool) && (PROJECT_TOOLS.has(tool) || existsSync(join(ctx.root, 'node_modules/.bin', tool)));
  return strictest([
    inspectCommand({ argv: args, redirects: [], stdin: '' }, dialect, ctx, depth + 1),
    download || !(installed || offline) ? ask('Este comando pode baixar e executar o pacote ' + tool + ', que não é do projeto. Exige aprovação humana.') : null,
  ]);
}

/** Start-Process git -ArgumentList 'push','--force' -> "git push --force" */
function startProcessCommand(argv) {
  const args = [...argv];
  const words = [];
  while (args.length) {
    const arg = args.shift();
    if (/^-(?:win|wo|ve|cr|red|en)[a-z]*$/i.test(arg)) args.shift();
    else if (!/^-(?:fi|ar|wa|no|pa|us|lo)[a-z]*$/i.test(arg)) words.push(arg.replaceAll(',', ' '));
  }
  return words.join(' ');
}

const GH_READS = new Set(['list', 'view', 'status', 'diff', 'checks', 'watch', 'download']);

/** Todo método que `gh api` recebe: -X e --method podem repetir, e -X pode vir colado em outras opções (-iXDELETE). */
function apiMethods(args) {
  const methods = [];
  args.forEach((arg, i) => {
    const long = /^--method(?:=(.*))?$/.exec(arg);
    const short = /^-[A-Za-z]*?X(.*)$/.exec(arg);
    if (long) methods.push((long[1] ?? args[i + 1] ?? '').toUpperCase());
    else if (short) methods.push((short[1] || args[i + 1] || '').toUpperCase());
  });
  return methods;
}

function inspectGitHub(argv, stdin) {
  const args = [...argv];
  while (args.length && isFlag(args[0])) if (['-R', '--repo'].includes(args.shift())) args.shift();
  const [group, action] = operands(args);
  if (group === undefined || ['search', 'help', 'version', 'completion'].includes(group)) return null;
  if (group === 'auth' && (action === 'token' || hasLong(args, '--show-token') || (action === 'status' && hasShort(args, 't', 'h')))) {
    return deny('Exibir o token do GitHub é proibido.');
  }
  if (group === 'api') {
    const methods = apiMethods(args);
    const sends = hasShort(args, 'fF', 'XHqt') || hasLong(args, '--field', '--raw-field', '--input');
    if (methods.length > 0 ? methods.every((m) => m === 'GET') : !sends && action !== 'graphql') return null;
  } else if (GH_READS.has(action)) return null;

  if ([...args, stdin].join('\n').includes('assertions-approved')) return deny('Só uma pessoa aplica a label assertions-approved, depois de ler os specs.');
  if (group === 'pr' && action === 'review' && (hasLong(args, '--approve') || hasShort(args, 'a', 'bF'))) return deny('Aprovar PR é ação exclusivamente humana.');
  if (group === 'pr' && action === 'merge' && hasLong(args, '--admin')) return deny('Mesclar ignorando a branch protection é proibido.');
  return ask('gh ' + [group, action].filter(Boolean).join(' ') + ' escreve no GitHub. Exige aprovação humana.');
}

function inspectRead(path) {
  return isSecret(path) || globsSecret(path) ? deny('Acesso a segredo pelo shell é proibido: ' + path) : null;
}

function inspectWrite(target, ctx) {
  if (!target || /^(?:\/dev\/|\$null$|nul$)/i.test(target)) return null;
  const { abs, rels, outside } = locate(target, ctx);
  if (outside) return inspectRead(target) ?? (isScratch(abs) || isClaudeWorkspace(abs, ctx) ? null : ask('Escrita fora do diretório do projeto: ' + target + '. Confirme.'));
  const found = strictest(rels.map(classify));
  if (found) return found;
  return rels.some(isSpec) ? ask('Alterar ou apagar specs pelo shell contorna a análise de asserções (' + rels[0] + '). Use Edit/Write ou confirme.') : null;
}

const isScratch = (abs) => [tmpdir(), '/tmp', '/var/tmp'].flatMap(baseNames).some((dir) => isInside(abs, dir));

function inspectSearch(name, args, ctx) {
  const secret = searchedSecret(name, args, ctx);
  return secret && deny('Esta busca recursiva imprimiria o segredo ' + secret + ". Use a ferramenta Grep, rg sem -uu, ou --exclude/--exclude-dir (ex.: --exclude='.env*').");
}

/** Extrair um arquivo compactado grava arquivos que o guard não vê. */
function inspectExtraction(name, args, ctx) {
  let dir = null;
  if (name === 'tar' || name === 'bsdtar') {
    const extracts = /^-?[a-z]*x/i.test(args[0] ?? '') || hasShort(args, 'x', 'fC') || hasLong(args, '--extract', '--get');
    if (extracts && !hasShort(args, 'O', 'fC') && !hasLong(args, '--to-stdout')) dir = optionValue(args, 'C', '--directory') ?? '.';
  } else if (name === 'unzip') {
    if (!hasShort(args, 'ltpvZz', 'dxP')) dir = optionValue(args, 'd') ?? '.';
  } else if (name === 'expand-archive') {
    dir = destination(args) ?? '.';
  }
  if (dir === null) return null;
  return locate(dir, ctx).outside ? inspectWrite(dir, ctx) : ask('Extrair um arquivo compactado no projeto grava arquivos sem passar pela análise. Confirme.');
}

/** Valor de -o X, -oX, -ro X, --opcao X ou --opcao=X; undefined se a opção não aparece. */
function optionValue(args, letter, long) {
  for (const [i, arg] of args.entries()) {
    if (long && arg === long) return args[i + 1];
    if (long && arg.startsWith(long + '=')) return arg.slice(long.length + 1);
    const short = /^-[A-Za-z]/.test(arg) ? arg.indexOf(letter) : -1;
    if (short > 0) return arg.slice(short + 1) || args[i + 1];
  }
  return undefined;
}

/** Argumentos que podem ser caminhos lidos; ignora os que são texto (mensagem de commit, padrão de busca). */
function readCandidates(name, args) {
  let list = args;
  if (name === 'git') {
    list = args.filter((a, i) => !/^(?:-[a-zA-Z]*m|--message|--grep|-S|-G|--author)$/.test(args[i - 1] ?? ''));
  } else if (['grep', 'egrep', 'fgrep', 'rg', 'ag', 'select-string', 'sls', 'findstr'].includes(name) && !args.some((a) => /^-(?:e|f)$/.test(a))) {
    const pattern = args.findIndex((a) => !isFlag(a));
    list = args.filter((a, i) => i !== pattern && !/^--exclude(?:-dir)?=/.test(a));
  }
  return list.flatMap((a) => (isFlag(a) || /^[\w.~^/-]+[:=]/.test(a) ? [a, a.slice(a.search(/[:=]/) + 1)] : [a])).map((a) => a.replace(/^@/, ''));
}

function writeTargets(name, args) {
  const files = operands(args);
  const inPlace = hasShort(args, 'i', 'efl') || hasLong(args, '--in-place');
  switch (name) {
    case 'sed':
    case 'perl':
    case 'ruby':
      return inPlace ? files : [];
    case 'awk':
    case 'gawk':
      return args.some((a, i) => a === 'inplace' && /^(?:-i|--include)$/.test(args[i - 1] ?? '')) ? files : [];
    case 'yq':
      return inPlace ? files.slice(1) : [];
    case 'sort':
      return [optionValue(args, 'o', '--output')].filter((f) => f !== undefined);
    case 'tee':
    case 'tee-object':
    case 'sponge':
    case 'truncate':
    case 'shred':
    case 'rm':
    case 'unlink':
    case 'del':
    case 'erase':
    case 'ri':
    case 'remove-item':
    case 'rename-item':
    case 'rni':
    case 'set-content':
    case 'add-content':
    case 'clear-content':
    case 'ac':
    case 'sc':
    case 'out-file':
    case 'new-item':
    case 'ni':
      return files;
    case 'mv':
    case 'move':
    case 'mi':
    case 'move-item':
      return [...files, ...copyTargets(name, args)];
    case 'cp':
    case 'copy':
    case 'cpi':
    case 'copy-item':
    case 'install':
    case 'ln':
    case 'rsync':
      return copyTargets(name, args);
    case 'dd':
      return args.filter((a) => a.startsWith('of=')).map((a) => a.slice(3));
    case 'git': {
      const { args: [sub, ...rest], dir } = gitCommand(args);
      return ['rm', 'mv'].includes(sub) ? operands(rest).map((f) => (dir ? dir + '/' + f : f)) : [];
    }
    default:
      return [];
  }
}

/** PowerShell: valor de -Destination ou -DestinationPath, inclusive abreviados. */
const destination = (args) => args.find((_, i) => /^-des\w*$/i.test(args[i - 1] ?? ''));

/** Destino de uma cópia: o último operando ou a opção que o nomeia, e cada origem dentro dele. */
function copyTargets(name, args) {
  const dest = destination(args) ?? (['cp', 'mv', 'install', 'ln'].includes(name) ? optionValue(args, 't', '--target-directory') : undefined);
  const files = operands(args);
  const sources = dest === undefined ? files.slice(0, -1) : files.filter((f) => f !== dest);
  const target = dest ?? files.at(-1);
  return target === undefined ? [] : [target, ...sources.map((f) => target.replace(/[\\/]+$/, '') + '/' + f.split(/[\\/]/).pop())];
}

function inspectInlineCode(args, stdin, ctx) {
  const at = args.findIndex((a) => /^(?:-[a-z]*[ecp]|--eval|--print|eval)$/.test(a));
  const code = [at === -1 ? '' : (args[at + 1] ?? ''), stdin].join('\n');
  return code.trim() ? inspectSnippet(code, /write|append|unlink|rename|copy|truncate|\brm|remove|open\s*\(|spawn|exec|system/i, ctx) : null;
}

/** Caminhos citados em um trecho de código: leitura de segredo e, se o código parece escrever, arquivos protegidos. */
function inspectSnippet(code, writing, ctx) {
  const writes = writing.test(code);
  const findings = [];
  for (const [path] of code.matchAll(/[\w.~@/\\-]*[./\\][\w./\\-]+/g)) {
    findings.push(inspectRead(path));
    // Fora do projeto, o trecho casado pode ser uma regex ou URL, não um caminho.
    if (writes && !locate(path, ctx).outside) findings.push(inspectWrite(path, ctx));
  }
  return strictest(findings);
}

/** Separa as opções globais do Git: { args: [subcomando, ...], dir: valor de -C, configs: valores de -c e --config-env }. */
function gitCommand(argv) {
  const args = [...argv];
  const configs = [];
  let dir = '';
  while (args.length && isFlag(args[0])) {
    const flag = args.shift();
    const attached = /^--config-env=(.*)$/.exec(flag);
    if (attached) configs.push(attached[1]);
    if (!['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--config-env'].includes(flag)) continue;
    const value = args.shift() ?? '';
    if (flag === '-C') dir = value;
    else if (flag === '-c' || flag === '--config-env') configs.push(value);
  }
  return { args, dir, configs };
}

function inspectGit(argv, ctx) {
  const { args: [sub, ...rest], configs } = gitCommand(argv);
  if (configs.some((c) => /^core\.hookspath\b/i.test(c))) return deny(HOOKS_PATH);
  const paths = operands(rest);

  if (hasGitLong(rest, '--no-verify') || (sub === 'commit' && hasShort(rest, 'n', 'mFCctuS'))) {
    return deny('Pular hooks do Git (--no-verify / -n) é proibido. Corrija o problema apontado pelo hook.');
  }
  switch (sub) {
    case 'config': {
      const key = rest.findIndex((a) => /^core\.hookspath$/i.test(a));
      if (key < 0) return null;
      // Ler é livre: a chave sozinha no fim, ou com --get/get. Qualquer valor depois dela ou ação de escrita é alteração.
      const writes = hasGitLong(rest, '--unset', '--unset-all', '--add', '--replace-all') || ['set', 'unset'].includes(rest[0]);
      const reads = hasGitLong(rest, '--get', '--get-all') || rest[0] === 'get' || key === rest.length - 1;
      return writes || !reads ? deny('Alterar core.hooksPath desliga os hooks do Git e é proibido.') : null;
    }
    case 'push':
      if (hasGitLong(rest, '--force', '--force-with-lease', '--force-if-includes', '--mirror') || hasShort(rest, 'f', 'o') || paths.some((p) => p.startsWith('+'))) {
        return deny('Force push é proibido. Crie um novo commit ou use git revert.');
      }
      return hasGitLong(rest, '--delete') || hasShort(rest, 'd', 'o') || paths.some((p) => p.startsWith(':')) ? ask('Apagar branch ou tag remota. Confirme.') : null;
    case 'reset':
      return hasGitLong(rest, '--hard') ? deny('git reset --hard é proibido para o agente. Restaure arquivos específicos ou peça ao humano.') : null;
    case 'clean':
      if (hasShort(rest, 'xX', 'e')) return deny('git clean -x/-X apaga arquivos ignorados (.env.local etc.) e é proibido.');
      return (hasShort(rest, 'f', 'e') || hasGitLong(rest, '--force')) && !hasShort(rest, 'n', 'e') ? ask('git clean apaga arquivos não versionados. Confirme.') : null;
    case 'checkout':
    case 'switch': {
      const discards = hasShort(rest, 'f', 'bB') || hasGitLong(rest, '--force', '--discard-changes') || rest.includes('--');
      const isPath = !hasShort(rest, 'bBc') && paths.some((p) => p === '.' || (/[\\/.]/.test(p) && existsSync(resolve(ctx.cwd, p))));
      // git checkout <ref> <arquivo>: o segundo operando é sempre um caminho, exista ele ou não.
      const fromRef = sub === 'checkout' && paths.length > 1 && !hasShort(rest, 'bBt') && !hasGitLong(rest, '--orphan', '--track');
      return discards || isPath || fromRef ? ask('Este comando descarta alterações não commitadas. Confirme.') : null;
    }
    case 'restore': {
      const onlyIndex = (hasGitLong(rest, '--staged') || hasShort(rest, 'S', 's')) && !hasGitLong(rest, '--worktree') && !hasShort(rest, 'W', 's');
      return onlyIndex ? null : ask('git restore descarta alterações não commitadas. Confirme.');
    }
    case 'stash':
      return ['drop', 'clear'].includes(paths[0]) ? ask('Apagar stash é irreversível. Confirme.') : null;
    case 'branch':
      return hasShort(rest, 'D') ? ask('Apagar branch não mesclada. Confirme.') : null;
    case 'apply':
    case 'am':
      return ask('Aplicar patch contorna a análise de arquivos protegidos e asserções. Confirme.');
    case 'filter-branch':
    case 'update-ref':
      return ask('Este comando reescreve referências do Git. Confirme.');
    default:
      return null;
  }
}

function inspectRemoval(name, args, dialect) {
  const unix = ['rm'].includes(name);
  const windows = ['remove-item', 'ri', 'del', 'erase', 'rd', 'rmdir'].includes(name) || (unix && dialect === 'powershell');
  let recursive = unix && (hasShort(args, 'rR') || hasLong(args, '--recursive'));
  let force = unix && (hasShort(args, 'f') || hasLong(args, '--force'));
  if (windows) {
    recursive ||= args.some((a) => /^(?:-r(?:e(?:c(?:u(?:r(?:se?)?)?)?)?)?|\/s)(?::\$true)?$/i.test(a));
    force ||= args.some((a) => /^(?:-fo(?:r(?:ce?)?)?|\/q)(?::\$true)?$/i.test(a));
  }
  if (recursive && force) return deny('Remoção recursiva forçada é proibida. Remova arquivos específicos ou peça ao humano.');
  if (recursive) return ask('Remoção recursiva. Confirme o diretório.');
  if (name === 'find') {
    const at = args.findIndex((a) => /^-(?:exec|execdir|ok|okdir)$/.test(a));
    const executed = at === -1 ? '' : commandName(args[at + 1] ?? '');
    if (args.includes('-delete') || ['rm', 'mv', 'sed', 'perl', 'truncate', 'sh', 'bash'].includes(executed)) return ask('find alterando ou apagando arquivos em massa. Confirme.');
  }
  return name === 'patch' ? ask('Aplicar patch contorna a análise de arquivos protegidos e asserções. Confirme.') : null;
}

function inspectTooling(name, args) {
  const runner = ['playwright', 'npm', 'pnpm', 'yarn', 'bun', 'ng', 'node'].includes(name);
  if ((runner && hasLong(args, '--update-snapshots')) || (name === 'playwright' && hasShort(args, 'u', 'cgjx'))) {
    return deny('Atualizar baselines visuais é ação exclusivamente humana. Relate o diff visual.');
  }
  if (name === 'vitest' && (hasShort(args, 'u', 'trc') || hasLong(args, '--update'))) return ask('Atualizar snapshots aceita o comportamento atual como correto. Confirme.');
  if (!overridesConfig(name, args)) return null;
  return ask('Opções que trocam a configuração do ' + name + ' contornam o gate. Use npm run lint ou confirme.');
}

function overridesConfig(name, args) {
  const overrides = {
    eslint: hasShort(args, 'c', 'fo') || hasLong(args, '--config', '--rule', '--no-config-lookup', '--no-eslintrc', '--rulesdir', '--plugin', '--parser', '--no-ignore', '--ignore-pattern', '--suppress-all', '--suppress-rule'),
    stylelint: hasShort(args, 'c', 'fo') || hasLong(args, '--config', '--config-basedir', '--custom-syntax', '--ignore-path', '--ignore-pattern', '--suppress', '--suppress-location'),
    prettier: hasLong(args, '--config', '--no-config', '--ignore-path', '--plugin'),
  };
  return overrides[name] ?? false;
}

const INSTALLS = /^(?:i|in|ins|inst|insta|instal|install|isnt|isnta|isntal|isntall|add|un|uninstall|unlink|remove|rm|r|up|update|upgrade|udpate|dedupe|ddp|link|ln|publish|unpublish|set|set-script|dlx)$/;

function withoutGlobalFlags(argv) {
  const args = [...argv];
  while (args.length && isFlag(args[0])) {
    const flag = args.shift();
    if (['--prefix', '-C', '--dir', '--cwd', '-w', '--workspace', '-F', '--filter'].includes(flag)) args.shift();
  }
  return args;
}

function inspectPackageManager(name, argv) {
  if (name === 'ng') return ['add', 'update'].includes(operands(argv)[0]) ? ask('ng ' + operands(argv)[0] + ' altera dependências. Exige aprovação humana.') : null;
  if (!PACKAGE_MANAGERS.has(name)) return null;
  const args = withoutGlobalFlags(argv);
  const [sub, action] = args;
  if (sub === 'create' || (['init', 'innit'].includes(sub) && operands(args)[1])) return ask(name + ' ' + sub + ' baixa e executa um pacote. Exige aprovação humana.');
  // pnpm, yarn e bun rodam um script pelo nome, sem "run". npm run lint -- --rule x repassa a opção ao lint.
  const runs = ['run', 'run-script'].includes(sub);
  const script = runs ? operands(args)[1] : sub;
  if ((runs || name !== 'npm') && /^(?:lint|format)(?::|$)/.test(script ?? '')) {
    if (script === 'lint:baseline') return ask('Gerar a baseline aceita todas as violações atuais do lint. Exige aprovação humana.');
    const passed = args.slice(args.indexOf(script) + 1);
    if (['eslint', 'stylelint', 'prettier'].some((tool) => overridesConfig(tool, passed))) {
      return ask('Opções que trocam a configuração do lint contornam o gate. Rode npm run ' + script + ' sem elas ou confirme.');
    }
  }
  if (hasLong(args, '--frozen-lockfile', '--immutable')) return null;
  const mutates = INSTALLS.test(sub ?? '') || (sub === 'pkg' && action !== 'get') || (sub === 'audit' && action === 'fix') || (sub === 'config' && ['set', 'delete'].includes(action));
  return mutates ? ask(name + ' ' + sub + ' altera dependências ou scripts. Exige aprovação humana.') : null;
}
