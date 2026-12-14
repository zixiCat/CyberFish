import { Button, message } from 'antd';
import { Copy } from 'lucide-react';
import { useId } from 'react';
import { useSetState } from 'react-use';
import type { LearningResult } from './learning-result';
import { MemoryGif } from './memory-gif';
import { useSpeechPlayback } from '../speech/use-speech-playback';
import { SpeechPlaybackButton } from '../speech/speech-playback-button';

interface LearnResultProps { result: LearningResult; entryId: string; input: string }
export function LearnResult({ result, entryId, input }: LearnResultProps) {
  const [{ revealed }, setState] = useSetState({ revealed: false });
  const chineseId = useId();
  const [feedback, holder] = message.useMessage();
  const spoken = result.kind === 'word' ? result.headword : result.suggestion;
  const audio = useSpeechPlayback(entryId, error => { void feedback.error(error); }, spoken);
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); void feedback.success('Copied to clipboard'); }
    catch { void feedback.error('Could not copy to clipboard'); }
  };
  const row = (label: string, text: string) => <div key={label} className="flex items-start gap-2.5">
    <div className="min-w-0 flex-1"><span className="font-medium">{label}: </span><span className="whitespace-pre-wrap wrap-anywhere">{text}</span></div>
    <Button type="text" size="small" className="shrink-0" aria-label={`Copy ${label.toLowerCase()}`} icon={<Copy size={14} />} onClick={() => void copy(text)} />
  </div>;
  return (
    <article className="flex flex-col gap-5 text-sm" aria-label="Learning result">
      {holder}
      <div className="flex min-w-0 flex-col gap-2.5">
        <h2 className="m-0 text-xl font-semibold wrap-anywhere">{result.headword}</h2>
        <div className="flex flex-wrap items-center gap-2.5">
          <SpeechPlaybackButton active={audio.activeText === spoken} loading={audio.loading} label={`Read ${result.headword} aloud`} onClick={() => audio.speak(spoken)} />
          {result.ipa && <><span>{result.ipa}</span><Button type="text" size="small" aria-label="Copy IPA" icon={<Copy size={14} />} onClick={() => void copy(result.ipa!)} /></>}
        </div>
        {!/\p{Script=Han}/u.test(input) && row('Original', input)}
        {row('Corrected', result.correction || 'No correction needed.')}
        {row('Suggestion', result.suggestion)}
        {row('Casual', result.casual)}
        {result.similar.length > 0 && row('Similar', result.similar.join(' · '))}
        {row('Simple', result.simple)}
        {row('Explanation', result.explanation)}
      </div>
      <section className="flex flex-col gap-2.5 border-t border-(--app-border) pt-5" aria-label="Memory clues">
        {result.kind === 'word' && <div className="flex items-start gap-2.5">
          <div className="min-w-0 flex-1" aria-label="Etymology">
            <h3 className="m-0 mb-1.25 text-sm font-medium">Etymology</h3>
            {result.wordParts?.kind === 'mnemonic' && <span>Spelling aid: </span>}
            {result.wordParts?.kind === 'morphology' && <span>Formation: </span>}
            {result.wordParts ? result.wordParts.parts.map((part, index) => <span key={index} className="inline-block max-w-full align-top wrap-anywhere">
              {index > 0 && <span className="mx-1.25">+</span>}
              <strong>{part.chunk}</strong> ({part.meaning})
            </span>) : <span>No established origin supplied; use the usage pattern below.</span>}
            {result.wordParts?.origin && <p className="m-0 mt-1.25 leading-6">{result.wordParts.origin}</p>}
          </div>
          {result.wordParts && <Button type="text" size="small" className="shrink-0" aria-label="Copy etymology" icon={<Copy size={14} />}
            onClick={() => void copy([result.wordParts!.parts.map(part => `${part.chunk} (${part.meaning})`).join(' + '), result.wordParts!.origin].filter(Boolean).join('\n'))} />}
        </div>}
        {result.remember && result.remember.length > 0 && <div className="flex items-start gap-2.5">
          <section className="min-w-0 flex-1" aria-label="How to remember">
            <h3 className="m-0 text-sm font-medium">How to remember</h3>
            <ul className="m-0 mt-1.25 list-disc space-y-1.25 pl-5 leading-6">{result.remember.map((tip, index) => <li key={index} className="wrap-anywhere">{tip}</li>)}</ul>
          </section>
          <Button type="text" size="small" className="shrink-0" aria-label="Copy recall tips" icon={<Copy size={14} />} onClick={() => void copy(result.remember!.join('\n'))} />
        </div>}
        <div className="flex items-start gap-2.5">
          <section className="min-w-0 flex-1" aria-label="Everyday examples">
            <h3 className="m-0 text-sm font-medium">Everyday examples</h3>
            <ul className="m-0 mt-1.25 list-disc space-y-1.25 pl-5 leading-6">
              {result.examples.map((example, index) => <li key={index} className="wrap-anywhere">{example}</li>)}
            </ul>
          </section>
          <Button type="text" size="small" className="shrink-0" aria-label="Copy everyday examples" icon={<Copy size={14} />}
            onClick={() => void copy(result.examples.join('\n'))} />
        </div>
        {row('Contrast', result.contrast)}
      </section>
      <div className="flex flex-col items-start gap-2.5">
        <Button aria-expanded={revealed} aria-controls={chineseId} onClick={() => setState({ revealed: !revealed })}>
          {revealed ? 'Hide Chinese' : 'Reveal Chinese'}</Button>
        <div id={chineseId} hidden={!revealed} className="w-full">{revealed && <section lang="zh-Hans" className="flex w-full flex-col gap-2.5 rounded-lg bg-(--app-code-bg) p-5" aria-label="Chinese meaning and explanation">
          {row('Meaning', result.chinese.meaning)}{row('Explanation', result.chinese.explanation)}
        </section>}</div>
      </div>
      {result.kind === 'word' && <MemoryGif entryId={entryId} word={result.headword} />}
    </article>
  );
}
