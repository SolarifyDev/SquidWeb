import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Segmented, Tooltip, message } from 'antd';
import {
  CheckOutlined,
  CloseOutlined,
  CopyOutlined,
  ExpandAltOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  InfoCircleOutlined,
  LockOutlined,
} from '@ant-design/icons';
import { lazyDialog } from 'components/ui/lazyDialog';
import { VariableDto } from 'pages/apis/variableSet';
import { ScopeDimension, VariableValueKind, fromValueKind, isMultiline, lineCount, toValueKind } from './variableModel';

export const loadVariableEditorModal = () => import('./VariableEditorModal').then((module) => module.VariableEditorModal);

const VariableEditorModal = lazyDialog(loadVariableEditorModal);

const KIND_OPTIONS = [
  { label: 'Text', value: 'Text' },
  { label: 'Sensitive', value: 'Sensitive' },
];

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

interface PopoverPosition {
  top: number;
  left: number;
  width: number;
}

function firstLine(text: string): string {
  return (text ?? '').replace(/\r\n?/g, '\n').split('\n')[0];
}

function ValueDisplay({
  value,
  kind,
  description,
  placeholder,
}: {
  value: string;
  kind: VariableValueKind;
  description?: string;
  placeholder: string;
}) {
  if (kind === 'Sensitive') {
    return (
      <span className="flex min-w-0 flex-1 items-center gap-1.5 text-slate-500">
        <span className="inline-flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-500">
          <LockOutlined className="text-[11px]" />
        </span>
        {value ? (
          <span className="tracking-[0.22em] text-slate-600">••••••••</span>
        ) : (
          <span className="sq-var-placeholder">{placeholder}</span>
        )}
        {description ? (
          <Tooltip title={description} placement="top">
            <InfoCircleOutlined className="ml-auto flex-shrink-0 text-[12px] text-slate-400" />
          </Tooltip>
        ) : null}
      </span>
    );
  }

  if (!value) {
    return (
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <span className="sq-var-placeholder">{placeholder}</span>
        {description ? (
          <Tooltip title={description} placement="top">
            <InfoCircleOutlined className="ml-auto flex-shrink-0 text-[12px] text-slate-400" />
          </Tooltip>
        ) : null}
      </span>
    );
  }

  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <span className="truncate font-mono text-[13px] text-slate-800">{firstLine(value)}</span>
      {isMultiline(value) && <span className="sq-var-pill">{lineCount(value)} lines</span>}
      {description ? (
        <Tooltip title={description} placement="top">
          <InfoCircleOutlined className="ml-auto flex-shrink-0 text-[12px] text-slate-400" />
        </Tooltip>
      ) : null}
    </span>
  );
}

function computePosition(anchor: HTMLElement): PopoverPosition {
  const rect = anchor.getBoundingClientRect();
  const margin = 12;
  const desiredWidth = Math.max(rect.width + 20, 310);
  const maxWidth = Math.max(260, window.innerWidth - margin * 2);
  const width = Math.min(desiredWidth, maxWidth);

  const rawLeft = rect.left - 10;
  const left = Math.max(margin, Math.min(rawLeft, window.innerWidth - width - margin));

  const estimatedHeight = 104;
  const preferTop = rect.top - 8;
  const overflowsBottom = preferTop + estimatedHeight > window.innerHeight - margin;
  const top = overflowsBottom
    ? Math.max(margin, rect.bottom - estimatedHeight + 6)
    : Math.max(margin, preferTop);

  return { top, left, width };
}

export default function VariableValueCell({
  variable,
  dimensions,
  scopeOptionsLoading,
  nameEditable = true,
  disabled = false,
  placeholder = 'Enter value',
  onPatch,
  onEnter,
}: VariableValueCellProps) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [pos, setPos] = useState<PopoverPosition | null>(null);

  const kind = toValueKind(variable);
  const multiline = isMultiline(variable.value);

  const close = useCallback(() => {
    setActive(false);
    setRevealed(false);
  }, []);

  const syncPosition = useCallback(() => {
    const el = anchorRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    // Close gracefully if the scrolled row completely leaves the viewport.
    if (rect.bottom < 40 || rect.top > window.innerHeight - 20) {
      close();
      return;
    }
    setPos(computePosition(el));
  }, [close]);

  useLayoutEffect(() => {
    if (!active || !anchorRef.current) return;
    setPos(computePosition(anchorRef.current));
  }, [active]);

  useEffect(() => {
    if (!active) return;

    const onMouseDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        !target ||
        anchorRef.current?.contains(target) ||
        popoverRef.current?.contains(target) ||
        target.closest('.ant-select-dropdown, .ant-modal-wrap, .ant-segmented, .ant-tooltip')
      ) {
        return;
      }
      close();
    };

    const onViewportChange = () => {
      window.requestAnimationFrame(syncPosition);
    };

    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [active, close, syncPosition]);

  const openEditor = () => {
    setEditorOpen(true);
    close();
  };

  const activate = () => {
    if (disabled) return;
    if (multiline) return openEditor();
    if (anchorRef.current) {
      setPos(computePosition(anchorRef.current));
    }
    setActive(true);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      close();
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      close();
      onEnter?.();
    }
  };

  // A pasted multi-line value cannot live in a single-line input: preserve it and jump to the full editor.
  const onPaste = (event: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData('text/plain') ?? '';
    if (!isMultiline(pasted)) return;

    event.preventDefault();
    onPatch({ value: pasted });
    openEditor();
  };

  const copyValue = async (event: React.MouseEvent) => {
    event.stopPropagation();
    if (!variable.value || kind === 'Sensitive') return;
    try {
      await navigator.clipboard.writeText(variable.value);
      message.success('Copied value');
    } catch {
      message.error('Copy failed');
    }
  };

  return (
    <div ref={anchorRef} className="relative flex w-full min-w-0 items-center gap-1">
      <button
        type="button"
        disabled={disabled}
        onClick={activate}
        className={`sq-var-value-trigger ${active ? 'opacity-0 pointer-events-none' : ''}`}
      >
        <ValueDisplay
          value={variable.value}
          kind={kind}
          description={variable.description}
          placeholder={placeholder}
        />
      </button>

      {!disabled && !active && kind !== 'Sensitive' && variable.value ? (
        <Tooltip title="Copy value" placement="top" mouseEnterDelay={0.35}>
          <button
            type="button"
            aria-label="Copy value"
            onClick={copyValue}
            className="sq-var-copy-btn flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md border-0 bg-transparent text-slate-400 hover:bg-black/[0.05] hover:text-slate-700 cursor-pointer"
          >
            <CopyOutlined className="text-[12px]" />
          </button>
        </Tooltip>
      ) : null}

      {active && pos && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={popoverRef}
              className="sq-var-popover-portal"
              style={{ top: pos.top, left: pos.left, width: pos.width }}
              role="dialog"
              aria-label="Edit variable value"
            >
              <div className="flex items-center gap-1.5 border-b-2 border-[#0071e3] pb-1.5">
                {kind === 'Sensitive' && (
                  <LockOutlined className="flex-shrink-0 text-[12px] text-[#0071e3]" />
                )}
                <input
                  autoFocus
                  type={kind === 'Sensitive' && !revealed ? 'password' : 'text'}
                  value={variable.value}
                  placeholder={kind === 'Sensitive' ? 'Enter secret value' : placeholder}
                  onChange={(event) => onPatch({ value: event.target.value })}
                  onKeyDown={onKeyDown}
                  onPaste={onPaste}
                  spellCheck={false}
                  className="min-w-0 flex-1 border-0 bg-transparent py-0.5 font-mono text-[13px] text-slate-900 outline-none placeholder:text-slate-400"
                />
                {variable.value ? (
                  <button
                    type="button"
                    className="sq-btn sq-btn-icon !h-6 !w-6 text-slate-400"
                    aria-label="Clear value"
                    title="Clear"
                    onClick={() => onPatch({ value: '' })}
                  >
                    <CloseOutlined className="text-[10px]" />
                  </button>
                ) : null}
                {kind === 'Sensitive' && (
                  <button
                    type="button"
                    className="sq-btn sq-btn-icon !h-6 !w-6"
                    aria-label={revealed ? 'Hide value' : 'Reveal value'}
                    title={revealed ? 'Hide value' : 'Reveal value'}
                    onClick={() => setRevealed((prev) => !prev)}
                  >
                    {revealed ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                  </button>
                )}
              </div>

              <div className="mt-2.5 flex items-center justify-between gap-2 pt-0.5">
                <Segmented
                  size="small"
                  options={KIND_OPTIONS}
                  value={kind}
                  onChange={(next) => onPatch(fromValueKind(next as VariableValueKind))}
                />
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    className="sq-btn sq-btn-quiet sq-btn-sm"
                    onClick={openEditor}
                  >
                    <ExpandAltOutlined className="text-[11px]" />
                    <span>Open editor</span>
                  </button>
                  <button
                    type="button"
                    className="sq-btn sq-btn-secondary sq-btn-sm !px-2"
                    aria-label="Done editing value"
                    title="Done (Enter)"
                    onClick={close}
                  >
                    <CheckOutlined className="text-[11px]" />
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}

      <VariableEditorModal
        open={editorOpen}
        variable={variable}
        dimensions={dimensions}
        scopeOptionsLoading={scopeOptionsLoading}
        nameEditable={nameEditable}
        onClose={() => setEditorOpen(false)}
        onDone={(patch) => {
          onPatch(patch);
          setEditorOpen(false);
        }}
      />
    </div>
  );
}
