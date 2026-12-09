// Adds properties to a JSON-with-comments without rewriting the file: the project's comments and formatting stay.

/** Same length as the original, with comments blanked out and string contents replaced by "x". */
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
  throw new Error('unclosed JSON');
}

/** Index of the "{" of the value of `key` in the root object, or -1. */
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

/** Adds `props` to the root object `key`, creating it if missing. Does not replace properties: the caller makes sure they are missing. */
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

  const last = masked.slice(0, close).trimEnd().length; // after the last property
  const end = text.slice(0, close).trimEnd().length; // after the last comment
  const comma = last - 1 === open || masked[last - 1] === ',' ? '' : ',';
  const tail = text.slice(end, close);
  return text.slice(0, last) + comma + text.slice(last, end) + eol + added.join(',' + eol) + (tail.includes('\n') ? tail : eol + base) + text.slice(close);
}
