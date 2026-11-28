import { RichContent } from './RichContent';
import type { ComponentProps } from 'react';
export { answerPageLocation, citationText, readableSourceName, type AnswerSource } from './RichContent';

export function StructuredAnswer(props: Omit<ComponentProps<typeof RichContent>, 'mode'>) {
  return <RichContent {...props} mode="answer" />;
}
