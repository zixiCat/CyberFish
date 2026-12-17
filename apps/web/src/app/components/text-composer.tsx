import { Button } from 'antd';
import type { ReactNode } from 'react';
import { LoadingIndicator } from './loading-indicator';
import { SubmitTextArea, textSubmitHint, type SubmitTextAreaProps } from './submit-text-area';

interface TextComposerProps extends Omit<SubmitTextAreaProps, 'variant' | 'className' | 'classNames' | 'submitDisabled' | 'aria-describedby'> {
  id: string;
  label: string;
  actionLabel: string;
  isBusy?: boolean;
  onStop?: () => void;
  className?: string;
  layout?: 'stacked' | 'toolbar';
  inputPrefix?: ReactNode;
}

export const TextComposer = ({
  id, label, actionLabel, onStop, isBusy = false, className = '', layout = 'stacked', inputPrefix,
  value, onValueChange, onSubmit, disabled, readOnly, allowClear, ...textAreaProps
}: TextComposerProps) => {
  const helpId = `${id}-help`;
  const toolbar = layout === 'toolbar';
  const blocked = isBusy || disabled || readOnly || !value.trim();
  const submit = () => { if (!blocked) onSubmit(); };

  return (
    <form
      className={`${toolbar ? 'text-composer-toolbar flex flex-wrap items-start gap-2.5' : 'overflow-hidden rounded-(--app-radius-surface) border border-(--app-border) bg-(--app-surface) focus-within:border-(--app-color-primary-border)'} ${className}`}
      onSubmit={(event) => { event.preventDefault(); submit(); }}
    >
      <label htmlFor={id} className="sr-only">{label}</label>
      <div className={toolbar ? 'relative min-w-0 flex-[1_1_160px]' : 'relative'}>
        {inputPrefix && <span aria-hidden="true" className="pointer-events-none absolute top-2 left-0 text-(--app-text-secondary)">{inputPrefix}</span>}
        <SubmitTextArea
          {...textAreaProps}
          id={id}
          value={value}
          disabled={disabled}
          readOnly={readOnly}
          allowClear={false}
          variant="borderless"
          classNames={toolbar
            ? { textarea: `px-0! py-[5px]! ${inputPrefix ? 'pl-[26px]!' : ''}` }
            : { root: 'rounded-none!', textarea: 'px-5! py-2.5!' }}
          aria-describedby={helpId}
          aria-keyshortcuts="Alt+I"
          onSubmit={submit}
          onValueChange={onValueChange}
          submitDisabled={blocked}
        />
      </div>
      <div className={toolbar ? 'ml-auto flex flex-wrap items-center justify-end gap-2.5' : 'flex flex-wrap items-center justify-end gap-5 px-5 py-2.5'}>
        <span id={helpId} className="sr-only">{textSubmitHint}</span>
        {allowClear && value && (
          <Button
            className="operation-button"
            data-shortcut="clear"
            aria-keyshortcuts="Alt+Backspace"
            disabled={isBusy || disabled || readOnly}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              onValueChange('');
              document.getElementById(id)?.focus();
            }}
          >
            Clear text
          </Button>
        )}
        {isBusy && onStop ? (
          <Button htmlType="button" className="operation-button" data-shortcut="stop-learning"
            aria-keyshortcuts="Escape" onClick={event => {
              // The same button becomes a submit button before the native click finishes.
              event.preventDefault();
              onStop();
              document.getElementById(id)?.focus();
            }}>Stop</Button>
        ) : <Button
          type="default"
          htmlType="submit"
          size="middle"
          loading={isBusy ? { icon: <LoadingIndicator size={14} /> } : false}
          disabled={!!blocked}
          className="operation-button"
          data-shortcut="primary"
          aria-keyshortcuts="Enter Alt+Enter"
        >
          {actionLabel}
        </Button>}
      </div>
    </form>
  );
};
