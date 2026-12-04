import React, { useEffect, useState } from 'react';
import { Input, Modal } from 'antd';
import { ENVIRONMENT_NAME_MAX_LENGTH, validateEnvironmentName } from './environmentsModel';

export interface NewEnvironment {
  name: string;
  description: string;
}

interface AddEnvironmentModalProps {
  open: boolean;
  existingNames: string[];
  onCancel: () => void;
  onAdd: (environment: NewEnvironment) => Promise<void>;
}

// Name + optional description. The name is checked as you type once you've tried to submit; Enter in the name submits.
export function AddEnvironmentModal({ open, existingNames, onCancel, onAdd }: AddEnvironmentModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (!open) return;

    setName('');
    setDescription('');
    setAttempted(false);
  }, [open]);

  const error = validateEnvironmentName(name, existingNames);
  const visibleError = attempted || name.trim() ? error : null;

  const submit = async () => {
    setAttempted(true);
    if (error || adding) return;

    setAdding(true);
    try {
      await onAdd({ name: name.trim(), description: description.trim() });
    } finally {
      setAdding(false);
    }
  };

  const footer = <AddEnvironmentFooter adding={adding} onCancel={onCancel} onSubmit={submit} />;

  return (
    <Modal title="Add Environment" open={open} onCancel={adding ? undefined : onCancel} footer={footer} width={520} destroyOnHidden centered>
      <div className="space-y-4 pt-2">
        <EnvironmentNameField value={name} error={visibleError} onChange={setName} onSubmit={submit} />
        <EnvironmentDescriptionField value={description} onChange={setDescription} />
      </div>
    </Modal>
  );
}

function EnvironmentNameField({ value, error, onChange, onSubmit }: { value: string; error: string | null; onChange: (value: string) => void; onSubmit: () => void }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-1 text-[13px] font-medium text-[#3f3f46]">
        <label htmlFor="environment-name">Name</label>
        <span className="text-[#d92d20] font-semibold" aria-hidden="true">*</span>
      </div>
      <Input id="environment-name" autoFocus value={value} maxLength={ENVIRONMENT_NAME_MAX_LENGTH + 1} status={error ? 'error' : undefined} placeholder="e.g. Development, Test, Production" onChange={(event) => onChange(event.target.value)} onPressEnter={onSubmit} aria-invalid={Boolean(error)} aria-describedby="environment-name-help" />
      <div id="environment-name-help" className={`mt-1.5 text-[12px] ${error ? 'font-medium text-[#d92d20]' : 'text-[#71717a]'}`}>
        {error ?? 'A short, unique name. It shows on the dashboard and in every deployment to this environment.'}
      </div>
    </div>
  );
}

function EnvironmentDescriptionField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div>
      <label htmlFor="environment-description" className="mb-1 block text-[13px] font-medium text-slate-700">Description <span className="font-normal text-slate-400">(optional)</span></label>
      <Input.TextArea id="environment-description" value={value} autoSize={{ minRows: 2, maxRows: 6 }} placeholder="What this environment is for" onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}

function AddEnvironmentFooter({ adding, onCancel, onSubmit }: { adding: boolean; onCancel: () => void; onSubmit: () => void }) {
  return (
    <div className="flex justify-end gap-2">
      <button type="button" className="sq-btn sq-btn-neutral" disabled={adding} onClick={onCancel}>Cancel</button>
      <button type="button" className={`sq-btn sq-btn-primary ${adding ? 'is-loading' : ''}`} aria-busy={adding} disabled={adding} onClick={onSubmit}>
        {adding ? <span className="sq-btn-spinner" aria-hidden /> : null}
        {adding ? 'Adding…' : 'Add Environment'}
      </button>
    </div>
  );
}
