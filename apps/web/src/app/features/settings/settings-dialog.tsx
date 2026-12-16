import { Alert, Button, Form, Spin, theme } from 'antd';
import { useEffect, useEffectEvent } from 'react';
import { useSetState } from 'react-use';
import { AnimatedModal } from '../../components/animation/animated-modal';
import { SettingsField } from './settings-field';
import { SettingsLayout } from './settings-layout';
import { useSettingsStore } from './settings-store';
import { useSettingsConfiguration } from './use-settings-configuration';
import { PetSyncPanel } from '../pet/pet-sync-panel';

declare const __CYBERFISH_VERSION__: string;

const settingsSections = [
  { id: 'openai', title: 'OpenAI', keys: ['OPENAI_API_KEY', 'SELECTION_ASSISTANT_MODEL'] },
  { id: 'speech', title: 'Speech', keys: ['SELECTION_SPEAKER_MODEL', 'SELECTION_SPEAKER_VOICE'] },
  { id: 'learning-images', title: 'Learning images', keys: [
    'LEARN_IMAGE_ENABLED', 'LEARN_IMAGE_MODEL', 'LEARN_IMAGE_SIZE', 'LEARN_IMAGE_QUALITY',
    'LEARN_IMAGE_COMPLEXITY', 'LEARN_IMAGE_FRAMES', 'LEARN_IMAGE_FRAME_MS',
  ] },
  { id: 'commands', title: 'Commands', keys: ['XGD_LLM_BASE_URL', 'XGD_LLM_API_KEY'] },
  { id: 'shortcuts', title: 'Keyboard shortcuts', keys: [
    'SELECTION_ASSISTANT_SHORTCUT', 'SELECTION_SPEAKER_SHORTCUT', 'CYBERFISH_PALETTE_SHORTCUT',
  ] },
] as const;

const fieldPresentation: Record<string, { label: string; description: string }> = {
  OPENAI_API_KEY: { label: 'API key', description: 'Shared by Learning and speech unless a connection override is configured.' },
  SELECTION_ASSISTANT_MODEL: { label: 'Text model', description: 'The OpenAI model used for Learning.' },
  SELECTION_SPEAKER_MODEL: { label: 'Speech model', description: 'The OpenAI model used to generate spoken audio.' },
  SELECTION_SPEAKER_VOICE: { label: 'Voice', description: 'The voice used when reading text aloud.' },
  SELECTION_ASSISTANT_SHORTCUT: { label: 'Learning selection shortcut', description: 'Opens a learning result for text selected in another app.' },
  SELECTION_SPEAKER_SHORTCUT: { label: 'Read aloud shortcut', description: 'Reads text selected in another app.' },
  CYBERFISH_PALETTE_SHORTCUT: { label: 'Quick search shortcut', description: 'Opens Quick search from any app. Ctrl+K always works inside CyberFish.' },
};

export const SettingsDialog = () => {
  const { token } = theme.useToken();
  const { isOpen, close } = useSettingsStore();
  const [{ entered, restarting, restartError }, setRestart] = useSetState({ entered: false, restarting: false, restartError: '' });
  // Mount the large form after the entrance, so field layout cannot block its frames.
  const settings = useSettingsConfiguration(isOpen && entered);
  const restart = (window.cyberfishDesktop ?? window.cybercat)?.settings?.restart;
  const saveFromKeyboard = useEffectEvent((event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 's') {
      event.preventDefault();
      if (!event.repeat && !event.isComposing) void settings.save();
    }
  });
  useEffect(() => {
    if (!isOpen) { setRestart({ entered: false, restarting: false, restartError: '' }); return; }
    const listener = (event: KeyboardEvent) => saveFromKeyboard(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [isOpen, setRestart]);
  useEffect(() => {
    if (!restarting) return;
    const timeout = window.setTimeout(() => setRestart({ restarting: false,
      restartError: 'CyberFish did not restart. You can try again or close and reopen the app to apply settings.' }), 10000);
    return () => window.clearTimeout(timeout);
  }, [restarting, setRestart]);
  const sections = settingsSections.map((section) => ({
    ...section,
    fields: settings.document?.fields.filter((field) => section.keys.some((key) => key === field.key)) ?? [],
  })).filter((section) => section.fields.length);
  const dismiss = () => { if (!settings.saving && !restarting) close(); };

  return (
    <AnimatedModal open={isOpen} onCancel={dismiss} closable={false}
      title={
        <span className="flex flex-wrap items-baseline justify-between gap-x-5">
          Settings
          <span className="select-text text-sm font-normal" style={{ color: token.colorTextSecondary }}>
            CyberFish v{__CYBERFISH_VERSION__}
          </span>
        </span>
      }
      afterOpenChange={(visible) => setRestart({ entered: visible })}
      afterClose={settings.reset}
      width="min(880px, calc(100vw - 40px))"
      style={{ top: 20, paddingBottom: 0, maxWidth: 'calc(100vw - 40px)' }}
      styles={{
        container: { padding: 0, borderRadius: token.borderRadiusLG, height: 'min(780px, calc(100dvh - 40px))', display: 'flex', flexDirection: 'column', overflow: 'hidden' },
        header: { margin: 0, padding: 20 },
        body: { flex: 1, minHeight: 0, overflow: 'hidden' },
        footer: { margin: 0, padding: 20 },
      }}
      footer={
        <div className="flex flex-wrap justify-end gap-2.5">
          {settings.document?.restartRequired && restart && (
            <Button className="operation-button" disabled={!entered || settings.dirty || settings.saving} loading={restarting}
              onClick={() => {
                setRestart({ restarting: true, restartError: '' });
                void Promise.resolve().then(restart).then((accepted) => {
                  if (!accepted) throw new Error('Restart was not accepted.');
                }).catch(() => setRestart({ restarting: false, restartError: 'Could not restart CyberFish. Close and reopen the app to apply settings.' }));
              }}>Restart now</Button>
          )}
          <Button className="operation-button" onClick={dismiss} disabled={settings.saving || restarting}>{settings.dirty ? 'Cancel' : 'Close'}</Button>
          <Button className="operation-button" onClick={() => void settings.save()} loading={settings.saving}
            disabled={!entered || !settings.dirty || settings.loading || restarting} aria-keyshortcuts="Control+S Meta+S">Save changes</Button>
        </div>
      }
    >
      <SettingsLayout sections={[
        ...sections.map(({ id, title }) => ({ id, title: id === 'shortcuts' ? 'Shortcuts' : title })),
        { id: 'animations', title: 'Animations' },
      ]}>
        <Form layout="vertical" colon={false} requiredMark={false}
          onFinish={() => void settings.save()} className="settings-form flex flex-col gap-5 text-sm">
          <p className="m-0" style={{ color: token.colorTextSecondary }}>Changes apply after restarting CyberFish.</p>
          {((isOpen && !entered) || settings.loading) && <Spin aria-label="Loading settings" />}
          {(settings.error || restartError) && <Alert type="error" title={settings.error || restartError}
            action={<Button className="operation-button" onClick={settings.reload} disabled={!entered || settings.saving}>Reload settings</Button>} />}
          {settings.document?.restartRequired && <Alert type="success" title={settings.saved ? 'Settings saved. Restart CyberFish to apply them.' : 'Saved changes are waiting for a restart.'} />}
          {sections.map((section) => (
            <section key={section.id} id={`settings-section-${section.id}`}
              aria-labelledby={`settings-group-${section.id}`} className="flex flex-col gap-5">
              <h3 id={`settings-group-${section.id}`} className="m-0 text-base font-semibold">{section.title}</h3>
              <div className="flex flex-col gap-5">
                {section.fields.map((field) => (
                  <SettingsField key={field.key} field={{ ...field, ...fieldPresentation[field.key] }} value={settings.draft[field.key] ?? field.value}
                    cleared={settings.cleared.includes(field.key)} disabled={(isOpen && !entered) || settings.saving || restarting}
                    onChange={(value) => settings.change(field.key, value)} onClear={(clear) => settings.clearSecret(field.key, clear)} />
                ))}
              </div>
            </section>
          ))}
          <section id="settings-section-animations" aria-label="Companion animation updates" className="border-t pt-5"
            style={{ borderColor: token.colorBorderSecondary }}>
            <PetSyncPanel compact />
          </section>
        </Form>
      </SettingsLayout>
    </AnimatedModal>
  );
};
