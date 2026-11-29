import { adoptedRepairChanges } from "../ui/evolution/repairAttribution";
import { Icon, IconLabel } from "../ui/icons";
import {AnswerEvidence, ComparisonRetrievalPaths, rubricDimensions, rubricScoreLabel} from './AnswerEvidence';
import { spaceHanNumbers } from "../presentation/format";
import { presentationText } from "../display";
import { DataTable } from "./DataTable";
import { TableVerdict } from "../ui/Primitives";
import { ClampText } from "../ui/ClampText";
import { HoverCard } from "../ui/HoverCard";
import {useEffect, useState} from 'react';
import {cachedJson, errorMessage} from '../api';
import {detailJson, useHoverPrefetch} from '../preload';
import {goldenCached, goldenFetch} from '../goldenCache';
import { completeResult, recommendationOf, shortQuestionId } from './EvolutionStory';
import {ComparisonAnswer, comparisonSources} from './ComparisonAnswer';
import {categoryName, comparisonPoints, comparisonRetrievalChecks, configChanges, explanation, isRubric, metricRows, verdict, RUBRIC_NAMES} from './comparisonData';
import type {Citation} from '../types';

const cachePath = '/comparison-list';

function ResultIcon({passed}: {passed?: boolean}) {
  if (passed === true) return <Icon name="correct" className="comparison-pass" />;
  if (passed === false) return <Icon name="incorrect" className="comparison-fail" />;
  return <Icon name="unchanged" />;
}
export function comparisonSource(data:any) {
  const experiment=data.optimization,baseline=data.evaluation,recommendation=recommendationOf(experiment);
  const candidate=experiment?.candidates?.find((c:any)=>c.id===recommendation.recommended_candidate);
  const baselineId=data.workspace?.current_baseline_id===undefined ? baseline?.id : data.workspace.current_baseline_id,runId=candidate?.result?.evaluation_run_id;
  const baselineBlocked=!baselineId || baseline?.id!==baselineId;
  const paths=[baselineId,runId].map(id=>`/api/evaluations/${encodeURIComponent(id)}/comparison-cases`);
  const binding=JSON.stringify([baselineId,runId,candidate?.id,candidate?.status,candidate?.result?.evaluation_complete]);
  const readRuns=([before,after]:any[])=>{
    if(before?.id!==baselineId || after?.id!==runId || before.status!=='completed' || after.status!=='completed' || !before.judge?.evaluation_identity || before.judge.evaluation_identity!==after.judge?.evaluation_identity || !before.dataset_version_id || before.dataset_version_id!==after.dataset_version_id)throw new Error('评测身份或题卷不一致，不能展示 Before/After。');
    const rows=(before.cases || []).map((row:any)=>({...row,after:(after.cases || []).find((item:any)=>item.question_id===row.question_id)}));
    return {before,after,rows,binding};
  };
  return {candidate,baselineId,runId,baselineBlocked,paths,binding,readRuns};
}

function comparisonDetailPaths(baselineId: string, runId: string, questionId: string) {
  return [baselineId, runId].map(run => `/api/evaluations/${encodeURIComponent(run)}/cases/${encodeURIComponent(questionId)}?include_claim_coverage=true`);
}

export function readComparisonList({ binding, paths, readRuns }: ReturnType<typeof comparisonSource>) {
  return goldenFetch(binding,cachePath,async()=>readRuns(await Promise.all(paths.map(path=>detailJson<any>(path)))));
}

export async function preloadComparison(data: any) {
  const source = comparisonSource(data);
  if (source.baselineBlocked || !source.runId || !completeResult(source.candidate)) return;
  const saved = goldenCached<Awaited<ReturnType<typeof readComparisonList>>>(source.binding, cachePath) || await readComparisonList(source);
  const firstFixed = saved.rows.find((row: any) => row.passed === false && row.after?.passed === true);
  if (firstFixed) await Promise.all(comparisonDetailPaths(source.baselineId, source.runId, firstFixed.question_id).map(path => detailJson(path)));
}

export function SavedAnswerComparison({data,onOpenCitation,questionId}:{data:any;questionId?:string;onOpenCitation:(citation:Citation)=>void}) {
  const source = comparisonSource(data);
  const {candidate,baselineId,runId,baselineBlocked,binding}=source;
  const [runs,setRuns]=useState<any>(()=>goldenCached<any>(binding,cachePath) || null),[selected,setSelected]=useState(''),[filter,setFilter]=useState('fixed'),[search,setSearch]=useState(''),[error,setError]=useState('');
  const [detail,setDetail]=useState<{key:string; value?:any[]; error?:string}>();
  useEffect(()=>{
    let cancelled=false;const retained=goldenCached<any>(binding,cachePath);setRuns(retained || null);setSelected('');setError('');setFilter('fixed');setSearch('');
    if(baselineBlocked || !runId || !completeResult(candidate))return;
    const accept=(next:any)=>{
      if(cancelled)return;
      const requested = next.rows.find((row:any)=>questionId && shortQuestionId(row.question_id)===shortQuestionId(questionId));
      if(requested) setFilter('all');
      setRuns(next);setSelected(previous=>previous || requested?.question_id || next.rows.find((row:any)=>row.passed===false && row.after?.passed===true)?.question_id || '');
    };
    if(retained) accept(retained);
    else void readComparisonList(source).then(accept).catch(reason=>{if(!cancelled)setError(errorMessage(reason));});
    return ()=>{cancelled=true;};
  },[binding,questionId]);
  const current=runs?.binding===binding ? runs : null;
  const rows:any[]=current?.rows || [],fixed=rows.filter(row=>row.passed===false && row.after?.passed===true),remaining=rows.filter(row=>row.after?.passed===false);
  const filtered=(filter==='fixed'?fixed:filter==='remaining'?remaining:rows).filter(row=>shortQuestionId(row.question_id).toLowerCase().includes(search.toLowerCase()) || (row.question || '').includes(search) || presentationText(row.question || '').includes(search));
  const active=filtered.find(row=>row.question_id===selected) || filtered[0],id=active?.question_id;
  const detailPaths=id ? comparisonDetailPaths(baselineId,runId,id) : [];
  const hover=useHoverPrefetch();
  const detailKey=JSON.stringify([binding,id]);
  const savedDetail=(detail?.key===detailKey ? detail.value : undefined) || detailPaths.map(path=>cachedJson<any>(path));
  const ready=!!id && savedDetail.every(Boolean),before=ready?savedDetail[0].case:null,after=ready?savedDetail[1].case:null;
  const detailError=detail?.key===detailKey ? detail.error : undefined;
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    if(!id || ready)return;
    let cancelled=false;
    setDetail({key:detailKey});
    void Promise.all(detailPaths.map(path=>detailJson<any>(path))).then(value=>{
      if(!cancelled)setDetail({key:detailKey,value});
    }).catch(reason=>{if(!cancelled)setDetail({key:detailKey,error:errorMessage(reason)});});
    return ()=>{cancelled=true;};
  },[detailKey,retry]);
  const points = before && after ? comparisonPoints(before, after, savedDetail[1].question) : [];
  const beforeChecks = comparisonRetrievalChecks(before, ready ? savedDetail[0].claim_coverage : undefined);
  const afterChecks = comparisonRetrievalChecks(after, ready ? savedDetail[1].claim_coverage : undefined);
  const why = explanation(before, after, current?.before.config, current?.after.config, points, beforeChecks, afterChecks);
  const ledger = data.optimization?.result?.strategy126c?.ledger;
  const repair = id && before?.passed === false && after?.passed === true && Array.isArray(ledger)
    ? adoptedRepairChanges(ledger, baselineId, current?.before.config, candidate?.id).get(id)
    : undefined;
  const published = data.versions?.some((version:any) => version.status === 'active' && version.provenance === 'published' && version.snapshot?.candidate_id === candidate?.id);
  const rubric = isRubric(before) && !before?.judge_result?.atomic_results || isRubric(after) && !after?.judge_result?.atomic_results;
  const dimensions = rubric ? rubricDimensions(before?.test_category || after?.test_category || active?.test_category) : [];
  const newlyMet = rubric ? points.flatMap((point, index) => point.fresh ? [RUBRIC_NAMES[dimensions[index]?.[0]]] : []).filter(Boolean) : [];
  const beforeSources = before ? comparisonSources(before) : [];
  const afterSources = after ? comparisonSources(after) : [];
  const previousSourceKeys = new Set(beforeSources.map(source => source.key));
  const hasSources = !!(beforeSources.length || afterSources.length);
  const changes = configChanges(current?.before.config, current?.after.config);
  const isKeyChange = (change: typeof changes[number]) => repair
    ? repair.split(" + ").some(label => label === change.label || label.startsWith(`${change.label} `))
    : change.key === why.key;
  changes.sort((a,b) => Number(isKeyChange(b)) - Number(isKeyChange(a)));
  const hasNewPoint = points.some(point => point.fresh);
  const unavailable=baselineBlocked?'当前有效 Baseline 尚未就绪，暂不展示前后对比。':!candidate?'代表题待确定。':!completeResult(candidate)?'推荐 Candidate 尚无完整评测结果。':!runId?'推荐 Candidate 的评测回答：—':'';
  return <section className="saved-answer-comparison" aria-label="已保存回答对比">{unavailable?<p>{unavailable}</p>:!current?error?<p role="alert">{error}</p>:<div className="case-detail-skeleton" role="status" aria-label="正在读取题目列表"><span/><span/><span/></div>:<div className="comparison-workspace">
    <div className="comparison-side"><aside className="comparison-rail" aria-label="选择题目"><div className="comparison-seg">{[['fixed','修好的',fixed.length],['remaining','仍未修好',remaining.length],['all','全部',rows.length]].map(([value,label,count])=><button key={value} aria-pressed={filter===value} onClick={()=>{setFilter(String(value));setSelected('');}}><Icon name={value === 'fixed' ? 'fixed' : value === 'remaining' ? 'bad' : 'checks'} />{label}<b>{count}</b></button>)}</div><input className="comparison-search" aria-label="搜索题目内容" placeholder="搜索题号或题目" value={search} onChange={event=>setSearch(event.target.value)}/><ul className="comparison-qlist">{filtered.map(row=><li key={row.question_id}><button {...hover(comparisonDetailPaths(baselineId,runId,row.question_id))} className={id===row.question_id?'on':''} aria-pressed={id===row.question_id} onClick={()=>setSelected(row.question_id)}><span className="comparison-qid">{shortQuestionId(row.question_id)}</span><ClampText hoverOnly className="comparison-qtext" text={presentationText(row.question || "—")} lines={1} /><span className="comparison-qmeta">{categoryName(row.test_category)} · <span title={verdict(row)} aria-label={verdict(row)}><ResultIcon passed={row.passed}/></span> → <span title={verdict(row.after)} aria-label={verdict(row.after)}><ResultIcon passed={row.after?.passed}/></span></span></button></li>)}</ul>{!filtered.length && <p className="comparison-empty">没有符合条件的题目。</p>}</aside></div>
    <div className="comparison-main">{active && <header className="comparison-qhead"><div><h2><ClampText hoverOnly lines={1} text={`${shortQuestionId(id)}　${presentationText(active.question || "")}`} /></h2></div><div className="comparison-verdict"><span className={`comparison-badge ${verdict(active)}`}><ResultIcon passed={active.passed}/>Before {verdict(active)}</span><span>›</span><span className={`comparison-badge ${verdict(active.after)}`}><ResultIcon passed={active.after?.passed}/>After {verdict(active.after)}</span></div></header>}
    {error && <p role="alert">{error}</p>}{detailError && <p role="alert">{detailError} <button className="text-button" onClick={()=>setRetry(value=>value+1)}>重试本题</button></p>}{id && !ready && !detailError?<div className="case-detail-skeleton" role="status" aria-label="正在读取保存的单题详情"><span/><span/><span/></div>:before && after?<>
      <section className="comparison-why"><div className="comparison-chain"><h3><IconLabel name="compare">{active.test_category==='negative'?'这道题的拒答变化':before.passed===false && after.passed===true?'这道题为什么变好':'这道题的前后变化'}</IconLabel></h3><ol className="comparison-steps">{[["配置变化","配置变化"],["证据位置","关键证据位置"],["结果变化","回答结果"]].map(([label,key])=>{const step=why.steps.find(row=>row.label===key);return {label,text:(key === "配置变化" && repair ? repair : key === "回答结果" && newlyMet.length ? `${newlyMet.join("、")}新达标` : step?.summary || step?.text) || (key==='关键证据位置' && active.test_category==='negative'?'本题按预期行为核验，不定位标准证据。':'保存记录不足'),key:step?.key};}).map(step=><li className={`comparison-step ${step.key?'key':''}`} key={step.label}><span className="comparison-t">{step.label}</span><div className={`comparison-v ${step.key?'':'ui-body-muted'}`}><ClampText hoverOnly lines={1} text={spaceHanNumbers(step.text)}/></div></li>)}</ol>{!why.steps.length && <p>保存记录未提供变化依据。</p>}</div><div className="comparison-points">
        <h3><IconLabel name="checks">{rubric ? '达标维度对照' : '必答要点对照'}</IconLabel></h3>
        <table className="comparison-ptable"><thead><tr><th>{rubric ? '维度' : '要点'}</th><th className="num">Before</th><th className="num">After</th>{hasNewPoint && <th aria-label="变化"/>}</tr></thead>
          <tbody>{points.map((point, index) => {
            const dimension = dimensions[index]?.[0];
            return <tr key={point.number}>
              <td>{dimension ? RUBRIC_NAMES[dimension] : <><span className="comparison-pn">{point.number}</span>{point.text}</>}</td>
              <td className="num">{dimension ? rubricScoreLabel(before, dimension) : <TableVerdict value={point.before}/>}</td>
              <td className="num">{dimension ? rubricScoreLabel(after, dimension) : <TableVerdict value={point.after}/>}</td>
              {hasNewPoint && <td>{point.fresh && <span className="comparison-newtag">新满足</span>}</td>}
            </tr>;
          })}</tbody>
        </table>{!points.length && <p>—</p>}
      </div></section>
    </>:null}
    {before && after && <>
      <div className={`comparison-answers${hasSources ? " has-sources" : ""}`}>
        {(['before','after'] as const).map(side => {
          const row = side === 'before' ? before : after;
          const sources = side === "before" ? beforeSources : afterSources;
          return <article className="ui-card comparison-ans" key={`${id}-${side}`}>
            <header className="comparison-ans-h"><h3 className="comparison-name"><IconLabel name={side === 'before' ? 'baseline' : 'candidate'}>{side === 'before' ? 'Before · Baseline' : `After · ${published ? '线上 ' : ''}Candidate ${candidate.reasoning?.candidate_label || '—'}`}</IconLabel></h3></header>
            <section data-comparison-row="answer" aria-label="回答"><h4><IconLabel name="verify">回答</IconLabel></h4><ComparisonAnswer row={row} points={points} side={side} aligned onOpenCitation={onOpenCitation}/></section>
            {hasSources && <section data-comparison-row="sources" aria-label="引用来源"><h4><IconLabel name="cite">引用来源</IconLabel></h4>{sources.length ? <ol className="comparison-aligned-sources">{sources.map(source =>
              <li key={source.number}>
                <button className="text-button" title={source.citation.document} onClick={() => onOpenCitation(source.citation)}>
                  <span>[{source.number}] {source.name}</span>
                  {source.pages && <> <span className="comparison-source-pages">· {source.pages}</span></>}
                </button>
                {side === 'after' && !previousSourceKeys.has(source.key) && <span className="comparison-newtag">新增</span>}
              </li>
            )}</ol> : <p>—</p>}</section>}
            <section data-comparison-row="judge" aria-label="判分"><h4><IconLabel name="checks">判分</IconLabel></h4><AnswerEvidence row={row} question={savedDetail[1].question} part="judge"/></section>
            <section data-comparison-row="path" aria-label="检索路径"><h4><IconLabel name="search">检索路径</IconLabel></h4><ComparisonRetrievalPaths checks={side === 'before' ? beforeChecks : afterChecks} row={row} question={savedDetail[1].question} topK={current[side].config?.top_k}/></section>
          </article>;
        })}
      </div>
      <section className="comparison-data"><div className="comparison-h3-row"><h3><IconLabel name="pipeline">两次回答的配置差异</IconLabel></h3><HoverCard content="数字来自两次评测保存的本题判分、耗时和检索记录。时间行共用总耗时刻度；较好的一方加粗。"><span className="comparison-info" tabIndex={0} aria-label="数据说明">i</span></HoverCard></div><div className="comparison-legend"><span>Before</span><span>After</span></div><div className="comparison-cfg">{changes.map(change=><span className="comparison-config-row" key={change.key}>{change.label}<b>{change.before} → {change.after}</b>{isKeyChange(change) && <small>本题关键</small>}</span>)}</div><div className="comparison-telemetry"><div className="table-scroll"><DataTable className="comparison-dtable"><thead><tr><th>指标</th><th className="num">Before</th><th className="num">After</th><th>对比条</th><th>变化</th></tr></thead><tbody>{metricRows(before,after,points).map(row=><tr key={row.label}><td>{row.label}</td><td className="num">{row.better==='before'?<strong>{row.beforeText}</strong>:row.beforeText}</td><td className="num">{row.better==='after'?<strong>{row.afterText}</strong>:row.afterText}</td><td className="comparison-bar">{row.before!=null && row.after!=null && row.scale>0 && <div className="comparison-pair"><i style={{width:`${Math.min(100,row.before/row.scale*100)}%`}}/><i style={{width:`${Math.min(100,row.after/row.scale*100)}%`}}/></div>}</td><td className="num muted">{row.delta}</td></tr>)}</tbody></DataTable></div></div></section>
    </>}
    </div>
  </div>}</section>;
}
