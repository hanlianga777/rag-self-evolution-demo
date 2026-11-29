// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {VersionsPage} from './pages/VersionsPage';
import {VerificationPage} from './pages/VerificationPage';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
let root:ReturnType<typeof createRoot>;
afterEach(()=>{act(()=>root?.unmount());document.body.innerHTML='';localStorage.clear();sessionStorage.clear();history.replaceState(null,'','/');vi.unstubAllGlobals();});
async function mount(node:React.ReactNode){root=createRoot(document.body.appendChild(document.createElement('div')));await act(async()=>root.render(node));}
const config={candidate_k:24,top_k:6,generation_thinking:'high',prompt_strategy:'Grounded'};
const d={id:'exp-D',status:'evaluated',reasoning:{candidate_label:'D'},config,result:{continued_failure_question_ids:['Q06','Q27']}};
const optimization={baseline_run_id:'baseline',candidates:[d],recommendation:{recommended_candidate:d.id},result:{d_facts:{remaining_failures:[
 {question_id:'Q04',evidence_positions:[{final:'未进入',reranked:8}]},
 {question_id:'Q06',evidence_positions:[{final:1,reranked:1},{final:'未进入',reranked:7,candidates:14}]},
 {question_id:'Q27',evidence_positions:[{final:'未进入',reranked:24,candidates:12}]},
]}}};
it('shows saved version identity and keeps retrieval and answer strategy in its snapshot',async()=>{
 const versions=[{id:'online',status:'active',provenance:'published',created_at:'2026-11-08T08:08:00Z',config,snapshot:{candidate_id:d.id}},{id:'initial',status:'archived',provenance:'bootstrap',config}];
 await mount(<VersionsPage data={{versions,optimization}}/>);
 const row=document.querySelector('.release-history-table tbody tr:first-child')!;
 expect(row.querySelector('.release-col-version strong')?.textContent).toBe('当前线上配置');
 expect(row.querySelector('.release-col-scheme')?.textContent).toBe('Candidate D');
 expect(document.querySelector('.release-history-table .release-col-score')).toBeNull();
 expect(row.querySelector('.release-col-status')?.textContent).toBe('运行中');
 await act(async()=>row.querySelector<HTMLButtonElement>('.release-col-actions button')!.click());
 const snapshot = document.querySelector('.release-snapshot-config');
 expect(snapshot?.textContent).toContain('Candidate K24');
 expect(snapshot?.textContent).toContain('Top-K6');
 expect(snapshot?.textContent).toContain('Thinkinghigh');
 expect(snapshot?.textContent).toContain('Prompt StrategyGrounded');
 expect(document.querySelector('.release-history-table tbody tr:nth-child(2) td:first-child')?.textContent).toBe('Baseline 初始配置');
});
it('keeps saved marked problems separate from unmarked questions and old experiments',async()=>{
 location.hash='#verification?tab=monitoring';
 const events=[{id:'m',question:'保存的线上问题',answer:'保存回答',determinable:true,bad_case:true},{id:'unmarked',question:'待标注问题',bad_case:true}];
 const before=JSON.stringify(optimization);
 await mount(<VerificationPage data={{workspace:{current_baseline_id:'baseline'},optimization,monitoring:{events}}}/>);
 expect(document.querySelector('.monitoring-issues')?.textContent).toContain('保存的线上问题');
 expect(document.querySelector('.monitoring-issues')?.textContent).not.toContain('待标注问题');
 expect(document.querySelector('.monitoring-next-inputs')).toBeNull();
 expect(document.querySelector('.monitoring-pool strong')?.textContent).toBe('未知');
 expect(JSON.stringify(optimization)).toBe(before);
});
