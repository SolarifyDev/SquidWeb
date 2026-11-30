import React, { useEffect, useRef, useState } from 'react';
import { Input, Modal, message } from 'antd';
import type { InputRef } from 'antd';
import { createProjectGroup, type ProjectGroupDto } from 'pages/apis/projectGroup';
import { apiErrorMessage } from 'utils/apiErrors';
import { useFocusWhenOpen } from 'components/useFocusWhenOpen';

interface AddProjectGroupModalProps {
  open: boolean;
  spaceId: number;
  existingNames: string[];
  onClose: () => void;
  onCreated: (group: ProjectGroupDto) => void;
}

function groupNameProblem(name: string, existingNames: string[]): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'Give the group a name.';
  if (existingNames.some((existing) => existing.toLowerCase() === trimmed.toLowerCase())) return `A group named “${trimmed}” already exists.`;
  return null;
}

export function AddProjectGroupModal({ open, spaceId, existingNames, onClose, onCreated }: AddProjectGroupModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const nameRef = useRef<InputRef>(null);
  useFocusWhenOpen(nameRef, open);

  useEffect(() => {
    if (open) { setName(''); setDescription(''); }
  }, [open]);

  const problem = groupNameProblem(name, existingNames);

  const submit = async () => {
    if (problem || saving) return;

    setSaving(true);
    try {
      onCreated(await createProjectGroup({ projectGroup: { id: 0, name: name.trim(), description: description.trim(), spaceId, slug: '' } }));
    } catch (error) {
      message.error(apiErrorMessage(error, 'Could not create the project group'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} title="Add Project Group" footer={null} width={480} centered destroyOnHidden maskClosable={!saving} onCancel={() => { if (!saving) onClose(); }}>
      <p className="m-0 mb-4 text-[13px] text-slate-500">Groups keep related projects together on this page, for example by team or product.</p>

      <label className="block">
        <span className="mb-1.5 block text-[13px] font-medium text-slate-700">Name</span>
        <Input ref={nameRef} size="large" placeholder="For example Payments" value={name} status={name && problem ? 'error' : undefined} onChange={(event) => setName(event.target.value)} onPressEnter={() => void submit()} />
        {name && problem ? <span className="mt-1 block text-[12.5px] text-rose-600">{problem}</span> : null}
      </label>

      <label className="mt-4 block">
        <span className="mb-1.5 block text-[13px] font-medium text-slate-700">Description</span>
        <Input.TextArea autoSize={{ minRows: 2, maxRows: 6 }} placeholder="Optional" value={description} onChange={(event) => setDescription(event.target.value)} />
      </label>

      <div className="mt-6 flex items-center justify-end gap-2">
        <button type="button" className="sq-btn sq-btn-neutral" disabled={saving} onClick={onClose}>Cancel</button>
        <button type="button" className={`sq-btn sq-btn-primary ${saving ? 'is-loading' : ''}`} aria-busy={saving} disabled={Boolean(problem) || saving} onClick={() => void submit()}>
          {saving ? <span className="sq-btn-spinner" aria-hidden /> : null}
          {saving ? 'Creating…' : 'Create Group'}
        </button>
      </div>
    </Modal>
  );
}
