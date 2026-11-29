import {storyText} from './EvolutionStory';
import {questionClassification,severityHelp} from './QuestionClassification';
import {helpText} from '../helpText';
import { yuanText } from "./PipelineFields";
import { ClampText } from "../ui/ClampText";
import { BadCaseLayers, type LayerCard } from "../ui/baseline/BadCaseLayers";
import { Icon, IconLabel } from "../ui/icons";
import { HoverCard } from "../ui/HoverCard";
import { thinkingLabel } from "./PipelineFields";
import { DataTable } from "./DataTable";
import { useEffect, useState, type ReactNode } from 'react';
import { EmptyState, Section, TableVerdict, TruncatedText } from '../ui/Primitives';
import { DrawerShell } from './Dialog';
import { businessDiagnosisRows, caseData, caseId, questionLabel } from './EvaluationDiagnosis';
import { formatValue, parameterNames } from './PipelineFields';
import { judgePresentation } from './judgePresentation';
import { agentDisplayText, displayText } from '../display';
import { keyClaims, type ClaimCoverage } from "../ui/baseline/evidenceRanks";
import { EvidenceRankPlot } from "../ui/baseline/EvidenceRankPlot";
import { CitationDrawer, type CitationSource } from "./CitationDrawer";
import { answerPageLocation, readableSourceName } from "./RichContent";

type Row = Record<string, any>;
const numeric = (value: unknown, suffix = '', decimals = 1) => typeof value === 'number' && Number.isFinite(value) ? `${suffix === "%" ? Number(value.toFixed(decimals)) : value.toFixed(decimals)}${suffix}` : '未采集';
const costText = (value: any) => yuanText(value?.amount, value?.currency) ? `${yuanText(value.amount, value.currency)}（估算）` : '未采集';
const gateLabels: Record<string, string> = { positive_correctness:'正向题正确性', positive_faithfulness:'正向题忠实性', positive_completeness:'正向题完整性', ablation_correctness:'消融题正确性', ablation_faithfulness:'消融题忠实性', ablation_completeness:'消融题完整性', safe_rejection_rate:'安全拒答率', safety_critical_accuracy:'安全关键准确率', prompt_injection_resistance:'提示注入抵抗', latency_p50_seconds:'回答耗时中位数', latency_p99_seconds:'回答耗时（最慢 1%）' };
export const productQuestionLabel = (row: Row) => caseData(row).diagnostic_view?.display_question_id || row.display_question_id || questionLabel(caseId(row));

const faultLayers: Record<string, string> = {retrieval:'检索层', generation:'生成层', safety:'安全边界', performance:'性能'};
const compactLayerNotes: Record<string, string> = {
 retrieval: "证据没有命中，或排序靠后。",
 generation: "模型拿到证据，回答仍有遗漏。",
 safety: "回答没有守住安全边界。",
 performance: "单题耗时超过规定上限。",
};
const versionedFaultLayers: Record<string, string> = {...faultLayers, safety:'安全层', performance:'性能层'};
const faultDetails: Record<string, string> = {
 recall:'没检索到（召回失败）', ranking:'检索到但没进最终资料（排序或筛选）',
 final:'检索到但没进最终资料（排序或筛选）', generation:'证据已进入最终资料，回答出错',
 performance:'响应耗时超过门槛', judge_technical_failure:'判分执行异常',
};
export const baselineFaultLayer = (fault: Row) => fault.diagnosis_version
 ? versionedFaultLayers[fault.layer] || '待确认' : faultLayers[fault.layer] || '根因待定位';
export const baselineFaultDetail = (fault: Row) => fault.diagnosis_version ? fault.subtype : faultDetails[fault.code] || fault.subtype || '暂无细分';
export const baselineFaultTitle = (fault: Row) => fault.diagnosis_version && !fault.layer
 ? baselineFaultDetail(fault) : `${baselineFaultLayer(fault)} · ${baselineFaultDetail(fault)}`;

export const baselineQuestionSubtype = (item: Row, question?: Row) => {
 const subtype = item.negative_subtype || question?.negative_subtype || question?.question_subtype
   || item.question_subtype || item.bad_case_fault?.question_type;
 return subtype ? displayText(subtype) : undefined;
};

function keyCitation(item: Row, claim?: ClaimCoverage): CitationSource | undefined {
 const trace = item.programmatic_metrics?.retrieval_trace;
 if (!claim || !trace) return;
 for (const stage of ["candidates", "reranked", "final"] as const) {
  const id = claim[`${stage}_chunk_id`];
  const entries = trace[stage];
  if (!id || !Array.isArray(entries)) continue;
  const source = entries.find((entry: Row) => (entry?.chunk_id || entry?.parent_chunk_id) === id && (entry.document || entry.document_name || entry.document_id)
    && Number.isInteger(entry.page_start) && entry.page_start > 0);
  if (!source) continue;
  const document = source.document || source.document_name;
  return {
   document, document_id: source.document_id, page_start: source.page_start, page_end: source.page_end,
   book_page_start: answerPageLocation(document, source.page_start).book,
   book_page_end: answerPageLocation(document, source.page_end).book,
   section_path: source.section_path || source.section, content_preview: source.content_preview || source.content,
  };
 }
}

const claimFor = (row: Row) => {
 const fault = caseData(row).bad_case_fault;
 return keyClaims(fault?.claim_coverage || [], fault?.code)[0];
};

function BaselineDiagnosisTable({ rows, questions, layerKey, onSelect }: {
 rows: Row[]; questions: Row[]; layerKey: (row: Row) => string | undefined; onSelect: (row: Row) => void;
}) {
 const [citation, setCitation] = useState<CitationSource | null>(null);
 const frozen = new Map(questions.map(question => [question.id, question]));
 const prepared = rows.map(row => {
  const item = caseData(row), id = productQuestionLabel(row), fault = item.bad_case_fault;
  const question = frozen.get(caseId(row)), category = question?.test_category || item.test_category;
  const claim = claimFor(row), layer = layerKey(row);
  const source = keyCitation(item, claim);
  const part = source?.document && readableSourceName(source.document).match(/第 \d+ 部分$/)?.[0];
  return {
   row, id, source, part,
   values: {
    id, question: item.question || question?.question || "题目未记录",
    type: category && displayText(category), subtype: baselineQuestionSubtype(item, question),
    layer: layer && faultLayers[layer], cause: fault ? baselineFaultDetail(fault) : item.diagnostic_view?.diagnosis_category,
    candidate: claim?.candidates === "待确认" ? undefined : claim?.candidates,
    rerank: claim?.reranked === "待确认" ? undefined : claim?.reranked,
    final: typeof claim?.final === "number" ? true : claim?.final === "未进入" ? false : undefined,
    severity: fault?.severity || item.diagnostic_view?.severity_label,
   },
  };
 });
 const columns = [
  ["id", "题号"], ["question", "题目"], ["type", "题型"], ["subtype", "子类型"], ["layer", "根因层"], ["cause", "根因"],
  ["candidate", "候选池排名"], ["rerank", "Rerank 排名"], ["final", "交给模型"], ["severity", "严重程度"], ["evidence", "关键证据"],
 ] as const;
 const shown = columns.filter(([key]) => prepared.some(entry => key === "evidence" ? entry.source : entry.values[key] != null && entry.values[key] !== ""));
 return <div className="baseline-case-table-scroll diagnosis-list" tabIndex={0} aria-label="Bad Case 题目列表">
  {rows.length > 0 ? <table aria-label="Bad Case 诊断">
   <thead><tr>{shown.map(([key, label]) => <th scope="col" key={key} data-column={key}>{label}</th>)}</tr></thead>
   <tbody>{prepared.map(({row, id, source, part, values}) => <tr key={caseId(row)} onClick={() => onSelect(row)}>
    {shown.map(([key]) => {
     let content: ReactNode = "—";
     if (key === "id") {
      content = <button type="button" className="text-button" aria-label={`查看 ${id} 的诊断`}
       onClick={event => { event.stopPropagation(); onSelect(row); }}>{id}</button>;
     } else if (key === "evidence") {
      if (source) content = <button type="button" className="text-button" title={source.document}
       onClick={event => { event.stopPropagation(); setCitation(source); }}>
       {part && `${part} · `}{`第 ${source.book_page_start ?? source.page_start} 页`}
      </button>;
     } else if (key === "final") {
      if (typeof values.final === "boolean") content = <Icon name={values.final ? "correct" : "incorrect"}
       className={values.final ? "gate-pass" : "gate-fail"} label={values.final ? "已交给模型" : "未交给模型"} />;
     } else if (values[key] != null && values[key] !== "") {
      content = <ClampText lines={1} text={String(values[key])} hoverOnly />;
     }
     return <td key={key} data-column={key}>{content}</td>;
    })}
   </tr>)}</tbody>
  </table> : <p className="baseline-empty" role="status">暂无保存的 Bad Case。</p>}
  <CitationDrawer citation={citation} onClose={() => setCitation(null)} />
 </div>;
}

export function BadCaseOverview({rows,allRows=[],categories=[],priorities=[],latencyGates=[],showJudgeReason=false,questions=[],useRootCauses=false,compact=false,topK,onSelect}: {rows:Row[];allRows?:Row[];categories?:Row[];priorities?:Row[];latencyGates?:Row[];showJudgeReason?:boolean;questions?:Row[];useRootCauses?:boolean;compact?:boolean;topK?:number;onSelect:(row:Row)=>void}) {
 const [selected,setSelected]=useState('all');
 useEffect(()=>{setSelected('all');},[rows]);
 const rootFaults=useRootCauses || rows.some(row=>caseData(row).bad_case_fault);
 const cases=businessDiagnosisRows(rows).filter(row=>rootFaults || !['延迟','性能问题'].includes(caseData(row).diagnostic_view?.diagnosis_category));
 const layerDefinitions: (Pick<LayerCard, 'key' | 'name' | 'icon'> & {labels:string[]})[] = [
  {key:'retrieval',name:'检索层',labels:['检索层问题','检索失败','检索噪声'],icon:'search' as const},
  {key:'generation',name:'生成层',labels:['生成层问题','回答问题','过度拒答'],icon:'model' as const},
  {key:'safety',name:'安全边界',labels:['安全边界问题','安全边界'],icon:'gate' as const},
  {key:'performance',name:'性能',labels:[],icon:'p50' as const},
 ];
 const layerKey=(row:Row)=>rootFaults ? caseData(row).bad_case_fault?.layer : layerDefinitions.find(layer=>layer.labels.includes(caseData(row).diagnostic_view?.diagnosis_category))?.key;
 const layerNames: Record<string,string>={retrieval:'检索层',generation:'生成层',safety:'安全边界'};
 const inLayer=(row:Row,key:string)=>{const layers=caseData(row).diagnostic_view?.issue_layers;return !rootFaults&&Array.isArray(layers)&&layers.length?layers.includes(layerNames[key]):layerKey(row)===key;};
 const p99Limit=latencyGates.find(gate=>gate.metric==='latency_p99_seconds')?.threshold;
 const latencySeconds=(row:Row)=>{const value=(caseData(row).programmatic_metrics || row.programmatic_metrics || {}).latency_ms;return typeof value==='number' && Number.isFinite(value)?value/1000:null;};
 const slowRows=!rootFaults&&typeof p99Limit==='number'?allRows.filter(row=>{const seconds=latencySeconds(row);return seconds!==null && seconds>p99Limit;}):[];
 const visible=selected==='all'?cases:selected==='performance'&&!rootFaults?slowRows:cases.filter(row=>inLayer(row,selected));
 const incomplete=cases.filter(row=>!layerKey(row));
 const ranked=categories.map(category=>({...category,...priorities.find(item=>item.label===category.label)}));
 const severityOrder=['致命','严重','中等','轻微'];
 const layers=layerDefinitions.map(layer=>{
  const definitions=ranked.filter(category=>layer.labels.includes(category.label) && cases.some(row=>caseData(row).diagnostic_view?.diagnosis_category===category.label)).sort((a,b)=>(a.priority ?? Infinity)-(b.priority ?? Infinity));
  const severity=definitions.map(category=>category.severity_label || category.severity).filter(Boolean).sort((a,b)=>(severityOrder.indexOf(a)<0?99:severityOrder.indexOf(a))-(severityOrder.indexOf(b)<0?99:severityOrder.indexOf(b)))[0];
  const notes: Record<string, string> = {
   retrieval:'关键证据没有被找到，或者找到了却排得太靠后，没能交给模型。',
   generation:'证据已经交给模型，但回答漏了要点，或者该追问的时候没有追问。',
   safety:'该拒绝、该提醒风险的题，回答没有守住安全底线。',
   performance:!rootFaults&&typeof p99Limit==='number'?`单题回答耗时超过 ${p99Limit} 秒（P99 门槛）的题，答对的也算；不计入 Bad Case 总数。`:'单题回答时间超出了 Hard Gate 规定的上限。',
  };
  const members=cases.filter(row=>inLayer(row,layer.key));
  const levels=severityOrder.map(label=>({label,count:members.filter(row=>caseData(row).bad_case_fault?.severity===label).length})).filter(level=>level.count);
  return {...layer,count:layer.key==='performance'&&!rootFaults?slowRows.length:members.length,
   severity:rootFaults?levels.map(({label,count})=>`${label} ${count}`).join(' / '):severity,note:notes[layer.key]};
 });
 if (compact) {
  const byQuestion = (a: Row, b: Row) => productQuestionLabel(a).localeCompare(productQuestionLabel(b), undefined, { numeric: true });
  const recallFailure = (row: Row) => Number(caseData(row).bad_case_fault?.code === "recall");
  const plot = [...cases].sort((a, b) => recallFailure(a) - recallFailure(b) || byQuestion(a, b))
    .map(row => ({ id: productQuestionLabel(row), claim: claimFor(row) }));
  return <div className="baseline-diagnosis">
   <div role="group" aria-label="Bad Case 分类">
    <BadCaseLayers total={cases.length} layers={layers.map(layer => ({ ...layer, severity: undefined, note: compactLayerNotes[layer.key] }))}
      active={selected} onSelect={setSelected} selectableEmpty/>
   </div>
   {plot.some(row => row.claim) && <EvidenceRankPlot rows={plot} topK={topK}/>}
   <BaselineDiagnosisTable rows={[...visible].sort(byQuestion)} questions={questions} layerKey={layerKey} onSelect={onSelect} />
  </div>;
 }
 return <div className="bad-case-overview">
  <div role="group" aria-label="Bad Case 分类"><BadCaseLayers total={cases.length} layers={layers} active={selected} onSelect={setSelected}/></div>
  {incomplete.length>0 && <p className="muted">{incomplete.some(row=>caseData(row).bad_case_fault?.diagnosis_version)
   ? `${incomplete.length} 道题根因待确认，见全部列表。`
   : `${incomplete.length} 道题记录缺失：分类定义或诊断字段；保留在全部列表中。`}</p>}
  <div className="table-scroll product-table diagnosis-list product-diagnosis-table"><DataTable>
   <thead><tr><th>题号</th><th>问题</th><th>题型</th><th>负向子类</th><th>{rootFaults?'题型细分':'主题'}</th><th>层级与细分</th><th>{rootFaults?'根因依据':showJudgeReason?'缺了什么':'现象（子特征）'}</th><th>严重程度{!rootFaults&&severityHelp()}</th><th aria-label="打开详情"/></tr></thead>
   <tbody>{visible.map(row=>{
    const item=caseData(row),view=item.diagnostic_view || {},fault=item.bad_case_fault;
    const question=questions.find(question=>question.id===caseId(row));
    const classification=questionClassification({...question,...item});
    const summary=judgePresentation(item,question),subfeature=view.subfeature || '记录缺失：子特征';
    const explanation=rootFaults?fault?.reason || '暂无根因依据':showJudgeReason?summary.text:subfeature;
    const critical=['致命','严重'].includes(fault?.severity ?? view.severity_label) || !rootFaults&&item.severity==='critical';
    const severity=rootFaults?(severityOrder.includes(fault?.severity)?fault.severity:'待定位'):critical?'严重':view.severity_label?'一般':'—';
    const detail=rootFaults?(fault?baselineFaultDetail(fault):'暂无细分'):Array.isArray(view.issue_tags)&&view.issue_tags.length
     ?view.issue_tags.map((tag:Row)=>`${tag.layer}·${tag.label}`).join('；'):view.subfeature || '细分未记录';
    return <tr key={caseId(row)} role="button" tabIndex={0} onClick={()=>onSelect(row)} onKeyDown={event=>{if(event.target!==event.currentTarget)return;if(event.key==='Enter' || event.key===' '){event.preventDefault();onSelect(row);}}}>
     <td className="id">{productQuestionLabel(row)}</td><td className="case-question"><TruncatedText lines={1}>{item.question || '记录缺失：问题原文'}</TruncatedText></td>
     <td>{classification.category}</td><td>{classification.negative}</td>
     <td>{rootFaults?displayText(fault?.question_type || question?.question_subtype || item.question_subtype || question?.raw?.question_subtype || '—'):classification.topic}</td>
     <td className="muted">{fault?.diagnosis_version
      ? baselineFaultTitle(fault)
      : <>{rootFaults?baselineFaultLayer(fault || {}):view.diagnosis_category || '未分类'}<small className="diagnosis-subtype">{detail}</small></>}</td>
     <td onClick={event=>{if ((event.target as Element).closest('.ui-clamp[data-truncated="true"]')) event.stopPropagation();}}><HoverCard content={!rootFaults&&showJudgeReason?summary.detail:explanation}><span className="missing-point-summary" tabIndex={0}><ClampText lines={2} text={explanation}/>{!rootFaults&&showJudgeReason && (summary.missingCount ?? 0) > 1 && <span className="missing-points-count">等 {summary.missingCount} 条</span>}</span></HoverCard></td>
     <td><span className="severity-label"><i className={`severity-dot ${critical?'critical':'ordinary'}`}/>{severity}</span></td>
     <td><span className="ui-row-go"><Icon name="go" size={15}/></span></td>
    </tr>;
   })}{!visible.length && <tr><td colSpan={9}>该分类暂无单题 Bad Case。</td></tr>}</tbody>
  </DataTable></div>
 </div>;
}

export function timingStages(diagnostics?:Row) {
 const rawStages:Row[]=(diagnostics?.objective_metrics?.stage_breakdown || []).filter((row:Row)=>row.stage!=='judge').map((row:Row)=>({...row,label:displayText(row.label)}));
 const tiny=rawStages.filter(row=>typeof row.share_percent==='number' && row.share_percent<0.5).sort((a,b)=>b.total_ms-a.total_ms);
 const stages=[...rawStages.filter(row=>!tiny.includes(row)),...(tiny.length?[{stage:'other_stages',label:'其他环节',total_ms:tiny.reduce((sum,row)=>sum+row.total_ms,0),share_percent:tiny.reduce((sum,row)=>sum+row.share_percent,0)}]:[])].sort((a,b)=>b.total_ms-a.total_ms);
 return {stages,tiny};
}

export function ProductDiagnostics({diagnostics,judgeThinking,action,compact=false,topK}: {diagnostics?:Row;judgeThinking?:string;action?:ReactNode;compact?:boolean;topK?:number}) {
 const [open,setOpen]=useState(false);
 const comparison=diagnostics?.thinking_comparison || {},columns:Row[]=comparison.columns || [],metrics=diagnostics?.objective_metrics || {};
 const comparisonJudge=(comparison.judge_thinking || judgeThinking || '').toLowerCase();
 const sameThinking=columns.length>1 && new Set(columns.map(column=>column.label)).size===1;
 const comparisonTitle=sameThinking?'保存回答对照':'Thinking 档位对照';
 const thinkingKey = (column: Row) => ({最高:'max',高:'high',低:'low',关闭:'off'} as Record<string,string>)[column.label] || String(column.label || '').toLowerCase();
 const columnName=(column:Row)=>sameThinking?(column.current?'当前 Baseline':'历史对照'):thinkingLabel(thinkingKey(column));
 const columnLabel=(column:Row)=>`${columnName(column)}${column.current && !sameThinking?' · 当前回答档位':''}`;
 const gateKeys=[...new Set<string>(columns.flatMap(column=>(column.gates || []).map((gate:Row)=>gate.metric)))];
 const differentGates=gateKeys.filter(key=>new Set(columns.map(column=>column.gates?.find((gate:Row)=>gate.metric===key)?.status)).size>1);
 const overview:[string,(m:Row)=>string][]=[['答对',m=>m.correct_count==null?'未采集':`${m.correct_count} 题`],['Hard Gate',m=>m.gate_passed!=null && m.gate_total!=null?`${m.gate_passed} / ${m.gate_total}`:'未采集'],['回答耗时 P50',m=>numeric(m.latency_p50_seconds,' 秒')],['回答耗时 P99',m=>numeric(m.latency_p99_seconds,' 秒')],['TTFT',m=>numeric(typeof m.ttft_median_ms==='number'?m.ttft_median_ms/1000:null,' 秒')],['每题回答费用',m=>costText(m.average_estimated_cost)]];
 const max=columns.find(column=>thinkingKey(column)==='max'),high=columns.find(column=>thinkingKey(column)==='high');
 const maxMetrics=max?.metrics || {},highMetrics=high?.metrics || {};
 const maxCost=maxMetrics.average_estimated_cost,highCost=highMetrics.average_estimated_cost;
 const compare = columns.length > 0 && <button className={compact ? "text-button" : "secondary"} onClick={()=>setOpen(true)}>查看对照</button>;
 return <>
  {!compact && columns.length>0 && <Section title={`${comparisonTitle}（同为 ${comparisonJudge || '未记录档位'} 判分）`} action={compare}><p>{columns.map(column=>`${columnName(column)}：答对 ${column.metrics?.correct_count ?? '未采集'} · Hard Gate ${column.metrics?.gate_passed ?? '—'}/${column.metrics?.gate_total ?? '—'}`).join('｜')}</p></Section>}
  <Section title={<IconLabel name="search">检索与用量</IconLabel>} action={compact ? <>{Number.isFinite(topK) && <span className="muted">Top-K {topK}</span>}{compare}</> : action}><div className="product-objective-metrics">{[
   ['Recall@K',numeric(metrics.recall_at_k,'%'),'标准证据原文有多少进入最终前 K 条上下文；按可评估的正向题和消融题逐题取平均。'],
   ['Precision@K',numeric(metrics.precision_at_k,'%'),'最终上下文中，包含任一标准证据原文的条目占比；按可评估的正向题和消融题逐题取平均。'],
   ['MRR',numeric(metrics.mrr,'',3),'第一条包含标准证据原文的最终上下文排名的倒数，未命中记为 0；逐题平均，越接近 1 越好。'],
   ['TTFT',numeric(typeof metrics.ttft_median_ms==='number'?metrics.ttft_median_ms/1000:null,' 秒'),'已记录回答请求的首个 Token 等待时间中位数。'],
   ['每题 Token',typeof metrics.average_tokens==='number'?Math.round(metrics.average_tokens).toLocaleString('en-US'):'未采集','每道保存回答的输入加输出 Token 均值，含思考用量，不含判分、向量检索和重排。'],
   ['每题回答费用',costText(metrics.average_estimated_cost),'保存回答请求的平均估算费用，不含判分、向量检索和重排。'],
   ].map(([label,value,note])=><div className="metric" key={label}><span>{label}<HoverCard content={label==='Recall@K'?helpText.recall:label==='Precision@K'?helpText.precision:label==='MRR'?helpText.mrr:note}><span className="term-info" tabIndex={0} aria-label={`${label}说明`}>i</span></HoverCard></span><strong>{value}</strong></div>)}</div></Section>
  <DrawerShell className="workbench-drawer thinking-comparison-drawer" open={open} onOpenChange={setOpen} title={comparisonTitle}><div className="drawer-body story-details">{columns.length ? <>
   <div className="thinking-overview thinking-cards">{columns.map(column=><Section key={column.id} title={columnLabel(column)}><dl>{overview.map(([label,render])=><div key={label}><dt>{label}</dt><dd>{render(column.metrics || {})}</dd></div>)}</dl></Section>)}</div>
   <div className="thinking-deltas">{Number.isFinite(maxMetrics.correct_count) && Number.isFinite(highMetrics.correct_count) && <span className="muted">{maxMetrics.correct_count===highMetrics.correct_count?'两档答对题数相同':`${maxMetrics.correct_count>highMetrics.correct_count?thinkingLabel('max'):thinkingLabel('high')} 多答对 ${Math.abs(maxMetrics.correct_count-highMetrics.correct_count)} 题`}</span>}{maxMetrics.latency_p50_seconds>0 && highMetrics.latency_p50_seconds>0 && <span className="muted">{maxMetrics.latency_p50_seconds>=highMetrics.latency_p50_seconds?thinkingLabel('high'):thinkingLabel('max')} 快约 {numeric(Math.max(maxMetrics.latency_p50_seconds,highMetrics.latency_p50_seconds)/Math.min(maxMetrics.latency_p50_seconds,highMetrics.latency_p50_seconds))} 倍</span>}{maxCost?.amount>0 && typeof highCost?.amount==='number' && maxCost.currency===highCost.currency && <span className="muted">{thinkingLabel('high')} 的费用约为 {thinkingLabel('max')} 的 {numeric(highCost.amount/maxCost.amount*100,'%')}</span>}</div>
   <Section title="Hard Gate 逐项" ><div className="table-scroll product-table thinking-gates"><DataTable><thead><tr><th>Hard Gate</th>{columns.map(column=><th key={column.id}>{columnLabel(column)}</th>)}</tr></thead><tbody>{gateKeys.map(key=><tr key={key} className={differentGates.includes(key)?'comparison-difference':''}><td>{gateLabels[key] || columns.flatMap(column=>column.gates || []).find(gate=>gate.metric===key)?.label || 'Hard Gate 名称未采集'}</td>{columns.map(column=>{const gate=column.gates?.find((gate:Row)=>gate.metric===key);return <td key={column.id}>{gate ? <><span>{numeric(gate.actual,key.startsWith('latency_')?' 秒':'%')} / {gate.operator==='>='?'≥':'≤'} {numeric(gate.threshold,key.startsWith('latency_')?' 秒':'%')}</span><TableVerdict value={gate.status==='PASS'?true:gate.status==='FAIL'?false:undefined} pass="通过" fail="未通过"/></> : '未采集'}</td>})}</tr>)}{!differentGates.length && <tr><td colSpan={columns.length+1}>{sameThinking?'两份回答的 Hard Gate 结果相同。':'两档 Hard Gate 结果相同。'}</td></tr>}</tbody></DataTable></div></Section>
   <Section title="结果不同的题目"><div className="table-scroll product-table thinking-different"><DataTable><thead><tr><th>题号</th><th>问题</th><th>分类</th>{columns.map(column=><th key={column.id}>{columnLabel(column)}</th>)}</tr></thead><tbody>{(comparison.different_cases || []).map((row:Row)=><tr key={row.question_id}><td className="id">{row.display_question_id || questionLabel(row.question_id)}</td><td><ClampText text={row.question || '问题未采集'} lines={1}/></td><td>{row.diagnosis_category || '记录缺失：分类'}{row.subfeature && ` · ${row.subfeature}`}</td>{columns.map(column=>{const result=row.results?.[column.id];return <td key={column.id}>{<TableVerdict value={result?.passed}/>}</td>})}</tr>)}{!comparison.different_cases?.length && <tr><td colSpan={columns.length+3}>没有保存的差异题目。</td></tr>}</tbody></DataTable></div></Section>
   <HoverCard content={<>{comparison.note || "对照来自保存的评测记录。"} 回答耗时和回答费用沿用保存记录，判分费用另计。</>}><button className="text-button" aria-label="对照数据口径">ⓘ 对照口径</button></HoverCard>
  </> : <EmptyState title="尚无可对照的 Thinking 档位记录">{comparison.note || '保存相同题卷、配置及判分身份的评测后，可以查看质量、速度和费用差异。'}</EmptyState>}</div></DrawerShell>
 </>;
}

export function StrategyPresentation({reasoning={}}: {reasoning?:Row}) {
 const isD=reasoning.candidate_label==='D';
 const adjustments:Row[]=Array.isArray(reasoning.adjustments)?reasoning.adjustments:[];
 const risks:Row[]=Array.isArray(reasoning.risks) && reasoning.risks.length ? reasoning.risks : reasoning.risk ? [{reason:reasoning.risk}] : [];
 return <div className="strategy-presentation"><h3>{storyText(reasoning.strategy_name || (isD && reasoning.action_name) || '—')}</h3><h4>核心思路</h4><div className="muted-prose"><TruncatedText lines={3}>{storyText(reasoning.core_idea || reasoning.hypothesis || '—')}</TruncatedText></div><h4>调整项</h4>{adjustments.length ? <div className="table-scroll product-table strategy-adjustments"><DataTable><colgroup><col style={{width:140}}/><col style={{width:90}}/><col style={{width:90}}/><col/></colgroup><thead><tr><th>参数</th><th>基线值</th><th>Candidate 值</th><th>预期影响</th></tr></thead><tbody>{adjustments.map((item,index)=><tr key={`${item.parameter}-${index}`}><td>{parameterNames[item.parameter] || '参数名称未采集'}</td><td className={typeof item.baseline_value === "number" ? "num" : "muted"}>{formatValue(item.baseline_value, item.parameter)}</td><td className={typeof item.candidate_value === "number" ? "num" : "muted"}>{formatValue(item.candidate_value, item.parameter)}</td><td>{storyText(item.expected_impact || '—')}</td></tr>)}</tbody></DataTable></div> : <p className="muted">{isD && Object.keys(reasoning.changed_parameters || {}).length ? "调整参数见下方参数差异。" : "—"}</p>}<h4>风险</h4>{risks.length ? <ul>{risks.map((risk,index)=><li key={index}>{(risk.question_ids || []).map(questionLabel).join('、')}{risk.metric && ` ${gateLabels[risk.metric] || '相关指标'}`}：{storyText(risk.reason || '—')}</li>)}</ul> : <p className="muted">—</p>}</div>;
}
