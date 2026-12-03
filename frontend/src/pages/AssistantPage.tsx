import {answerLatency, monitoringLabels, secondsText, type MonitoringLabel} from "../components/chatPresentation";
import { TruncatedText } from "../ui/Primitives";
import { answerSources, savedAnswerDisplay, type AnswerSource } from "../components/RichContent";
import { CaseAnswer } from "../components/CaseAnswer";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MessageCirclePlus, Send, Trash2 } from "lucide-react";
import { Icon, IconLabel } from "../ui/icons";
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

export function AssistantPage({ examples = [], examplesLoading = false, examplesFailed = false, badCases, onOpenBadCase, onOpenCitation, onAnswered, events = [], assessmentBusy = false, onAssess }: { examples?: ChatExample[]; examplesLoading?: boolean; examplesFailed?: boolean; productionVersion?: string; productionLabel?: string; isReleased?: boolean; badCases: any[]; onOpenBadCase: (caseId: string) => void; onOpenCitation: (citation: Citation) => void; onOpenDocument?: (name: string) => void; onAnswered?: () => void; events?: ChatAssessment[]; assessmentBusy?: boolean; onAssess?: (event: ChatAssessment, label: MonitoringLabel) => void }) {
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
  const [streamConversationId, setStreamConversationId] = useState<string>();
  const follow=useRef(true),abort=useRef<AbortController>();
  useEffect(()=>()=>abort.current?.abort(),[]);
  const [thinkingStartedAt, setThinkingStartedAt] = useState<number>();
  const messageListRef = useRef<HTMLDivElement>(null);
  const active = useMemo(() => conversations.find(item => item.id === activeId) || blankConversation, [activeId, blankConversation, conversations]);

  const eventById = new Map(events.map(event => [event.id, event]));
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
    setStreamConversationId(started.id);
    if (activeId) updateConversation(active.id, () => started); else { setConversations(current => [started, ...current]); setActiveId(started.id); }
    setDraft("");
    try {
      const controller = new AbortController();
      abort.current = controller;
      let streamed = "";
      const reveal = async (text: string) => {
        if (!text || ticket !== requestId.current) return;
        setThinkingStartedAt(undefined);
        for (const character of text) {
          if (ticket !== requestId.current) return;
          streamed += character;
          setStreamText(streamed);
          await new Promise(resolve => window.setTimeout(resolve, 8));
        }
      };
      const result = await previewStream(question, async frame => {
        if (ticket !== requestId.current) return;
        if (frame.type === "reset") {
          streamed = "";
          setStreamText("");
          setThinkingStartedAt(requestStartedAt);
        } else await reveal(frame.text || "");
      }, controller.signal);
      if (ticket !== requestId.current) return;
      const answer: string = result.baseline.answer;
      if (!answer.startsWith(streamed)) streamed = "";
      await reveal(answer.slice(streamed.length));
      if (ticket !== requestId.current) return;
      const assistant: ChatMessage = { id: id("assistant"), role: "assistant", content: result.baseline.answer, question, createdAt: now(), mode: result.mode, model: result.model, productionVersion: result.baseline.version, monitoringEventId: result.monitoring_event_id, latencyMs: typeof result.latency_ms === "number" ? result.latency_ms : null, fallbackReason: result.fallback_reason, sources: result.baseline.sources, evidence: result.baseline.evidence, metrics: result.baseline };
      updateConversation(started.id, conversation => ({ ...conversation, updatedAt: assistant.createdAt, messages: [...conversation.messages, assistant] }));
      onAnswered?.();
    } catch (reason) { if (ticket === requestId.current) setError(reason instanceof Error ? reason.message : "请求失败，请重试"); }
    finally { if (ticket === requestId.current) { abort.current = undefined; setBusy(false); setStreamText(""); setThinkingStartedAt(undefined); } }
  };
  const stop = () => {
    ++requestId.current;
    abort.current?.abort();
    abort.current = undefined;
    setBusy(false);
    setStreamText("");
    setThinkingStartedAt(undefined);
  };
  const submit = (event: FormEvent) => { event.preventDefault(); void ask(draft); };
  const submitClue = (message: ChatMessage) => {
    if (message.improvementClue || !message.question) return;
    const badCase = matchBadCase(message.question, badCases); const submittedAt = now();
    updateConversation(active.id, conversation => ({ ...conversation, messages: conversation.messages.map(item => item.id === message.id ? { ...item, improvementClue: { submittedAt, badCaseId: badCase?.id } } : item) }));
    if (badCase) onOpenBadCase(badCase.id);
    else setNotice("线索已保存在本机；需人工标注后才可纳入黄金数据集。当前不会生成根因或优化结论。");
  };

  return <div className="page assistant-page"><div className="assistant-workspace"><aside className="conversation-sidebar" aria-label="会话列表"><button className="secondary new-conversation" onClick={create}><MessageCirclePlus size={15} />新建对话</button><div className="conversation-list">{conversations.map(conversation => <div className={`conversation-item ${conversation.id === activeId ? "selected" : ""}`} key={conversation.id}><button onClick={() => { setActiveId(conversation.id); setError(""); setNotice(""); }}><TruncatedText lines={1} hoverOnly>{conversation.title}</TruncatedText><span>{conversation.messages.length} 条消息</span></button><button className="icon-button conversation-delete quiet-danger" aria-label={`删除会话 ${conversation.title}`} onClick={() => remove(conversation.id)}><Trash2 size={13} /></button></div>)}</div></aside><section className="chat-panel" aria-label="当前对话"><div className="chat-header"><div>对话</div><button className="text-button quiet-danger" onClick={() => setClearConfirm(true)}>清空本机记录</button></div><div className={active.messages.length ? "message-list" : "message-list is-empty"} ref={messageListRef} onScroll={event=>{const list=event.currentTarget;follow.current=list.scrollHeight-list.scrollTop-list.clientHeight<40;}}>{active.messages.length ? active.messages.map(message => <Message key={message.id} message={message} onOpenCitation={onOpenCitation} onSubmitClue={submitClue} event={message.monitoringEventId ? eventById.get(message.monitoringEventId) : undefined} assessmentBusy={assessmentBusy} onAssess={onAssess} />) : <div className="empty-chat"><div className="chat-examples">{([["正常问答", "verify"], ["应拒答 / 安全", "refusal"], ["需要追问", "search"]] as const).map(([label, icon]) => {
      const question = examples.find(item => item.label === label)?.question;
      return <button type="button" className="ui-card chat-example" key={label} disabled={!question || busy} onClick={() => { if (question) void ask(question); }}><IconLabel name={icon}>{label}</IconLabel><strong>{question || (examplesLoading ? <span className="chat-example-skeleton" role="status" aria-label="正在读取示例"><span /><span /></span> : null)}</strong></button>;
    })}</div>{examplesFailed && <p className="chat-examples-unavailable">示例暂时读不到，可直接输入问题</p>}</div>}{busy && streamConversationId === active.id && streamText && <article className="chat-message assistant"><div className="message-label"><span>AI 助手</span></div><CaseAnswer text={streamText} streaming full/></article>}{busy && streamConversationId === active.id && thinkingStartedAt != null && <Thinking startedAt={thinkingStartedAt} />}{notice && <p className="notice" role="status">{notice}</p>}{error && <p className="error-notice" role="alert">回答失败：{error}。请重试。</p>}</div>
    <form className="chat-composer" onSubmit={submit}>
      <input aria-label="向机器人知识库提问" placeholder="请输入你的问题…" maxLength={1000} value={draft} onChange={event => setDraft(event.target.value)} />
      {busy ? <button key="stop" type="button" className="primary chat-send" aria-label="停止" title="停止" onClick={stop}><Icon name="stop" /></button>
        : <button key="send" type="submit" className="primary chat-send" aria-label="发送" title="发送" disabled={!draft.trim()}><Send size={16} strokeWidth={1.5} aria-hidden="true" /></button>}
    </form></section>
    </div><ConfirmDialog danger open={clearConfirm} onOpenChange={setClearConfirm} title="确认清空本机记录" onConfirm={() => { clear(); setClearConfirm(false); }}><p>将清空本机保存的全部会话。</p></ConfirmDialog></div>;
}

function Thinking({ startedAt }: { startedAt: number }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const update = () => setElapsed(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);
  return <article className="chat-message assistant thinking-message">
    <div className="message-label"><span>AI 助手</span><span className="qa-latency ui-num">已等待 {elapsed} 秒</span></div>
    <p role="status">思考中<span className="thinking-dots">…</span></p>
  </article>;
}

function messageEvidence(message: ChatMessage): AnswerSource[] {
  return (message.metrics?.retrieval_trace as {final?: AnswerSource[]} | undefined)?.final ?? message.evidence ?? [];
}

function Message({ message, onOpenCitation, onSubmitClue, event, assessmentBusy, onAssess }: {
  message: ChatMessage;
  onOpenCitation: (citation: Citation) => void;
  onSubmitClue: (message: ChatMessage) => void;
  event?: ChatAssessment;
  assessmentBusy: boolean;
  onAssess?: (event: ChatAssessment, label: MonitoringLabel) => void;
}) {
  if (message.role === "user") return <article className="chat-message user"><p>{message.content}</p></article>;
  const label = event?.determinable
    ? event.metrics?.human_assessment?.label ?? (!event.bad_case ? "correct" : undefined)
    : undefined;
  const final = messageEvidence(message);
  const sources = answerSources(savedAnswerDisplay(message.content, final, final).sources);
  const version = message.productionVersion || (typeof message.metrics?.version === "string" ? message.metrics.version : undefined) || event?.source?.production_version_id;
  return <article className="chat-message assistant">
    <div className="message-label"><span title={version ? `回答版本：${version}` : undefined}>AI 助手</span><span className="qa-latency">{secondsText(answerLatency(message))}</span></div>
    <div className="answer-text"><CaseAnswer text={message.content} final={final} full showSources={false} onOpenCitation={onOpenCitation}/></div>
    {!!sources.length && <footer className="message-sources" aria-label="引用来源"><ol>{sources.map(source =>
      <li key={source.number}><button type="button" title={source.citation.document} onClick={() => onOpenCitation(source.citation)}>
        [{source.number}] {source.name}{source.pages && <> <span className="comparison-source-pages">· {source.pages}</span></>}
      </button></li>
    )}</ol></footer>}
    <div className="qa-answer-actions">
      {event && onAssess ? <div className="qa-assessment" aria-label="人工标注">
        {(Object.entries(monitoringLabels) as [MonitoringLabel, string][]).map(([value, name]) =>
          <button key={value} className="secondary small" aria-pressed={label === value} disabled={assessmentBusy} onClick={() => onAssess(event, value)}>{name}</button>
        )}
      </div> : message.improvementClue
        ? <span className="clue-confirmation">{message.improvementClue.badCaseId ? "已打开预置问题案例证据。" : "已提交本机优化线索，等待人工标注。"}</span>
        : <button className="primary small clue-button" onClick={() => onSubmitClue(message)}>提交优化线索</button>}
    </div>
  </article>;
}
