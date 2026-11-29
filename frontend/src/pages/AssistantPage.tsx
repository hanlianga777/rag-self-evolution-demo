import {answerLatency, monitoringLabels, secondsText, type MonitoringLabel} from "../components/chatPresentation";
import { TruncatedText } from "../ui/Primitives";
import { answerSources, savedAnswerDisplay, type AnswerSource } from "../components/RichContent";
import { CaseAnswer } from "../components/CaseAnswer";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MessageCirclePlus, Send, Trash2 } from "lucide-react";
import { readSession, writeSession } from "../session";
import { ConfirmDialog } from "../components/Dialog";
import {previewStream} from "../previewStream";
import { isConversation, loadConversations, saveConversations } from "../conversations";
import type { ChatMessage, Citation, Conversation } from "../types";

export type ChatExample = {label: string; question?: string};

function now() { return new Date().toISOString(); }
function id(prefix: string) { return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; }
function newConversation(): Conversation { return { id: id("chat"), title: "新对话", updatedAt: now(), messages: [] }; }
function matchBadCase(question: string, badCases: any[]) { return badCases.find(item => (item.result?.question || item.question || "").trim() === question.trim()); }

type ChatAssessment = {id: string; determinable?: boolean; bad_case?: boolean; severity?: string; metrics?: {human_assessment?: {label?: MonitoringLabel}}; source?: {production_version_id?: string}};

export function AssistantPage({ examples = [], examplesLoading = false, examplesFailed = false, productionVersion, isReleased = false, badCases, onOpenBadCase, onOpenCitation, onAnswered, events = [], assessmentBusy = false, onAssess }: { examples?: ChatExample[]; examplesLoading?: boolean; examplesFailed?: boolean; productionVersion?: string; productionLabel?: string; isReleased?: boolean; badCases: any[]; onOpenBadCase: (caseId: string) => void; onOpenCitation: (citation: Citation) => void; onOpenDocument?: (name: string) => void; onAnswered?: () => void; events?: ChatAssessment[]; assessmentBusy?: boolean; onAssess?: (event: ChatAssessment, label: MonitoringLabel) => void }) {
  const [saved] = useState(() => readSession("rag-qa-assistant", { activeId: undefined as string | undefined, draft: "", conversations: null as Conversation[] | null }));
  const [conversations, setConversations] = useState<Conversation[]>(() => Array.isArray(saved.conversations) && saved.conversations.every(isConversation) ? saved.conversations : loadConversations());
  const [blankConversation, setBlankConversation] = useState(newConversation);
  const [activeId, setActiveId] = useState<string | undefined>(typeof saved.activeId === "string" ? saved.activeId : undefined);
  const [draft, setDraft] = useState(typeof saved.draft === "string" ? saved.draft : "");
  useEffect(() => writeSession("rag-qa-assistant", { activeId, draft, conversations }), [activeId, draft, conversations]);
  const requestId = useRef(0);
  useEffect(() => () => { requestId.current++; }, []);
  const [clearConfirm, setClearConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [streamText,setStreamText]=useState("");
  const follow=useRef(true),abort=useRef<AbortController>();
  useEffect(()=>()=>abort.current?.abort(),[]);
  const [sourceMessageId, setSourceMessageId] = useState<string>();
  const [thinkingStartedAt, setThinkingStartedAt] = useState<number>();
  const messageListRef = useRef<HTMLDivElement>(null);
  const active = useMemo(() => conversations.find(item => item.id === activeId) || blankConversation, [activeId, blankConversation, conversations]);

  const eventById = new Map(events.map(event => [event.id, event]));
  const latestAnswer = [...active.messages].reverse().find(message => message.role === "assistant");
  const sourceMessage = active.messages.find(message => message.id === sourceMessageId) || latestAnswer;
  const final = sourceMessage ? messageEvidence(sourceMessage) : [];
  const sources = sourceMessage ? answerSources(savedAnswerDisplay(sourceMessage.content, final, final).sources) : [];
  const answerVersion = sourceMessage
    ? sourceMessage.productionVersion || (typeof sourceMessage.metrics?.version === "string" ? sourceMessage.metrics.version : undefined)
      || (sourceMessage.monitoringEventId ? eventById.get(sourceMessage.monitoringEventId)?.source?.production_version_id : undefined)
    : productionVersion;

  const scrollMessages = useCallback((behavior: ScrollBehavior = "auto") => {
    const list = messageListRef.current;
    if (!list) return;
    if (typeof list.scrollTo === "function") list.scrollTo({ top: list.scrollHeight, behavior });
    else list.scrollTop = list.scrollHeight;
  }, []);
  useEffect(() => { if(follow.current)scrollMessages("auto"); }, [active.id, active.messages.length, busy, streamText, scrollMessages]);
  useEffect(() => { saveConversations(conversations); }, [conversations]);
  const updateConversation = (conversationId: string, change: (conversation: Conversation) => Conversation) => setConversations(current => current.map(item => item.id === conversationId ? change(item) : item));
  const create = () => { setBlankConversation(newConversation()); setActiveId(undefined); setDraft(""); setError(""); setNotice(""); };
  const remove = (conversationId: string) => {
    const remaining = conversations.filter(item => item.id !== conversationId);
    setConversations(remaining); if (activeId === conversationId) setActiveId(remaining[0]?.id);
  };
  const clear = () => { setConversations([]); create(); };
  const ask = async (value: string) => {
    const question = value.trim();
    if (!question || busy) return;
    const user: ChatMessage = { id: id("user"), role: "user", content: question, createdAt: now() };
    const ticket = ++requestId.current;
    const requestStartedAt = Date.now();
    setBusy(true); setStreamText(""); follow.current=true; setThinkingStartedAt(requestStartedAt); setError(""); setNotice("");
    const started = { ...active, title: active.messages.length ? active.title : question.slice(0, 18), updatedAt: user.createdAt, messages: [...active.messages, user] };
    if (activeId) updateConversation(active.id, () => started); else { setConversations(current => [started, ...current]); setActiveId(started.id); }
    setDraft("");
    try {
      abort.current=new AbortController();
      const result:any=await previewStream(question,async frame=>{
        if(ticket!==requestId.current)return;
        if(frame.type==='reset'){setStreamText('');return;}
        for(const character of frame.text || ''){
          if(ticket!==requestId.current)return;
          setThinkingStartedAt(undefined);setStreamText(text=>text+character);
          await new Promise(resolve=>window.setTimeout(resolve,8));
        }
      },abort.current.signal);
      setStreamText('');
      if (ticket !== requestId.current) return;
      const assistant: ChatMessage = { id: id("assistant"), role: "assistant", content: result.baseline.answer, question, createdAt: now(), mode: result.mode, model: result.model, productionVersion: result.baseline.version, monitoringEventId: result.monitoring_event_id, latencyMs: typeof result.latency_ms === "number" ? result.latency_ms : null, fallbackReason: result.fallback_reason, sources: result.baseline.sources, evidence: result.baseline.evidence, metrics: result.baseline };
      updateConversation(started.id, conversation => ({ ...conversation, updatedAt: assistant.createdAt, messages: [...conversation.messages, assistant] }));
      setSourceMessageId(assistant.id);
      onAnswered?.();
    } catch (reason) { if (ticket === requestId.current) setError(reason instanceof Error ? reason.message : "请求失败，请重试"); }
    finally { if (ticket === requestId.current) { setBusy(false); setStreamText(""); setThinkingStartedAt(undefined); } }
  };
  const submit = (event: FormEvent) => { event.preventDefault(); void ask(draft); };
  const submitClue = (message: ChatMessage) => {
    if (message.improvementClue || !message.question) return;
    const badCase = matchBadCase(message.question, badCases); const submittedAt = now();
    updateConversation(active.id, conversation => ({ ...conversation, messages: conversation.messages.map(item => item.id === message.id ? { ...item, improvementClue: { submittedAt, badCaseId: badCase?.id } } : item) }));
    if (badCase) onOpenBadCase(badCase.id);
    else setNotice("线索已保存在本机；需人工标注后才可纳入黄金数据集。当前不会生成根因或优化结论。");
  };

  return <div className="page assistant-page"><div className="assistant-workspace"><aside className="conversation-sidebar" aria-label="会话列表"><button className="secondary new-conversation" onClick={create}><MessageCirclePlus size={15} />新建对话</button><div className="conversation-list">{conversations.map(conversation => <div className={`conversation-item ${conversation.id === activeId ? "selected" : ""}`} key={conversation.id}><button onClick={() => { setActiveId(conversation.id); setError(""); setNotice(""); }}><TruncatedText lines={1} hoverOnly>{conversation.title}</TruncatedText><span>{conversation.messages.length} 条消息</span></button><button className="icon-button conversation-delete quiet-danger" aria-label={`删除会话 ${conversation.title}`} onClick={() => remove(conversation.id)}><Trash2 size={13} /></button></div>)}</div></aside><section className="chat-panel" aria-label="当前对话"><div className="chat-header"><div>对话</div><button className="text-button quiet-danger" onClick={() => setClearConfirm(true)}>清空本机记录</button></div><div className={active.messages.length ? "message-list" : "message-list is-empty"} ref={messageListRef} onScroll={event=>{const list=event.currentTarget;follow.current=list.scrollHeight-list.scrollTop-list.clientHeight<40;}}>{active.messages.length ? active.messages.map(message => <Message key={message.id} message={message} onOpenCitation={onOpenCitation} onSubmitClue={submitClue} event={message.monitoringEventId ? eventById.get(message.monitoringEventId) : undefined} assessmentBusy={assessmentBusy} onAssess={onAssess} onShowSources={() => setSourceMessageId(message.id)} sourcesSelected={sourceMessage?.id === message.id} />) : <div className="empty-chat"><div className="chat-examples">{["正常问答", "应拒答 / 安全", "需要追问"].map(label => {
      const question = examples.find(item => item.label === label)?.question;
      return <button className="chat-example" key={label} disabled={!question || busy} onClick={() => question && void ask(question)}><span>{label}</span><strong>{question || (examplesLoading ? <span className="chat-example-skeleton" role="status" aria-label="正在读取示例"><span /><span /></span> : null)}</strong></button>;
    })}</div>{examplesFailed && <p className="chat-examples-unavailable">示例暂时读不到，可直接输入问题</p>}</div>}{busy && streamText && <article className="chat-message assistant"><div className="message-label"><span>AI 助手</span></div><CaseAnswer text={streamText} streaming/></article>}{busy && thinkingStartedAt && <Thinking />}{notice && <p className="notice" role="status">{notice}</p>}{error && <p className="error-notice" role="alert">回答失败：{error}。请重试。</p>}</div><form className="chat-composer" onSubmit={submit}><input aria-label="向机器人知识库提问" placeholder="请输入你的问题…" maxLength={1000} value={draft} onChange={event => setDraft(event.target.value)} /><button className="primary" disabled={busy || !draft.trim()}>{busy ? "正在回答…" : <><Send size={15} />发送</>}</button></form></section>
    <aside className="chat-source-panel ui-card" aria-label="版本与引用来源">
      <h2>版本与引用来源</h2>
      <div className="chat-source-version"><span>{sourceMessage ? "回答版本" : "当前线上版本"}</span><strong>{answerVersion || "—"}</strong></div>
      {sources.length ? <ol>{sources.map(source => <li key={source.number} title={source.citation.document}>
        <div><span>[{source.number}]</span><button className="text-button" onClick={() => onOpenCitation(source.citation)}>查看原文</button></div>
        <span>{source.name}{source.pages && <> <span className="comparison-source-pages">· {source.pages}</span></>}</span>
      </li>)}</ol> : <p className="ui-body-muted">{sourceMessage ? "这条回答暂无引用来源" : "回答的引用来源会显示在这里"}</p>}
    </aside>
    </div><ConfirmDialog danger open={clearConfirm} onOpenChange={setClearConfirm} title="确认清空本机记录" onConfirm={() => { clear(); setClearConfirm(false); }}><p>将清空本机保存的全部会话。</p></ConfirmDialog></div>;
}

function Thinking() {
  return <article className="chat-message assistant thinking-message" aria-live="polite"><div className="message-label"><span>AI 助手</span></div><p>思考中…<span className="thinking-dots" aria-hidden="true">...</span></p></article>;
}

function messageEvidence(message: ChatMessage): AnswerSource[] {
  return (message.metrics?.retrieval_trace as {final?: AnswerSource[]} | undefined)?.final ?? message.evidence ?? [];
}

function Message({ message, onOpenCitation, onSubmitClue, event, assessmentBusy, onAssess, onShowSources, sourcesSelected }: {
  message: ChatMessage;
  onOpenCitation: (citation: Citation) => void;
  onSubmitClue: (message: ChatMessage) => void;
  event?: ChatAssessment;
  assessmentBusy: boolean;
  onAssess?: (event: ChatAssessment, label: MonitoringLabel) => void;
  onShowSources: () => void;
  sourcesSelected: boolean;
}) {
  if (message.role === "user") return <article className="chat-message user"><p>{message.content}</p></article>;
  const label = event?.determinable
    ? event.metrics?.human_assessment?.label ?? (!event.bad_case ? "correct" : undefined)
    : undefined;
  return <article className="chat-message assistant">
    <div className="message-label"><span>AI 助手</span><span className="qa-latency">{secondsText(answerLatency(message))}</span></div>
    <div className="answer-text"><CaseAnswer text={message.content} final={messageEvidence(message)} showSources={false} onOpenCitation={onOpenCitation}/></div>
    <div className="qa-answer-actions">
      {event && onAssess ? <div className="qa-assessment" aria-label="人工标注">
        {(Object.entries(monitoringLabels) as [MonitoringLabel, string][]).map(([value, name]) =>
          <button key={value} className="secondary small" aria-pressed={label === value} disabled={assessmentBusy} onClick={() => onAssess(event, value)}>{name}</button>
        )}
      </div> : message.improvementClue
        ? <span className="clue-confirmation">{message.improvementClue.badCaseId ? "已打开预置问题案例证据。" : "已提交本机优化线索，等待人工标注。"}</span>
        : <button className="primary small clue-button" onClick={() => onSubmitClue(message)}>提交优化线索</button>}
      {!sourcesSelected && <button className="text-button qa-show-sources" onClick={onShowSources}>查看版本与来源</button>}
    </div>
  </article>;
}
