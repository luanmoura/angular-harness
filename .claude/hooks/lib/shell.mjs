// Tokenizador de shell suficiente para decisões de política (Bash e PowerShell).
// Objetivo: analisar o que será EXECUTADO, sem confundir com texto entre aspas, comentários ou heredocs.
// Não é um interpretador: variáveis, globs e scripts em arquivo não são expandidos.
//
// parseShell(cmd) -> [{ argv: string[], redirects: [{ op: '>' | '<', target }], stdin: string, scope: { parent } }]
// Subcomandos em $(...), crases e subshells entram na mesma lista; `scope` identifica o subshell, que tem o próprio diretório atual.

const isSpace = (c) => c === ' ' || c === '\t' || c === '\r';

/** Lê até o parêntese que fecha o já aberto em `start`, respeitando aspas. Devolve [conteúdo, próximo índice]. */
function readParens(text, start) {
  let depth = 1;
  let quote = '';
  let i = start;
  for (; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\' && quote === '"') i++;
      else if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '\\') i++;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) break;
  }
  return [text.slice(start, i), i + 1];
}

function readUntil(text, start, end) {
  const i = text.indexOf(end, start);
  return i === -1 ? [text.slice(start), text.length] : [text.slice(start, i), i + end.length];
}

export function parseShell(source, dialect = 'bash', parent = null) {
  const text = String(source);
  const ps = dialect === 'powershell';
  const escape = ps ? '`' : '\\';
  const commands = [];
  const heredocs = [];
  const top = { parent };

  let scope = top;
  let command = newCommand();
  let token = null; // null = nenhum token aberto; '' = token vazio explícito ("")
  let redirect = null;
  let i = 0;

  function newCommand() {
    return { argv: [], redirects: [], stdin: '', scope };
  }
  function endToken() {
    if (token === null) return;
    if (redirect) {
      command.redirects.push({ op: redirect, target: token });
      redirect = null;
    } else {
      command.argv.push(token);
    }
    token = null;
  }
  function endCommand() {
    endToken();
    redirect = null;
    if (command.argv.length || command.redirects.length) commands.push(command);
    command = newCommand();
  }
  function nested(inner) {
    commands.push(...parseShell(inner, dialect, scope));
  }
  const append = (s) => {
    token = (token ?? '') + s;
  };

  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];

    if (c === '\n') {
      endCommand();
      i++;
      for (const doc of heredocs.splice(0)) {
        const lines = [];
        while (i < text.length) {
          const [line, after] = readUntil(text, i, '\n');
          i = after;
          if ((doc.stripTabs ? line.replace(/^\t+/, '') : line).replace(/\r$/, '') === doc.end) break;
          lines.push(line);
        }
        doc.command.stdin += lines.join('\n');
        if (!doc.quoted) collectSubstitutions(doc.command.stdin, nested);
      }
      continue;
    }

    if (c === escape) {
      if (next === '\n') i += 2;
      else if (next === '\r' && text[i + 2] === '\n') i += 3;
      else {
        append(next ?? '');
        i += 2;
      }
      continue;
    }

    if (isSpace(c)) {
      endToken();
      i++;
      continue;
    }

    if (c === '#' && token === null) {
      i = readUntil(text, i, '\n')[1];
      if (text[i - 1] === '\n') i--;
      continue;
    }

    // Here-string do PowerShell: @' ... '@ e @" ... "@
    if (ps && c === '@' && (next === "'" || next === '"') && /^\r?\n/.test(text.slice(i + 2, i + 4))) {
      const [body, after] = readUntil(text, i + 2, '\n' + next + '@');
      append(body.replace(/^\r?\n/, ''));
      i = after;
      continue;
    }

    if (c === "'") {
      const [body, after] = readUntil(text, i + 1, "'");
      append(body);
      i = after;
      if (ps && text[i] === "'") append("'");
      continue;
    }

    if (c === '"') {
      append('');
      i++;
      while (i < text.length && text[i] !== '"') {
        if (text[i] === escape) {
          if (text[i + 1] !== '\n') {
            const keepsBackslash = !ps && !'$`"\\'.includes(text[i + 1] ?? '');
            append((keepsBackslash ? '\\' : '') + (text[i + 1] ?? ''));
          }
          i += 2;
        } else if (text[i] === '$' && text[i + 1] === '(') {
          const [inner, after] = readParens(text, i + 2);
          nested(inner);
          i = after;
        } else if (!ps && text[i] === '`') {
          const [inner, after] = readUntil(text, i + 1, '`');
          nested(inner);
          i = after;
        } else {
          append(text[i++]);
        }
      }
      i++;
      continue;
    }

    if (c === '$' && next === '(') {
      const [inner, after] = readParens(text, i + 2);
      nested(inner);
      append('');
      i = after;
      continue;
    }

    if (!ps && c === '`') {
      const [inner, after] = readUntil(text, i + 1, '`');
      nested(inner);
      append('');
      i = after;
      continue;
    }

    if (c === '>' || (c === '&' && next === '>')) {
      if (c === '&') i++;
      else if (token !== null && /^[\d*]+$/.test(token)) token = null; // descritor: 2>
      endToken();
      i++;
      if (text[i] === '>' || text[i] === '|') i++;
      if (text[i] === '&') {
        i++;
        const fd = /^(\d+|-)/.exec(text.slice(i));
        if (fd) {
          i += fd[0].length;
          continue;
        }
      }
      redirect = '>';
      continue;
    }

    if (c === '<') {
      if (token !== null && /^\d+$/.test(token)) token = null;
      endToken();
      const heredoc = !ps && /^<<(-?)[ \t]*(?:'([^'\n]+)'|"([^"\n]+)"|\\?([^\s;&|<>()]+))/.exec(text.slice(i));
      if (heredoc && text[i + 2] !== '<') {
        heredocs.push({
          command,
          stripTabs: heredoc[1] === '-',
          end: heredoc[2] ?? heredoc[3] ?? heredoc[4],
          quoted: heredoc[4] === undefined || heredoc[0].includes('\\'),
        });
        i += heredoc[0].length;
      } else if (text.startsWith('<<<', i)) {
        i += 3; // here-string: o próximo token é texto, tratado como argumento comum
      } else {
        redirect = '<';
        i++;
        if (text[i] === '&') i++;
      }
      continue;
    }

    if (c === ';' || c === '&' || c === '|' || c === '(' || c === ')' || (ps && (c === '{' || c === '}'))) {
      endCommand();
      // No PowerShell, parênteses só agrupam. No Bash, o ")" sem par é de um padrão de case.
      if (!ps && c === '(') scope = { parent: scope };
      else if (!ps && c === ')' && scope !== top) scope = scope.parent;
      command.scope = scope;
      i++;
      continue;
    }

    append(c);
    i++;
  }

  endCommand();
  return commands;
}

function collectSubstitutions(body, nested) {
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '\\') i++;
    else if (body[i] === '$' && body[i + 1] === '(') {
      const [inner, after] = readParens(body, i + 2);
      nested(inner);
      i = after - 1;
    } else if (body[i] === '`') {
      const [inner, after] = readUntil(body, i + 1, '`');
      nested(inner);
      i = after - 1;
    }
  }
}
