import React, { useEffect, useRef, useState } from 'react';
import { Segmented } from 'antd';
import { EyeInvisibleOutlined, EyeOutlined, LockOutlined } from '@ant-design/icons';
import { VariableDto } from 'pages/apis/variableSet';
import { VariableEditorModal } from './VariableEditorModal';
import { ScopeDimension, VariableValueKind, fromValueKind, isMultiline, lineCount, toValueKind } from './variableModel';

const KIND_OPTIONS = [{ label: 'Text', value: 'Text' }, { label: 'Sensitive', value: 'Sensitive' }];

interface VariableValueCellProps {
  variable: Pick<VariableDto, 'id' | 'name' | 'value' | 'description' | 'type' | 'isSensitive' | 'scopes'>;
  dimensions: ScopeDimension[];
  scopeOptionsLoading: boolean;
  nameEditable?: boolean;
  disabled?: boolean;
  placeholder?: string;
  onPatch: (patch: Partial<VariableDto>) => void;
  onEnter?: () => void;
}

function firstLine(text: string): string {
  return (text ?? '').replace(/\r\n?/g, '\n').split('\n')[0];
}

function ValueDisplay({ value, kind, placeholder }: { value: string; kind: VariableValueKind; placeholder: string }) {
  if (kind === 'Sensitive') {
    return <span className="flex items-center gap-1.5 text-slate-500"><LockOutlined className="text-[11px]" />{value ? <span className="tracking-[0.2em]">••••••••</span> : <span className="sq-var-placeholder">{placeholder}</span>}</span>;
  }

  if (!value) return <span className="sq-var-placeholder">{placeholder}</span>;

  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="truncate font-mono text-[13px] text-slate-800">{firstLine(value)}</span>
      {isMultiline(value) && <span className="sq-var-pill">{lineCount(value)} lines</span>}
    </span>
  );
}

function useOutsideDismiss(active: boolean, ref: React.RefObject<HTMLElement>, onDismiss: () => void) {
  useEffect(() => {
    if (!active) return;

    const onMouseDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target || ref.current?.contains(target) || target.closest('.ant-select-dropdown, .ant-modal-wrap, .ant-segmented')) return;
      onDismiss();
    };

    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
}

export default function VariableValueCell({ variable, dimensions, scopeOptionsLoading, nameEditable = true, disabled = false, placeholder = 'Enter value', onPatch, onEnter }: VariableValueCellProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);

  const kind = toValueKind(variable);
  const multiline = isMultiline(variable.value);

  const close = () => {
    setActive(false);
    setRevealed(false);
  };

  useOutsideDismiss(active, ref, close);

  const openEditor = () => {
    setEditorOpen(true);
    close();
  };

  const activate = () => {
    if (disabled) return;
    if (multiline) return openEditor();
    setActive(true);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') close();
    if (event.key === 'Enter' && !event.shiftKey) {
      close();
      onEnter?.();
    }
  };

  // A pasted multi-line value cannot live in a single-line input: keep it and move to the full editor.
  const onPaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData('text/plain') ?? '';
    if (!isMultiline(pasted)) return;

    event.preventDefault();
    onPatch({ value: pasted });
    openEditor();
  };

  return (
    <div ref={ref} className="relative w-full min-w-0">
      <button type="button" disabled={disabled} onClick={activate} className={`sq-var-value-trigger ${active ? 'invisible' : ''}`}>
        <ValueDisplay value={variable.value} kind={kind} placeholder={placeholder} />
      </button>

      {active && (
        <div className="sq-var-popover">
          <div className="flex items-center gap-2 border-b-2 border-[#0d80d8] pb-1">
            <input autoFocus type={kind === 'Sensitive' && !revealed ? 'password' : 'text'} value={variable.value} placeholder={placeholder} onChange={(event) => onPatch({ value: event.target.value })} onKeyDown={onKeyDown} onPaste={onPaste} className="min-w-0 flex-1 border-0 bg-transparent py-1 font-mono text-[13px] text-slate-800 outline-none placeholder:text-slate-400" />
            {kind === 'Sensitive' && <button type="button" className="sq-btn sq-btn-icon !h-6 !w-6" aria-label={revealed ? 'Hide value' : 'Reveal value'} onClick={() => setRevealed((prev) => !prev)}>{revealed ? <EyeInvisibleOutlined /> : <EyeOutlined />}</button>}
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-3">
            <Segmented size="small" options={KIND_OPTIONS} value={kind} onChange={(next) => onPatch(fromValueKind(next as VariableValueKind))} />
            <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={openEditor}>Open editor</button>
          </div>
        </div>
      )}

      <VariableEditorModal open={editorOpen} variable={variable} dimensions={dimensions} scopeOptionsLoading={scopeOptionsLoading} nameEditable={nameEditable} onClose={() => setEditorOpen(false)} onDone={(patch) => { onPatch(patch); setEditorOpen(false); }} />
    </div>
  );
}
