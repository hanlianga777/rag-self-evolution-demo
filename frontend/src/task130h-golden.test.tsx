// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { invalidateReads } from './api';
import { invalidateGolden } from './goldenCache';
import { pagePurpose } from './helpText';
import { GovernancePage } from './pages/GovernancePage';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

it('presents the frozen paper and recent candidates, with quality actions limited to the frozen paper', async () => {
  const question = { id: 'one', slot: 'Q01', test_category: 'positive', question: '更换设备时应使用哪些零件？',
    method: '单段标准', reference_answer: '使用 3HAC044075-001，拧紧转矩 2.6 Nm。', validity: true };
  const paper = { id: 'paper', generation_run_id: 'run', questions: [question], created_at: '2026-01-02T00:00:00Z' };
  const candidates = { total: 1, rows: [{ ...question, id: 'two', slot: 'Q12', question: '候选题全文', created_at: '2026-01-01', source: 'business_import', review_status: 'human_review_pending' }] };
  const snapshot = { id: paper.id, snapshot: { generation_run_id: 'run', question_ids: ['one'] } };
  const run = { id: 'run', status: 'completed', question_ids: ['one'] };
  const fetcher = vi.fn(async (url: string, _init?: RequestInit) => new Response(JSON.stringify(url.includes('/frozen-paper/') ? { paper, backup: null } :
    url.endsWith('/recent-candidates') ? candidates :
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
    expect(document.querySelector('.golden-paper-status')).toBeNull();
    expect(document.querySelector('h1')?.textContent).toContain('已冻结 · 1 题');
    expect(document.querySelectorAll('.golden-type-point')).toHaveLength(1);
    await click('详情');
    const dialog = document.querySelector('[role=dialog]')!;
    expect(dialog.querySelector('h2')?.textContent).toBe('Q01');
    expect([...dialog.querySelectorAll('h3')].map(node => node.textContent)).toEqual(['问题', '参考答案', '证据原文', '质检过程']);
    expect(dialog.querySelector('.golden-reference strong')?.textContent).toBe('3HAC044075-001');
    await click('运行 Probe');
    expect(document.querySelector('.confirm-dialog')?.textContent).toContain('会调用模型并产生费用');
    await click('取消');
    await click('运行 QC');
    expect(document.querySelector('.confirm-dialog')?.textContent).toContain('不会影响当前线上版本');
    await click('取消');
    await click('关闭');
    await click('候选池');
    expect(document.querySelector('.golden-backup-summary')).toBeNull();
    expect(document.querySelector('.golden-paper-table')?.textContent).toContain('生成时间');
    expect(document.querySelector('.golden-paper-table')?.textContent).toContain('候选题全文');
    await click('详情');
    expect([...document.querySelectorAll('[role=dialog] button')].some(button => button.textContent === '运行 Probe')).toBe(false);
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
