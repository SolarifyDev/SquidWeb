import React, { useEffect, useRef, useState } from 'react';
import { Input, Modal, Select, message } from 'antd';
import type { InputRef } from 'antd';
import { createSpace, type SpaceDto } from 'pages/apis/space';
import { getTeams } from 'pages/apis/team';
import { getUsers } from 'pages/apis/user';
import { apiErrorMessage } from 'utils/apiErrors';
import { useFocusWhenOpen } from 'components/useFocusWhenOpen';
import { formatUserLabel, isAutoSpaceOwnersTeam, normalizeIdList, normalizeSpaceSlug, spaceNameProblem } from './spaceModel';

interface AddSpaceModalProps {
  open: boolean;
  existingNames: string[];
  onClose: () => void;
  onCreated: (space: SpaceDto) => void;
}

interface Option {
  value: number;
  label: string;
}

interface SpaceDraft {
  name: string;
  slug: string;
  ownerUserIds: number[];
  ownerTeamIds: number[];
}

const EMPTY_DRAFT: SpaceDraft = { name: '', slug: '', ownerUserIds: [], ownerTeamIds: [] };

// Who can manage the new space: people and system-level teams (not the per-space owner teams the server makes).
function useManagerOptions(open: boolean) {
  const [users, setUsers] = useState<Option[]>([]);
  const [teams, setTeams] = useState<Option[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    setLoading(true);
    Promise.all([getUsers({ pageIndex: 1, pageSize: 1000 }), getTeams({ spaceId: 0 })])
      .then(([userResult, teamResult]) => {
        if (cancelled) return;
        setUsers((userResult.users ?? []).map((user) => ({ value: user.id, label: formatUserLabel(user) })).sort((a, b) => a.label.localeCompare(b.label)));
        setTeams((teamResult.teams ?? []).filter((team) => !isAutoSpaceOwnersTeam(team.name)).map((team) => ({ value: team.id, label: team.name })).sort((a, b) => a.label.localeCompare(b.label)));
      })
      .catch(() => { if (!cancelled) { setUsers([]); setTeams([]); } })
      .finally(() => { if (!cancelled) setLoading(false); });

    return () => { cancelled = true; };
  }, [open]);

  return { users, teams, loading };
}

export function AddSpaceModal({ open, existingNames, onClose, onCreated }: AddSpaceModalProps) {
  const [draft, setDraft] = useState<SpaceDraft>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const nameRef = useRef<InputRef>(null);
  const managers = useManagerOptions(open);

  useEffect(() => {
    if (!open) return;

    setDraft(EMPTY_DRAFT);
  }, [open]);

  useFocusWhenOpen(nameRef, open);

  const problem = spaceNameProblem(draft.name, existingNames);
  const generatedSlug = normalizeSpaceSlug(draft.name);
  const update = (patch: Partial<SpaceDraft>) => setDraft((current) => ({ ...current, ...patch }));

  const submit = async () => {
    if (problem || saving) return;

    setSaving(true);
    try {
      onCreated(await createSpace({ name: draft.name.trim(), slug: draft.slug.trim() || generatedSlug || undefined, ownerTeamIds: normalizeIdList(draft.ownerTeamIds), ownerUserIds: normalizeIdList(draft.ownerUserIds) }));
    } catch (error) {
      message.error(apiErrorMessage(error, 'Could not create the space'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} title="Add New Space" footer={null} width={560} centered destroyOnHidden maskClosable={!saving} onCancel={() => { if (!saving) onClose(); }}>
      <div className="space-y-4 pt-1">
        <Field label="Name" error={draft.name ? problem : null}>
          <Input ref={nameRef} size="large" placeholder="For example Payments Team" value={draft.name} status={draft.name && problem ? 'error' : undefined} onChange={(event) => update({ name: event.target.value })} onPressEnter={() => void submit()} />
        </Field>

        <Field label="Slug" hint={draft.slug ? 'Used in links to this space.' : generatedSlug ? `Leave blank to use “${generatedSlug}”.` : 'Generated from the name if left blank.'}>
          <Input placeholder={generatedSlug || 'payments-team'} value={draft.slug} onChange={(event) => update({ slug: event.target.value })} onPressEnter={() => void submit()} />
        </Field>

        <div className="rounded-lg border border-slate-200 bg-slate-50/60 px-4 py-3">
          <div className="text-[13.5px] font-semibold text-slate-800">Space managers</div>
          <p className="m-0 mt-1 text-[12.5px] leading-5 text-slate-500">They join this space's managers team and can manage everything in it. Server-wide settings stay outside the space.</p>

          <div className="mt-3 space-y-3">
            <Field label="Members">
              <Select<number[]> mode="multiple" className="w-full" value={draft.ownerUserIds} onChange={(ownerUserIds) => update({ ownerUserIds })} options={managers.users} loading={managers.loading} placeholder="Choose people" showSearch optionFilterProp="label" maxTagCount="responsive" notFoundContent={managers.loading ? 'Loading…' : 'No users'} />
            </Field>
            <Field label="Teams">
              <Select<number[]> mode="multiple" className="w-full" value={draft.ownerTeamIds} onChange={(ownerTeamIds) => update({ ownerTeamIds })} options={managers.teams} loading={managers.loading} placeholder="Choose teams" showSearch optionFilterProp="label" maxTagCount="responsive" notFoundContent={managers.loading ? 'Loading…' : 'No teams'} />
            </Field>
          </div>
        </div>
      </div>

      <div className="mt-6 flex items-center justify-end gap-2">
        <button type="button" className="sq-btn sq-btn-neutral" disabled={saving} onClick={onClose}>Cancel</button>
        <button type="button" className={`sq-btn sq-btn-primary ${saving ? 'is-loading' : ''}`} aria-busy={saving} disabled={Boolean(problem) || saving} onClick={() => void submit()}>
          {saving ? <span className="sq-btn-spinner" aria-hidden /> : null}
          {saving ? 'Creating…' : 'Create Space'}
        </button>
      </div>
    </Modal>
  );
}

function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-medium text-slate-700">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-[12.5px] text-rose-600">{error}</span> : hint ? <span className="mt-1 block text-[12.5px] text-slate-400">{hint}</span> : null}
    </label>
  );
}
