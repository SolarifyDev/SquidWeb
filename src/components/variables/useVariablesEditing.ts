import { useCallback, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { VariableDto } from 'pages/apis/variableSet';
import { DraftValueRow, RowState, createDraftValueRow, draftRowsToVariables, hasVariableChanges, isDraftRowFilled, nextLocalId, resolveRowState } from './variableModel';

// Editing state for one variable set, shared by Library Variable Sets and Project Variables.
export interface VariablesEditing extends VariableRowActions {
  variables: VariableDto[];
  isDirty: boolean;
  modifiedCount: number;
  rowState: (variable: VariableDto) => RowState;
  reset: (serverVariables: VariableDto[]) => void;
  discardAll: () => void;
  variablesToSave: () => VariableDto[];
  rowActions: VariableRowActions;
  draft: DraftEditing;
}

// What a row can do. The object stays the same while someone types, so that only the row they edit is drawn again.
export interface VariableRowActions {
  patch: (id: number, patch: Partial<VariableDto>) => void;
  rename: (ids: number[], name: string) => void;
  addValue: (entry: VariableDto) => void;
  duplicate: (entry: VariableDto) => void;
  remove: (entry: VariableDto) => void;
  restore: (entry: VariableDto) => void;
  revert: (entry: VariableDto) => void;
}

export interface DraftEditing {
  name: string;
  rows: DraftValueRow[];
  canAddAnotherValue: boolean;
  canCommit: boolean;
  setName: (name: string) => void;
  patchRow: (rowId: string, patch: Partial<DraftValueRow>) => void;
  addRow: () => void;
  removeRow: (rowId: string) => void;
  commit: () => void;
}

function cloneVariable(entry: VariableDto, overrides: Partial<VariableDto>): VariableDto {
  const id = overrides.id ?? nextLocalId();
  return { ...entry, ...overrides, id, lastModifiedOn: null, lastModifiedBy: '', scopes: (overrides.scopes ?? entry.scopes ?? []).map((scope) => ({ ...scope, id: nextLocalId(), variableId: id })) };
}

function insertAfterGroup(list: VariableDto[], entry: VariableDto, item: VariableDto): VariableDto[] {
  const lastIndexOfName = list.map((v) => v.name.trim()).lastIndexOf(entry.name.trim());
  const at = lastIndexOfName >= 0 ? lastIndexOfName + 1 : list.length;
  return [...list.slice(0, at), item, ...list.slice(at)];
}

function insertAfter(list: VariableDto[], entry: VariableDto, item: VariableDto): VariableDto[] {
  const index = list.findIndex((v) => v.id === entry.id);
  return index < 0 ? [...list, item] : [...list.slice(0, index + 1), item, ...list.slice(index + 1)];
}

function useDraft(onCommit: (variables: VariableDto[]) => void, variableSetId: number, nextOrder: number): DraftEditing {
  const [name, setName] = useState('');
  const [rows, setRows] = useState<DraftValueRow[]>(() => [createDraftValueRow()]);

  const patchRow = (rowId: string, patch: Partial<DraftValueRow>) => setRows((prev) => prev.map((row) => (row.id === rowId ? { ...row, ...patch } : row)));

  const commit = () => {
    const filled = rows.filter(isDraftRowFilled);
    if (!name.trim() || filled.length === 0) return;

    onCommit(draftRowsToVariables(name, filled, variableSetId, nextOrder));
    setName('');
    setRows([createDraftValueRow()]);
  };

  return {
    name,
    rows,
    canAddAnotherValue: name.trim().length > 0,
    canCommit: name.trim().length > 0 && rows.some(isDraftRowFilled),
    setName,
    patchRow,
    addRow: () => setRows((prev) => [...prev, createDraftValueRow()]),
    removeRow: (rowId) => setRows((prev) => (prev.length > 1 ? prev.filter((row) => row.id !== rowId) : prev)),
    commit,
  };
}

function createRowActions(baseline: Map<number, VariableDto>, update: Dispatch<SetStateAction<VariableDto[]>>, updateDeleted: Dispatch<SetStateAction<Set<number>>>): VariableRowActions {
  const setDeleted = (id: number, deleted: boolean) => updateDeleted((prev) => {
    const next = new Set(prev);
    if (deleted) next.add(id); else next.delete(id);
    return next;
  });

  // A row that was never saved disappears outright; a saved row is struck through until Save so it can be undone.
  const remove = (entry: VariableDto) => {
    if (!baseline.has(entry.id)) return update((prev) => prev.filter((item) => item.id !== entry.id));
    setDeleted(entry.id, true);
  };

  const revert = (entry: VariableDto) => {
    const originalEntry = baseline.get(entry.id);
    if (!originalEntry) return;

    update((prev) => prev.map((item) => (item.id === entry.id ? { ...originalEntry, scopes: originalEntry.scopes.map((scope) => ({ ...scope })) } : item)));
    setDeleted(entry.id, false);
  };

  return {
    patch: (id, patch) => update((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item))),
    rename: (ids, name) => update((prev) => prev.map((item) => (ids.includes(item.id) ? { ...item, name } : item))),
    addValue: (entry) => update((prev) => insertAfterGroup(prev, entry, cloneVariable(entry, { value: '', description: '', scopes: [] }))),
    duplicate: (entry) => update((prev) => insertAfter(prev, entry, cloneVariable(entry, {}))),
    remove,
    restore: (entry) => setDeleted(entry.id, false),
    revert,
  };
}

export function useVariablesEditing(variableSetId: number): VariablesEditing {
  const [variables, setVariables] = useState<VariableDto[]>([]);
  const [original, setOriginal] = useState<VariableDto[]>([]);
  const [deletedIds, setDeletedIds] = useState<Set<number>>(() => new Set());

  const baseline = useMemo(() => new Map(original.map((item) => [item.id, item])), [original]);
  const rowState = useCallback((variable: VariableDto) => resolveRowState(variable, baseline, deletedIds), [baseline, deletedIds]);
  const modifiedCount = useMemo(() => variables.filter((variable) => rowState(variable) !== 'unchanged').length, [variables, rowState]);

  const draft = useDraft((added) => setVariables((prev) => [...prev, ...added]), variableSetId, variables.length);

  const reset = useCallback((serverVariables: VariableDto[]) => {
    setVariables(serverVariables);
    setOriginal(serverVariables);
    setDeletedIds(new Set());
  }, []);

  const rowActions = useMemo(() => createRowActions(baseline, setVariables, setDeletedIds), [baseline]);

  return {
    ...rowActions,
    rowActions,
    variables,
    isDirty: hasVariableChanges(variables, original, deletedIds),
    modifiedCount,
    rowState,
    reset,
    discardAll: () => reset(original),
    variablesToSave: () => variables.filter((variable) => !deletedIds.has(variable.id)),
    draft,
  };
}
