// guard-pretool policy: takes the PreToolUse event and returns { decision: 'deny' | 'ask', reason } or null.
// Reach: reduces accidents and common shortcuts. It is NOT a security boundary: code run by a script
// (tests included) is not visible here. The real barriers are the OS sandbox and CI (docs/adr/0003).

import { existsSync, readFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describeMcp } from './mcp.mjs';
import { classify, globsSecret, isInside, isSecret, isSpec, isUnder, locate, projectRoot } from './paths.mjs';
import { searchedSecret } from './search.mjs';
import { parseShell } from './shell.mjs';
import { unwaivedAxeBypasses, weakenings } from './spec-analysis.mjs';

const deny = (reason) => ({ decision: 'deny', reason });
const ask = (reason) => ({ decision: 'ask', reason });

/** The most restrictive decision wins. */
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

/** MCP servers run outside the sandbox: what the guard denies through the shell does not go through them either. */
function evaluateMcp(name, input, ctx) {
  const call = describeMcp(name, input);
  return strictest([
    call.approvesSpecs ? deny('Only a person applies the assertions-approved label, after reading the specs.') : null,
    call.approvesPull ? deny('Approving a PR is a human-only action.') : null,
    ...call.paths.flatMap((path) => [inspectRead(path), call.writes ? inspectWrite(path, ctx) : null]),
    call.external ? ask(call.label + ' has an effect outside this machine or cannot be undone. Requires human approval.') : null,
  ]);
}

// ---------------------------------------------------------------------------------------------- arquivos

function evaluateFile(tool, input, ctx) {
  const raw = input.file_path ?? input.notebook_path;
  if (typeof raw !== 'string' || raw === '') throw new TypeError('missing or invalid file path in ' + tool);

  const { abs, real, rels, outside } = locate(raw, ctx);
  if (outside) {
    return isClaudeWorkspace(abs, ctx) && isClaudeWorkspace(real, ctx) ? null : deny('Editing outside the project directory is forbidden: ' + raw);
  }

  const protectedPath = strictest(rels.map(classify));
  if (protectedPath) return protectedPath;

  const file = rels[0];
  const current = existsSync(abs) ? readFileSync(abs, 'utf8') : '';
  const [before, after] = contents(tool, input, current);

  if (/\.characterization\.spec\.ts$/i.test(file) && current) {
    return ask(file + ' is a legacy characterization test. Confirm that this PR is FUNCTIONAL (an intentional behavior change).');
  }
  return strictest([isSpec(file) ? inspectSpec(file, before, after) : null, inspectCode(file, before, after)]);
}

/** Directories Claude Code itself uses outside the project: plans, memory and scratchpad. */
function isClaudeWorkspace(abs, { home }) {
  const config = process.env.CLAUDE_CONFIG_DIR || join(home, '.claude');
  const under = (base, ...parts) => isUnder(abs, base, ...parts);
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
    reasons.push('adds an axe exception without "// a11y-waiver: #<issue>"');
  }
  return reasons.length ? ask('This edit to ' + file + ' ' + reasons.join('; ') + '. Confirm that it is intentional.') : null;
}

const SUPPRESSIONS = /\b(?:eslint|stylelint)-disable|@ts-(?:ignore|nocheck|expect-error)|\bStryker disable|\b(?:istanbul|v8|c8) ignore/g;
const HIGH_RISK = [
  [/\bbypassSecurityTrust\w+\s*\(/g, 'bypassSecurityTrust* (XSS)'],
  [/\beval\s*\(|\bnew\s+Function\s*\(/g, 'eval()/new Function() (quebra CSP e abre XSS)'],
  [/(?:local|session)Storage(?:\.setItem\s*\(\s*|\s*\[\s*|\s*\.\s*)[^;\n]{0,60}?(?:token|jwt|auth|secret|password|senha)/gi, 'credential in Web Storage'],
  [/unsafe-(?:inline|eval)/g, 'diretiva CSP insegura'],
];

function inspectCode(file, before, after) {
  const grows = (re) => (after.match(re) ?? []).length > (before.match(re) ?? []).length;
  if (/\.(?:[cm]?[jt]s|html|css|scss)$/i.test(file) && grows(SUPPRESSIONS)) {
    return ask('This edit adds a check suppression to ' + file + '. Fix the cause or confirm.');
  }
  if (/\.(?:ts|html)$/i.test(file) && !isSpec(file)) {
    const risk = HIGH_RISK.find(([re]) => grows(re));
    if (risk) return ask('Security alert in ' + file + ': ' + risk[1] + '. Confirm explicitly.');
  }
  return null;
}

// ------------------------------------------------------------------------------------------------- shell

const KEYWORDS = new Set(['then', 'do', 'else', 'elif', 'if', 'while', 'until', '{', '}', '!', 'time', '&', '.']);
/** Programs that run another program, with the options that consume the next argument. */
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
/** Download and run a package if it is not in the project. */
const PACKAGE_RUNNERS = new Set(['npx', 'pnpx', 'bunx']);
const PACKAGE_MANAGERS = new Set(['npm', 'pnpm', 'yarn', 'bun']);
/** Executables the harness installs: running them through npx downloads nothing. */
const PROJECT_TOOLS = new Set(['ng', 'ngc', 'tsc', 'eslint', 'stylelint', 'prettier', 'vitest', 'playwright', 'stryker', 'husky', 'lint-staged', 'lhci']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh']);
const POWERSHELLS = new Set(['powershell', 'pwsh']);
const INTERPRETERS = new Set(['node', 'deno', 'bun', 'tsx', 'python', 'python3', 'py', 'perl', 'ruby', 'php']);
const TEXT_ONLY = new Set(['echo', 'printf', 'write-output', 'write-host']);

const commandName = (arg) => arg.replaceAll('\\', '/').split('/').pop().toLowerCase().replace(/\.(?:exe|cmd|bat|ps1)$/, '');
const isFlag = (arg) => arg.startsWith('-') && arg !== '-';
const operands = (args) => args.filter((a) => !isFlag(a));

/** True if the short option appears, grouped ones included (-anm). `valued` = letters that consume the rest of the group. */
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
/** Git accepts abbreviated long options: --no-verif, --forc. */
const hasGitLong = (args, ...names) =>
  args.some((a) => {
    const option = a.split('=')[0];
    return option.length > 3 && option.startsWith('--') && names.some((n) => n.startsWith(option));
  });

const HOOKS_PATH = 'Redirecting core.hooksPath turns off the Git hooks and is forbidden.';
const DOTNET_IO = /\[(?:System\.)?IO\.(?:File|FileInfo|FileStream|StreamReader|StreamWriter|Directory)\]/i;

function evaluateShell(command, dialect, ctx, depth = 0) {
  if (depth > 5) return ask('Command nested too deeply to analyze.');
  const findings = [];
  // Each subshell starts in the parent's directory and does not change the parent's.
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
    findings.push(deny('Turning off Husky (HUSKY=0) is forbidden. Fix the problem the hook pointed out.'));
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

  // Shell inside a shell: analyze the inner command.
  const runsShell = SHELLS.has(name) || POWERSHELLS.has(name);
  if (runsShell) {
    const inner = POWERSHELLS.has(name) ? 'powershell' : 'bash';
    if (args.some((a) => /^-(?:e|ec|enc\w*)$/i.test(a)) && inner === 'powershell') findings.push(ask('An encoded PowerShell command cannot be analyzed.'));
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

/** ctx.visited keeps the previous directories: pushd/popd use it as a stack and cd - goes back to the last one. */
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

/** Arguments from the package on in `npx <package>`, `npm exec -- <package>`, `pnpm dlx <package>`...; null otherwise. */
function packageRunnerArgs(name, args) {
  if (PACKAGE_RUNNERS.has(name)) return args;
  if (!PACKAGE_MANAGERS.has(name)) return null;
  const [sub, ...rest] = withoutGlobalFlags(args);
  return ['exec', 'x', 'dlx'].includes(sub) ? rest : null;
}

function inspectPackageRunner(argv, dialect, ctx, depth) {
  if (depth > 5) return ask('Command nested too deeply to analyze.');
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
    download || !(installed || offline) ? ask('This command may download and run the package ' + tool + ', which is not part of the project. Requires human approval.') : null,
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

/** Every method `gh api` gets: -X and --method can repeat, and -X can be glued to other options (-iXDELETE). */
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
    return deny('Printing the GitHub token is forbidden.');
  }
  if (group === 'api') {
    const methods = apiMethods(args);
    const sends = hasShort(args, 'fF', 'XHqt') || hasLong(args, '--field', '--raw-field', '--input');
    if (methods.length > 0 ? methods.every((m) => m === 'GET') : !sends && action !== 'graphql') return null;
  } else if (GH_READS.has(action)) return null;

  if ([...args, stdin].join('\n').includes('assertions-approved')) return deny('Only a person applies the assertions-approved label, after reading the specs.');
  if (group === 'pr' && action === 'review' && (hasLong(args, '--approve') || hasShort(args, 'a', 'bF'))) return deny('Approving a PR is a human-only action.');
  if (group === 'pr' && action === 'merge' && hasLong(args, '--admin')) return deny('Merging around branch protection is forbidden.');
  return ask('gh ' + [group, action].filter(Boolean).join(' ') + ' writes to GitHub. Requires human approval.');
}

function inspectRead(path) {
  return isSecret(path) || globsSecret(path) ? deny('Accessing a secret through the shell is forbidden: ' + path) : null;
}

function inspectWrite(target, ctx) {
  if (!target || /^(?:\/dev\/|\$null$|nul$)/i.test(target)) return null;
  const { abs, rels, outside } = locate(target, ctx);
  if (outside) return inspectRead(target) ?? (isScratch(abs) || isClaudeWorkspace(abs, ctx) ? null : ask('Writing outside the project directory: ' + target + '. Confirm.'));
  const found = strictest(rels.map(classify));
  if (found) return found;
  return rels.some(isSpec) ? ask('Changing or deleting specs through the shell bypasses the assertion analysis (' + rels[0] + '). Use Edit/Write or confirm.') : null;
}

const isScratch = (abs) => [tmpdir(), '/tmp', '/var/tmp'].some((dir) => isUnder(abs, dir));

function inspectSearch(name, args, ctx) {
  const secret = searchedSecret(name, args, ctx);
  return secret && deny('This recursive search would print the secret ' + secret + ". Use the Grep tool, rg without -uu, or --exclude/--exclude-dir (e.g. --exclude='.env*').");
}

/** Extracting an archive writes files the guard does not see. */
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
  return locate(dir, ctx).outside ? inspectWrite(dir, ctx) : ask('Extracting an archive into the project writes files without going through the analysis. Confirm.');
}

/** Value of -o X, -oX, -ro X, --option X or --option=X; undefined if the option does not appear. */
function optionValue(args, letter, long) {
  for (const [i, arg] of args.entries()) {
    if (long && arg === long) return args[i + 1];
    if (long && arg.startsWith(long + '=')) return arg.slice(long.length + 1);
    const short = /^-[A-Za-z]/.test(arg) ? arg.indexOf(letter) : -1;
    if (short > 0) return arg.slice(short + 1) || args[i + 1];
  }
  return undefined;
}

/** Arguments that may be paths being read; skips the ones that are text (commit message, search pattern). */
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

/** PowerShell: value of -Destination or -DestinationPath, abbreviations included. */
const destination = (args) => args.find((_, i) => /^-des\w*$/i.test(args[i - 1] ?? ''));

/** Destination of a copy: the last operand or the option that names it, and each source inside it. */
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

/** Paths named in a piece of code: secret reads and, if the code seems to write, protected files. */
function inspectSnippet(code, writing, ctx) {
  const writes = writing.test(code);
  const findings = [];
  for (const [path] of code.matchAll(/[\w.~@/\\-]*[./\\][\w./\\-]+/g)) {
    findings.push(inspectRead(path));
    // Outside the project, the matched text may be a regex or a URL, not a path.
    if (writes && !locate(path, ctx).outside) findings.push(inspectWrite(path, ctx));
  }
  return strictest(findings);
}

/** Splits off the Git global options: { args: [subcommand, ...], dir: value of -C, configs: values of -c and --config-env }. */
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
    return deny('Skipping Git hooks (--no-verify / -n) is forbidden. Fix the problem the hook pointed out.');
  }
  switch (sub) {
    case 'config': {
      const key = rest.findIndex((a) => /^core\.hookspath$/i.test(a));
      if (key < 0) return null;
      // Reading is free: the key alone at the end, or with --get/get. Any value after it or any write action is a change.
      const writes = hasGitLong(rest, '--unset', '--unset-all', '--add', '--replace-all') || ['set', 'unset'].includes(rest[0]);
      const reads = hasGitLong(rest, '--get', '--get-all') || rest[0] === 'get' || key === rest.length - 1;
      return writes || !reads ? deny('Changing core.hooksPath turns off the Git hooks and is forbidden.') : null;
    }
    case 'push':
      if (hasGitLong(rest, '--force', '--force-with-lease', '--force-if-includes', '--mirror') || hasShort(rest, 'f', 'o') || paths.some((p) => p.startsWith('+'))) {
        return deny('Force push is forbidden. Create a new commit or use git revert.');
      }
      return hasGitLong(rest, '--delete') || hasShort(rest, 'd', 'o') || paths.some((p) => p.startsWith(':')) ? ask('Deleting a remote branch or tag. Confirm.') : null;
    case 'reset':
      return hasGitLong(rest, '--hard') ? deny('git reset --hard is forbidden for the agent. Restore specific files or ask the human.') : null;
    case 'clean':
      if (hasShort(rest, 'xX', 'e')) return deny('git clean -x/-X deletes ignored files (.env.local etc.) and is forbidden.');
      return (hasShort(rest, 'f', 'e') || hasGitLong(rest, '--force')) && !hasShort(rest, 'n', 'e') ? ask('git clean deletes untracked files. Confirm.') : null;
    case 'checkout':
    case 'switch': {
      const discards = hasShort(rest, 'f', 'bB') || hasGitLong(rest, '--force', '--discard-changes') || rest.includes('--');
      const isPath = !hasShort(rest, 'bBc') && paths.some((p) => p === '.' || (/[\\/.]/.test(p) && existsSync(resolve(ctx.cwd, p))));
      // git checkout <ref> <file>: the second operand is always a path, whether it exists or not.
      const fromRef = sub === 'checkout' && paths.length > 1 && !hasShort(rest, 'bBt') && !hasGitLong(rest, '--orphan', '--track');
      return discards || isPath || fromRef ? ask('This command discards uncommitted changes. Confirm.') : null;
    }
    case 'restore': {
      const onlyIndex = (hasGitLong(rest, '--staged') || hasShort(rest, 'S', 's')) && !hasGitLong(rest, '--worktree') && !hasShort(rest, 'W', 's');
      return onlyIndex ? null : ask('git restore discards uncommitted changes. Confirm.');
    }
    case 'stash':
      return ['drop', 'clear'].includes(paths[0]) ? ask('Deleting a stash cannot be undone. Confirm.') : null;
    case 'branch':
      return hasShort(rest, 'D') ? ask('Deleting an unmerged branch. Confirm.') : null;
    case 'apply':
    case 'am':
      return ask('Applying a patch bypasses the analysis of protected files and assertions. Confirm.');
    case 'filter-branch':
    case 'update-ref':
      return ask('This command rewrites Git references. Confirm.');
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
  if (recursive && force) return deny('Forced recursive removal is forbidden. Remove specific files or ask the human.');
  if (recursive) return ask('Recursive removal. Confirm the directory.');
  if (name === 'find') {
    const at = args.findIndex((a) => /^-(?:exec|execdir|ok|okdir)$/.test(a));
    const executed = at === -1 ? '' : commandName(args[at + 1] ?? '');
    if (args.includes('-delete') || ['rm', 'mv', 'sed', 'perl', 'truncate', 'sh', 'bash'].includes(executed)) return ask('find changing or deleting files in bulk. Confirm.');
  }
  return name === 'patch' ? ask('Applying a patch bypasses the analysis of protected files and assertions. Confirm.') : null;
}

function inspectTooling(name, args) {
  const runner = ['playwright', 'npm', 'pnpm', 'yarn', 'bun', 'ng', 'node'].includes(name);
  if ((runner && hasLong(args, '--update-snapshots')) || (name === 'playwright' && hasShort(args, 'u', 'cgjx'))) {
    return deny('Updating visual baselines is a human-only action. Report the visual diff.');
  }
  if (name === 'vitest' && (hasShort(args, 'u', 'trc') || hasLong(args, '--update'))) return ask('Atualizar snapshots aceita o comportamento atual como correto. Confirme.');
  if (!overridesConfig(name, args)) return null;
  return ask('Options that swap the ' + name + ' configuration bypass the gate. Use npm run lint or confirm.');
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
  if (name === 'ng') return ['add', 'update'].includes(operands(argv)[0]) ? ask('ng ' + operands(argv)[0] + ' changes dependencies. Requires human approval.') : null;
  if (!PACKAGE_MANAGERS.has(name)) return null;
  const args = withoutGlobalFlags(argv);
  const [sub, action] = args;
  if (sub === 'create' || (['init', 'innit'].includes(sub) && operands(args)[1])) return ask(name + ' ' + sub + ' downloads and runs a package. Requires human approval.');
  // pnpm, yarn and bun run a script by name, without "run". npm run lint -- --rule x passes the option on to lint.
  const runs = ['run', 'run-script'].includes(sub);
  const script = runs ? operands(args)[1] : sub;
  if ((runs || name !== 'npm') && /^(?:lint|format)(?::|$)/.test(script ?? '')) {
    if (script === 'lint:baseline') return ask('Generating the baseline accepts every current lint violation. Requires human approval.');
    const passed = args.slice(args.indexOf(script) + 1);
    if (['eslint', 'stylelint', 'prettier'].some((tool) => overridesConfig(tool, passed))) {
      return ask('Options that swap the lint configuration bypass the gate. Run npm run ' + script + ' without them or confirm.');
    }
  }
  if (hasLong(args, '--frozen-lockfile', '--immutable')) return null;
  const mutates = INSTALLS.test(sub ?? '') || (sub === 'pkg' && action !== 'get') || (sub === 'audit' && action === 'fix') || (sub === 'config' && ['set', 'delete'].includes(action));
  return mutates ? ask(name + ' ' + sub + ' changes dependencies or scripts. Requires human approval.') : null;
}
