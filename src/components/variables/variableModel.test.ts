import { VariableDto, VariableScopeType, VariableType } from 'pages/apis/variableSet';
import { ScopeDimension, createScopeLabelResolver, draftRowsToVariables, filterVariables, fromValueKind, groupVariables, hasVariableChanges, isDraftRowFilled, normalizeVariablesForUpdate, resolveRowState, selectedValuesFor, toValueKind, withDimensionValues, createDraftValueRow } from './variableModel';

function variable(overrides: Partial<VariableDto>): VariableDto {
  return { id: 1, variableSetId: 7, name: 'Api.Url', value: 'https://api', description: '', type: VariableType.String, isSensitive: false, sortOrder: 0, lastModifiedOn: null, lastModifiedBy: '', scopes: [], ...overrides };
}

const ENVIRONMENTS: ScopeDimension = { type: VariableScopeType.Environment, label: 'Environments', placeholder: '', options: [{ value: '1', label: 'TEST' }, { value: '2', label: 'PRD' }] };
const TAGS: ScopeDimension = { type: VariableScopeType.Role, label: 'Target tags', placeholder: '', options: [{ value: 'web', label: 'web' }] };

describe('value kind', () => {
  it.each([
    [{ type: VariableType.String, isSensitive: false }, 'Text'],
    [{ type: VariableType.Password, isSensitive: false }, 'Sensitive'],
    [{ type: VariableType.String, isSensitive: true }, 'Sensitive'],
  ] as const)('maps %o to %s', (input, expected) => {
    expect(toValueKind(input)).toBe(expected);
  });

  it('round-trips Sensitive to a password marked sensitive', () => {
    expect(fromValueKind('Sensitive')).toEqual({ type: VariableType.Password, isSensitive: true });
    expect(fromValueKind('Text')).toEqual({ type: VariableType.String, isSensitive: false });
  });
});

describe('groupVariables', () => {
  it('keeps first-seen order and gathers values that share a name', () => {
    const groups = groupVariables([variable({ id: 1, name: 'A' }), variable({ id: 2, name: 'B' }), variable({ id: 3, name: 'A' })]);

    expect(groups.map((group) => [group.name, group.entries.map((entry) => entry.id)])).toEqual([['A', [1, 3]], ['B', [2]]]);
  });
});

describe('row state', () => {
  const original = variable({ id: 1 });
  const baseline = new Map([[1, original]]);

  it.each([
    ['unchanged', variable({ id: 1 }), new Set<number>()],
    ['modified', variable({ id: 1, value: 'changed' }), new Set<number>()],
    ['added', variable({ id: -5 }), new Set<number>()],
    ['deleted', variable({ id: 1 }), new Set<number>([1])],
  ] as const)('is %s', (expected, current, deleted) => {
    expect(resolveRowState(current, baseline, deleted)).toBe(expected);
  });

  it('treats a scope reorder as unchanged', () => {
    const a = variable({ scopes: [{ id: 1, variableId: 1, scopeType: VariableScopeType.Environment, scopeValue: '1' }, { id: 2, variableId: 1, scopeType: VariableScopeType.Role, scopeValue: 'web' }] });
    const b = variable({ scopes: [...a.scopes].reverse() });

    expect(hasVariableChanges([b], [a], new Set())).toBe(false);
  });

  it('is dirty when something is pending deletion even if nothing else changed', () => {
    expect(hasVariableChanges([original], [original], new Set([1]))).toBe(true);
  });
});

describe('scopes', () => {
  it('maps legacy labels onto option values when reading a dimension', () => {
    const scopes = [{ id: 1, variableId: 1, scopeType: VariableScopeType.Environment, scopeValue: 'PRD' }];

    expect(selectedValuesFor(scopes, ENVIRONMENTS)).toEqual(['2']);
  });

  it('replaces only the edited dimension and keeps the others', () => {
    const scopes = [{ id: 1, variableId: 1, scopeType: VariableScopeType.Role, scopeValue: 'web' }, { id: 2, variableId: 1, scopeType: VariableScopeType.Environment, scopeValue: '1' }];

    const next = withDimensionValues(scopes, ENVIRONMENTS, ['2', ' 2 ', ''], 1);

    expect(next.map((scope) => `${scope.scopeType}:${scope.scopeValue}`)).toEqual([`${VariableScopeType.Role}:web`, `${VariableScopeType.Environment}:2`]);
  });

  it('resolves labels per dimension and falls back to the raw value', () => {
    const resolve = createScopeLabelResolver([ENVIRONMENTS, TAGS]);

    expect(resolve({ id: 1, variableId: 1, scopeType: VariableScopeType.Environment, scopeValue: '2' })).toBe('PRD');
    expect(resolve({ id: 1, variableId: 1, scopeType: VariableScopeType.Machine, scopeValue: 'box-9' })).toBe('box-9');
  });
});

describe('filterVariables', () => {
  const resolve = createScopeLabelResolver([ENVIRONMENTS]);
  const list = [
    variable({ id: 1, name: 'Db.Host', value: 'sql-01' }),
    variable({ id: 2, name: 'Db.Password', value: 'sql-secret', isSensitive: true, type: VariableType.Password }),
    variable({ id: 3, name: 'Api.Url', scopes: [{ id: 9, variableId: 3, scopeType: VariableScopeType.Environment, scopeValue: '2' }] }),
  ];

  it.each([
    ['db', [1, 2]],
    ['sql', [1]],
    ['prd', [3]],
  ])('matches "%s" by name, visible value or scope label', (text, ids) => {
    expect(filterVariables(list, { text, modifiedOnly: false }, resolve, () => 'unchanged').map((v) => v.id)).toEqual(ids);
  });

  it('never matches on a sensitive value', () => {
    expect(filterVariables(list, { text: 'secret', modifiedOnly: false }, resolve, () => 'unchanged')).toEqual([]);
  });

  it('keeps only changed rows when modifiedOnly is set', () => {
    expect(filterVariables(list, { text: '', modifiedOnly: true }, resolve, (v) => (v.id === 2 ? 'modified' : 'unchanged')).map((v) => v.id)).toEqual([2]);
  });
});

describe('persistence', () => {
  it('strips ids, trims names and renumbers sort order', () => {
    const [saved] = normalizeVariablesForUpdate([variable({ id: 44, name: '  Api.Url ', sortOrder: 9, scopes: [{ id: 3, variableId: 44, scopeType: VariableScopeType.Environment, scopeValue: '1' }] })]);

    expect(saved).toMatchObject({ id: 0, variableSetId: 0, name: 'Api.Url', sortOrder: 0 });
    expect(saved.scopes).toEqual([{ id: 0, variableId: 0, scopeType: VariableScopeType.Environment, scopeValue: '1' }]);
  });

  it('turns filled draft rows into new variables with negative local ids', () => {
    const filled = { ...createDraftValueRow(), value: 'x' };
    const empty = createDraftValueRow();

    expect([filled, empty].map(isDraftRowFilled)).toEqual([true, false]);

    const [created] = draftRowsToVariables(' New.Var ', [filled], 7, 3);
    expect(created).toMatchObject({ name: 'New.Var', value: 'x', variableSetId: 7, sortOrder: 3 });
    expect(created.id).toBeLessThan(0);
  });
});
