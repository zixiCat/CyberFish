import { Checkbox, Form, Input, Select, theme } from 'antd';
import { Eye, EyeOff } from 'lucide-react';
import type { ChangeEvent } from 'react';
import type { SettingsField as Field } from './settings-types';

interface SettingsFieldProps {
  field: Field;
  value: string;
  cleared: boolean;
  disabled: boolean;
  onChange: (value: string) => void;
  onClear: (clear: boolean) => void;
}

export const SettingsField = ({ field, value, cleared, disabled, onChange, onClear }: SettingsFieldProps) => {
  const { token } = theme.useToken();
  const id = `setting-${field.key}`;
  const secretName = field.key.endsWith('_BASE_URL') ? 'URL' : 'key';
  const inputProps = {
    id, value, disabled: disabled || cleared,
    onChange: (event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value),
    maxLength: 4096, spellCheck: false, autoComplete: 'off',
    'aria-describedby': field.description ? `${id}-help` : undefined,
  };
  const controlWidth = field.key === 'SELECTION_SPEAKER_VOICE' ? 'max-w-55'
    : field.secret ? 'max-w-110' : 'max-w-80';
  return (
    <Form.Item className="settings-field mb-0!">
      <div className="flex flex-col gap-1.25">
        <label htmlFor={id} className="font-medium">{field.label}</label>
        {field.description && <p id={`${id}-help`} className="m-0 leading-5" style={{ color: token.colorTextSecondary }}>{field.description}</p>}
        <div className={`w-full ${controlWidth}`}>
          {field.secret ? (
            <Input.Password {...inputProps} autoComplete={secretName === 'URL' ? 'off' : 'new-password'}
              placeholder={cleared ? `Saved ${secretName} will be cleared` : field.configured ? `Saved ${secretName} — leave blank to keep` : 'Not configured'}
              iconRender={(visible) => visible
                ? <EyeOff size={16} aria-label={`Hide entered ${secretName}`} />
                : <Eye size={16} aria-label={`Show entered ${secretName}`} />} />
          ) : field.options ? <Select id={id} aria-label={field.label} className="w-full" value={value || field.placeholder}
            disabled={disabled} options={field.options} onChange={onChange} /> : <Input {...inputProps} placeholder={field.placeholder} />}
        </div>
        {field.secret && field.configured && (
          <Checkbox checked={cleared} disabled={disabled} aria-label={`Clear saved ${field.label}`}
            onChange={(event) => onClear(event.target.checked)}>
            Clear saved {secretName}
          </Checkbox>
        )}
      </div>
    </Form.Item>
  );
};
