import { VariableDto, VariableScopeDto, VariableScopeType, VariableType } from 'pages/apis/variableSet';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface ScopeOption {
  value: string;
  label: string;
}

// One scopable axis (environment, target tag, channel, …). Each page decides which axes apply and how values are keyed.
export interface ScopeDimension {
  type: VariableScopeType;
  label: string;
  placeholder: string;
  options: ScopeOption[];
}

export interface VariableGroup {
  name: string;
  entries: VariableDto[];
}

export interface DraftValueRow {
  id: string;
  value: string;
  description: string;
  type: VariableType;
  isSensitive: boolean;
  scopes: VariableScopeDto[];
}

export type VariableValueKind = 'Text' | 'Sensitive';

export interface VariableFilter {
  text: string;
  modifiedOnly: boolean;
}

export type ScopeLabelResolver = (scope: VariableScopeDto) => string;

export type RowState = 'unchanged' | 'modified' | 'added' | 'deleted';

// ── Identity ──────────────────────────────────────────────────────────────────

let localIdSeed = 0;

// Locally created rows get negative ids so they can never collide with server ids.
export function nextLocalId(): number {
  localIdSeed += 1;
  return -(Date.now() * 1000 + localIdSeed);
}

export function createDraftValueRow(): DraftValueRow {
  return { id: `draft-${nextLocalId()}`, value: '', description: '', type: VariableType.String, isSensitive: false, scopes: [] };
}

// ── Value kind ────────────────────────────────────────────────────────────────

export function toValueKind(variable: Pick<VariableDto, 'type' | 'isSensitive'>): VariableValueKind {
  return variable.isSensitive || variable.type === VariableType.Password ? 'Sensitive' : 'Text';
}

export function fromValueKind(kind: VariableValueKind): Pick<VariableDto, 'type' | 'isSensitive'> {
  return kind === 'Sensitive' ? { type: VariableType.Password, isSensitive: true } : { type: VariableType.String, isSensitive: false };
}

export function isMultiline(text: string): boolean {
  return /\r|\n/.test(text ?? '');
}

export function lineCount(text: string): number {
  return (text ?? '').replace(/\r\n?/g, '\n').split('\n').length;
}

// ── Grouping & filtering ──────────────────────────────────────────────────────

export function groupVariables(variables: VariableDto[]): VariableGroup[] {
  const map = new Map<string, VariableDto[]>();

  for (const variable of variables) map.set(variable.name, [...(map.get(variable.name) ?? []), variable]);

  return Array.from(map.entries()).map(([name, entries]) => ({ name, entries }));
}

function matchesText(variable: VariableDto, text: string, resolveScopeLabel: ScopeLabelResolver): boolean {
  if (!text) return true;

  const needle = text.toLowerCase();
  const visibleValue = variable.isSensitive ? '' : variable.value ?? '';
  const haystack = [variable.name, visibleValue, variable.description, ...(variable.scopes ?? []).map(resolveScopeLabel)];

  return haystack.some((part) => (part ?? '').toLowerCase().includes(needle));
}

export function filterVariables(variables: VariableDto[], filter: VariableFilter, resolveScopeLabel: ScopeLabelResolver, rowState: (variable: VariableDto) => RowState): VariableDto[] {
  return variables.filter((variable) => matchesText(variable, filter.text.trim(), resolveScopeLabel) && (!filter.modifiedOnly || rowState(variable) !== 'unchanged'));
}

// ── Change tracking ───────────────────────────────────────────────────────────

export function scopeSignature(scopes: VariableScopeDto[]): string {
  return (scopes ?? []).map((scope) => `${scope.scopeType}:${(scope.scopeValue ?? '').trim()}`).sort().join('|');
}

export function areVariablesEquivalent(a: VariableDto, b: VariableDto): boolean {
  if (a === b) return true;

  return (a.name ?? '').trim() === (b.name ?? '').trim()
    && (a.value ?? '') === (b.value ?? '')
    && (a.description ?? '') === (b.description ?? '')
    && a.type === b.type
    && a.isSensitive === b.isSensitive
    && scopeSignature(a.scopes ?? []) === scopeSignature(b.scopes ?? []);
}

export function resolveRowState(variable: VariableDto, baseline: Map<number, VariableDto>, deletedIds: Set<number>): RowState {
  if (deletedIds.has(variable.id)) return 'deleted';

  const original = baseline.get(variable.id);

  if (!original) return 'added';

  return areVariablesEquivalent(variable, original) ? 'unchanged' : 'modified';
}

export function hasVariableChanges(current: VariableDto[], original: VariableDto[], deletedIds: Set<number>): boolean {
  if (deletedIds.size > 0 || current.length !== original.length) return true;

  const baseline = new Map(original.map((item) => [item.id, item]));

  return current.some((item) => resolveRowState(item, baseline, deletedIds) !== 'unchanged');
}

// ── Scopes ────────────────────────────────────────────────────────────────────

function uniqueTrimmed(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => (value ?? '').trim()).filter(Boolean)));
}

export function uniqueScopeOptions(options: ScopeOption[]): ScopeOption[] {
  const seen = new Set<string>();

  return options.filter((option) => {
    const key = option.value.trim();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map((option) => ({ value: option.value.trim(), label: option.label }));
}

// Older data may hold a label where an id is expected (or vice versa); map it onto the option's value when we can.
function normalizeToOptionValues(rawValues: string[], options: ScopeOption[]): string[] {
  const values = new Set(options.map((option) => option.value));
  const valueByLabel = new Map(options.map((option) => [option.label.trim().toLowerCase(), option.value] as const));

  return uniqueTrimmed(rawValues.map((raw) => {
    const trimmed = (raw ?? '').trim();
    return values.has(trimmed) ? trimmed : valueByLabel.get(trimmed.toLowerCase()) ?? trimmed;
  }));
}

export function selectedValuesFor(scopes: VariableScopeDto[], dimension: ScopeDimension): string[] {
  return normalizeToOptionValues((scopes ?? []).filter((scope) => scope.scopeType === dimension.type).map((scope) => scope.scopeValue), dimension.options);
}

// Replaces one dimension's scopes, leaving every other scope type (including ones this page does not edit) untouched.
export function withDimensionValues(scopes: VariableScopeDto[], dimension: ScopeDimension, values: string[], variableId: number): VariableScopeDto[] {
  const others = (scopes ?? []).filter((scope) => scope.scopeType !== dimension.type);
  const next = uniqueTrimmed(values).map((scopeValue) => ({ id: nextLocalId(), variableId, scopeType: dimension.type, scopeValue }));

  return [...others, ...next];
}

export function createScopeLabelResolver(dimensions: ScopeDimension[]): ScopeLabelResolver {
  const labels = new Map(dimensions.flatMap((dimension) => dimension.options.map((option) => [`${dimension.type}:${option.value}`, option.label] as const)));

  return (scope) => {
    const raw = (scope.scopeValue ?? '').trim();
    return labels.get(`${scope.scopeType}:${raw}`) ?? raw;
  };
}

// ── Persistence ───────────────────────────────────────────────────────────────

export function normalizeVariablesForUpdate(variables: VariableDto[]): VariableDto[] {
  return variables.map((variable, index) => ({
    id: 0,
    variableSetId: 0,
    name: (variable.name ?? '').trim(),
    value: variable.value ?? '',
    description: variable.description ?? '',
    type: variable.type ?? VariableType.String,
    isSensitive: variable.isSensitive ?? false,
    sortOrder: index,
    lastModifiedOn: null,
    lastModifiedBy: '',
    scopes: (variable.scopes ?? []).map((scope) => ({ id: 0, variableId: 0, scopeType: scope.scopeType, scopeValue: scope.scopeValue ?? '' })),
  }));
}

export function draftRowsToVariables(name: string, rows: DraftValueRow[], variableSetId: number, startOrder: number): VariableDto[] {
  return rows.map((row, index) => {
    const id = nextLocalId();
    return {
      id,
      variableSetId,
      name: name.trim(),
      value: row.value,
      description: row.description,
      type: row.type,
      isSensitive: row.isSensitive,
      sortOrder: startOrder + index,
      lastModifiedOn: null,
      lastModifiedBy: '',
      scopes: row.scopes.map((scope) => ({ ...scope, id: nextLocalId(), variableId: id })),
    };
  });
}

export function isDraftRowFilled(row: DraftValueRow): boolean {
  return row.value.trim().length > 0 || row.scopes.length > 0;
}
