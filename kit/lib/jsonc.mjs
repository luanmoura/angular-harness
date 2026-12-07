// Acrescenta propriedades a um JSON com comentários sem reescrever o arquivo: comentários e formatação do projeto ficam.

/** Mesmo comprimento do original, com comentários em branco e o conteúdo das strings trocado por "x". */
function mask(text) {
  return text.replace(/"(?:\\.|[^"\\\n])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (token) =>
    token[0] === '"' ? '"' + 'x'.repeat(token.length - 2) + '"' : token.replace(/[^\r\n]/g, ' '),
  );
}

function closing(masked, open) {
  let depth = 0;
  for (let i = open; i < masked.length; i++) {
    if ('{['.includes(masked[i])) depth++;
    else if ('}]'.includes(masked[i]) && --depth === 0) return i;
  }
  throw new Error('JSON sem fechamento');
}

/** Índice do "{" do valor de `key` no objeto raiz, ou -1. */
function objectAt(text, masked, key) {
  const root = masked.indexOf('{');
  const end = closing(masked, root);
  for (let i = root + 1; i < end; i++) {
    if ('{['.includes(masked[i])) i = closing(masked, i);
    else if (masked[i] === '"') {
      const close = masked.indexOf('"', i + 1);
      const value = /^\s*:\s*\{/.exec(masked.slice(close + 1));
      if (value && JSON.parse(text.slice(i, close + 1)) === key) return close + value[0].length;
      i = close;
    }
  }
  return -1;
}

/** Acrescenta `props` ao objeto `key` da raiz, criando-o se não existir. Não substitui propriedades: quem chama garante que faltam. */
export function addProperties(text, key, props) {
  const masked = mask(text);
  const found = objectAt(text, masked, key);
  const open = found === -1 ? masked.indexOf('{') : found;
  const entries = found === -1 ? { [key]: props } : props;

  const close = closing(masked, open);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lineStart = text.lastIndexOf('\n', open) + 1;
  const base = /^[ \t]*/.exec(text.slice(lineStart))[0];
  const indent = base + '  ';
  const added = Object.entries(entries).map(([name, value]) => indent + JSON.stringify(name) + ': ' + JSON.stringify(value, null, 2).replaceAll('\n', eol + indent));

  const last = masked.slice(0, close).trimEnd().length; // depois da última propriedade
  const end = text.slice(0, close).trimEnd().length; // depois do último comentário
  const comma = last - 1 === open || masked[last - 1] === ',' ? '' : ',';
  const tail = text.slice(end, close);
  return text.slice(0, last) + comma + text.slice(last, end) + eol + added.join(',' + eol) + (tail.includes('\n') ? tail : eol + base) + text.slice(close);
}
