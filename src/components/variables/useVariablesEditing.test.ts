import { act, renderHook } from '@testing-library/react';
import { VariableDto, VariableType } from 'pages/apis/variableSet';
import { useVariablesEditing } from './useVariablesEditing';

function variable(overrides: Partial<VariableDto>): VariableDto {
  return { id: 1, variableSetId: 7, name: 'Api.Url', value: 'https://api', description: '', type: VariableType.String, isSensitive: false, sortOrder: 0, lastModifiedOn: null, lastModifiedBy: '', scopes: [], ...overrides };
}

function setup(server: VariableDto[]) {
  const hook = renderHook(() => useVariablesEditing(7));
  act(() => hook.result.current.reset(server));
  return hook;
}

describe('useVariablesEditing', () => {
  it('starts clean after reset', () => {
    const { result } = setup([variable({ id: 1 })]);

    expect(result.current.isDirty).toBe(false);
    expect(result.current.modifiedCount).toBe(0);
  });

  it('marks a patched row modified and revert restores it', () => {
    const { result } = setup([variable({ id: 1 })]);

    act(() => result.current.patch(1, { value: 'changed' }));
    expect(result.current.rowState(result.current.variables[0])).toBe('modified');
    expect(result.current.isDirty).toBe(true);

    act(() => result.current.revert(result.current.variables[0]));
    expect(result.current.isDirty).toBe(false);
  });

  it('strikes a saved row through on delete, excludes it from save, and undo brings it back', () => {
    const { result } = setup([variable({ id: 1 }), variable({ id: 2, name: 'Other' })]);

    act(() => result.current.remove(result.current.variables[0]));
    expect(result.current.rowState(result.current.variables[0])).toBe('deleted');
    expect(result.current.variablesToSave().map((v) => v.id)).toEqual([2]);

    act(() => result.current.restore(result.current.variables[0]));
    expect(result.current.isDirty).toBe(false);
  });

  it('drops a never-saved row outright on delete', () => {
    const { result } = setup([]);

    act(() => result.current.draft.setName('New.Var'));
    act(() => result.current.draft.patchRow(result.current.draft.rows[0].id, { value: 'v' }));
    act(() => result.current.draft.commit());
    expect(result.current.variables).toHaveLength(1);

    act(() => result.current.remove(result.current.variables[0]));
    expect(result.current.variables).toHaveLength(0);
    expect(result.current.isDirty).toBe(false);
  });

  it('commits every filled draft row under one name and clears the draft', () => {
    const { result } = setup([]);

    act(() => result.current.draft.setName('Region'));
    act(() => result.current.draft.addRow());
    act(() => result.current.draft.patchRow(result.current.draft.rows[0].id, { value: 'ap-east' }));
    act(() => result.current.draft.patchRow(result.current.draft.rows[1].id, { value: 'us-west' }));
    expect(result.current.draft.canCommit).toBe(true);

    act(() => result.current.draft.commit());
    expect(result.current.variables.map((v) => [v.name, v.value])).toEqual([['Region', 'ap-east'], ['Region', 'us-west']]);
    expect(result.current.draft.name).toBe('');
    expect(result.current.draft.rows).toHaveLength(1);
  });

  it('adds a value right after the last entry of the same name', () => {
    const { result } = setup([variable({ id: 1, name: 'A' }), variable({ id: 2, name: 'A' }), variable({ id: 3, name: 'B' })]);

    act(() => result.current.addValue(result.current.variables[0]));
    expect(result.current.variables.map((v) => v.name)).toEqual(['A', 'A', 'A', 'B']);
    expect(result.current.variables[2].value).toBe('');
  });

  it('renames every value of a group together', () => {
    const { result } = setup([variable({ id: 1, name: 'A' }), variable({ id: 2, name: 'A' })]);

    act(() => result.current.rename([1, 2], 'B'));
    expect(result.current.variables.map((v) => v.name)).toEqual(['B', 'B']);
  });
});
