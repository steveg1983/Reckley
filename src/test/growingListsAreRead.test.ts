import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/**
 * A READ OF A LIST THAT GROWS IS PAGED.
 *
 * One Supabase answer holds at most 1,000 rows and does not say it stopped.
 * Three times a read has met that in silence: the connector's balances, the
 * prices behind a holding, and (31 Dec 2026) the answers given to suggestions,
 * which dropped payments the owner had confirmed as regular from his forecast.
 *
 * So a read of one of these tables must say how it ends: page it with
 * `readEveryPage`, or bound it with a limit, a single row or a list of ids.
 */
const GROWING = new Set([
  'transactions', 'transaction_splits', 'suggestion_dismissals', 'deleted_transactions',
  'deleted_feed_transactions', 'financial_audit_log', 'investments', 'investment_events',
  'investment_prices', 'attachments', 'import_runs'
]);

/** What ends a read, or makes it a write. */
const BOUNDS = new Set(['range', 'limit', 'single', 'maybeSingle', 'in', 'insert', 'update', 'upsert', 'delete']);

/** Reads that are short for a reason this cannot see. Each says why. */
const SHORT_BY_NATURE: Readonly<Record<string, string>> = {
  'src/services/api/investmentService.ts investments': 'one person’s holdings: positions, not history',
  'api/cron/quotes.ts investment_prices': 'prices set by hand for one share on one day'
};

const ROOT = path.resolve(__dirname, '../..');

const sources = (): string[] => ['src', 'api'].flatMap(root =>
  readdirSync(path.join(ROOT, root), { recursive: true, encoding: 'utf8' })
    .filter(name => /\.tsx?$/.test(name) && !/\.test\.tsx?$|__tests__|(^|\/)test\//.test(name))
    .map(name => path.join(root, name)));

interface Read { file: string; line: number; table: string; bounded: boolean }

/** The function a read sits in: a query kept in a variable is paged a line or two later. */
const functionAround = (node: ts.Node): ts.Node => {
  let around = node.parent;
  while (around.parent && !ts.isFunctionLike(around)) around = around.parent;
  return around;
};

/** Every `.from('table').select(…)…` in one file, and whether it says how it ends. */
const readsIn = (file: string, text: string): Read[] => {
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const found: Read[] = [];
  const visit = (node: ts.Node): void => {
    ts.forEachChild(node, visit);
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return;
    const [table] = node.arguments;
    if (node.expression.name.text !== 'from' || !table || !ts.isStringLiteral(table)) return;
    const methods: string[] = [];
    let link: ts.Node = node;
    while (ts.isPropertyAccessExpression(link.parent) && ts.isCallExpression(link.parent.parent)) {
      methods.push(link.parent.name.text);
      link = link.parent.parent;
    }
    if (!methods.includes('select')) return;
    // The rows of one transaction (its split lines, its files) are a handful.
    const ofOneTransaction = link.getText().includes(".eq('transaction_id'");
    const countOnly = link.getText().includes('head: true');
    // Only a query kept in a variable can be paged after the chain ends.
    const keptForLater = ts.isVariableDeclaration(link.parent) || ts.isConditionalExpression(link.parent) || ts.isReturnStatement(link.parent);
    const pagedLater = keptForLater && /\.(range|limit)\(/.test(functionAround(link).getText());
    found.push({
      file,
      line: tree.getLineAndCharacterOfPosition(node.getStart()).line + 1,
      table: table.text,
      bounded: methods.some(method => BOUNDS.has(method)) || ofOneTransaction || countOnly || pagedLater
    });
  };
  visit(tree);
  return found;
};

const unbounded = (file: string, text: string): string[] =>
  readsIn(file, text)
    .filter(read => GROWING.has(read.table) && !read.bounded && !(`${read.file} ${read.table}` in SHORT_BY_NATURE))
    .map(read => `${read.file}:${read.line} ${read.table}`);

describe('reads of the lists that grow', () => {
  it('sees an unpaged read, and leaves a paged one alone', () => {
    expect(unbounded('a.ts', "db.from('transactions').select('*').eq('user_id', u);")).toEqual(['a.ts:1 transactions']);
    expect(unbounded('a.ts', "db.from('transactions').select('*').order('id').range(0, 9);")).toEqual([]);
    expect(unbounded('a.ts', "const f = () => { const q = db.from('transactions').select('*'); return q.range(0, 9); };")).toEqual([]);
    expect(unbounded('a.ts', "const f = () => { const q = db.from('transactions').select('*'); return q; };")).toEqual(['a.ts:1 transactions']);
  });

  it('are paged, or bounded', () => {
    expect(sources().flatMap(file => unbounded(file, readFileSync(path.join(ROOT, file), 'utf8')))).toEqual([]);
  });
});
