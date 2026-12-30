import { Alert } from 'antd';
import { BookOpen } from 'lucide-react';
import { useImperativeHandle, type Ref } from 'react';
import { useSetState } from 'react-use';
import { TextComposer } from '../../components/text-composer';
import { ResultLoading } from '../../components/loading-indicator';
import { useSelectionAssistantFeed } from '../selection-assistant/use-selection-assistant-feed';
import { readLearningResult, readLessonPreview } from './learning-result';
import { LearnResult } from './learn-result';

export interface LearnHandle { submitText: (text: string) => boolean }
interface LearnPanelProps { onEntry: () => void; ref?: Ref<LearnHandle> }
export function LearnPanel({ onEntry, ref }: LearnPanelProps) {
  const feed = useSelectionAssistantFeed(onEntry);
  const [{ text }, setState] = useSetState({ text: '' });
  useImperativeHandle(ref, () => ({ submitText: input => {
    if (!feed.submitText(input)) return false;
    setState({ text: input }); return true;
  } }));
  const busy = feed.isSubmitting || feed.entry?.status === 'loading' || feed.entry?.status === 'streaming';
  const error = feed.connectionError || feed.submissionError || feed.entry?.errorMessage;
  const result = feed.entry?.status === 'streaming' ? readLessonPreview(feed.entry.outputText)
    : feed.entry?.status === 'complete' ? readLearningResult(feed.entry.outputText) : null;
  return <section className="panel" aria-label="Learning">
    <TextComposer layout="toolbar" inlineClear inputPrefix={<BookOpen size={16} />} id="selection-assistant-input" label="Word, phrase or sentence" placeholder="A word, phrase or sentence…"
      value={text} onValueChange={value => setState({ text: value })} onSubmit={() => { feed.submitText(text); }}
      isBusy={busy} onStop={feed.stop} actionLabel="Learn" autoSize={{ minRows: 1, maxRows: 10 }} maxLength={4000} />
    <div className="flex flex-col gap-5 p-5">
      {error ? <Alert type="error" showIcon title={error} /> : result && feed.entry ? <>
        <LearnResult key={feed.entry.id} result={result} entryId={feed.entry.id} input={feed.entry.inputText} imageReady={!!feed.entry.imageScene} />
        {feed.entry.status === 'streaming' && <span role="status" className="text-sm text-(--app-text-secondary)">Writing…</span>}
      </> : busy ? <ResultLoading label="Preparing English learning clues" />
        : feed.entry ? <Alert type="info" title="Submit again to refresh this earlier result with English clues and optional Chinese." />
        : <p className="m-0 text-sm text-(--app-text-secondary)">Explore a word, remember its meaning, or improve a sentence. Chinese stays hidden until you reveal it.</p>}
    </div>
  </section>;
}
