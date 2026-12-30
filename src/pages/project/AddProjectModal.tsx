import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Input, Modal, Select, message } from 'antd';
import type { InputRef } from 'antd';
import { createProject, type ProjectDto } from 'pages/apis/project';
import { getLifecycles, type LifecycleDto } from 'pages/apis/lifecycle';
import { getAllProjectGroups, type ProjectGroupDto } from 'pages/apis/projectGroup';
import { apiErrorMessage } from 'utils/apiErrors';
import { useFocusWhenOpen } from 'components/useFocusWhenOpen';
import { projectNameProblem } from './projectsModel';
import { ProjectAvatar } from './ProjectAvatar';

interface AddProjectModalProps {
  open: boolean;
  spaceId: number;
  spaceSlug: string;
  groups: ProjectGroupDto[];
  defaultGroupId?: number;
  existingNames: string[];
  onClose: () => void;
  onCreated: (project: ProjectDto) => void;
  /** The authoritative group list, so the page can drop a group that no longer exists. */
  onGroupsLoaded: (groups: ProjectGroupDto[]) => void;
}

interface ProjectDraft {
  name: string;
  description: string;
  groupId?: number;
  lifecycleId?: number;
}

function useLifecycles(open: boolean, spaceId: number) {
  const [lifecycles, setLifecycles] = useState<LifecycleDto[]>([]);
  const [loadedSpaceId, setLoadedSpaceId] = useState(spaceId);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    setLoading(true);
    getLifecycles({ pageIndex: 1, pageSize: 200 })
      .then((response) => { if (!cancelled) { setLifecycles(response.lifecycles ?? []); setLoadedSpaceId(spaceId); } })
      .catch(() => { if (!cancelled) { setLifecycles([]); setLoadedSpaceId(spaceId); } })
      .finally(() => { if (!cancelled) setLoading(false); });

    return () => { cancelled = true; };
  }, [open, spaceId]);

  // Until the new space's lifecycles arrive, never offer the previous space's list.
  return { lifecycles: loadedSpaceId === spaceId ? lifecycles : [], loading };
}

function buildCreateCommand(draft: ProjectDraft, spaceId: number) {
  return {
    project: {
      id: 0,
      name: draft.name.trim(),
      slug: '',
      isDisabled: false,
      variableSetId: 0,
      deploymentProcessId: 0,
      projectGroupId: draft.groupId as number,
      lifecycleId: draft.lifecycleId as number,
      autoCreateRelease: false,
      json: JSON.stringify({ description: draft.description.trim() }),
      includedLibraryVariableSetIds: [],
      discreteChannelRelease: false,
      clonedFromProjectId: null,
      spaceId,
      lastModified: new Date().toISOString(),
      allowIgnoreChannelRules: false,
    },
  };
}

// Octopus' "Add New Project": name, description, group, lifecycle — then straight into the new project.
export function AddProjectModal({ open, spaceId, spaceSlug, groups, defaultGroupId, existingNames, onClose, onCreated, onGroupsLoaded }: AddProjectModalProps) {
  const { lifecycles, loading } = useLifecycles(open, spaceId);
  const [draft, setDraft] = useState<ProjectDraft>({ name: '', description: '' });
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [groupOptions, setGroupOptions] = useState<ProjectGroupDto[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(false);
  const [groupsError, setGroupsError] = useState<string | null>(null);
  const [groupsRetry, setGroupsRetry] = useState(0);
  const nameRef = useRef<InputRef>(null);
  // Read through a ref so a parent passing a fresh callback never restarts the group read.
  const onGroupsLoadedRef = useRef(onGroupsLoaded);
  useFocusWhenOpen(nameRef, open);

  useEffect(() => { onGroupsLoadedRef.current = onGroupsLoaded }, [onGroupsLoaded]);

  useEffect(() => {
    if (open) {
      const spaceGroups = groups.filter((group) => group.spaceId === spaceId);
      setDraft({ name: '', description: '', groupId: spaceGroups.find((group) => group.id === defaultGroupId)?.id ?? spaceGroups[0]?.id });
      setGroupOptions(spaceGroups);
      setGroupsError(null);
      setTouched(false);
    }
  }, [open, spaceId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    setGroupsLoading(true);
    setGroupsError(null);
    getAllProjectGroups(spaceId, { noCache: true })
      .then((availableGroups) => {
        if (cancelled) return;
        // The uncached read is authoritative: a group deleted elsewhere must disappear from the options,
        // so it can never be submitted.
        onGroupsLoadedRef.current(availableGroups);
        setGroupOptions(availableGroups);
        setDraft((current) => ({
          ...current,
          groupId: current.groupId != null
            ? (availableGroups.some((group) => group.id === current.groupId) ? current.groupId : undefined)
            : (availableGroups.find((group) => group.id === defaultGroupId)?.id ?? availableGroups[0]?.id),
        }));
      })
      .catch((error) => {
        if (!cancelled) setGroupsError(apiErrorMessage(error, 'Could not load project groups'));
      })
      .finally(() => { if (!cancelled) setGroupsLoading(false); });

    return () => { cancelled = true; };
  }, [open, spaceId, defaultGroupId, groupsRetry]);

  useEffect(() => {
    if (open && draft.lifecycleId == null && lifecycles.length > 0) setDraft((current) => ({ ...current, lifecycleId: lifecycles[0].id }));
  }, [open, lifecycles]); // eslint-disable-line react-hooks/exhaustive-deps

  const nameProblem = projectNameProblem(draft.name, existingNames);
  const noGroups = !groupsLoading && !groupsError && groupOptions.length === 0;
  // A group that disappeared from the authoritative list is cleared, never silently swapped for another.
  const selectionRemoved = !groupsLoading && !groupsError && groupOptions.length > 0 && draft.groupId == null;
  const ready = !nameProblem && groupOptions.some((group) => group.id === draft.groupId) && draft.lifecycleId != null;
  const lifecycle = lifecycles.find((item) => item.id === draft.lifecycleId);

  const submit = async () => {
    setTouched(true);
    if (!ready || saving) return;

    setSaving(true);
    try {
      onCreated(await createProject(buildCreateCommand(draft, spaceId)));
    } catch (error) {
      message.error(apiErrorMessage(error, 'Could not create the project'));
    } finally {
      setSaving(false);
    }
  };

  const update = (patch: Partial<ProjectDraft>) => setDraft((current) => ({ ...current, ...patch }));

  return (
    <Modal open={open} title={null} footer={null} width={560} centered destroyOnHidden maskClosable={!saving} onCancel={() => { if (!saving) onClose(); }}>
      <div className="flex items-center gap-3 pb-4">
        <ProjectAvatar name={draft.name.trim() || 'New project'} size={40} />
        <div>
          <div className="text-[17px] font-semibold text-slate-900">Add New Project</div>
          <div className="text-[13px] text-slate-500">A project holds one deployable thing: its process, variables and releases.</div>
        </div>
      </div>

      <div className="space-y-4">
        <Field label="Name" error={touched || draft.name ? nameProblem : null}>
          <Input ref={nameRef} size="large" placeholder="For example Checkout Service" value={draft.name} status={(touched || draft.name) && nameProblem ? 'error' : undefined} onChange={(event) => update({ name: event.target.value })} onPressEnter={() => void submit()} />
        </Field>

        <Field label="Description" hint="Optional. What it deploys, who owns it.">
          <Input.TextArea autoSize={{ minRows: 2, maxRows: 6 }} placeholder="Describe the service, component or database" value={draft.description} onChange={(event) => update({ description: event.target.value })} />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Project group"
            hint={noGroups ? 'This space has no project groups yet. Create a project group first, then add a project to it.' : undefined}
            error={selectionRemoved ? 'The selected group is no longer available. Choose a group.' : null}
          >
            <Select className="w-full" loading={groupsLoading} disabled={noGroups} value={groupOptions.some((group) => group.id === draft.groupId) ? draft.groupId : undefined} onChange={(groupId) => update({ groupId })} options={groupOptions.map((group) => ({ value: group.id, label: group.name }))} placeholder={groupsLoading ? 'Loading…' : noGroups ? 'No project groups yet' : 'Choose a group'} />
          </Field>
          <Field label="Lifecycle">
            <Select className="w-full" loading={loading} value={draft.lifecycleId} onChange={(lifecycleId) => update({ lifecycleId })} options={lifecycles.map((item) => ({ value: item.id, label: item.name }))} placeholder={loading ? 'Loading…' : 'Choose a lifecycle'} />
          </Field>
        </div>

        {groupsError ? (
          <div role="alert" className="text-[12.5px] text-rose-600">
            {groupsError}
            <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm ml-2" onClick={() => setGroupsRetry((current) => current + 1)}>Retry loading groups</button>
          </div>
        ) : null}

        <LifecyclePreview lifecycle={lifecycle} spaceSlug={spaceSlug} />
      </div>

      <div className="mt-6 flex items-center justify-end gap-2">
        <button type="button" className="sq-btn sq-btn-neutral" disabled={saving} onClick={onClose}>Cancel</button>
        <button type="button" className={`sq-btn sq-btn-primary ${saving ? 'is-loading' : ''}`} aria-busy={saving} disabled={saving || noGroups || (touched && !ready)} onClick={() => void submit()}>
          {saving ? <span className="sq-btn-spinner" aria-hidden /> : null}
          {saving ? 'Creating…' : 'Create Project'}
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

// Shows where releases of this project will go, so the lifecycle choice isn't a guess.
function LifecyclePreview({ lifecycle, spaceSlug }: { lifecycle?: LifecycleDto; spaceSlug: string }) {
  const phases = useMemo(() => [...(lifecycle?.phases ?? [])].sort((a, b) => a.sortOrder - b.sortOrder), [lifecycle]);

  if (!lifecycle) return null;

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2.5 text-[12.5px] text-slate-500">
      {phases.length > 0 ? <PhaseChain names={phases.map((phase) => (phase.isOptionalPhase ? `${phase.name} (optional)` : phase.name))} /> : <span>Releases can go to any environment, in environment order.</span>}
      <Link to={`/${spaceSlug}/lifecycles`} className="ml-2 text-squid-blue hover:underline" target="_blank" rel="noreferrer">Manage lifecycles</Link>
    </div>
  );
}

function PhaseChain({ names }: { names: string[] }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {names.map((name, index) => (
        <React.Fragment key={`${name}-${index}`}>
          {index > 0 ? <span className="text-slate-300">→</span> : null}
          <span className="rounded-md bg-white px-1.5 py-0.5 font-medium text-slate-700 ring-1 ring-slate-200">{name}</span>
        </React.Fragment>
      ))}
    </span>
  );
}
