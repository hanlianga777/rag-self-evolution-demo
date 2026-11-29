// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OverviewPage } from './pages/OverviewPage';
import { invalidateReads } from './api';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>;
beforeEach(() => { invalidateReads(); sessionStorage.clear(); history.replaceState(null, '', '/'); });
afterEach(() => { act(() => root?.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

it('plots saved rounds and adopted candidates and shows the earliest observed repair per question', async () => {
  const config = { top_k: 4, multi_query: false, query_rewrite: false };
  const rewrite = { multi_query: 2, query_rewrite: true };
  const entry = (round: number, name: string, passed: string[], qualified: boolean, promoted: boolean, changes: object, fixed: string[], parent_id = 'base') => ({
    id: `exp-R${round}-${name}`, round, passed, changes, config: { ...config, ...changes }, parent_id,
    labels: { qualified, promoted, vs_baseline: { fixed }, vs_parent: { fixed } },
  });
  const a = entry(2, 'A', ['Q01', 'Q04'], false, false, { top_k: 6 }, ['Q01']);
  const b = entry(7, 'B', ['Q01', 'Q02', 'Q04'], true, true, rewrite, ['Q01', 'Q02']);
  const c = entry(7, 'C', ['Q01', 'Q02', 'Q04'], true, false, rewrite, ['Q01', 'Q02']);
  const hold = entry(8, 'A', ['Q01', 'Q02', 'Q03', 'Q04'], false, false, {}, [], b.id);
  const d = entry(8, 'D', ['Q01', 'Q02', 'Q03', 'Q04'], true, true, { top_k: 6 }, ['Q03'], b.id);
  const data = {
    evaluation: { id: 'base', status: 'completed', config, result: { total: 5, bad_case_count: 4 } },
    optimization: {
      id: 'exp', baseline_run_id: 'base', evaluation_budget: { used: 4, max: null },
      result: { strategy126c: { ledger: [a, b, c, hold, d] } },
      candidates: [{ id: d.id, status: 'evaluated', reasoning: { candidate_label: 'D' },
        result: { total: 5, bad_case_count: 1, evaluation_complete: true, all_fixed_question_ids: ['Q01', 'Q02', 'Q03'], continued_failure_question_ids: ['Q05'], evaluation_run_id: 'after' } }],
      recommendation: { recommended_candidate: d.id },
    },
  };
  const original = JSON.stringify(data);
  const fetch = vi.fn(async (url: string) => new Response(JSON.stringify({
    id: url.includes('/base/') ? 'base' : 'after', status: 'completed', dataset_version_id: 'same', judge: { evaluation_identity: 'same' },
    cases: ['Q01', 'Q02', 'Q03'].map(question_id => ({ question_id, question: `保存的${question_id}完整题目` })),
  })));
  vi.stubGlobal('fetch', fetch);
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root.render(<OverviewPage data={data} navigate={() => {}} />));
  const chart = document.querySelector('[aria-label="Candidate 答对题数"]')!;
  expect(chart.textContent).toContain('Round 7');
  const points = [...chart.querySelectorAll<HTMLElement>('.ui-ovs-point')];
  expect(points.map(node => node.getAttribute('aria-label'))).toEqual([
    'Baseline · 1 题', 'Round 2 A · 2 题 · 不合格', 'Round 7 B · 3 题 · 合格 · 已采用',
    'Round 7 C · 3 题 · 合格', 'Round 8 A · 4 题 · 不合格', 'Candidate D · 4 题 · 合格 · 已采用',
  ]);
  const path = chart.querySelector('polyline')?.getAttribute('points')?.split(' ');
  expect(path).toHaveLength(5);
  expect(path?.[1].split(',')[1]).toBe(path?.[0].split(',')[1]);
  expect(path?.[3].split(',')[1]).toBe(path?.[2].split(',')[1]);
  expect(path?.[3].split(',')[1]).not.toBe(path?.[4].split(',')[1]);
  expect(points[2].style.left).not.toBe(points[3].style.left);
  const rows = [...document.querySelectorAll('.ui-ovs-fixed li')];
  expect(rows.map(row => [...row.querySelectorAll('.ui-tag')].map(n => n.textContent)))
    .toEqual([['Top-K 4→6'], ['Query Rewrite + Multi-Query'], ['Top-K 4→6']]);
  expect(rows[0].textContent).toContain('保存的Q01完整题目');
  expect(document.querySelector('[aria-label="修好的题目"] header')?.textContent).toContain('Q05');
  expect(document.querySelector('.ui-ov-side')?.textContent).toMatch(/评测预算已用 4 次/);
  expect(fetch.mock.calls).toHaveLength(2);
  expect(JSON.stringify(data)).toBe(original);
});
