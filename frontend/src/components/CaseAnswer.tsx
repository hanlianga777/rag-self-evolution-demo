import { RichContent, type AnswerSource } from './RichContent';
import type { Citation } from '../types';

export function CaseAnswer({ text, final, reference, streaming, onOpenCitation, showSources }: {
  text: string;
  final?: AnswerSource[];
  reference?: boolean;
  streaming?: boolean;
  showSources?: boolean;
  onOpenCitation?: (citation: Citation) => void;
}) {
  const mode = final === undefined && !reference && !streaming ? "plain" : "answer";
  return <RichContent mode={mode} text={text} evidence={final} numberedEvidence={reference ? undefined : final} reference={reference} streaming={streaming} showSources={showSources} onOpenCitation={onOpenCitation} />;
}
