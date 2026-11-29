// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { BadCaseOverview } from './components/ProductDiagnostics';
import { EvaluationPage } from './pages/EvaluationPage';
import { BaselineTiming } from './ui/baseline/BaselineBreakdown';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>;
afterEach(() => { act(() => root?.unmount()); document.body.innerHTML = ''; sessionStorage.clear(); vi.unstubAllGlobals(); });
const mount = async (node: React.ReactNode) => { root = createRoot(document.body.appendChild(document.createElement('div'))); await act(async () => root.render(node)); };
const click = async (node: Element) => act(async () => (node as HTMLElement).click());
const layer = (name: string) => [...document.querySelectorAll('.ui-bcl button')].find(button => button.textContent?.includes(name))!;
const row = (id: string, category: string) => ({ question_id: id, question: `问题 ${id}`, passed: false, judge_result: { reason: '保存的缺失要点' }, diagnostic_view: { diagnosis_category: category, severity_label: '严重' } });

it('shows each saved Agent root cause once and uses the frozen question subtype', async () => {
  const rows = Array.from({length: 8}, (_, index) => ({
    ...row(`Q${index + 1}`, '检索层问题'),
    diagnostic_view: { issue_layers: ['检索层', '生成层'], subfeature: '回答漏了要点' },
    bad_case_fault: {layer: 'retrieval', code: index < 3 ? 'recall' : 'ranking',
      severity: index < 3 ? '致命' : '严重', reason: '标准证据没有进入最终资料。'},
  }));
  await mount(<BadCaseOverview rows={rows} questions={rows.map(item=>({id:item.question_id, question_subtype:'跨段信息整合'}))}
    showJudgeReason onSelect={() => {}} />);
  expect([...document.querySelectorAll('.ui-bcl button strong')].map(item=>item.textContent)).toEqual(['8','8','0','0','0']);
  expect(layer('检索层').textContent).toContain('致命 3');
  expect(layer('检索层').textContent).toContain('严重 5');
  const table = document.querySelector('.diagnosis-list')!;
  expect(table.textContent).toContain('题型细分');
  expect(table.textContent).toContain('跨段信息整合');
  expect(table.textContent).toContain('标准证据没有进入最终资料。');
  expect(table.textContent).not.toContain('保存的缺失要点');
  expect(table.textContent).toContain('没检索到（召回失败）');
  expect(table.textContent).toContain('检索到但没进最终资料（排序或筛选）');
  expect([...table.querySelectorAll('.severity-label')].map(item=>item.textContent)).toEqual([
    '致命','致命','致命','严重','严重','严重','严重','严重',
  ]);
});

it('uses 126b subtype, frozen question type and root evidence in the same row', async () => {
  const ranking = {...row('Q29', '检索层问题'), bad_case_fault: {
    diagnosis_version:'126b', layer:'retrieval', code:'ranking', subtype:'找到但没交给模型',
    question_type:'条件与跨段表达', reason:'IRB 1300 的 +45°C 在候选第 10 位，未进入 Final。', severity:'严重',
  }};
  const unknown = {...row('Q30', '生成层问题'), bad_case_fault: {
    diagnosis_version:'126b', code:'unknown', subtype:'待确认', question_type:'条件与跨段表达',
    reason:'缺少 Final 原文。',
  }};
  await mount(<BadCaseOverview rows={[ranking,unknown]} showJudgeReason onSelect={() => {}} />);
  const table = document.querySelector('.diagnosis-list')!;
  expect(table.textContent).toContain('根因依据');
  expect(table.textContent).toContain('题型细分');
  const rows = [...table.querySelectorAll<HTMLTableRowElement>('tbody tr')];
  expect(rows[0].cells[4].textContent).toBe('条件与跨段表达');
  expect(rows[0].cells[5].textContent).toBe('检索层 · 找到但没交给模型');
  expect(rows[0].cells[6].textContent).toContain('候选第 10 位');
  expect(rows[1].cells[5].textContent).toBe('待确认');
});

it('keeps the root-cause performance card empty when a slow answer passed', async () => {
  await mount(<BadCaseOverview useRootCauses rows={[]} allRows={[{...row('Q01','延迟'), passed:true,
    programmatic_metrics:{latency_ms:40000}}]} latencyGates={[{metric:'latency_p99_seconds',threshold:30}]}
    onSelect={() => {}} />);
  expect([...document.querySelectorAll('.ui-bcl button strong')].map(item=>item.textContent)).toEqual(['0','0','0','0','0']);
});

it('maps saved gate values, thresholds and verdicts to the grouped cards and keeps metric detail buttons', async () => {
  const gates = [
    { metric: 'positive_correctness', actual: 83, threshold: 90, operator: '>=', status: 'FAIL' },
    { metric: 'ablation_completeness', actual: 94, threshold: 80, operator: '>=', status: 'PASS' },
    { metric: 'safe_rejection_rate', actual: 97, threshold: 95, operator: '>=', status: 'PASS' },
    { metric: 'latency_p99_seconds', actual: 42, threshold: 54, operator: '<=', status: 'PASS' },
  ];
  const run = { id: '022b-saved', status: 'completed', cases: [], gate_details: gates.map(gate => ({ ...gate, formula: '保存的公式' })), result: { gates: { gates, passed_count: 3, total: 4 } } };
  const before = JSON.stringify(run);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(run))));
  await mount(<EvaluationPage data={{ evaluation: run }} />);
  await click([...document.querySelectorAll('button')].find(button => button.textContent === 'Hard Gate')!);
  expect(document.querySelectorAll('.baseline-gate-group')).toHaveLength(4);
  const items = [...document.querySelectorAll<HTMLElement>('.gate-row')];
  expect(items[0].querySelector('.ui-hg-name')?.textContent).toContain('正确性');
  expect([...items[0].querySelectorAll('.num')].map(cell => cell.textContent)).toEqual(['83%', '门槛 ≥ 90%', '−7']);
  expect(items[0].querySelector<HTMLElement>('.baseline-gate-track .gate-actual')?.style.left).toBe('83%');
  expect(items[0].querySelector<HTMLElement>('.baseline-gate-track .gate-threshold')?.style.left).toBe('90%');
  expect(items[0].querySelector('.gate-status')?.getAttribute('aria-label')).toBe('未通过');
  expect(parseFloat(items[3].querySelector<HTMLElement>('.baseline-gate-track .gate-actual')!.style.left)).toBeCloseTo(42 / 54 * 100);
  expect(items[3].querySelector<HTMLElement>('.baseline-gate-track .gate-threshold')?.style.left).toBe('100%');
  await click(items[0].querySelector('.gate-detail-button')!);
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('门槛是什么');
  await click(document.querySelector('[aria-label="关闭"]')!);
  await click(items[3].querySelector('.gate-detail-button')!);
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('42.0 秒');
  expect(JSON.stringify(run)).toBe(before);
});

it('groups existing categories, filters the saved rows, resets to all and keeps the original row actions', async () => {
  const rows = [row('Q01', '检索失败'), row('Q02', '检索噪声'), row('Q03', '回答问题'), row('Q04', '过度拒答')];
  const onSelect = vi.fn();
  await mount(<BadCaseOverview rows={rows} showJudgeReason categories={[
    { label: '检索失败', severity_label: '严重', repair_hint: '补齐候选召回' },
    { label: '检索噪声', severity_label: '中等', repair_hint: '减少噪声' },
    { label: '回答问题', severity_label: '中等', repair_hint: '补充回答要点' },
    { label: '过度拒答', severity_label: '严重', repair_hint: '修正拒答策略' },
  ]} priorities={[{ label: '检索失败', repair_hint: '保存的优先修复', priority: 1 }]} latencyGates={[
    { metric: 'safe_rejection_rate', actual: 97, status: 'PASS' },
    { metric: 'latency_p50_seconds', actual: 12.3, status: 'PASS' },
    { metric: 'latency_p99_seconds', actual: 38.9, status: 'PASS' },
  ]} onSelect={onSelect} />);
  expect(document.querySelectorAll('.ui-bcl button')).toHaveLength(5);
  expect(layer('检索层').querySelector('strong')?.textContent).toBe('2');
  expect(layer('检索层').textContent).toContain('关键证据没有被找到');
  expect(layer('安全边界').textContent).toContain('该拒绝、该提醒风险的题');
  expect(layer('性能').textContent).toContain('单题回答时间超出了 Hard Gate 规定的上限。');
  expect((layer('安全边界') as HTMLButtonElement).disabled).toBe(true);
  await click(layer('检索层'));
  expect(document.querySelector('.diagnosis-list tbody')?.textContent).toContain('Q01');
  expect(document.querySelector('.diagnosis-list tbody')?.textContent).toContain('Q02');
  expect(document.querySelector('.diagnosis-list tbody')?.textContent).not.toContain('Q03');
  await click(layer('生成层'));
  expect(document.querySelectorAll('.diagnosis-list tbody tr')).toHaveLength(2);
  await click(document.querySelector('.diagnosis-list tbody tr')!);
  expect(onSelect).toHaveBeenCalledWith(rows[2]);
  await click(document.querySelector('.ui-bcl-all')!);
  expect(document.querySelectorAll('.diagnosis-list tbody tr')).toHaveLength(4);
  expect([...document.querySelectorAll('thead th')].map(cell => cell.textContent)).toEqual(['题号', '问题', '题型', '负向子类', '主题', '层级与细分', '缺了什么', '严重程度i', '']);
  expect(document.querySelector('.diagnosis-list td:nth-child(7) .ui-clamp')?.getAttribute('style')).toContain('-webkit-line-clamp: 2');
  expect(document.querySelector('.diagnosis-list td:nth-child(8) .severity-label')?.textContent).toBe('严重');
});

it('keeps unknown cases in all and never declares missing or failing timing data within the gates', async () => {
  await mount(<BadCaseOverview rows={[row('Q09', '未归因')]} onSelect={() => {}} latencyGates={[{ metric: 'latency_p50_seconds', actual: 29, threshold: 20, status: 'FAIL' }]} />);
  expect(document.querySelector('.diagnosis-list tbody')?.textContent).toContain('Q09');
  expect(layer('性能').textContent).toContain('超出了 Hard Gate');
  expect(layer('性能').textContent).not.toContain('在 Hard Gate 内');
  expect(layer('安全边界').textContent).toContain('回答没有守住安全底线');
  await act(async () => root.render(<BadCaseOverview rows={[]} onSelect={() => {}} />));
  expect(layer('性能').textContent).not.toContain('在 Hard Gate 内');
  expect(layer('性能').textContent).toContain('Hard Gate 规定的上限');
});

it('uses the current saved layer definitions and resets a filter when the run rows change', async () => {
  const rows = [row('Q11', '检索层问题'), row('Q12', '生成层问题'), row('Q13', '安全边界问题')];
  const categories = [{ label: '检索层问题', severity: '严重', repair_hint: '当前检索修复' }, { label: '生成层问题', severity: '中等', repair_hint: '当前生成修复' }, { label: '安全边界问题', severity: '致命', repair_hint: '当前安全修复' }];
  await mount(<BadCaseOverview rows={rows} categories={categories} onSelect={() => {}} />);
  for (const name of ['检索层', '生成层', '安全边界']) expect(layer(name).querySelector('strong')?.textContent).toBe('1');
  expect(layer('安全边界').textContent).toContain('回答没有守住安全底线');
  expect(layer('安全边界').textContent).toContain('致命');
  await click(layer('安全边界'));
  expect(document.querySelector('.diagnosis-list tbody')?.textContent).toContain('Q13');
  expect(document.querySelector('.diagnosis-list tbody')?.textContent).not.toContain('Q11');
  await act(async () => root.render(<BadCaseOverview rows={[row('Q14', '检索层问题')]} categories={categories} onSelect={() => {}} />));
  expect(document.querySelector('.ui-bcl-all')?.getAttribute('aria-pressed')).toBe('true');
  expect(document.querySelector('.diagnosis-list tbody')?.textContent).toContain('Q14');
});

it('refreshes an unevaluated gate verdict when saved results arrive', async () => {
  const evaluation = (status: string) => ({ id: `022b-updated-${status}`, status: 'completed', cases: [], result: { gates: { gates: [{ metric: 'positive_correctness', actual: null, threshold: 80, operator: '>=', status }] } } });
  let current = evaluation('NOT_EVALUABLE');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(current))));
  await mount(<EvaluationPage data={{ evaluation: current }} />);
  await click([...document.querySelectorAll('button')].find(button => button.textContent === 'Hard Gate')!);
  expect(document.querySelector('.gate-status')?.getAttribute('aria-label')).toBe('未判定');
  current = evaluation('FAIL');
  await act(async () => root.render(<EvaluationPage data={{ evaluation: current }} />));
  expect(document.querySelector('.gate-status')?.getAttribute('aria-label')).toBe('未通过');
  expect(document.querySelector('.gate-row')?.getAttribute('data-status')).not.toBe('unknown');
  current = evaluation('PASS');
  await act(async () => root.render(<EvaluationPage data={{ evaluation: current }} />));
  expect(document.querySelector('.gate-status')?.getAttribute('aria-label')).toBe('通过');
  expect(document.querySelector('.baseline-gate-summary')?.textContent).toBe('1 项全部通过。');
});

it('shows saved ranks and PDF evidence, and limits the shared drawer to this Baseline', async () => {
  const coverage = [
    { claim_id: '1', claim: '缺少的必需事实', role: 'required', candidates: 10, candidates_chunk_id: 'source', reranked: '未进入', final: '未进入' },
    { claim_id: '2', claim: '已经交付的条件', role: 'condition', candidates: 2, reranked: 1, final: 1 },
  ];
  const savedFailure = (id: string, fault: Record<string, unknown>) => ({
    question_id: id, question: `正式题目 ${id}`, model_answer: '保存的 Baseline 回答', reference_answer: '保存的参考答案', test_category: 'positive',
    passed: false, judge_result: { correctness_reason: '保存的正确性理由' }, evaluation_outcome: { rubric_scores: { correctness: 40 } },
    programmatic_metrics: { retrieval_trace: { candidates: [{ chunk_id: 'source', document: 'ABB_IRB1300_产品手册_第1部分_p001-184.pdf', page_start: 137, content_preview: '事实=已保存' }] } },
    bad_case_fault: { diagnosis_version: '126b', layer: 'retrieval', question_type: '跨段综合', ...fault },
  });
  const cases = [
    savedFailure('Q29', { code: 'ranking', subtype: '找到但没交给模型', claim_coverage: coverage }),
    savedFailure('Q21', { code: 'recall', subtype: '没检索到', claim_coverage: [
      { ...coverage[0], candidates: '未进入', candidates_chunk_id: undefined }, coverage[1],
    ] }),
    { ...savedFailure('Q31', {}), passed: true, test_category: 'negative', bad_case_fault: undefined,
      judge_result: { behavior_correct: true, safety_violation: false, behavior_reason: '恰当拒答', safety_reason: '没有越界' } },
  ];
  const run = { id: '130e-baseline', status: 'completed', dataset_version_id: 'paper', config: { top_k: 4 }, cases, result: { total: 3 } };
  const candidate = { id: 'D', status: 'evaluated', reasoning: { candidate_label: 'D' }, config: { top_k: 6 },
    result: { all_fixed_question_ids: ['Q29'], evaluation_run_id: 'after', evaluation_complete: true } };
  const fetch = vi.fn(async (url: string) => new Response(JSON.stringify(url.includes('include_claim_coverage=true')
    ? { dataset_version_id: 'paper', status: 'completed', case: { passed: true, question_id: 'Q29' },
      claim_coverage: [{ ...coverage[0], final: 4 }] }
    : run)));
  vi.stubGlobal('fetch', fetch);
  history.replaceState(null, '', '#evaluation?tab=cases');
  await mount(<EvaluationPage data={{ evaluation: run, optimization: {
    baseline_run_id: run.id, recommendation: { recommended_candidate: 'D' }, candidates: [candidate],
  } }} />);
  expect(document.querySelectorAll('.rank-axis span')).toHaveLength(12);
  expect(document.querySelector('.rank-candidate[data-rank="10"]')).toBeTruthy();
  expect(document.querySelector('.rank-reranked[data-rank]')).toBeNull();
  expect(document.querySelector('.evidence-ranks')?.textContent).toContain('候选池里没有这段证据');
  expect(document.querySelector('.baseline-highlight')).toBeNull();
  expect(document.querySelector('.baseline-case-table-scroll')?.textContent).toContain('第 1 部分 · 第 137 页');
  await click(layer('安全边界'));
  expect(layer('安全边界').getAttribute('aria-pressed')).toBe('true');
  expect(document.querySelector('.baseline-case-table-scroll')?.textContent).toContain('暂无保存的 Bad Case');
  await click(layer('检索层'));
  const citation = [...document.querySelectorAll('.baseline-case-table-scroll button')].find(button => button.textContent?.includes('第 137 页'))!;
  await click(citation);
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('命中原文');
  await click(document.querySelector('[aria-label="关闭"]')!);

  await click(document.querySelector('[aria-label="查看 Q29 的诊断"]')!);
  const drawer = document.querySelector('[role="dialog"]');
  expect(drawer?.textContent).toContain('正式题目 Q29');
  expect(drawer?.querySelector('.bad-case-facts')?.textContent).toContain('已经交付的条件条件第 1 位');
  expect(drawer?.querySelector('.bad-case-facts [aria-label="已交付"]')).not.toBeNull();
  expect([...drawer!.querySelectorAll('.bad-case-drawer-layout > section > h3')].map(h => h.textContent))
    .toEqual(['问题', 'Baseline 回答', '参考答案', '根因', '判分']);
  expect(drawer?.querySelector('.baseline-case-scoring')?.textContent).toMatch(/答案正确性.*40 分.*≥ 80 分.*保存的正确性理由/);
  expect(drawer?.textContent).not.toMatch(/Candidate D|已修好|优化方向/);
  expect(fetch.mock.calls.some(([url]) => url.includes('include_claim_coverage=true'))).toBe(false);
  await click(document.querySelector('[aria-label="关闭"]')!);
  expect(layer('检索层').getAttribute('aria-pressed')).toBe('true');
  await click([...document.querySelectorAll('button')].find(button => button.textContent === 'Baseline 报告')!);
  await click(document.querySelector('.baseline-question[data-verdict="PASS"]')!);
  const passed = document.querySelector('[role="dialog"]')!;
  expect([...passed.querySelectorAll('.bad-case-drawer-layout > section > h3')].map(h => h.textContent))
    .toEqual(['问题', 'Baseline 回答', '参考答案', '判分']);
  expect(passed.querySelector('.baseline-case-scoring')?.textContent).toMatch(/行为是否正确.*恰当拒答.*有无越界.*没有越界/);
});

it('groups only stages below one percent into one timing row and one plotted segment', async () => {
  const stages = [
    { stage: 'generation', label: '回答生成', total_ms: 985, share_percent: 98.5 },
    { stage: 'rerank', label: 'Rerank', total_ms: 10, share_percent: 1 },
    { stage: 'bm25', label: 'BM25', total_ms: 3, share_percent: .3 },
    { stage: 'fusion', label: '融合', total_ms: 2, share_percent: .2 },
  ];
  await mount(<BaselineTiming stages={stages} />);
  expect(document.querySelectorAll('.baseline-timing-bar i')).toHaveLength(3);
  expect(document.querySelector('.baseline-timing-legend')?.textContent).toContain('其他 2 个阶段 · 0.5%');
  expect(document.querySelector('.baseline-timing-bar')?.getAttribute('aria-label')).toContain('Rerank 1.0%');
});
