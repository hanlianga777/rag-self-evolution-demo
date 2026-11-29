// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { KnowledgePage } from './pages/KnowledgePage';
import { BadCaseOverview } from './components/ProductDiagnostics';
import { VersionsPage } from './pages/VersionsPage';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: ReturnType<typeof createRoot>;
const mount=async(node:React.ReactNode)=>{root=createRoot(document.body.appendChild(document.createElement('div')));await act(async()=>root.render(node));};
afterEach(()=>{if(root)act(()=>root.unmount());vi.unstubAllGlobals();document.body.innerHTML='';});
it('places the summary before business topic coverage, keeps one title, and restores document deletion',async()=>{
 const changed=vi.fn(),knowledge={identity:{corpus_snapshot_id:'fixture'}};
 const topics=[{name:'设备维护',size:7,quota:1,sections:[],questions:null,clusters:[]}];
 const fetcher=vi.fn(async(url:string,init?:RequestInit)=>new Response(JSON.stringify(init?.method==='DELETE'?{id:'operation',status:'completed'}:url.endsWith('/knowledge/topics')?{has_frozen_exam:false,topics}:{knowledge,index:{}})));
 vi.stubGlobal('fetch',fetcher);
 await mount(<KnowledgePage data={{documents:[{id:'D1',name:'设备手册.pdf',chunks:7,status:'Indexed'}]}} onChanged={changed}/>);
 expect(document.querySelector('.page-content > section:first-child')?.classList.contains('knowledge-summary')).toBe(true);
 expect(document.querySelector('.page-content > .knowledge-coverage .business-topics')).toBeNull();
 expect(document.querySelector('.knowledge-coverage')?.tagName).toBe('SECTION');
 expect(document.querySelectorAll('.knowledge-coverage h2')).toHaveLength(1);
 expect(document.querySelector('.knowledge-coverage h2 [aria-label="口径说明"]')).not.toBeNull();
 const button=[...document.querySelectorAll('button')].find(b=>b.textContent==='删除')!;
 expect(button).toBeDefined();
 await act(async()=>button.click());
 await act(async()=>document.querySelector<HTMLButtonElement>('.confirm-dialog .primary')!.click());
 expect(document.querySelector('.document-inspector')).toBeNull();
 expect(fetcher.mock.calls.some(([url,init])=>url.endsWith('/api/documents/D1') && init?.method==='DELETE')).toBe(true);
 expect(changed).toHaveBeenCalled();
});
it('shows an explicit unknown instead of raw Judge prose when saved checks are missing',async()=>{
 const row={question_id:'Q01',result:{question:'如何维护',passed:false,judge_result:{reason:'未明确说明先断开电源。'},diagnostic_view:{diagnosis_category:'回答缺项',subfeature:'旧标签不能代替原因',severity_label:'严重'}}};
 await mount(<BadCaseOverview rows={[row]} showJudgeReason onSelect={()=>{}}/>);
 expect([...document.querySelectorAll('.product-diagnosis-table th')].map(e=>e.textContent)).toContain('缺了什么');
 expect(document.querySelector('.product-diagnosis-table tbody tr td:nth-child(7)')?.textContent).toContain('无法说明具体失败原因');
});
it('orders publication cards and hides internal IDs outside technical details',async()=>{
 await mount(<VersionsPage data={{versions:[{id:'v1',status:'active',provenance:'bootstrap',config:{top_k:4,knowledge_identity:{corpus_snapshot_id:'INTERNAL-corpus'}}}]}}/>);
 expect([...document.querySelectorAll('.release-current h2, .release-governance h2, .page-content > .panel > .section-head > h2, .release-history > h2')].map(e=>e.textContent)).toEqual(['Baseline', '发布治理链', '相对 Baseline 改了什么', '版本记录']);
 await act(async()=>[...document.querySelectorAll('button')].find(b=>b.textContent==='查看快照')!.click());
 expect(document.querySelector('.release-snapshot-drawer')?.textContent).not.toContain('v1');
 expect(document.querySelector('.release-snapshot-config')?.textContent).not.toContain('[object Object]');
 expect(document.querySelector('.release-snapshot-config')?.textContent).not.toContain('INTERNAL-corpus');
 expect(document.querySelector('.release-snapshot-drawer details')).toBeNull();
 expect(document.querySelector('.release-snapshot-config')?.textContent).toContain('4');
});
