import React, { useEffect, useState } from 'react';
import { Input, Modal, Segmented, Select, message } from 'antd';
import { CopyOutlined, EyeInvisibleOutlined, EyeOutlined, FullscreenExitOutlined, FullscreenOutlined } from '@ant-design/icons';
import { VariableDto, VariableScopeDto } from 'pages/apis/variableSet';
import { ScopeIcon } from './ScopeCell';
import { ScopeDimension, VariableValueKind, fromValueKind, lineCount, selectedValuesFor, toValueKind, withDimensionValues } from './variableModel';

export interface VariableEditorDraft {
  name: string;
  value: string;
  description: string;
  kind: VariableValueKind;
  scopes: VariableScopeDto[];
}

interface VariableEditorModalProps {
  open: boolean;
  variable: Pick<VariableDto, 'id' | 'name' | 'value' | 'description' | 'type' | 'isSensitive' | 'scopes'>;
  dimensions: ScopeDimension[];
  scopeOptionsLoading: boolean;
  nameEditable: boolean;
  onClose: () => void;
  onDone: (patch: Partial<VariableDto>) => void;
}

const KIND_OPTIONS = [{ label: 'Text', value: 'Text' }, { label: 'Sensitive', value: 'Sensitive' }];

function toDraft(variable: VariableEditorModalProps['variable']): VariableEditorDraft {
  return { name: variable.name ?? '', value: variable.value ?? '', description: variable.description ?? '', kind: toValueKind(variable), scopes: variable.scopes ?? [] };
}

async function copyToClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    message.success('Copied to clipboard');
  } catch {
    message.error('Copy failed');
  }
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <label className="mb-1.5 block text-xs font-medium text-slate-500">{children}</label>;
}

function ValueEditor({ draft, fullscreen, revealed, onReveal, onChange }: { draft: VariableEditorDraft; fullscreen: boolean; revealed: boolean; onReveal: () => void; onChange: (value: string) => void }) {
  const lines = Array.from({ length: Math.max(1, lineCount(draft.value)) }, (_, index) => index + 1);
  const masked = draft.kind === 'Sensitive' && !revealed;

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white focus-within:border-[#0d80d8]/60 focus-within:ring-2 focus-within:ring-[#0d80d8]/15">
      <div className="flex items-center justify-between border-b border-slate-200 bg-[#fbfaf8] px-3 py-1.5">
        <span className="text-xs text-slate-500">{lines.length} {lines.length === 1 ? 'line' : 'lines'}</span>
        <div className="flex items-center gap-1">
          {draft.kind === 'Sensitive' && <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={onReveal}>{revealed ? <EyeInvisibleOutlined /> : <EyeOutlined />}{revealed ? 'Hide' : 'Reveal'}</button>}
          <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" disabled={masked} onClick={() => copyToClipboard(draft.value)}><CopyOutlined />Copy</button>
        </div>
      </div>

      {masked ? (
        <input type="password" value={draft.value} onChange={(event) => onChange(event.target.value)} placeholder="Enter sensitive value" autoComplete="new-password" className="block w-full border-0 bg-white px-3 py-3 font-mono text-[13.5px] leading-6 text-slate-800 outline-none placeholder:text-slate-400" />
      ) : (
        <div className={`flex ${fullscreen ? 'min-h-[60vh]' : 'min-h-[320px]'}`}>
          <div className="w-11 select-none border-r border-slate-100 bg-slate-50/70 px-2 py-2 text-right font-mono text-xs leading-6 text-slate-400">
            {lines.map((line) => <div key={line}>{line}</div>)}
          </div>
          <textarea value={draft.value} onChange={(event) => onChange(event.target.value)} spellCheck={false} placeholder="Enter value" className="min-h-full flex-1 resize-none border-0 bg-white px-3 py-2 font-mono text-[13.5px] leading-6 text-slate-800 outline-none" />
        </div>
      )}
    </div>
  );
}

export function VariableEditorModal({ open, variable, dimensions, scopeOptionsLoading, nameEditable, onClose, onDone }: VariableEditorModalProps) {
  const [draft, setDraft] = useState<VariableEditorDraft>(() => toDraft(variable));
  const [fullscreen, setFullscreen] = useState(false);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    if (!open) return;

    setDraft(toDraft(variable));
    setRevealed(false);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const patchDraft = (patch: Partial<VariableEditorDraft>) => setDraft((prev) => ({ ...prev, ...patch }));

  const done = () => {
    onDone({ name: draft.name, value: draft.value, description: draft.description, scopes: draft.scopes, ...fromValueKind(draft.kind) });
    setFullscreen(false);
  };

  const footer = (
    <div className="flex items-center justify-end gap-2">
      <button type="button" className="sq-btn sq-btn-neutral" onClick={onClose}>Cancel</button>
      <button type="button" className="sq-btn sq-btn-loud" onClick={done}>Done</button>
    </div>
  );

  const title = (
    <div className="flex items-center justify-between pr-8">
      <span className="text-base font-semibold text-slate-900">Edit variable</span>
      <button type="button" className="sq-btn sq-btn-icon" aria-label={fullscreen ? 'Exit full screen' : 'Enter full screen'} onClick={() => setFullscreen((prev) => !prev)}>{fullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}</button>
    </div>
  );

  return (
    <Modal open={open} onCancel={onClose} destroyOnHidden maskClosable={false} title={title} footer={footer} width={fullscreen ? 'calc(100vw - 24px)' : 1040} style={{ top: fullscreen ? 12 : 40, maxWidth: 'calc(100vw - 24px)' }}>
      <div className="grid grid-cols-1 gap-8 pb-2 pt-3 lg:grid-cols-[280px_minmax(0,1fr)]">
        <div className="space-y-5">
          <div>
            <FieldLabel>Name</FieldLabel>
            <Input value={draft.name} disabled={!nameEditable} onChange={(event) => patchDraft({ name: event.target.value })} className="font-mono" />
          </div>

          <div>
            <FieldLabel>Type</FieldLabel>
            <Segmented block options={KIND_OPTIONS} value={draft.kind} onChange={(kind) => patchDraft({ kind: kind as VariableValueKind })} />
          </div>

          <div>
            <FieldLabel>Description</FieldLabel>
            <Input.TextArea value={draft.description} onChange={(event) => patchDraft({ description: event.target.value })} autoSize={{ minRows: 2, maxRows: 5 }} placeholder="What is this variable for?" />
          </div>

          <div className="space-y-3 border-t border-slate-100 pt-4">
            <div className="text-[13px] font-semibold text-slate-800">Scope</div>
            {dimensions.map((dimension) => (
              <div key={dimension.type}>
                <FieldLabel><span className="inline-flex items-center gap-1.5"><ScopeIcon type={dimension.type} />{dimension.label}</span></FieldLabel>
                <Select mode="multiple" value={selectedValuesFor(draft.scopes, dimension)} onChange={(values: string[]) => patchDraft({ scopes: withDimensionValues(draft.scopes, dimension, values, variable.id) })} options={dimension.options} loading={scopeOptionsLoading} placeholder={dimension.placeholder} className="w-full" allowClear showSearch optionFilterProp="label" maxTagCount="responsive" />
              </div>
            ))}
          </div>
        </div>

        <div>
          <FieldLabel>Value</FieldLabel>
          <ValueEditor draft={draft} fullscreen={fullscreen} revealed={revealed} onReveal={() => setRevealed((prev) => !prev)} onChange={(value) => patchDraft({ value })} />
        </div>
      </div>
    </Modal>
  );
}
