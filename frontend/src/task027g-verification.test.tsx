// @vitest-environment jsdom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {AssistantPage} from './pages/AssistantPage';
import {VerificationPage} from './pages/VerificationPage';
import {VersionsPage} from './pages/VersionsPage';
import {ComparisonAnswer} from './components/ComparisonAnswer';
import {storyText} from './components/EvolutionStory';
import {answerParts, monitoringRecords, secondsText} from './components/chatPresentation';
import {CONVERSATIONS_STORAGE_KEY} from './conversations';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
let root:ReturnType<typeof createRoot>;
afterEach(()=>{act(()=>root?.unmount());document.body.innerHTML='';localStorage.clear();sessionStorage.clear();history.replaceState(null,'','/');vi.unstubAllGlobals();});
async function mount(node:React.ReactNode){root=createRoot(document.body.appendChild(document.createElement('div')));await act(async()=>root.render(node));}
async function click(text:string){await act(async()=>[...document.querySelectorAll('button')].find(b=>b.textContent===text)!.click());}
const evidence=(page:number,id:string)=>({document:'卡赫_KIRA操作说明_中文版.pdf',page_start:page,page_end:page,chunk_id:id,content_preview:'保存的证据'});
it('structures a saved chat answer without changing its full audit copy or sources',async()=>{
 const content='1. 正文中的依据：保留。\n2. 第二条。\n\n依据：操作说明的保存证据。';
 const message={id:'a',role:'assistant',createdAt:'2026-11-08T03:08:00Z',question:'存放问题',content,latencyMs:13433,evidence:[evidence(48,'a'),evidence(12,'b'),evidence(48,'c')]};
 localStorage.setItem(CONVERSATIONS_STORAGE_KEY,JSON.stringify([{id:'c',title:'历史会话',updatedAt:message.createdAt,messages:[{id:'u',role:'user',content:'存放问题',createdAt:message.createdAt},message]}]));
 const openCitation = vi.fn();
 await mount(<AssistantPage productionLabel="当前线上：Candidate D" badCases={[]} onOpenBadCase={()=>{}} onOpenCitation={openCitation} onOpenDocument={()=>{}}/>);
 await act(async()=>document.querySelector<HTMLButtonElement>('.conversation-item > button')!.click());
 expect(document.querySelector('.qa-version-status')).toBeNull();
 expect(document.querySelector('.message-label')?.textContent).toBe('AI 助手13.4 秒');
 expect(document.querySelector('.answer-text')?.textContent).toContain('正文中的依据：保留');
 expect(document.querySelector('.answer-text')?.textContent).toContain('操作说明的保存证据');
 expect(document.querySelector('.answer-text')?.textContent).toContain('依据：操作说明的保存证据');
 expect(document.querySelector('.chat-source-panel')).toBeNull();
 expect([...document.querySelectorAll('.chat-message .message-sources button')].map(n=>n.textContent)).toEqual(['[1] KIRA 操作说明 · 第 48 页','[2] KIRA 操作说明 · 第 12 页']);
 await act(async()=>document.querySelector<HTMLButtonElement>('.message-sources button')!.click());
 expect(openCitation).toHaveBeenCalledWith(expect.objectContaining({document:'卡赫_KIRA操作说明_中文版.pdf'}));
 expect(document.querySelector('.qa-answer-audit')).toBeNull();
 expect(document.querySelector('.qa-answer-actions .clue-button')?.classList.contains('primary')).toBe(true);
 expect(document.querySelector('.chat-header')?.textContent).not.toContain('历史会话');
 expect(JSON.parse(localStorage.getItem(CONVERSATIONS_STORAGE_KEY)!)[0].messages[1].content).toBe(content);
});
it('combines saved feedback and local-only answers, counting linked answers once without writes',async()=>{
 const time='2026-11-08T03:08:00Z';
 const events=[{id:'m',created_at:time,question:'已有关联问题',answer:'已有回答',determinable:true,bad_case:true,metrics:{latency_ms:2000,retrieval_trace:{final:[evidence(48,'a')]}}}];
 localStorage.setItem(CONVERSATIONS_STORAGE_KEY,JSON.stringify([{id:'c',title:'会话',updatedAt:time,messages:[{id:'a',role:'assistant',createdAt:time,question:'已有关联问题',content:'已有回答',latencyMs:2000},{id:'b',role:'assistant',createdAt:time,question:'仅本机问题',content:'本机回答',latencyMs:4000,evidence:[evidence(12,'b')]}]}]));
 location.hash='#verification?tab=monitoring';const fetcher=vi.fn(async()=>new Response('{}'));vi.stubGlobal('fetch',fetcher);
 await mount(<VerificationPage data={{monitoring:{events},optimization:{candidates:[]}}} onOpenCitation={()=>{}} onOpenDocument={()=>{}}/>);
 expect(document.querySelector('.tabs [aria-pressed=true]')?.textContent).toBe('Monitoring');
 expect([...document.querySelectorAll('.monitoring-stats strong')].map(n=>n.textContent)).toEqual(['1','2.0 秒','100%','1']);
 expect(document.querySelectorAll('.monitoring-table tbody tr')).toHaveLength(2);
 expect([...document.querySelectorAll('.monitoring-table th')].map(n=>n.textContent)).toEqual(['时间','问题','耗时','引用数','标注状态','操作']);
 expect([...document.querySelectorAll('.monitoring-table tbody td:last-child button')].map(button=>button.textContent)).toEqual(['查看','查看']);
 expect(document.querySelector('.monitoring-issues tbody')?.textContent).toContain('已有关联问题');
 expect(document.querySelector('.monitoring-issues tbody')?.textContent).not.toContain('仅本机问题');
 expect(document.body.textContent).toContain('仅本机保存');expect(document.querySelectorAll('.monitoring-loop li')).toHaveLength(4);expect(fetcher).not.toHaveBeenCalled();
});

it('uses the saved Agent threshold and omits the daily chart', async () => {
 location.hash='#verification?tab=monitoring';
 const events = [
  {id:'one',created_at:new Date().toISOString(),question:'有问题',determinable:true,bad_case:true},
  {id:'two',created_at:new Date().toISOString(),question:'未判定',determinable:false,bad_case:true},
  {id:'old',created_at:'2020-01-01T12:00:00Z',question:'过往问题',determinable:true,bad_case:true},
 ];
 await mount(<VerificationPage data={{monitoring:{events,agent_progress:{window:20,problem_count:2,threshold:4}}}} onOpenCitation={()=>{}} onOpenDocument={()=>{}}/>);
 expect(document.querySelector('.monitoring-chart')).toBeNull();
 expect(document.querySelector('.monitoring-loop')?.textContent).toContain('2 条被标为有问题');
 expect(document.querySelector('.monitoring-agent')?.textContent).toContain('2 / 4');
 expect(document.querySelector<HTMLButtonElement>('.monitoring-agent .monitoring-start')?.disabled).toBe(true);
});

it('shows zero and explains when there are no saved questions from online feedback', async () => {
 location.hash='#verification?tab=monitoring';
 await mount(<VerificationPage data={{monitoring:{events:[]}}} onOpenCitation={()=>{}} onOpenDocument={()=>{}}/>);
 expect(document.querySelector('.monitoring-marked .ui-body-muted')?.textContent).toBe('暂无');
 expect(document.querySelector('.monitoring-pool strong')?.parentElement?.textContent).toBe('0 道');
 expect(document.querySelector('.monitoring-pool .ui-body-muted')?.textContent).toBe('尚无线上问题回流');
 expect(document.querySelector('.monitoring-bars')).toBeNull();
});

it('shows the saved candidate count independently of human markings', async () => {
 location.hash='#verification?tab=monitoring';
 await mount(<VerificationPage data={{monitoring:{events:[],candidate_pool_count:2}}}/>);
 expect(document.querySelector('.monitoring-pool strong')?.parentElement?.textContent).toBe('2 道');
 expect(document.querySelector('.monitoring-pool .ui-body-muted')).toBeNull();
});

it('assesses the exact saved live answer and reads its request version', async () => {
 const time = new Date().toISOString(), event = {id:'event-live',created_at:time,question:'已保存问题',answer:'已保存回答',determinable:false};
 const message = {id:'answer',role:'assistant',createdAt:time,question:event.question,content:event.answer,monitoringEventId:event.id,productionVersion:'production-at-request'};
 localStorage.setItem(CONVERSATIONS_STORAGE_KEY, JSON.stringify([{id:'chat',title:'保存的会话',updatedAt:time,messages:[message]}]));
 const fetcher = vi.fn(async (_url:string, init?:RequestInit) => new Response(JSON.stringify(init?.method === 'POST' ? {} : {events:[{...event,determinable:true}]})));
 vi.stubGlobal('fetch',fetcher);
 location.hash = '#verification?tab=qa';
 await mount(<VerificationPage data={{workspace:{active_version:'production-now'},monitoring:{events:[event]}}} onOpenCitation={()=>{}} onOpenDocument={()=>{}}/>);
 await act(async () => document.querySelector<HTMLButtonElement>('.conversation-item > button')!.click());
 expect(document.querySelector('.message-label > span')?.getAttribute('title')).toBe('回答版本：production-at-request');
 expect([...document.querySelectorAll('.qa-assessment button')].map(node => node.textContent)).toEqual(['正确','有瑕疵','错误','应拒答却回答']);
 expect(fetcher).not.toHaveBeenCalled();
 await click('正确');
 expect(fetcher.mock.calls[0][0]).toContain('/events/event-live/assessment');
 expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({bad_case:false,severity:'ordinary',label:'correct'});
 expect(document.querySelector('.qa-assessment [aria-pressed=true]')?.textContent).toBe('正确');
});
it('labels the five governance steps and keeps report, snapshot and rollback actions',async()=>{
 const d={id:'exp-D',reasoning:{candidate_label:'D'},config:{top_k:6},result:{gates:{passed:true,passed_count:11,total:11},new_regression_question_ids:[],all_fixed_question_ids:['Q04']}};
 await mount(<VersionsPage data={{versions:[{id:'p',status:'active',provenance:'published',config:d.config,snapshot:{candidate_id:d.id,human_release:{decision:'approved'}}},{id:'old',status:'archived'}],optimization:{candidates:[d]}}}/>);
 expect([...document.querySelectorAll('.release-step strong')].map(n=>n.textContent)).toEqual(['Gate 1 · 题卷冻结','Gate 2 · 推荐确认','发布资格','Gate 3 · 发布批准','线上运行']);
 expect([...document.querySelectorAll('.page-content button')].some(n=>n.textContent==='查看评测报告')).toBe(true);
 expect([...document.querySelectorAll('.release-history-table button')].filter(n=>n.textContent==='查看快照')).toHaveLength(2);

 await click('回滚至此版本');expect(document.querySelector('.confirm-dialog')).not.toBeNull();
});
it('preserves answer boundary notes and the unchanged saved row',async()=>{
 const row={model_answer:'正文。\n\n**证据边界：**边界备注。\n\n未确认条件：条件备注。',programmatic_metrics:{retrieval_trace:{final:[]}}},original=JSON.stringify(row);
 await mount(<ComparisonAnswer row={row} points={[]} side="before" onOpenCitation={()=>{}}/>);
 expect(document.querySelector('.comparison-body')?.textContent).toBe('正文。边界备注。条件备注。');expect(document.querySelector('.comparison-more')).toBeNull();expect(JSON.stringify(row)).toBe(original);
});
it('normalizes parameter prose without touching saved Agent reasoning',()=>{
 const text='降thinking档位，TopK=6，topk=4，思考档位从Max降到High，修好2题。';
 expect(storyText(text)).toBe('降 Thinking，Top-K 6，Top-K 4，思考档位从 Max 降到 High，修好 2 题。');
});

it('keeps unsplittable basis prose and distinct repeated saved answers',()=>{
 const inline='原句中的依据：保留全文。';const separated='依据：保留。\n\n后面还有正文。';expect(answerParts(separated)).toEqual({body:separated,basis:''});expect(answerParts(inline)).toEqual({body:inline,basis:''});expect(secondsText(null)).toBe('—');expect(secondsText(0)).toBe('0.0 秒');
 const time='2026-11-08T03:08:00Z',event={id:'event',created_at:time,question:'重复问题',answer:'重复回答'};
 const messages=['one','two'].map(id=>({id,role:'assistant' as const,createdAt:time,question:event.question,content:event.answer}));
 expect(monitoringRecords([event],[{id:'chat',title:'会话',updatedAt:time,messages}])).toHaveLength(2);
 expect(monitoringRecords([event],[{id:'chat',title:'会话',updatedAt:time,messages:[{...messages[0],createdAt:'2026-11-08T03:09:00Z'}]}])).toHaveLength(2);
});
