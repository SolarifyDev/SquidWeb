import React, { useMemo, useRef, useState } from 'react';
import { Dropdown, Input, Switch, type MenuProps } from 'antd';
import { MoreOutlined, PlusOutlined, SearchOutlined, UndoOutlined } from '@ant-design/icons';
import { VariableDto } from 'pages/apis/variableSet';
import { ScopeCell } from './ScopeCell';
import VariableValueCell from './VariableValueCell';
import { VariablesEditing } from './useVariablesEditing';
import { DraftValueRow, RowState, ScopeDimension, ScopeLabelResolver, VariableFilter, VariableGroup, createScopeLabelResolver, filterVariables, groupVariables } from './variableModel';
import './variables.css';

interface VariablesTableProps {
  editing: VariablesEditing;
  dimensions: ScopeDimension[];
  scopeOptionsLoading: boolean;
  loading: boolean;
}

interface RowContext {
  editing: VariablesEditing;
  dimensions: ScopeDimension[];
  scopeOptionsLoading: boolean;
  resolveLabel: ScopeLabelResolver;
}

const STATE_LABEL: Record<RowState, string> = { unchanged: '', modified: 'Changed', added: 'New', deleted: 'Will be deleted' };

function rowMenuItems(state: RowState, allowAddValue: boolean): MenuProps['items'] {
  return [
    ...(allowAddValue ? [{ key: 'add-value', label: 'Add value' }] : []),
    { key: 'duplicate', label: 'Duplicate' },
    ...(state === 'modified' ? [{ key: 'revert', label: 'Revert changes' }] : []),
    { key: 'delete', label: 'Delete', danger: true },
  ];
}

function toDraftPatch({ value, description, type, isSensitive, scopes }: Partial<VariableDto>): Partial<DraftValueRow> {
  return Object.fromEntries(Object.entries({ value, description, type, isSensitive, scopes }).filter(([, field]) => field !== undefined));
}

function runRowAction(editing: VariablesEditing, entry: VariableDto, key: string) {
  const actions: Record<string, (entry: VariableDto) => void> = { 'add-value': editing.addValue, duplicate: editing.duplicate, revert: editing.revert, delete: editing.remove };
  actions[key]?.(entry);
}

// ── Pieces ────────────────────────────────────────────────────────────────────

function NameInput({ value, placeholder, disabled, inputRef, onChange, onEnter }: { value: string; placeholder?: string; disabled?: boolean; inputRef?: React.Ref<HTMLInputElement>; onChange: (value: string) => void; onEnter?: () => void }) {
  return <input ref={inputRef} value={value} placeholder={placeholder} disabled={disabled} spellCheck={false} onChange={(event) => onChange(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && onEnter?.()} className="sq-var-name-input" />;
}

function RowActions({ editing, entry, state, allowAddValue }: { editing: VariablesEditing; entry: VariableDto; state: RowState; allowAddValue: boolean }) {
  if (state === 'deleted') return <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={() => editing.restore(entry)}><UndoOutlined />Undo</button>;

  return (
    <Dropdown trigger={['click']} placement="bottomRight" menu={{ items: rowMenuItems(state, allowAddValue), onClick: ({ key }) => runRowAction(editing, entry, String(key)) }}>
      <button type="button" className="sq-btn sq-btn-icon sq-var-row-menu" aria-label="Variable actions"><MoreOutlined /></button>
    </Dropdown>
  );
}

function ValueAndScope({ ctx, entry, state }: { ctx: RowContext; entry: VariableDto; state: RowState }) {
  const deleted = state === 'deleted';

  return (
    <>
      <div className="sq-var-cell">
        <VariableValueCell variable={entry} dimensions={ctx.dimensions} scopeOptionsLoading={ctx.scopeOptionsLoading} disabled={deleted} onPatch={(patch) => ctx.editing.patch(entry.id, patch)} />
      </div>
      <div className="sq-var-cell">
        <ScopeCell scopes={entry.scopes} dimensions={ctx.dimensions} loading={ctx.scopeOptionsLoading} variableId={entry.id} resolveLabel={ctx.resolveLabel} disabled={deleted} onChange={(scopes) => ctx.editing.patch(entry.id, { scopes })} />
      </div>
    </>
  );
}

function SingleRow({ ctx, entry }: { ctx: RowContext; entry: VariableDto }) {
  const state = ctx.editing.rowState(entry);

  return (
    <div className="sq-var-row" data-state={state} title={STATE_LABEL[state] || undefined}>
      <div className="sq-var-cell"><NameInput value={entry.name} disabled={state === 'deleted'} onChange={(name) => ctx.editing.rename([entry.id], name)} /></div>
      <ValueAndScope ctx={ctx} entry={entry} state={state} />
      <div className="sq-var-cell sq-var-actions"><RowActions editing={ctx.editing} entry={entry} state={state} allowAddValue /></div>
    </div>
  );
}

function GroupRows({ ctx, group }: { ctx: RowContext; group: VariableGroup }) {
  const first = group.entries[0];
  const groupState = ctx.editing.rowState(first);

  return (
    <div className="sq-var-group">
      <div className="sq-var-row sq-var-group-head" data-state={groupState === 'deleted' ? 'unchanged' : groupState}>
        <div className="sq-var-cell"><NameInput value={group.name} onChange={(name) => ctx.editing.rename(group.entries.map((entry) => entry.id), name)} /></div>
        <div className="sq-var-cell"><span className="sq-var-pill">{group.entries.length} values</span></div>
        <div className="sq-var-cell" />
        <div className="sq-var-cell sq-var-actions">
          <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={() => ctx.editing.addValue(first)}><PlusOutlined />Value</button>
        </div>
      </div>

      {group.entries.map((entry) => {
        const state = ctx.editing.rowState(entry);
        return (
          <div key={entry.id} className="sq-var-row sq-var-child" data-state={state} title={STATE_LABEL[state] || undefined}>
            <div className="sq-var-cell"><span className="sq-var-guide" /></div>
            <ValueAndScope ctx={ctx} entry={entry} state={state} />
            <div className="sq-var-cell sq-var-actions"><RowActions editing={ctx.editing} entry={entry} state={state} allowAddValue={false} /></div>
          </div>
        );
      })}
    </div>
  );
}

function DraftArea({ ctx }: { ctx: RowContext }) {
  const { draft } = ctx.editing;
  const nameRef = useRef<HTMLInputElement>(null);

  const commit = () => {
    if (!draft.canCommit) return;
    draft.commit();
    nameRef.current?.focus();
  };

  return (
    <div className="sq-var-draft">
      {draft.rows.map((row, index) => (
        <div key={row.id} className="sq-var-row" data-state="unchanged">
          <div className="sq-var-cell">{index === 0 ? <NameInput inputRef={nameRef} value={draft.name} placeholder="New variable name" onChange={draft.setName} onEnter={commit} /> : <span className="sq-var-guide" />}</div>
          <div className="sq-var-cell">
            <VariableValueCell variable={{ id: 0, name: draft.name, value: row.value, description: row.description, type: row.type, isSensitive: row.isSensitive, scopes: row.scopes }} dimensions={ctx.dimensions} scopeOptionsLoading={ctx.scopeOptionsLoading} nameEditable={false} onPatch={(patch) => draft.patchRow(row.id, toDraftPatch(patch))} onEnter={commit} />
          </div>
          <div className="sq-var-cell">
            <ScopeCell scopes={row.scopes} dimensions={ctx.dimensions} loading={ctx.scopeOptionsLoading} variableId={0} resolveLabel={ctx.resolveLabel} onChange={(scopes) => draft.patchRow(row.id, { scopes })} />
          </div>
          <div className="sq-var-cell sq-var-actions">{index > 0 && <button type="button" className="sq-btn sq-btn-icon" aria-label="Remove value" onClick={() => draft.removeRow(row.id)}>×</button>}</div>
        </div>
      ))}

      <div className="flex items-center justify-between gap-3 px-4 py-2.5">
        <span className="text-xs text-slate-400">Press Enter to add · use Add another value for scoped variations</span>
        <div className="flex items-center gap-2">
          <button type="button" className="sq-btn sq-btn-secondary sq-btn-sm" disabled={!draft.canAddAnotherValue} onClick={draft.addRow}>Add another value</button>
          <button type="button" className="sq-btn sq-btn-primary sq-btn-sm" disabled={!draft.canCommit} onClick={commit}>Add to list</button>
        </div>
      </div>
    </div>
  );
}

function Toolbar({ filter, total, shown, modifiedCount, onChange }: { filter: VariableFilter; total: number; shown: number; modifiedCount: number; onChange: (filter: VariableFilter) => void }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-4">
      <Input allowClear value={filter.text} onChange={(event) => onChange({ ...filter, text: event.target.value })} prefix={<SearchOutlined className="text-slate-400" />} placeholder="Filter by name, value or scope" className="!w-72" />
      <label className="flex cursor-pointer select-none items-center gap-2 text-[13px] text-slate-600">
        <Switch size="small" checked={filter.modifiedOnly} onChange={(modifiedOnly) => onChange({ ...filter, modifiedOnly })} />
        Changed only{modifiedCount > 0 && <span className="sq-var-pill sq-var-pill-amber">{modifiedCount}</span>}
      </label>
      <span className="ml-auto text-xs tabular-nums text-slate-400">{shown === total ? `${total} variables` : `${shown} of ${total} variables`}</span>
    </div>
  );
}

function LoadingRows() {
  return <>{[0, 1, 2, 3].map((index) => <div key={index} className="sq-var-row"><div className="sq-var-cell col-span-3"><div className="sq-var-skeleton" style={{ width: `${70 - index * 12}%` }} /></div></div>)}</>;
}

// ── Table ─────────────────────────────────────────────────────────────────────

export function VariablesTable({ editing, dimensions, scopeOptionsLoading, loading }: VariablesTableProps) {
  const [filter, setFilter] = useState<VariableFilter>({ text: '', modifiedOnly: false });

  const resolveLabel = useMemo(() => createScopeLabelResolver(dimensions), [dimensions]);
  const filtered = useMemo(() => filterVariables(editing.variables, filter, resolveLabel, editing.rowState), [editing.variables, filter, resolveLabel, editing.rowState]);
  const groups = useMemo(() => groupVariables(filtered), [filtered]);

  const ctx: RowContext = { editing, dimensions, scopeOptionsLoading, resolveLabel };
  const isFiltering = filter.text.trim().length > 0 || filter.modifiedOnly;

  return (
    <div className="py-4">
      <Toolbar filter={filter} total={editing.variables.length} shown={filtered.length} modifiedCount={editing.modifiedCount} onChange={setFilter} />

      <div className="sq-var-table">
        <div className="sq-var-row sq-var-head">
          <div className="sq-var-cell">Name</div>
          <div className="sq-var-cell">Value</div>
          <div className="sq-var-cell">Scope</div>
          <div className="sq-var-cell" />
        </div>

        <DraftArea ctx={ctx} />

        {loading ? <LoadingRows /> : groups.map((group) => (group.entries.length === 1 ? <SingleRow key={group.entries[0].id} ctx={ctx} entry={group.entries[0]} /> : <GroupRows key={`group-${group.entries[0].id}`} ctx={ctx} group={group} />))}

        {!loading && groups.length === 0 && (
          <div className="px-4 py-12 text-center">
            <div className="text-sm font-medium text-slate-600">{isFiltering ? 'No variables match these filters' : 'No variables yet'}</div>
            <div className="mt-1 text-xs text-slate-400">{isFiltering ? 'Clear the filter to see every variable.' : 'Type a name in the first row to add your first variable.'}</div>
          </div>
        )}
      </div>
    </div>
  );
}
