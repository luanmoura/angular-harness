// Interprets an MCP tool call (mcp__<server>__<tool>) by its name and arguments.
// The protocol does not tell the hook whether the tool writes, so it is classified by the verb. A tool with an opaque name
// follows Claude Code's normal permission flow; the list below covers the effects the guard already controls through the shell.

const READS = new Set(['get', 'list', 'search', 'read', 'view', 'fetch', 'download', 'find', 'show', 'status', 'diff', 'describe', 'check', 'query']);
const WRITES = new Set([
  'create', 'update', 'delete', 'remove', 'write', 'edit', 'add', 'set', 'put', 'post', 'merge', 'push', 'move', 'rename', 'copy', 'replace', 'patch', 'append',
  'insert', 'close', 'reopen', 'assign', 'approve', 'dismiss', 'submit', 'request', 'run', 'rerun', 'cancel', 'fork', 'lock', 'unlock', 'reply', 'resolve',
]);
/** Leave the machine or cannot be undone, whatever the server. */
const EXTERNAL = new Set(['merge', 'push', 'delete', 'destroy', 'drop', 'deploy', 'publish', 'unpublish', 'send', 'apply', 'execute', 'reset', 'revoke', 'transfer']);
const FORGE_SERVER = /github|gitlab|bitbucket|gitea|azure[-_]?devops/i;
const FORGE_NOUNS = new Set(['pull', 'issue', 'issues', 'repository', 'branch', 'commit', 'release', 'workflow', 'label', 'labels']);
const PATH_KEY = /^(?:(?:file|notebook|local|output|input|source|target|dest(?:ination)?)_?)?(?:paths?|files?|filename|uri)$|^(?:source|destination|target)$/i;

/** Strings under a path key: { path }, { paths: [] }, { files: [{ path }] }. File contents are left out. */
function* pathsIn(value, key = '') {
  if (typeof value === 'string') {
    if (PATH_KEY.test(key)) yield value.replace(/^file:\/\//i, '');
  } else if (Array.isArray(value)) {
    for (const item of value) yield* pathsIn(item, key);
  } else if (value && typeof value === 'object') {
    for (const [name, item] of Object.entries(value)) yield* pathsIn(item, name);
  }
}

export function describeMcp(name, input) {
  const [, server = '', tool = ''] = /^mcp__(.+?)__(.+)$/.exec(name) ?? [];
  // pull_request and merge_request are nouns: "request" and "merge" there are not verbs.
  const words = tool.replace(/([a-z\d])([A-Z])/g, '$1_$2').toLowerCase().replace(/(?:pull|merge)_requests?/g, 'pull').split(/[^a-z\d]+/);
  const has = (set) => words.some((word) => set.has(word));
  const writes = has(WRITES);
  const external = has(EXTERNAL);
  const reads = has(READS) && !writes && !external;
  const forge = !reads && (FORGE_SERVER.test(server) || has(FORGE_NOUNS));
  return {
    label: server + ' ' + tool,
    paths: [...pathsIn(input)],
    writes: writes || external,
    external: forge || external,
    approvesSpecs: !reads && JSON.stringify(input).includes('assertions-approved'),
    approvesPull: forge && words.includes('review') && /^approved?$/i.test(String(input.event ?? input.state ?? '')),
  };
}
