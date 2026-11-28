export type Json = Record<string, unknown>;

export type AppData = {
  workspace: Json;
  overview: Json;
  documents: Json[];
  dataset: Json[];
  evaluation: Json;
  badCases: Json[];
  optimization: Json;
  versions: Json[];
  readiness: Json;
  monitoring: Json;
};

export type ImprovementClue = { submittedAt: string; badCaseId?: string };
export type Citation = {
  document_id: string;
  document: string;
  chunk_id: string;
  section_path: string;
  page_start?: number;
  page_end?: number;
  book_page_start?: number;
  book_page_end?: number;
  savedEvidence?: boolean;
  score: number;
  content_preview: string;
};

export type PipelinePreview = {
  pipeline: "baseline" | "candidate" | "production";
  question: string;
  version: string;
  config?: Record<string, unknown>;
  status?: string;
  answer: string;
  latency_ms: number;
  mode?: "live" | "mock";
  model?: string | null;
  fallback_reason?: string | null;
  sources?: string[];
  evidence?: Citation[];
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  question?: string;
  mode?: "live" | "local" | "mock";
  productionVersion?: string;
  monitoringEventId?: string;
  model?: string | null;
  latencyMs?: number | null;
  fallbackReason?: string | null;
  sources?: string[];
  evidence?: Citation[];
  improvementClue?: ImprovementClue;
  metrics?: Record<string, unknown>;
};

export type Conversation = { id: string; title: string; updatedAt: string; messages: ChatMessage[] };

export type Page = "overview" | "knowledge" | "governance" | "evaluation" | "evolution" | "versions" | "verification" | "settings";
