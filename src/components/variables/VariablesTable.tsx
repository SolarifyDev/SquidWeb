import React, { memo, useDeferredValue, useMemo, useRef, useState } from 'react';
import { Dropdown, Input, Select, Switch, Tooltip, type MenuProps } from 'antd';
import { MoreOutlined, PlusOutlined, SearchOutlined, UndoOutlined } from '@ant-design/icons';
import { CalmLoadingPlaceholder } from 'components/ui/SmoothLoading';
import { useGradualRows } from 'components/ui/useGradualRows';
import { useOnDemandOverlay } from 'components/ui/useOnDemandOverlay';
import { VariableDto, VariableScopeType } from 'pages/apis/variableSet';
import { ScopeCell } from './ScopeCell';
import VariableValueCell from './VariableValueCell';
import { DraftEditing, VariableRowActions, VariablesEditing } from './useVariablesEditing';
import {
  DraftValueRow,
  RowState,
  ScopeDimension,
  ScopeLabelResolver,
  VariableFilter,
  VariableGroup,
  createScopeLabelResolver,
  filterVariables,
  groupVariables,
  selectedValuesFor,
  toValueKind,
} from './variableModel';
import './variables.css';

interface VariablesTableProps {
  editing: VariablesEditing;
  dimensions: ScopeDimension[];
  scopeOptionsLoading: boolean;
  loading: boolean;
}

// Everything here stays the same while someone types, which lets a row skip drawing when another one changes.
interface RowContext {
  actions: VariableRowActions;
  dimensions: ScopeDimension[];
  scopeOptionsLoading: boolean;
  resolveLabel: ScopeLabelResolver;
}

type KindFilter = 'all' | 'Text' | 'Sensitive';

const STATE_LABEL: Record<RowState, string> = {
  unchanged: '',
  modified: 'Changed',
  added: 'New',
  deleted: 'Will be deleted',
};

function rowMenuItems(state: RowState, allowAddValue: boolean): MenuProps['items'] {
  return [
    ...(allowAddValue ? [{ key: 'add-value', label: 'Add scoped value' }] : []),
    { key: 'duplicate', label: 'Duplicate' },
    ...(state === 'modified' ? [{ key: 'revert', label: 'Revert changes' }] : []),
    { key: 'delete', label: 'Delete', danger: true },
  ];
}

function toDraftPatch({ value, description, type, isSensitive, scopes }: Partial<VariableDto>): Partial<DraftValueRow> {
  return Object.fromEntries(
    Object.entries({ value, description, type, isSensitive, scopes }).filter(([, field]) => field !== undefined),
  );
}

function runRowAction(actions: VariableRowActions, entry: VariableDto, key: string) {
  const actionByKey: Record<string, (entry: VariableDto) => void> = {
    'add-value': actions.addValue,
    duplicate: actions.duplicate,
    revert: actions.revert,
    delete: actions.remove,
  };
  actionByKey[key]?.(entry);
}

// ── Pieces ────────────────────────────────────────────────────────────────────

function NameInput({
  value,
  placeholder,
  disabled,
  inputRef,
  onChange,
  onEnter,
}: {
  value: string;
  placeholder?: string;
  disabled?: boolean;
  inputRef?: React.Ref<HTMLInputElement>;
  onChange: (value: string) => void;
  onEnter?: () => void;
}) {
  return (
    <input
      ref={inputRef}
      value={value}
      placeholder={placeholder}
      disabled={disabled}
      spellCheck={false}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => event.key === 'Enter' && onEnter?.()}
      className="sq-var-name-input"
    />
  );
}

function RowMenu({ items, onSelect }: { items: MenuProps['items']; onSelect: (key: string) => void }) {
  const { built, overlayProps, triggerProps } = useOnDemandOverlay();

  const trigger = (
    <button type="button" className="sq-btn sq-btn-icon sq-var-row-action-reveal" aria-label="Variable actions" {...triggerProps}>
      <MoreOutlined />
    </button>
  );

  if (!built) return trigger;

  return (
    <Dropdown {...overlayProps} trigger={['click']} placement="bottomRight" menu={{ items, onClick: ({ key }) => onSelect(String(key)) }}>
      {trigger}
    </Dropdown>
  );
}

function RowActions({
  actions,
  entry,
  state,
  allowAddValue,
}: {
  actions: VariableRowActions;
  entry: VariableDto;
  state: RowState;
  allowAddValue: boolean;
}) {
  if (state === 'deleted') {
    return (
      <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={() => actions.restore(entry)}>
        <UndoOutlined />
        <span>Undo</span>
      </button>
    );
  }

  return (
    <>
      {allowAddValue ? (
        <Tooltip title="Add scoped value" placement="top" mouseEnterDelay={0.3}>
          <button
            type="button"
            className="sq-btn sq-btn-icon sq-var-row-action-reveal"
            aria-label="Add scoped value"
            onClick={() => actions.addValue(entry)}
          >
            <PlusOutlined className="text-[12px]" />
          </button>
        </Tooltip>
      ) : null}
      <RowMenu items={rowMenuItems(state, allowAddValue)} onSelect={(key) => runRowAction(actions, entry, key)} />
    </>
  );
}

function ValueAndScope({ ctx, entry, state }: { ctx: RowContext; entry: VariableDto; state: RowState }) {
  const deleted = state === 'deleted';

  return (
    <>
      <div className="sq-var-cell">
        <VariableValueCell
          variable={entry}
          dimensions={ctx.dimensions}
          scopeOptionsLoading={ctx.scopeOptionsLoading}
          disabled={deleted}
          onPatch={(patch) => ctx.actions.patch(entry.id, patch)}
        />
      </div>
      <div className="sq-var-cell">
        <ScopeCell
          scopes={entry.scopes}
          dimensions={ctx.dimensions}
          loading={ctx.scopeOptionsLoading}
          variableId={entry.id}
          resolveLabel={ctx.resolveLabel}
          disabled={deleted}
          onChange={(scopes) => ctx.actions.patch(entry.id, { scopes })}
        />
      </div>
    </>
  );
}

const SingleRow = memo(function SingleRow({ ctx, entry, state }: { ctx: RowContext; entry: VariableDto; state: RowState }) {
  return (
    <div className="sq-var-row" data-state={state} title={STATE_LABEL[state] || undefined}>
      <div className="sq-var-cell">
        <NameInput
          value={entry.name}
          disabled={state === 'deleted'}
          onChange={(name) => ctx.actions.rename([entry.id], name)}
        />
      </div>
      <ValueAndScope ctx={ctx} entry={entry} state={state} />
      <div className="sq-var-cell sq-var-actions">
        <RowActions actions={ctx.actions} entry={entry} state={state} allowAddValue />
      </div>
    </div>
  );
});

const ChildRow = memo(function ChildRow({ ctx, entry, state }: { ctx: RowContext; entry: VariableDto; state: RowState }) {
  return (
    <div className="sq-var-row sq-var-child" data-state={state} title={STATE_LABEL[state] || undefined}>
      <div className="sq-var-cell">
        <span className="sq-var-guide" />
      </div>
      <ValueAndScope ctx={ctx} entry={entry} state={state} />
      <div className="sq-var-cell sq-var-actions">
        <RowActions actions={ctx.actions} entry={entry} state={state} allowAddValue={false} />
      </div>
    </div>
  );
});

function GroupRows({ ctx, group, rowState }: { ctx: RowContext; group: VariableGroup; rowState: VariablesEditing['rowState'] }) {
  const first = group.entries[0];
  const groupState = rowState(first);
  const scopedCount = group.entries.filter((entry) => (entry.scopes ?? []).length > 0).length;

  return (
    <div className="sq-var-group">
      <div
        className="sq-var-row sq-var-group-head"
        data-state={groupState === 'deleted' ? 'unchanged' : groupState}
      >
        <div className="sq-var-cell">
          <NameInput
            value={group.name}
            onChange={(name) =>
              ctx.actions.rename(
                group.entries.map((entry) => entry.id),
                name,
              )
            }
          />
        </div>
        <div className="sq-var-cell">
          <span className="sq-var-pill">{group.entries.length} values</span>
        </div>
        <div className="sq-var-cell">
          <span className="text-[12px] text-slate-400">
            {scopedCount > 0 ? `${scopedCount} scoped` : 'Unscoped'}
          </span>
        </div>
        <div className="sq-var-cell sq-var-actions">
          <button
            type="button"
            className="sq-btn sq-btn-quiet sq-btn-sm"
            onClick={() => ctx.actions.addValue(first)}
          >
            <PlusOutlined />
            <span>Value</span>
          </button>
        </div>
      </div>

      {group.entries.map((entry) => <ChildRow key={entry.id} ctx={ctx} entry={entry} state={rowState(entry)} />)}
    </div>
  );
}

function DraftArea({ ctx, draft }: { ctx: RowContext; draft: DraftEditing }) {
  const nameRef = useRef<HTMLInputElement>(null);
  const hasDraftInput =
    draft.name.trim().length > 0 ||
    draft.rows.some((r) => r.value.length > 0 || r.scopes.length > 0);

  const commit = () => {
    if (!draft.canCommit) return;
    draft.commit();
    nameRef.current?.focus();
  };

  return (
    <div className="sq-var-draft" data-draft-active={hasDraftInput ? 'true' : 'false'}>
      {draft.rows.map((row, index) => (
        <div key={row.id} className="sq-var-row" data-state="unchanged">
          <div className="sq-var-cell">
            {index === 0 ? (
              <NameInput
                inputRef={nameRef}
                value={draft.name}
                placeholder="Enter new variable name…"
                onChange={draft.setName}
                onEnter={commit}
              />
            ) : (
              <span className="sq-var-guide" />
            )}
          </div>
          <div className="sq-var-cell">
            <VariableValueCell
              variable={{
                id: 0,
                name: draft.name,
                value: row.value,
                description: row.description,
                type: row.type,
                isSensitive: row.isSensitive,
                scopes: row.scopes,
              }}
              dimensions={ctx.dimensions}
              scopeOptionsLoading={ctx.scopeOptionsLoading}
              nameEditable={false}
              onPatch={(patch) => draft.patchRow(row.id, toDraftPatch(patch))}
              onEnter={commit}
            />
          </div>
          <div className="sq-var-cell">
            <ScopeCell
              scopes={row.scopes}
              dimensions={ctx.dimensions}
              loading={ctx.scopeOptionsLoading}
              variableId={0}
              resolveLabel={ctx.resolveLabel}
              onChange={(scopes) => draft.patchRow(row.id, { scopes })}
            />
          </div>
          <div className="sq-var-cell sq-var-actions">
            {index > 0 ? (
              <button
                type="button"
                className="sq-btn sq-btn-icon"
                aria-label="Remove value"
                onClick={() => draft.removeRow(row.id)}
              >
                ×
              </button>
            ) : null}
          </div>
        </div>
      ))}

      <div className="sq-var-draft-footer">
        <span className="flex items-center gap-1.5 text-[12px] text-slate-400">
          <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-sans text-[10.5px] font-medium text-slate-500">
            Enter
          </kbd>
          <span>to add to list, or add scoped variations before saving</span>
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="sq-btn sq-btn-secondary sq-btn-sm"
            disabled={!draft.canAddAnotherValue}
            onClick={draft.addRow}
          >
            <PlusOutlined className="text-[11px]" />
            <span>Add another value</span>
          </button>
          <button
            type="button"
            className="sq-btn sq-btn-loud sq-btn-sm"
            disabled={!draft.canCommit}
            title={draft.canCommit ? 'Stage variable into list' : 'Enter a variable name and value or scope'}
            onClick={commit}
          >
            Add to list
          </button>
        </div>
      </div>
    </div>
  );
}

function Toolbar({
  filter,
  envDimension,
  selectedEnv,
  kindFilter,
  total,
  shown,
  modifiedCount,
  hasActiveFilters,
  onFilterChange,
  onEnvChange,
  onKindChange,
  onReset,
}: {
  filter: VariableFilter;
  envDimension: ScopeDimension | undefined;
  selectedEnv: string | undefined;
  kindFilter: KindFilter;
  total: number;
  shown: number;
  modifiedCount: number;
  hasActiveFilters: boolean;
  onFilterChange: (filter: VariableFilter) => void;
  onEnvChange: (env: string | undefined) => void;
  onKindChange: (kind: KindFilter) => void;
  onReset: () => void;
}) {
  return (
    <div className="mb-3.5 flex flex-wrap items-center gap-2.5">
      <Input
        allowClear
        value={filter.text}
        onChange={(event) => onFilterChange({ ...filter, text: event.target.value })}
        prefix={<SearchOutlined className="text-slate-400" />}
        placeholder="Filter by name, value or scope…"
        className="!w-64 sm:!w-72"
      />

      {envDimension && envDimension.options.length > 0 ? (
        <Select
          allowClear
          aria-label="Filter by environment"
          placeholder="All environments"
          value={selectedEnv}
          onChange={(val) => onEnvChange(val)}
          options={envDimension.options}
          className="w-[168px]"
        />
      ) : null}

      <Select
        aria-label="Filter by type"
        value={kindFilter}
        onChange={(val) => onKindChange(val)}
        className="w-[126px]"
        options={[
          { label: 'All types', value: 'all' },
          { label: 'Text', value: 'Text' },
          { label: 'Sensitive', value: 'Sensitive' },
        ]}
      />

      <label className="ml-1 flex cursor-pointer select-none items-center gap-2 text-[13px] text-slate-600">
        <Switch
          size="small"
          checked={filter.modifiedOnly}
          onChange={(modifiedOnly) => onFilterChange({ ...filter, modifiedOnly })}
        />
        <span>Changed only</span>
        {modifiedCount > 0 && <span className="sq-var-pill sq-var-pill-amber">{modifiedCount}</span>}
      </label>

      {hasActiveFilters ? (
        <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={onReset}>
          Reset
        </button>
      ) : null}

      <span className="ml-auto text-xs font-medium tabular-nums text-slate-400">
        {shown === total
          ? `${total} ${total === 1 ? 'variable' : 'variables'}`
          : `${shown} of ${total} variables`}
      </span>
    </div>
  );
}

function LoadingRows() {
  return <CalmLoadingPlaceholder rows={3} minHeight={164} label="Loading variables" variant="grid" />;
}

// ── Table ─────────────────────────────────────────────────────────────────────

export function VariablesTable({ editing, dimensions, scopeOptionsLoading, loading }: VariablesTableProps) {
  const [filter, setFilter] = useState<VariableFilter>({ text: '', modifiedOnly: false });
  const [selectedEnv, setSelectedEnv] = useState<string | undefined>(undefined);
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');

  const envDimension = useMemo(
    () => dimensions.find((dimension) => dimension.type === VariableScopeType.Environment),
    [dimensions],
  );

  const resolveLabel = useMemo(() => createScopeLabelResolver(dimensions), [dimensions]);
  // A typed letter shows at once; the list follows.
  const appliedFilter = useDeferredValue(filter);
  const filtered = useMemo(() => {
    const base = filterVariables(editing.variables, appliedFilter, resolveLabel, editing.rowState);
    return base.filter((variable) => {
      if (kindFilter !== 'all' && toValueKind(variable) !== kindFilter) return false;
      if (selectedEnv && envDimension) {
        const envValues = selectedValuesFor(variable.scopes ?? [], envDimension);
        if (!envValues.includes(selectedEnv)) return false;
      }
      return true;
    });
  }, [editing.variables, editing.rowState, appliedFilter, resolveLabel, kindFilter, selectedEnv, envDimension]);

  const groups = useMemo(() => groupVariables(filtered), [filtered]);
  const shownGroups = useGradualRows(groups);

  const { rowActions, rowState } = editing;
  const ctx = useMemo<RowContext>(() => ({ actions: rowActions, dimensions, scopeOptionsLoading, resolveLabel }), [rowActions, dimensions, scopeOptionsLoading, resolveLabel]);
  const isFiltering =
    filter.text.trim().length > 0 ||
    filter.modifiedOnly ||
    Boolean(selectedEnv) ||
    kindFilter !== 'all';

  const resetFilters = () => {
    setFilter({ text: '', modifiedOnly: false });
    setSelectedEnv(undefined);
    setKindFilter('all');
  };

  return (
    <div className="py-2">
      <Toolbar
        filter={filter}
        envDimension={envDimension}
        selectedEnv={selectedEnv}
        kindFilter={kindFilter}
        total={editing.variables.length}
        shown={filtered.length}
        modifiedCount={editing.modifiedCount}
        hasActiveFilters={isFiltering}
        onFilterChange={setFilter}
        onEnvChange={setSelectedEnv}
        onKindChange={setKindFilter}
        onReset={resetFilters}
      />

      <div className="sq-var-table">
        <div className="sq-var-row sq-var-head">
          <div className="sq-var-cell">Name</div>
          <div className="sq-var-cell">Value</div>
          <div className="sq-var-cell">Scope</div>
          <div className="sq-var-cell" />
        </div>

        <DraftArea ctx={ctx} draft={editing.draft} />

        {loading ? (
          <LoadingRows />
        ) : (
          <div className="sq-data-enter">
            {shownGroups.map((group) =>
              group.entries.length === 1 ? (
                <SingleRow key={group.entries[0].id} ctx={ctx} entry={group.entries[0]} state={rowState(group.entries[0])} />
              ) : (
                <GroupRows key={`group-${group.entries[0].id}`} ctx={ctx} group={group} rowState={rowState} />
              ),
            )}
          </div>
        )}

        {!loading && groups.length === 0 && (
          <div className="px-4 py-14 text-center">
            <div className="text-[14px] font-semibold text-slate-700">
              {isFiltering ? 'No variables match these filters' : 'No variables yet'}
            </div>
            <div className="mt-1 text-[12.5px] text-slate-400">
              {isFiltering
                ? 'Clear the filters above to see every variable in this set.'
                : 'Type a variable name and value in the first row, then press Enter or click Add to list.'}
            </div>
            {isFiltering ? (
              <button
                type="button"
                className="sq-btn sq-btn-secondary sq-btn-sm mt-3.5"
                onClick={resetFilters}
              >
                Reset filters
              </button>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
