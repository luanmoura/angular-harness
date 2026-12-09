// guard-pretool: MCP server tools. What the guard denies through the shell cannot go through an MCP.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from '../../.claude/hooks/lib/policy.mjs';
import { REPO_ROOT } from '../helpers.mjs';

const decide = (tool_name, tool_input = {}) => evaluate({ tool_name, tool_input }, { root: REPO_ROOT })?.decision ?? 'pass';
const table = (title, expected, calls) =>
  test(title, async (t) => {
    for (const [tool, input] of calls) await t.test(tool + ' ' + JSON.stringify(input ?? {}), () => assert.equal(decide(tool, input), expected));
  });

table('denies the agent approving its own work through a GitHub MCP', 'deny', [
  ['mcp__github__issue_write', { method: 'update', issue_number: 1, labels: ['bug', 'assertions-approved'] }],
  ['mcp__plugin_github_github__add_labels', { labels: ['assertions-approved'] }],
  ['mcp__MCP_DOCKER__update_pull_request', { body: 'x', labels: ['assertions-approved'] }],
  ['mcp__github__pull_request_review_write', { method: 'create', event: 'APPROVE' }],
  ['mcp__github__create_pull_request_review', { event: 'approve' }],
]);

table('asks for approval for every write to GitHub', 'ask', [
  ['mcp__github__merge_pull_request', { pullNumber: 1 }],
  ['mcp__github__create_pull_request', { title: 'x' }],
  ['mcp__github__push_files', { files: [{ path: 'src/a.ts', content: 'x' }] }],
  ['mcp__github__create_or_update_file', { path: 'README.md', content: 'x' }],
  ['mcp__github__add_issue_comment', { body: 'oi' }],
  ['mcp__github__delete_file', { path: 'x' }],
  ['mcp__plugin_github_github__issue_write', { method: 'create' }],
  ['mcp__gitlab__create_merge_request', {}],
  ['mcp__MCP_DOCKER__create_branch', { branch: 'x' }],
]);

table('asks for approval for external effects of any server', 'ask', [
  ['mcp__supabase__execute_sql', { query: 'drop table users' }],
  ['mcp__supabase__apply_migration', { name: 'x' }],
  ['mcp__supabase__deploy_edge_function', { name: 'x' }],
  ['mcp__68b2bec9-ca83-48aa-97c7-f942e5da8823__merge_branch', {}],
  ['mcp__slack__send_message', { text: 'oi' }],
  ['mcp__vercel__deployProject', {}],
  ['mcp__npm__publish', {}],
]);

table('denies a secret or protected file passed as a path', 'deny', [
  ['mcp__filesystem__read_text_file', { path: '.env' }],
  ['mcp__filesystem__read_multiple_files', { paths: ['src/a.ts', 'secrets/db.txt'] }],
  ['mcp__filesystem__write_file', { path: 'src/gen/api.ts', content: 'x' }],
  ['mcp__filesystem__edit_file', { path: 'package-lock.json', edits: [] }],
  ['mcp__claude-in-chrome__file_upload', { paths: ['~/.ssh/id_rsa'] }],
  ['mcp__github__push_files', { files: [{ path: '.env.production', content: 'x' }] }],
]);

table('an MCP write to a gate or spec asks for approval', 'ask', [
  ['mcp__filesystem__write_file', { path: 'eslint.config.mjs', content: '' }],
  ['mcp__filesystem__edit_file', { path: 'src/app/cart.spec.ts', edits: [] }],
  ['mcp__filesystem__move_file', { source: 'src/a.ts', destination: '.claude/settings.json' }],
]);

table('does not get in the way of reads or tools with no external effect', 'pass', [
  ['mcp__github__get_pull_request', { pullNumber: 1 }],
  ['mcp__github__list_pull_requests', { labels: ['assertions-approved'] }],
  ['mcp__github__pull_request_read', { method: 'get_reviews' }],
  ['mcp__github__search_code', { q: 'merge' }],
  ['mcp__gitlab__get_merge_request', { iid: 1 }],
  ['mcp__plugin_github_github__issue_read', { issue_number: 3 }],
  ['mcp__angular-cli__search_documentation', { query: 'signals' }],
  ['mcp__angular-cli__list_projects', {}],
  ['mcp__angular-cli__get_best_practices', { workspacePath: '/app/angular.json' }],
  ['mcp__supabase__list_tables', {}],
  ['mcp__supabase__get_logs', { service: 'api' }],
  ['mcp__filesystem__read_text_file', { path: 'src/app/app.ts' }],
  ['mcp__filesystem__read_text_file', { path: '.env.example' }],
  ['mcp__ccd_turn__update_plan', { items: [{ content: 'Push and merge the PR', status: 'pending' }] }],
  ['mcp__memory__create_entities', { entities: [] }],
  ['mcp__Claude_Browser__navigate', { url: 'http://localhost:4200' }],
]);
