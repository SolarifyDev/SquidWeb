import React, { useCallback, useEffect, useState } from 'react';
import { Dropdown, message } from 'antd';
import { MoreOutlined, UndoOutlined } from '@ant-design/icons';
import { useSaveShortcut, useUnsavedLeaveWarning } from 'components/ui/useSaveShortcut';
import { GetVariableSet, UpdateVariableSet, VariableDto, VariableSetDto } from 'pages/apis/variableSet';
import { prefetchWhenQuiet } from 'routes/prefetch';
import { peekViewCache, writeViewCache } from 'utils/readCache';
import { VariablesTable } from './VariablesTable';
import { loadVariableEditorModal } from './VariableValueCell';
import { useVariablesEditing } from './useVariablesEditing';
import { ScopeDimension, normalizeVariablesForUpdate } from './variableModel';

export type VariablesTab = 'variables' | 'templates' | 'usage' | 'settings';

export const VARIABLES_TABS: VariablesTab[] = ['variables', 'templates', 'usage', 'settings'];

const MIN_SAVING_FEEDBACK_MS = 400;

interface VariablesWorkspaceProps {
  variableSetId: number | null;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  breadcrumb?: React.ReactNode;
  headerExtra?: React.ReactNode;
  /** When true (inside ProjectDetail's unified surface sheet), renders flush without an outer card border. */
  embedded?: boolean;
  dimensions: ScopeDimension[];
  scopeOptionsLoading: boolean;
  activeTab: VariablesTab;
  onTabChange: (tab: VariablesTab) => void;
  onLoaded?: (variableSet: VariableSetDto) => void;
}

// Hides only the metadata rows the API mirrors from the set's own Name/Description; a user variable called "Name" stays visible.
export function visibleVariables(variableSet: VariableSetDto): VariableDto[] {
  const name = (variableSet.name ?? variableSet.Name ?? '').trim();
  const description = (variableSet.description ?? variableSet.Description ?? '').trim();

  return (variableSet.variables ?? variableSet.Variables ?? []).filter((item) => {
    const key = item.name?.trim().toLowerCase();
    const value = (item.value ?? '').trim();
    const unscoped = (item.scopes ?? []).length === 0;

    if (key === 'name' && name && value === name && unscoped) return false;
    return !(key === 'description' && description && value === description && unscoped);
  });
}

function delay(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function SaveButton({ dirty, saving, onSave }: { dirty: boolean; saving: boolean; onSave: () => void }) {
  return (
    <button
      type="button"
      title="Save (⌘S)"
      className="sq-btn sq-btn-primary min-w-[78px]"
      disabled={!dirty || saving}
      aria-busy={saving}
      onClick={onSave}
    >
      {saving ? (
        <>
          <span className="sq-btn-spinner" aria-hidden />
          Saving…
        </>
      ) : (
        'Save'
      )}
    </button>
  );
}

export function VariablesWorkspace({
  variableSetId,
  title,
  subtitle,
  breadcrumb,
  headerExtra,
  embedded = false,
  dimensions,
  scopeOptionsLoading,
  onLoaded,
}: VariablesWorkspaceProps) {
  const cacheKey = variableSetId != null ? `variable-set:${variableSetId}` : '';
  const initialCached = cacheKey ? peekViewCache<VariableSetDto>(cacheKey) : undefined;
  const [variableSet, setVariableSet] = useState<VariableSetDto | null>(() => initialCached ?? null);
  const [loading, setLoading] = useState(() => variableSetId != null && !initialCached);
  const [saving, setSaving] = useState(false);
  const editing = useVariablesEditing(variableSetId ?? 0);
  const { reset } = editing;

  const applyLoaded = useCallback(
    (data: VariableSetDto) => {
      setVariableSet(data);
      reset(visibleVariables(data));
      onLoaded?.(data);
    },
    [reset, onLoaded],
  );

  useEffect(() => {
    if (variableSetId == null) return;

    const warm = cacheKey ? peekViewCache<VariableSetDto>(cacheKey) : undefined;
    if (warm) {
      applyLoaded(warm);
      setLoading(false);
    } else {
      setLoading(true);
    }

    let cancelled = false;
    GetVariableSet(variableSetId)
      .then((fresh) => {
        if (cancelled) return;
        if (cacheKey) writeViewCache(cacheKey, fresh);
        applyLoaded(fresh);
      })
      .catch(() => {
        if (!cancelled && !warm) message.error('Failed to load variables');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [variableSetId]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useCallback(async () => {
    if (!variableSet || saving) return;

    setSaving(true);
    try {
      const command = {
        id: variableSet.id,
        ownerId: variableSet.ownerId,
        ownerType: variableSet.ownerType,
        spaceId: variableSet.spaceId,
        Name: (variableSet.name ?? '').trim(),
        Description: (variableSet.description ?? '').trim(),
        variables: normalizeVariablesForUpdate(editing.variablesToSave()),
      };
      await Promise.all([UpdateVariableSet(command), delay(MIN_SAVING_FEEDBACK_MS)]);
      const refreshed = await GetVariableSet(variableSet.id);
      if (cacheKey) writeViewCache(cacheKey, refreshed);
      applyLoaded(refreshed);
      message.success('Variables saved');
    } catch {
      message.error('Failed to save variables');
    } finally {
      setSaving(false);
    }
  }, [variableSet, saving, editing, applyLoaded, cacheKey]);

  useEffect(() => prefetchWhenQuiet([loadVariableEditorModal]), []);
  useSaveShortcut(editing.isDirty && !saving ? save : undefined);
  useUnsavedLeaveWarning(editing.isDirty);

  const overflowItems = [
    { key: 'discard', label: 'Discard unsaved changes', disabled: !editing.isDirty, danger: true },
  ];

  return (
    <div
      className={
        embedded
          ? 'flex min-h-full flex-col overflow-visible sq-page-enter'
          : 'mx-auto w-full max-w-[1280px] overflow-visible rounded-[14px] border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-surface)] shadow-card sq-page-enter'
      }
    >
      <div className="border-b border-[var(--sq-border-hairline)] px-6 py-4">
        {breadcrumb}
        <div className={`flex flex-wrap items-center justify-between gap-4 ${breadcrumb ? 'mt-1.5' : ''}`}>
          <div className="min-w-0">
            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
              <h1 className="m-0 truncate text-[21px] font-semibold tracking-[-0.02em] text-[var(--sq-text-primary)] leading-tight">
                {title}
              </h1>
              {editing.isDirty ? (
                <span className="sq-var-pill sq-var-pill-amber animate-fade-in">
                  {editing.modifiedCount > 0
                    ? `${editing.modifiedCount} unsaved ${editing.modifiedCount === 1 ? 'change' : 'changes'}`
                    : 'Unsaved changes'}
                </span>
              ) : null}
              {editing.draft.canCommit ? (
                <span className="sq-var-pill sq-var-pill-blue animate-fade-in">
                  Draft ready — press Enter or Add to list
                </span>
              ) : null}
            </div>
            {subtitle ? (
              <p className="m-0 mt-1 text-[13px] text-[#71717a]">{subtitle}</p>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            {headerExtra}
            {editing.isDirty ? (
              <button
                type="button"
                className="sq-btn sq-btn-neutral"
                disabled={saving}
                onClick={editing.discardAll}
              >
                <UndoOutlined className="text-[12px]" />
                <span>Discard</span>
              </button>
            ) : null}
            <SaveButton dirty={editing.isDirty} saving={saving} onSave={save} />
            <Dropdown
              trigger={['click']}
              placement="bottomRight"
              menu={{
                items: overflowItems,
                onClick: ({ key }) => key === 'discard' && editing.discardAll(),
              }}
            >
              <button type="button" className="sq-btn sq-btn-icon" aria-label="More actions">
                <MoreOutlined />
              </button>
            </Dropdown>
          </div>
        </div>
      </div>

      <div className="px-6 py-4">
        <VariablesTable
          editing={editing}
          dimensions={dimensions}
          scopeOptionsLoading={scopeOptionsLoading}
          loading={loading}
        />
      </div>
    </div>
  );
}
