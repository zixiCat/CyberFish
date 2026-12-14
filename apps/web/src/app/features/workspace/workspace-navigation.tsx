import { ThemeToggle } from '../../components/theme-toggle';
import { QuickAccessTrigger } from '../quick-access/quick-access-trigger';
import { SettingsTrigger } from '../settings/settings-trigger';
import { ShortcutReferenceTrigger } from '../shortcuts/shortcut-reference-trigger';
import { Anchor, theme } from 'antd';
import { AnimatedList } from '../../components/animation/animated-list';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';

const canonicalAnchor = (anchor: string) => ['selection-assistant', 'translation'].includes(anchor) ? 'learn' : anchor;
const getCurrentWorkspace = (href: string) => href ? `#${canonicalAnchor(href.replace(/^#/, ''))}` : '#command-library';

export interface WorkspaceNavigationHandle {
  navigateTo: (anchor: string) => void;
}

interface WorkspaceNavigationProps {
  onNavigate?: (anchor: string) => void;
}

const navigationItems = [
  {
    key: 'learn', href: '#learn', title: <span className="navigation-label">Learning</span>,
  },
  {
    key: 'command-library',
    href: '#command-library',
    title: (
      <span className="navigation-label">
        <span className="sr-only lg:not-sr-only">Command Library</span>
        <span className="lg:hidden" aria-hidden="true">Commands</span>
      </span>
    ),
  },
];
const WORKSPACE_ANCHORS = navigationItems.map(({ key }) => key);

export const WorkspaceNavigation = forwardRef<WorkspaceNavigationHandle, WorkspaceNavigationProps>(
  ({ onNavigate }, ref) => {
  const anchorRef = useRef<HTMLDivElement>(null);
  const { token } = theme.useToken();

  const markCurrentWorkspace = (href: string) => {
    const current = getCurrentWorkspace(href);
    anchorRef.current?.querySelectorAll('a').forEach((link) => {
      if (link.getAttribute('href') === current) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
  };

  const clickAnchor = useCallback(
    (anchor: string) => {
      const link = Array.from(anchorRef.current?.querySelectorAll('a') ?? []).find(
        (element) => element.getAttribute('href') === `#${canonicalAnchor(anchor)}`
      );

      link?.click();
    },
    []
  );

  useImperativeHandle(ref, () => ({
    navigateTo: clickAnchor,
  }));

  useEffect(() => {
    // Anchor does not forward native link accessibility attributes from items.
    WORKSPACE_ANCHORS.forEach((anchor) => {
      const link = anchorRef.current?.querySelector<HTMLAnchorElement>(`a[href="#${anchor}"]`);
      link?.setAttribute('aria-keyshortcuts', anchor === 'learn' ? 'Alt+2 Alt+3' : 'Alt+1');
      link?.removeAttribute('title');
    });
  }, []);

  useEffect(() => {
    const legacy = () => {
      const hash = window.location.hash.slice(1), next = canonicalAnchor(hash);
      if (hash !== next) { window.history.replaceState(null, '', `#${next}`); clickAnchor(next); }
    };
    legacy(); window.addEventListener('hashchange', legacy);
    return () => window.removeEventListener('hashchange', legacy);
  }, [clickAnchor]);

  useEffect(() => {
    const moveWorkspaceTab = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.metaKey) {
        return;
      }

      const directIndex = event.altKey && !event.ctrlKey && !event.shiftKey
        ? ['1', '2', '3'].indexOf(event.key)
        : -1;
      const cycleTabs = event.ctrlKey && !event.altKey && event.key === 'Tab';
      if (directIndex === -1 && !cycleTabs) return;
      event.preventDefault();
      if (event.repeat) return;

      const dialogOpen = Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"], dialog[open]')).some((dialog) => {
        const bounds = dialog.getBoundingClientRect();
        const style = getComputedStyle(dialog);
        return bounds.width > 0 && bounds.height > 0 && style.display !== 'none' && style.visibility !== 'hidden';
      });
      if (dialogOpen) return;

      if (directIndex !== -1) {
        clickAnchor(directIndex === 0 ? 'command-library' : 'learn');
        return;
      }

      const currentAnchor = window.location.hash.slice(1);
      const currentIndex = WORKSPACE_ANCHORS.indexOf(currentAnchor);
      const startIndex = currentIndex === -1 ? WORKSPACE_ANCHORS.indexOf('command-library') : currentIndex;
      const direction = event.shiftKey ? -1 : 1;
      const nextIndex = (startIndex + direction + WORKSPACE_ANCHORS.length) % WORKSPACE_ANCHORS.length;

      clickAnchor(WORKSPACE_ANCHORS[nextIndex]);
    };

    window.addEventListener('keydown', moveWorkspaceTab);

    return () => {
      window.removeEventListener('keydown', moveWorkspaceTab);
    };
  }, [clickAnchor]);

  return (
    <nav className="workspace-navigation" aria-label="CyberFish workspace">
      <div className="mx-auto flex min-h-12.5 w-full max-w-[1600px] items-center gap-2.5">
        <div className="workspace-navigation-inner" ref={anchorRef}>
          <AnimatedList
            activeSelector=".ant-anchor-link-title-active"
            itemSelector=".ant-anchor-link-title"
            selectionStyle={{ backgroundColor: token.colorFill }}
            className="w-max rounded-lg"
          >
            <AnimatedList
              itemSelector=".ant-anchor-link-title"
              followPointer
              highlightMode="hover"
              selectionStyle={{ backgroundColor: token.colorFillTertiary }}
              className="w-max rounded-lg"
            >
              <Anchor
                affix={false}
                direction="horizontal"
                items={navigationItems}
                replace
                offsetTop={70}
                getCurrentAnchor={getCurrentWorkspace}
                onChange={markCurrentWorkspace}
                classNames={{
                  root: 'workspace-anchor m-0! p-0! before:hidden! [&_.ant-anchor]:gap-1.25 [&_.ant-anchor]:p-0!',
                  item: 'p-0!',
                  itemTitle: 'relative z-10 flex! h-8 items-center justify-center rounded-lg px-2.5! py-0! text-sm! font-medium! text-[var(--app-text-secondary)]! transition-none! [&.ant-anchor-link-title-active]:text-[var(--app-text)]! focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--app-color-primary)]',
                  indicator: 'hidden!',
                }}
                onClick={(_, link) => onNavigate?.(link.href.slice(1))}
              />
            </AnimatedList>
          </AnimatedList>
        </div>
        <div role="group" aria-label="Workspace tools" className="flex shrink-0 items-center gap-2.5">
          <QuickAccessTrigger />
          <ThemeToggle />
          <ShortcutReferenceTrigger />
          <SettingsTrigger />
        </div>
      </div>
    </nav>
    );
  }
);
