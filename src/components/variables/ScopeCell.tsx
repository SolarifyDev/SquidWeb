import React from 'react';
import { Popover, Select } from 'antd';
import { useOnDemandOverlay } from 'components/ui/useOnDemandOverlay';
import { VariableScopeDto, VariableScopeType } from 'pages/apis/variableSet';
import { ScopeDimension, ScopeLabelResolver, selectedValuesFor, withDimensionValues } from './variableModel';

const ICON_PATHS: Partial<Record<VariableScopeType, { viewBox: string; d: string }>> = {
  [VariableScopeType.Environment]: { viewBox: '0 0 200 200', d: 'M14 30v35h172V30zm26 26H23V39h17zM14 83v35h95V83zm26 26H23V92h17zM14 134v35h172v-35zm26 26H23v-17h17z' },
  [VariableScopeType.Role]: { viewBox: '0 0 24 24', d: 'M21.41 11.58l-9-9C12.05 2.22 11.55 2 11 2H4c-1.1 0-2 .9-2 2v7c0 .55.22 1.05.59 1.42l9 9c.36.36.86.58 1.41.58.55 0 1.05-.22 1.41-.59l7-7c.37-.36.59-.86.59-1.41 0-.55-.23-1.06-.59-1.42zM5.5 7C4.67 7 4 6.33 4 5.5S4.67 4 5.5 4 7 4.67 7 5.5 6.33 7 5.5 7z' },
  [VariableScopeType.Machine]: { viewBox: '0 0 24 24', d: 'M20 18c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2H4c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2H0v2h24v-2h-4zM4 6h16v10H4V6z' },
  [VariableScopeType.Channel]: { viewBox: '0 0 24 24', d: 'M14 4l2.29 2.29-2.88 2.88 1.42 1.42 2.88-2.88L20 10V4zm-4 0H4v6l2.29-2.29 4.71 4.7V20h2v-8.41l-5.29-5.3z' },
  [VariableScopeType.Action]: { viewBox: '0 0 24 24', d: 'M4 4h7v7H4zm9 0h7v7h-7zM4 13h7v7H4zm11 0h2v3h3v2h-3v3h-2v-3h-3v-2h3z' },
  [VariableScopeType.Process]: { viewBox: '0 0 24 24', d: 'M12 2a10 10 0 100 20 10 10 0 000-20zm-1 14.5v-9l6 4.5-6 4.5z' },
};

export function ScopeIcon({ type }: { type: VariableScopeType }) {
  const icon = ICON_PATHS[type];
  if (!icon) return null;

  return (
    <svg viewBox={icon.viewBox} width="11" height="11" className="flex-shrink-0 text-slate-500" aria-hidden>
      <path fill="currentColor" d={icon.d} />
    </svg>
  );
}

export function ScopeChip({ scope, label }: { scope: VariableScopeDto; label: string }) {
  return (
    <span className="sq-var-chip" data-scope={scope.scopeType === VariableScopeType.Environment ? 'env' : 'other'}>
      <ScopeIcon type={scope.scopeType} />
      <span className="truncate">{label}</span>
    </span>
  );
}

function ScopeEditor({
  scopes,
  dimensions,
  loading,
  variableId,
  onChange,
  onClose,
}: {
  scopes: VariableScopeDto[];
  dimensions: ScopeDimension[];
  loading: boolean;
  variableId: number;
  onChange: (scopes: VariableScopeDto[]) => void;
  onClose: () => void;
}) {
  const activeCount = dimensions.reduce(
    (sum, dimension) => sum + selectedValuesFor(scopes, dimension).length,
    0,
  );
  const hasAny = activeCount > 0;

  const clearAll = () =>
    onChange(
      dimensions.reduce(
        (acc, dimension) => withDimensionValues(acc, dimension, [], variableId),
        scopes,
      ),
    );

  return (
    <div className="w-[520px] max-w-[86vw]">
      <div className="mb-3 flex items-center justify-between border-b border-black/[0.06] pb-2.5">
        <div className="flex items-center gap-2">
          <span className="text-[13.5px] font-semibold tracking-[-0.01em] text-slate-900">
            Define scope
          </span>
          {hasAny ? (
            <span className="sq-var-pill sq-var-pill-blue">{activeCount} selected</span>
          ) : (
            <span className="sq-var-pill">Unscoped</span>
          )}
        </div>
        <button
          type="button"
          className="sq-btn sq-btn-quiet sq-btn-sm"
          disabled={!hasAny}
          onClick={clearAll}
        >
          Clear all
        </button>
      </div>

      <div className={`grid gap-3 ${dimensions.length > 3 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
        {dimensions.map((dimension) => (
          <div key={dimension.type}>
            <label className="mb-1 flex items-center gap-1.5 text-[12px] font-medium text-slate-600">
              <ScopeIcon type={dimension.type} />
              <span>{dimension.label}</span>
            </label>
            <Select
              mode="multiple"
              value={selectedValuesFor(scopes, dimension)}
              onChange={(values: string[]) =>
                onChange(withDimensionValues(scopes, dimension, values, variableId))
              }
              options={dimension.options}
              loading={loading}
              placeholder={dimension.placeholder}
              className="w-full"
              allowClear
              showSearch
              optionFilterProp="label"
              maxTagCount="responsive"
              getPopupContainer={(trigger) => trigger.parentElement ?? document.body}
            />
          </div>
        ))}
      </div>

      <div className="mt-3.5 flex items-center justify-between gap-3 border-t border-black/[0.06] pt-2.5">
        <p className="m-0 text-[11.5px] leading-snug text-slate-400">
          Unscoped values apply everywhere. Most specific scope wins.
        </p>
        <button
          type="button"
          className="sq-btn sq-btn-loud sq-btn-sm flex-shrink-0"
          onClick={onClose}
        >
          Done
        </button>
      </div>
    </div>
  );
}

interface ScopeCellProps {
  scopes: VariableScopeDto[];
  dimensions: ScopeDimension[];
  loading: boolean;
  variableId: number;
  resolveLabel: ScopeLabelResolver;
  disabled?: boolean;
  onChange: (scopes: VariableScopeDto[]) => void;
}

export function ScopeCell({
  scopes,
  dimensions,
  loading,
  variableId,
  resolveLabel,
  disabled = false,
  onChange,
}: ScopeCellProps) {
  const { built, overlayProps, triggerProps, close } = useOnDemandOverlay();
  const visible = (scopes ?? []).filter((scope) => (scope.scopeValue ?? '').trim());

  const trigger = (
    <button
      type="button"
      disabled={disabled}
      className="sq-var-scope-trigger"
      data-open={overlayProps.open || undefined}
      {...triggerProps}
    >
      {visible.length > 0 ? (
        visible.map((scope, index) => (
          <ScopeChip
            key={`${scope.scopeType}-${scope.scopeValue}-${index}`}
            scope={scope}
            label={resolveLabel(scope)}
          />
        ))
      ) : (
        <span className="sq-var-placeholder">Define scope</span>
      )}
    </button>
  );

  if (disabled || !built) return trigger;

  return (
    <Popover
      {...overlayProps}
      trigger="click"
      placement="bottomLeft"
      destroyOnHidden
      zIndex={1040}
      styles={{ body: { padding: 16, borderRadius: 14 } }}
      content={
        <ScopeEditor
          scopes={scopes}
          dimensions={dimensions}
          loading={loading}
          variableId={variableId}
          onChange={onChange}
          onClose={close}
        />
      }
    >
      {trigger}
    </Popover>
  );
}
