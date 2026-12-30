import { Button, message } from 'antd';
import { useId } from 'react';
import { useSetState } from 'react-use';
import type { LearningResult, LessonPreview } from './learning-result';
import { displayMnemonic, partNames } from './word-parts';
import { readVerbForms } from '../../../../../../shared/learning/verb-forms.cjs';
import { MemoryGif } from './memory-gif';
import { attachCopyHighlight } from './copy-highlight';
import { copyValue, useResultCopy } from './use-result-copy';
import { useSpeechPlayback } from '../speech/use-speech-playback';
import { SpeechPlaybackButton } from '../speech/speech-playback-button';

interface LearnResultProps { result: LearningResult | LessonPreview; entryId: string; input: string; imageReady?: boolean }
export function LearnResult({ result, entryId, input, imageReady }: LearnResultProps) {
  const [{ revealed }, setState] = useSetState({ revealed: false });
  const chineseId = useId();
  const [feedback, holder] = message.useMessage();
  const complete = 'chinese' in result;
  const vocabulary = result.kind === 'word' || result.kind === 'phrase';
  const showPronunciation = result.kind !== 'sentence';
  const spoken = vocabulary ? result.headword : result.suggestion;
  const audio = useSpeechPlayback(entryId, error => { void feedback.error(error); }, complete && showPronunciation ? spoken : undefined);
  const copyText = useResultCopy(async text => {
    try { await navigator.clipboard.writeText(text); void feedback.success('Copied to clipboard'); }
    catch { void feedback.error('Could not copy to clipboard'); }
  });
  const examples = vocabulary && result.examples.length > 0
    ? copyText('examples', result.examples.join('\n')) : null;
  const mnemonic = displayMnemonic(result);
  const verbForms = readVerbForms(result.kind, result.partsOfSpeech, result.verbForms);
  const breakdown = mnemonic && copyText('mnemonic', mnemonic.text);
  const field = (label: string, text: string, copyLabel = label.toLowerCase()) => text &&
    <span {...copyText(copyLabel, text)}>
      <span className="font-medium">{label}: </span>
      <span {...copyValue} className="whitespace-pre-wrap">{text}</span>
    </span>;
  const row = (label: string, text: string) => text && <div key={label}>{field(label, text)}</div>;
  return (
    <article className="relative isolate flex flex-col gap-5 text-sm" aria-label="Learning result">
      <div ref={attachCopyHighlight} aria-hidden="true" className="pointer-events-none absolute inset-0 z-1 overflow-clip opacity-0" />
      {holder}
      <div className="flex min-w-0 flex-col gap-2.5">
        <h2 className="m-0 text-xl font-semibold wrap-anywhere">{result.headword}</h2>
        {showPronunciation && <div className="flex flex-wrap items-center gap-2.5">
          {result.partsOfSpeech.map(part => (
            <span key={part} className="rounded-sm bg-(--app-code-bg) px-1.25 text-sm font-medium">
              <span {...copyText('part of speech', part)} aria-label={partNames[part]}>
                <span {...copyValue}>{part}</span>
              </span>
            </span>
          ))}
          {complete && <SpeechPlaybackButton active={audio.activeText === spoken} loading={audio.loading} label={`Read ${result.headword} aloud`} onClick={() => audio.speak(spoken)} />}
          {result.ipa && <span {...copyText('IPA', result.ipa)}><span {...copyValue}>{result.ipa}</span></span>}
          {verbForms && <span className="min-w-0 max-w-full wrap-anywhere">
            {field('Past', verbForms.pastTense.join(' / '), 'past tense')}
            {verbForms.pastTense.length > 0 && verbForms.pastParticiple.length > 0 && <span aria-hidden="true">{' · '}</span>}
            {field('Past participle', verbForms.pastParticiple.join(' / '))}
          </span>}
        </div>}
        {!/\p{Script=Han}/u.test(input) && row('Original', input)}
        {row('Corrected', result.correction ?? 'No correction needed.')}
        {row('Suggestion', result.suggestion)}
        {row('Casual', result.casual)}
        {result.similar.length > 0 && row('Similar', result.similar.join(' · '))}
        {row('Simple', result.simple)}
        {row('Explanation', result.explanation)}
        {mnemonic && <div aria-label="Mnemonic">
          <span {...breakdown}>
            <span className="font-medium">{'Mnemonic: '}</span>
            <span {...copyValue}>
              {mnemonic.prefix}
              {mnemonic.parts.map((part, index) => <span key={index}>
                {index > 0 && <> <span>+</span>&nbsp;</>}
                <strong>{part.chunk}</strong>&nbsp;({part.meaning})
              </span>)}
              {mnemonic.suffix}
            </span>
          </span>
        </div>}
        {examples && <section aria-label="Examples" data-copy-group>
          <h3 className="m-0 text-sm font-medium"><span {...examples}>Examples</span></h3>
          <ul className="m-0 mt-1.25 list-disc space-y-1.25 pl-5 leading-6">
            {result.examples.map((example, index) => <li key={index}>
              <span {...examples} tabIndex={-1}><span {...copyValue}>{example}</span></span>
            </li>)}
          </ul>
        </section>}
      </div>
      {complete && <div className="flex flex-col items-start gap-2.5">
        <Button aria-expanded={revealed} aria-controls={chineseId} onClick={() => setState({ revealed: !revealed })}>
          {revealed ? 'Hide Chinese' : 'Reveal Chinese'}</Button>
        <div id={chineseId} hidden={!revealed} className="w-full">{revealed && <section lang="zh-Hans" className="flex w-full flex-col gap-2.5 rounded-lg bg-(--app-code-bg) p-5" aria-label="Chinese meaning and explanation">
          {row('Meaning', result.chinese.meaning)}{row('Explanation', result.chinese.explanation)}
        </section>}</div>
      </div>}
      {(complete || imageReady) && vocabulary && <MemoryGif entryId={entryId} word={result.headword} />}
    </article>
  );
}
