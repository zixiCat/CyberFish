import { Alert, Button, Input, theme, type InputRef } from 'antd';
import { CornerDownLeft, Search } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, type CSSProperties, type KeyboardEvent } from 'react';
import { useSetState } from 'react-use';
import type { CommandDefinition } from '../commands/types';
import { buildQuickAccessResults, type QuickAccessAction } from './quick-access-results';
import { useQuickAccessStore } from './quick-access-store';
import { useQuickAccessShortcuts } from './use-quick-access-shortcuts';
import { AnimatedList } from '../../components/animation/animated-list';
import { AnimatedModal } from '../../components/animation/animated-modal';

interface QuickAccessPaletteProps {
  commands: CommandDefinition[];
  isLoadingCommands: boolean;
  isRunning: boolean;
  onAction: (action: QuickAccessAction) => boolean;
  onAfterClose: () => void;
}

export const QuickAccessPalette = ({ commands, isLoadingCommands, isRunning, onAction, onAfterClose }: QuickAccessPaletteProps) => {
  const { token } = theme.useToken();
  const isOpen = useQuickAccessStore((state) => state.isOpen);
  const query = useQuickAccessStore((state) => state.query);
  const close = useQuickAccessStore((state) => state.close);
  const setQuery = useQuickAccessStore((state) => state.setQuery);
  const [{ activeId, error }, setState] = useSetState({ activeId: '', error: '' });
  const inputRef = useRef<InputRef>(null);
  const activated = useRef(false);
  const listId = useId();
  const results = useMemo(() => buildQuickAccessResults(query, commands, isRunning), [query, commands, isRunning]);
  const activeIndex = results.findIndex((result) => result.id === activeId && !result.disabled);
  const selectedIndex = activeIndex < 0 ? results.findIndex((result) => !result.disabled) : activeIndex;
  const optionId = (index: number) => `${listId}-${index}`;
  const selectedOptionId = selectedIndex < 0 ? undefined : optionId(selectedIndex);
  useQuickAccessShortcuts();

  useEffect(() => {
    if (isOpen) activated.current = false;
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && selectedOptionId) document.getElementById(selectedOptionId)?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, selectedOptionId, query]);

  const activate = (index: number) => {
    const result = results[index];
    if (!isOpen || !result || result.disabled || activated.current) return;
    if (onAction(result.action)) {
      activated.current = true;
      setState({ error: '', activeId: result.id });
      close();
    } else {
      setState({ error: 'This action is still running. Try again when it finishes.' });
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const available = results.flatMap((result, index) => result.disabled ? [] : [index]);
      const current = available.indexOf(selectedIndex);
      const next = available[(current + (event.key === 'ArrowDown' ? 1 : -1) + available.length) % available.length];
      if (next !== undefined) setState({ activeId: results[next].id });
    } else if (event.key === 'Enter') {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      if (!event.repeat) activate(selectedIndex);
    }
  };

  const variables = {
    '--quick-access-border': token.colorBorderSecondary,
    '--quick-access-muted': token.colorTextSecondary,
    '--quick-access-indicator': token.colorPrimaryText,
    '--quick-access-brand': token.colorPrimaryText,
  } as CSSProperties;

  return (
    <AnimatedModal
      open={isOpen}
      onCancel={close}
      onOpenStart={() => inputRef.current?.focus({ cursor: 'all' })}
      afterClose={() => { setState({ error: '' }); onAfterClose(); }}
      afterOpenChange={(open) => {
        if (open) {
          activated.current = false;
          if (selectedOptionId) document.getElementById(selectedOptionId)?.scrollIntoView({ block: 'nearest' });
        }
      }}
      title={<span className="sr-only">Search CyberFish</span>}
      mask={{ blur: false, closable: true }}
      classNames={{ header: 'sr-only', mask: 'bg-transparent!' }}
      styles={{ container: { padding: 0, borderRadius: token.borderRadiusLG, overflow: 'hidden' } }}
      style={{ top: 'min(12vh, 90px)' }}
      width={560}
      closable={false}
      footer={null}
    >
      <div style={variables} className="text-sm">
        <div className="flex items-center gap-2.5 border-b border-(--quick-access-border) px-3.75 py-2.5">
          <Search size={16} aria-hidden="true" className="shrink-0 text-(--quick-access-muted)" />
          <Input
            id="quick-access-search"
            ref={inputRef}
            variant="borderless"
            classNames={{ root: 'min-w-0 flex-1 rounded-none! p-0!', input: 'text-sm!' }}
            value={query}
            maxLength={4000}
            placeholder="Search CyberFish or type text…"
            aria-label="Search CyberFish or type text"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={isOpen}
            aria-controls={listId}
            aria-activedescendant={selectedOptionId}
            autoComplete="off"
            suffix={
              <Button
                aria-label="Clear search"
                className={`operation-button ${query ? '' : 'invisible'}`}
                tabIndex={query ? 0 : -1}
                disabled={!query}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setQuery('');
                  setState({ activeId: '', error: '' });
                  inputRef.current?.focus();
                }}
              >
                Clear search
              </Button>
            }
            onChange={(event) => { setQuery(event.target.value); setState({ activeId: '', error: '' }); }}
            onKeyDown={handleKeyDown}
          />
        </div>
        <AnimatedList
          id={listId}
          role="listbox"
          aria-label="Tools, commands, and text actions"
          activeKey={selectedOptionId ?? null}
          activeSelector='[role="option"][aria-selected="true"]'
          selectionStyle={{ backgroundColor: token.colorPrimaryBg }}
          selectionContent={
            <>
              <span className="absolute top-2.5 bottom-2.5 left-0 w-0.75 rounded bg-(--quick-access-indicator)" />
              <CornerDownLeft size={16} className="absolute top-1/2 right-2.5 -translate-y-1/2 text-(--quick-access-brand)" />
            </>
          }
          className="max-h-[min(50dvh,360px)] overflow-y-auto p-1.25"
        >
          {results.map((result, index) => {
            const selected = index === selectedIndex;
            return (
              <div key={result.id}>
                {results[index - 1]?.group !== result.group && (
                  <div role="presentation" className="px-2.5 py-1.25 text-(--quick-access-muted)">{result.group}</div>
                )}
                <Button
                  type="text"
                  block
                  id={optionId(index)}
                  role="option"
                  tabIndex={-1}
                  aria-selected={selected}
                  aria-label={`${result.action.kind === 'command' ? 'Run command: ' : ''}${result.title}. ${result.description}`}
                  disabled={result.disabled || !isOpen}
                  className="relative z-10 h-auto! whitespace-normal! bg-transparent! px-2.5! py-1.25! text-left! transition-none! aria-selected:text-(--quick-access-brand)!"
                  onMouseMove={() => { if (!selected) setState({ activeId: result.id }); }}
                  onClick={() => activate(index)}
                >
                  <span className="flex w-full min-w-0 items-center gap-2.5">
                    <span className="flex min-w-0 flex-1 flex-col leading-5">
                      <span className="font-medium wrap-anywhere">{result.title}</span>
                      <span className="truncate text-(--quick-access-muted)">{result.description}</span>
                    </span>
                    <span aria-hidden="true" className="w-4 shrink-0" />
                  </span>
                </Button>
              </div>
            );
          })}
          {isLoadingCommands && query.trim() && <p role="status" className="m-0 px-2.5 py-2.5 text-(--quick-access-muted)">Loading saved commands…</p>}
        </AnimatedList>
        {error && <div className="px-3.75 pb-2.5"><Alert type="info" showIcon title={error} /></div>}
      </div>
    </AnimatedModal>
  );
};
