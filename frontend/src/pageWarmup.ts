import type { AppData, Page } from './types';
import { getJson } from './api';
import { goldenFetch } from './goldenCache';
import { pipelineFetch, pipelineIdentity } from './pipelineCache';

// Warm the same versioned caches that the visible pages consume; every loader is read-only.
export async function warmPageData(page: Page, data: AppData) {
  if (page === 'knowledge' && !data.overview?.knowledge)
    await goldenFetch(JSON.stringify([data.workspace?.current_corpus_fingerprint, data.documents]), '/api/pipeline');
  if (page === 'settings') await pipelineFetch(pipelineIdentity(data));
  if (page === 'evolution') {
    const d=(data.optimization?.candidates as any[] | undefined)?.find((candidate:any)=>candidate.reasoning?.candidate_label==='D');
    if (d?.status==='evaluated' && d.result?.evaluation_complete!==false && d.result?.evaluation_run_id)
      await getJson(`/api/evaluations/${encodeURIComponent(d.result.evaluation_run_id)}`);
  }
  if (page === 'governance') {
    const identity = JSON.stringify(data.workspace?.current_corpus_fingerprint);
    const [runs, snapshots] = await Promise.all([
      goldenFetch<any[]>(identity, '/api/governance/generation-runs?light=true'),
      goldenFetch<any[]>(identity, '/api/governance/snapshots?light=true'),
    ]);
    const run = runs[0];
    const frozen = snapshots.find(snapshot => snapshot.id === data.workspace?.current_golden_id);
    if (frozen && (!run || run.id === frozen.snapshot?.generation_run_id
      && JSON.stringify(run.question_ids) === JSON.stringify(frozen.snapshot?.question_ids))) {
      const { loadFrozenPaper } = await import('./pages/FrozenGoldenPaper');
      await loadFrozenPaper(frozen.id);
    } else if (run?.question_ids?.length || run?.artifacts?.hard_validation?.slot_persistence_v1) {
      const { preloadCandidates } = await import('./components/ScrollablePagedTable');
      await preloadCandidates(JSON.stringify([identity, run.id, run.profile?.name]), `/api/governance/candidates?run_id=${run.id}&status=all&group=all`);
    }
  }
  if ((page === 'evaluation' || page === 'verification') && data.evaluation?.status === 'completed' && typeof data.evaluation.id === 'string') {
    const evaluation = getJson<AppData["evaluation"]>(`/api/evaluations/${encodeURIComponent(data.evaluation.id)}`);
    if (page === 'verification') {
      const { preloadComparison } = await import('./components/SavedAnswerComparison');
      await Promise.allSettled([evaluation.then(value => { data.evaluation = value; }), preloadComparison(data)]);
    } else data.evaluation = await evaluation;
  }
}

export const warmupRoute: Page[] = ['overview', 'knowledge', 'governance', 'settings', 'evaluation', 'evolution', 'versions', 'verification'];

// Run after paint and support browsers without requestIdleCallback.
export function onIdle(callback: () => void) {
  if (window.requestIdleCallback) {
    const id = window.requestIdleCallback(callback, { timeout: 1000 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(callback, 50);
  return () => window.clearTimeout(id);
}
