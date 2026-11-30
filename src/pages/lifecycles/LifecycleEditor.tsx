import React, { useEffect, useState } from 'react'
import { message } from 'antd'
import { NodeIndexOutlined } from '@ant-design/icons'
import PageContainer from 'components/PageContainer'
import { DetailHeader, confirmDelete } from 'components/listPage/ListPage'
import { isDirty } from 'components/listPage/listModel'
import { showDeleteFailure } from 'components/deleteFailure'
import { createLifecycle, deleteLifecycles, updateLifecycle } from 'pages/apis/lifecycle'
import { apiErrorMessage } from 'utils/apiErrors'
import { LifecycleDraft, LifecycleRow, buildLifecycleDetail, nameError, newLifecycleBase, newPhase, readLifecycleDraft } from './lifecycleModel'
import { LifecyclePreview, LifecycleSettingsSections, PhasesSection } from './LifecycleSections'
import type { EnvironmentOption } from './PhaseCard'

interface LifecycleEditorProps {
  row?: LifecycleRow
  spaceId: number
  listPath: string
  environments: EnvironmentOption[]
  onSaved: (id: number | undefined, created: boolean) => Promise<void>
  onDeleted: (row: LifecycleRow) => void
}

function useLifecycleDraft(row?: LifecycleRow) {
  const [loaded, setLoaded] = useState<LifecycleDraft>(() => readLifecycleDraft(row))
  const [draft, setDraft] = useState<LifecycleDraft>(loaded)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    const next = readLifecycleDraft(row)
    setLoaded(next)
    setDraft(next)
    setVersion((current) => current + 1)
  }, [row])

  return { draft, setDraft, version, dirty: isDirty(loaded, draft) }
}

function useEnvironmentName(environments: EnvironmentOption[]) {
  const names = new Map(environments.map((env) => [env.id, env.name]))
  return (id: number) => names.get(id) ?? `Environment #${id}`
}

async function saveLifecycle(draft: LifecycleDraft, spaceId: number, row?: LifecycleRow): Promise<number | undefined> {
  if (!row) {
    const created = await createLifecycle({ lifecyclePhase: buildLifecycleDetail(draft, newLifecycleBase(draft, spaceId, `lifecycle-${Date.now()}`)) })
    return created?.lifecycle?.id
  }

  const base = row.summary ?? { ...newLifecycleBase(draft, spaceId, row.slug), id: row.id, slug: row.slug }
  await updateLifecycle({ id: row.id, lifecyclePhase: buildLifecycleDetail(draft, { ...base, id: row.id }) })
  return row.id
}

// The server answers a refused delete with the id in failIds rather than an error.
export async function deleteLifecycle(row: LifecycleRow) {
  const failed = await deleteLifecycles([row.id])
  if (failed.includes(row.id)) throw new Error(`“${row.name}” was not deleted. It is probably still used by a project or channel — move them to another lifecycle first.`)
}

// Create and edit share one page: sticky header (Save greyed until dirty, ⋮ Delete), settings rows, ordered phase cards and a live preview.
export function LifecycleEditor({ row, spaceId, listPath, environments, onSaved, onDeleted }: LifecycleEditorProps) {
  const { draft, setDraft, version, dirty } = useLifecycleDraft(row)
  const [saving, setSaving] = useState(false)
  const [showErrors, setShowErrors] = useState(false)
  const [addedKey, setAddedKey] = useState<string | null>(null)
  const environmentName = useEnvironmentName(environments)
  const isNew = !row

  const handleSave = async () => {
    if (nameError(draft)) { setShowErrors(true); return }

    setSaving(true)
    try {
      const id = await saveLifecycle(draft, spaceId, row)
      message.success(isNew ? 'Lifecycle created' : 'Saved')
      await onSaved(id, isNew)
    } catch (error) {
      message.error(apiErrorMessage(error, 'The lifecycle could not be saved'))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = () => {
    if (!row) return

    confirmDelete({
      kind: 'lifecycle',
      name: row.name,
      consequence: 'Projects and channels must not use it any more. This cannot be undone.',
      onConfirm: () => deleteLifecycle(row).then(() => onDeleted(row)).catch((error) => showDeleteFailure(error, 'The lifecycle could not be deleted')),
    })
  }

  const addPhase = () => {
    const key = `phase-added-${Date.now()}`
    setAddedKey(key)
    setDraft((current) => ({ ...current, phases: [...current.phases, newPhase(key)] }))
  }

  return (
    <PageContainer>
      <DetailHeader backTo={listPath} backLabel="Lifecycles" title={draft.name.trim() || (row?.name ?? 'New lifecycle')} icon={<NodeIndexOutlined />} dirty={dirty} saving={saving} onSave={() => void handleSave()} saveLabel={isNew ? 'Create' : 'Save'} menu={isNew ? undefined : [{ key: 'delete', label: 'Delete', danger: true, onClick: handleDelete }]} />

      <div key={version} className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_260px]">
        <div className="min-w-0">
          <LifecycleSettingsSections draft={draft} onChange={setDraft} isNew={isNew} showErrors={showErrors} />
          <PhasesSection phases={draft.phases} onChange={(update) => setDraft((current) => ({ ...current, phases: update(current.phases) }))} onAdd={addPhase} addedKey={addedKey} environments={environments} environmentName={environmentName} />
        </div>
        <div className="hidden xl:block">
          <LifecyclePreview phases={draft.phases} environmentName={environmentName} />
        </div>
      </div>
    </PageContainer>
  )
}
