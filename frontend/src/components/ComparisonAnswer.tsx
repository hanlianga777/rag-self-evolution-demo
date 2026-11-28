import { StructuredAnswer } from './StructuredAnswer';
import { answerSources, savedAnswerDisplay } from './RichContent';
import { finalEvidence, type Point } from './comparisonData';
import type { Citation } from '../types';

export { citationText, readableSourceName } from './StructuredAnswer';

function comparisonAnswerData(row: any) {
  const final = finalEvidence(row), trace = row.programmatic_metrics?.retrieval_trace;
  return {
    text: row.model_answer || '—',
    evidence: [...(final || []), ...(row.retrieved_chunks || []), ...(trace?.candidates || []), ...(trace?.reranked || [])],
    numberedEvidence: final,
  };
}

export function comparisonSources(row: any) {
  const {text, evidence, numberedEvidence} = comparisonAnswerData(row);
  return answerSources(savedAnswerDisplay(text, evidence, numberedEvidence).sources);
}

export function ComparisonAnswer({ row, points, side, onOpenCitation, aligned = false }: {
  row: any;
  points: Point[];
  aligned?: boolean;
  side: 'before' | 'after';
  onOpenCitation?: (citation: Citation) => void;
}) {
  return <StructuredAnswer
    {...comparisonAnswerData(row)}
    scroll={aligned}
    showSources={!aligned}
    points={points}
    side={side}
    onOpenCitation={onOpenCitation}
  />;
}
