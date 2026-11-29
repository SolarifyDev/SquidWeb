import React, { useCallback, useEffect, useState } from 'react';
import { useBeforeUnload } from 'react-router-dom';
import { Dropdown, Tabs, message } from 'antd';
import { MoreOutlined } from '@ant-design/icons';
import { GetVariableSet, UpdateVariableSet, VariableDto, VariableSetDto } from 'pages/apis/variableSet';
import { VariablesTable } from './VariablesTable';
import { useVariablesEditing } from './useVariablesEditing';
import { ScopeDimension, normalizeVariablesForUpdate } from './variableModel';

export type VariablesTab = 'variables' | 'templates' | 'usage' | 'settings';

export const VARIABLES_TABS: VariablesTab[] = ['variables', 'templates', 'usage', 'settings'];

const MIN_SAVING_FEEDBACK_MS = 400;

interface VariablesWorkspaceProps {
  variableSetId: number | null;
  title: React.ReactNode;
  breadcrumb?: React.ReactNode;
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

function useSaveShortcut(enabled: boolean, onSave: () => void) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return;

      event.preventDefault();
      if (enabled) onSave();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled, onSave]);
}

function SaveButton({ dirty, saving, onSave }: { dirty: boolean; saving: boolean; onSave: () => void }) {
  return (
    <button type="button" title="Save (⌘S)" className="sq-btn sq-btn-primary min-w-[72px]" disabled={!dirty || saving} aria-busy={saving} onClick={onSave}>
      {saving ? <><span className="sq-btn-spinner" aria-hidden />Saving…</> : 'Save'}
    </button>
  );
}

function ComingSoon({ label }: { label: string }) {
  return <div className="py-16 text-center text-sm text-slate-400">{label} coming soon</div>;
}

export function VariablesWorkspace({ variableSetId, title, breadcrumb, dimensions, scopeOptionsLoading, activeTab, onTabChange, onLoaded }: VariablesWorkspaceProps) {
  const [variableSet, setVariableSet] = useState<VariableSetDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const editing = useVariablesEditing(variableSetId ?? 0);
  const { reset } = editing;

  const applyLoaded = useCallback((data: VariableSetDto) => {
    setVariableSet(data);
    reset(visibleVariables(data));
    onLoaded?.(data);
  }, [reset, onLoaded]);

  useEffect(() => {
    if (variableSetId == null) return;

    setLoading(true);
    GetVariableSet(variableSetId).then(applyLoaded).catch(() => message.error('Failed to load variables')).finally(() => setLoading(false));
  }, [variableSetId]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useCallback(async () => {
    if (!variableSet || saving) return;

    setSaving(true);
    try {
      const command = { id: variableSet.id, ownerId: variableSet.ownerId, ownerType: variableSet.ownerType, spaceId: variableSet.spaceId, Name: (variableSet.name ?? '').trim(), Description: (variableSet.description ?? '').trim(), variables: normalizeVariablesForUpdate(editing.variablesToSave()) };
      await Promise.all([UpdateVariableSet(command), delay(MIN_SAVING_FEEDBACK_MS)]);
      applyLoaded(await GetVariableSet(variableSet.id));
      message.success('Variables saved');
    } catch {
      message.error('Failed to save variables');
    } finally {
      setSaving(false);
    }
  }, [variableSet, saving, editing, applyLoaded]);

  useSaveShortcut(editing.isDirty, save);

  useBeforeUnload(useCallback((event) => {
    if (!editing.isDirty) return;
    event.preventDefault();
    event.returnValue = '';
  }, [editing.isDirty]));

  const overflowItems = [{ key: 'discard', label: 'Discard unsaved changes', disabled: !editing.isDirty, danger: true }];

  const tabItems = [
    { key: 'variables', label: 'Variables', children: <VariablesTable editing={editing} dimensions={dimensions} scopeOptionsLoading={scopeOptionsLoading} loading={loading} /> },
    { key: 'templates', label: 'Variable Templates', children: <ComingSoon label="Variable Templates" /> },
    { key: 'usage', label: 'Usage', children: <ComingSoon label="Usage" /> },
    { key: 'settings', label: 'Settings', children: <ComingSoon label="Settings" /> },
  ];

  return (
    <div className="overflow-visible rounded-xl border border-slate-200/70 bg-white shadow-card">
      <div className="border-b border-slate-200 px-6 pb-4 pt-4">
        {breadcrumb}
        <div className={`flex items-center justify-between gap-4 ${breadcrumb ? 'mt-1.5' : ''}`}>
          <div className="flex min-w-0 items-center gap-3">
            <h1 className="m-0 truncate text-2xl font-semibold text-slate-900">{title}</h1>
            {editing.isDirty && <span className="sq-var-pill sq-var-pill-amber animate-fade-in">Unsaved changes</span>}
          </div>
          <div className="flex items-center gap-2">
            <SaveButton dirty={editing.isDirty} saving={saving} onSave={save} />
            <Dropdown trigger={['click']} placement="bottomRight" menu={{ items: overflowItems, onClick: ({ key }) => key === 'discard' && editing.discardAll() }}>
              <button type="button" className="sq-btn sq-btn-icon" aria-label="More actions"><MoreOutlined /></button>
            </Dropdown>
          </div>
        </div>
      </div>

      <div className="px-6">
        <Tabs items={tabItems} activeKey={activeTab} onChange={(key) => onTabChange(key as VariablesTab)} className="[&_.ant-tabs-nav]:mb-0 [&_.ant-tabs-tab]:px-3 [&_.ant-tabs-tab]:py-3" />
      </div>
    </div>
  );
}
