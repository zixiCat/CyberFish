import { Alert } from 'antd';
import { AnimatePresence, motion } from 'motion/react';
import { useImperativeHandle, type Ref } from 'react';
import { useSetState } from 'react-use';
import { SelectionAssistantMarkdown } from './selection-assistant-markdown';
import { useSelectionAssistantFeed } from './use-selection-assistant-feed';
import { SelectionAssistantInput } from './selection-assistant-input';
import { ResultLoading } from '../../components/loading-indicator';

interface SelectionAssistantPanelProps {
  onEntry: () => void;
  ref?: Ref<SelectionAssistantHandle>;
}

export interface SelectionAssistantHandle {
  submitText: (text: string) => boolean;
}

export const SelectionAssistantPanel = ({ onEntry, ref }: SelectionAssistantPanelProps) => {
  const { connectionError, entry, submitText, submissionError, isSubmitting } = useSelectionAssistantFeed(onEntry);
  const [{ text }, setState] = useSetState({ text: '' });
  useImperativeHandle(ref, () => ({
    submitText: (text) => {
      if (!submitText(text)) return false;
      setState({ text });
      return true;
    },
  }));

  return (
    <section className="panel assistant-panel" aria-label="Selection Assistant">
      <div className="assistant-content">
        <SelectionAssistantInput
          isBusy={isSubmitting || entry?.status === 'loading' || entry?.status === 'streaming'}
          error={submissionError}
          onSubmit={submitText}
          text={text}
          onTextChange={(text) => setState({ text })}
        />
        <AnimatePresence mode="wait">
          {connectionError ? (
            <motion.div
              key="connection-error"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
            >
              <Alert type="error" showIcon message={connectionError} />
            </motion.div>
          ) : entry ? (
              <motion.div
                key={entry.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
                className="assistant-entry"
              >
                {entry.status === 'loading' || (entry.status === 'streaming' && !entry.outputText) ? (
                  <ResultLoading label="Generating assistant response" />
                ) : entry.errorMessage ? (
                  <Alert type="error" showIcon message={entry.errorMessage} />
                ) : (
                  <div className="assistant-result" aria-busy={entry.status === 'streaming'}>
                    <div className="selection-assistant-markdown">
                      <SelectionAssistantMarkdown
                        outputText={entry.outputText}
                        copyEnabled={entry.status === 'complete'}
                      />
                      {entry.status === 'streaming' ? (
                        <motion.span
                          aria-hidden="true"
                          animate={{ opacity: [0.2, 1, 0.2] }}
                          transition={{ duration: 0.8, repeat: Infinity }}
                          className="streaming-caret"
                        />
                      ) : null}
                    </div>
                  </div>
                )}
              </motion.div>
          ) : (
            <motion.div
              key="empty"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="assistant-empty"
            >
              <div>
                <p className="assistant-empty-title">Ready when you are</p>
                <p>Type or paste text above to get started.</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
};
