// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { invalidateReads } from './api';
import { invalidateGolden } from './goldenCache';
import { pagePurpose } from './helpText';
import { GovernancePage } from './pages/GovernancePage';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

it('presents the saved paper and separate replacement pool, then opens the full question', async () => {
  const question = { id: 'one', slot: 'Q01', test_category: 'positive', question: '更换设备时应使用哪些零件？',
    method: '单段标准', reference_answer: '使用 3HAC044075-001，拧紧转矩 2.6 Nm。', validity: true };
  const paper = { id: 'paper', generation_run_id: 'run', questions: [question], created_at: '2026-01-02T00:00:00Z' };
  const backup = { id: 'backup', questions: [{ ...question, id: 'two', slot: 'B01', replace_slot: 'Q01', question: '备用题全文' }] };
  const snapshot = { id: paper.id, snapshot: { generation_run_id: 'run', question_ids: ['one'] } };
  const run = { id: 'run', status: 'completed', question_ids: ['one'] };
  const fetcher = vi.fn(async (url: string, _init?: RequestInit) => new Response(JSON.stringify(url.includes('/frozen-paper/') ? { paper, backup } :
    url.endsWith('/questions/one') ? { probe_history: [{ status: 'passed', created_at: '2026-01-01' }],
      qc_history: [{ status: 'qc_passed', created_at: '2026-01-01' }] } : { rows: [], total: 0 })));
  vi.stubGlobal('fetch', fetcher);
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  const click = async (label: string) => {
    const button = [...document.querySelectorAll('button')].find(node => node.textContent === label || node.getAttribute('aria-label') === label);
    expect(button).toBeDefined();
    await act(async () => button!.click());
  };
  try {
    await act(async () => root.render(<GovernancePage data={{ generationRuns: [run], snapshots: [snapshot], workspace: { current_golden_id: paper.id } }} />));
    expect(document.querySelectorAll('.golden-paper-steps [data-passed=true]')).toHaveLength(5);
    expect(document.querySelectorAll('.golden-type-cards > section')).toHaveLength(3);
    await click('详情');
    const dialog = document.querySelector('[role=dialog]')!;
    expect(dialog.querySelector('h2')?.textContent).toBe('Q01');
    expect([...dialog.querySelectorAll('h3')].map(node => node.textContent)).toEqual(['问题', '参考答案', '标准证据', '冻结前的质量检查', '评测结果']);
    expect(dialog.querySelector('.golden-reference strong')?.textContent).toBe('3HAC044075-001');
    await click('关闭');
    await click('候选池');
    expect(document.querySelector('.golden-backup-summary')?.children).toHaveLength(4);
    expect(document.querySelector('.golden-paper-table')?.textContent).toContain('可替换题位');
    expect(document.querySelector('.golden-paper-table')?.textContent).toContain('替换 Q01');
    expect(fetcher.mock.calls.every(([, init]) => !init?.method || init.method === 'GET')).toBe(true);
  } finally {
    await act(async () => root.unmount());
    location.hash = '';
    invalidateReads();
    invalidateGolden();
    vi.unstubAllGlobals();
  }
});

it('restores the approved knowledge subtitle', () => {
  expect(pagePurpose.knowledge).toBe('两款 ABB 机器人的手册经过版面解析、Parent-Child 分块和向量化后建立索引，这里可以查看每份文档的处理结果，并回溯到任意一段原文所在的页码。');
});
