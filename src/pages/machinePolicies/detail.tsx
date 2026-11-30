import React, { useEffect, useState } from 'react'
import { Tabs, message } from 'antd'
import { useNavigate, useParams } from 'react-router-dom'
import PageContainer from 'components/PageContainer'
import { DetailHeader, EmptyState, ListSkeleton, StatusChip, confirmDelete } from 'components/listPage/ListPage'
import { isDirty } from 'components/listPage/listModel'
import { showDeleteFailure } from 'components/deleteFailure'
import { apiErrorMessage } from 'utils/apiErrors'
import { MachinePolicyDto, deleteMachinePolicy, getMachinePolicy, saveMachinePolicy } from 'pages/apis/machinePolicy'
import { useSpace } from 'contexts/SpaceContext'
import { CollapseByDefaultContext, ExpandAllContext, type ExpandAllSignal } from 'pages/project-detail/step-editors/shared/CollapsibleSection'
import { createDefaultMachinePolicy, hasErrors, normalizePolicy, parseMachinePolicyId, patchSection, policyPath, toSavePayload, validatePolicy, type PolicyErrors, type SectionPatcher } from './machinePolicyModel'
import { PolicyUsage } from './PolicyUsage'
import { GeneralSections } from './sections/GeneralSections'
import { HealthCheckSections } from './sections/HealthCheckSections'
import { ConnectivitySections } from './sections/ConnectivitySections'
import { UpdateSections } from './sections/UpdateSections'
import { CleanupSections, RecoverySections } from './sections/RecoveryCleanupSections'
import type { PolicySectionProps } from './sections/sectionKit'

type PolicyTab = 'details' | 'usage'

// Loads the saved policy (or a fresh default for "new") and keeps the editable draft beside it, so dirty = draft ≠ loaded.
function usePolicyDraft(policyId: number | null, spaceId: number) {
  const [loaded, setLoaded] = useState<MachinePolicyDto | null>(() => (policyId == null ? createDefaultMachinePolicy(spaceId) : null))
  const [draft, setDraft] = useState<MachinePolicyDto>(() => createDefaultMachinePolicy(spaceId))
  const [failed, setFailed] = useState(false)

  const reset = (policy: MachinePolicyDto) => { setLoaded(policy); setDraft(policy) }

  useEffect(() => {
    let mounted = true
    setFailed(false)

    if (policyId == null) reset(createDefaultMachinePolicy(spaceId))
    else getMachinePolicy(policyId).then((policy) => { if (mounted) reset(normalizePolicy(policy, spaceId)) }).catch(() => { if (mounted) setFailed(true) })

    return () => { mounted = false }
  }, [policyId, spaceId])

  return { loaded, draft, setDraft, reset, failed }
}

// "Expand all / Collapse all" broadcast to every CollapsibleSection beneath ExpandAllContext.
function useExpandAll() {
  const [signal, setSignal] = useState<ExpandAllSignal | null>(null)
  const broadcast = (open: boolean) => setSignal((previous) => ({ open, version: (previous?.version ?? 0) + 1 }))

  return { signal, broadcast }
}

const MachinePolicyDetail: React.FC = () => {
  const navigate = useNavigate()
  const { policyId: rawPolicyId, tab } = useParams<{ policyId: string; tab?: string }>()
  const { space } = useSpace()
  const policyId = parseMachinePolicyId(rawPolicyId)
  const isCreate = policyId == null
  const basePath = `/${space.slug}/infrastructure/machinepolicies`

  const { loaded, draft, setDraft, reset, failed } = usePolicyDraft(policyId, space.id)
  const { signal, broadcast } = useExpandAll()
  const [saving, setSaving] = useState(false)
  const [showErrors, setShowErrors] = useState(false)

  const activeTab: PolicyTab = tab === 'usage' && !isCreate ? 'usage' : 'details'
  const dirty = loaded != null && isDirty(loaded, draft)
  const errors: PolicyErrors = showErrors ? validatePolicy(draft) : {}
  const patch: SectionPatcher = (key, value) => setDraft((policy) => patchSection(policy, key, value))

  const save = async () => {
    if (hasErrors(validatePolicy(draft))) {
      setShowErrors(true)
      broadcast(true)
      return
    }

    setSaving(true)
    try {
      const saved = normalizePolicy(await saveMachinePolicy({ machinePolicy: toSavePayload(draft, policyId, space.id) }), space.id)
      reset(saved)
      setShowErrors(false)
      message.success(isCreate ? 'Machine policy added' : 'Saved')
      if (isCreate) navigate(policyPath(space.slug, saved.id), { replace: true })
    } catch (error) {
      message.error(apiErrorMessage(error, 'Failed to save the machine policy'))
    } finally {
      setSaving(false)
    }
  }

  const askDelete = () => confirmDelete({
    kind: 'machine policy',
    name: loaded?.name ?? draft.name,
    consequence: 'The policy and all of its settings are removed. This cannot be undone.',
    onConfirm: async () => {
      try {
        await deleteMachinePolicy({ id: policyId as number, spaceId: space.id })
        message.success('Machine policy deleted')
        navigate(basePath)
      } catch (error) {
        showDeleteFailure(error, 'Failed to delete the machine policy')
      }
    },
  })

  const canDelete = !isCreate && loaded != null && !loaded.isDefault
  const menu = canDelete ? [{ key: 'delete', label: 'Delete', danger: true, onClick: askDelete }] : undefined
  const title = isCreate ? 'New Machine Policy' : loaded?.name || 'Machine Policy'
  const badges = loaded?.isDefault ? <StatusChip tone="neutral" dot={false}>Default</StatusChip> : null
  const changeTab = (next: string) => navigate(`${basePath}/${rawPolicyId}${next === 'usage' ? '/usage' : ''}`, { replace: true })

  const renderBody = () => {
    if (failed) return <EmptyState title="Couldn't load this machine policy" description="It may have been deleted, or the server is unreachable. Go back to the list and try again." action={<button type="button" className="sq-btn sq-btn-secondary" onClick={() => navigate(basePath)}>Back to Machine Policies</button>} />
    if (!loaded) return <div className="sq-list-card"><ListSkeleton rows={6} /></div>
    if (activeTab === 'usage') return <div className="sq-list-card"><PolicyUsage policyId={policyId as number} spaceId={space.id} spaceSlug={space.slug} /></div>

    return <PolicyForm key={policyId ?? 'new'} collapsed={!isCreate} signal={signal} onExpandAll={broadcast} sectionProps={{ draft, setDraft, patch, errors }} />
  }

  return (
    <PageContainer>
      <DetailHeader backTo={basePath} backLabel="Machine Policies" title={title} badges={badges} dirty={dirty} saving={saving} onSave={save} menu={menu} />
      {isCreate ? null : <Tabs className="mb-2" activeKey={activeTab} onChange={changeTab} items={[{ key: 'details', label: 'Details' }, { key: 'usage', label: 'Usage' }]} />}
      {renderBody()}
    </PageContainer>
  )
}

interface PolicyFormProps {
  collapsed: boolean
  signal: ExpandAllSignal | null
  onExpandAll: (open: boolean) => void
  sectionProps: PolicySectionProps
}

// New policies open every section; saved ones start collapsed so the summaries read at a glance.
function PolicyForm({ collapsed, signal, onExpandAll, sectionProps }: PolicyFormProps) {
  return (
    <CollapseByDefaultContext.Provider value={collapsed}>
      <ExpandAllContext.Provider value={signal}>
        <div className="mb-2 flex justify-end gap-1">
          <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={() => onExpandAll(true)}>Expand all</button>
          <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={() => onExpandAll(false)}>Collapse all</button>
        </div>

        <div className="space-y-3 pb-10">
          <GeneralSections {...sectionProps} />
          <HealthCheckSections {...sectionProps} />
          <ConnectivitySections {...sectionProps} />
          <UpdateSections {...sectionProps} />
          <RecoverySections {...sectionProps} />
          <CleanupSections {...sectionProps} />
        </div>
      </ExpandAllContext.Provider>
    </CollapseByDefaultContext.Provider>
  )
}

export default MachinePolicyDetail
