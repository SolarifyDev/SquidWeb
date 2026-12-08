import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Radio, message } from 'antd'
import { SettingsDetailPanel } from 'pages/settings/components/DetailFormTemplate'
import { ProjectPageHeader } from './ProjectPageHeader'
import { useSaveShortcut, useUnsavedLeaveWarning } from 'components/ui/useSaveShortcut'
import { CalmLoadingPlaceholder } from 'components/ui/SmoothLoading'
import { peekViewCache, writeViewCache } from 'utils/readCache'
import { resolveActiveProject, useProjectContext } from './ProjectContext'
import {
  getDeploymentSettings,
  saveDeploymentSettings,
  type DeploymentSettingsDto,
  type UnavailableDeploymentTargetBehavior,
  type UnhealthyDeploymentTargetBehavior,
} from 'pages/apis/deploymentSettings'

const DEFAULT_SETTINGS: DeploymentSettingsDto = {
  transientDeploymentTargets: {
    unavailableDeploymentTargets: 'SkipAndContinue',
    unhealthyDeploymentTargets: 'Exclude',
  },
}

interface DeploymentSettingsSnapshot {
  projectId: number
  settings: DeploymentSettingsDto
}

export default function DeploymentSettings() {
  const { spaceId, projectName } = useParams<{ spaceId: string; projectName: string }>()
  const { project: contextProject } = useProjectContext()
  const cacheKey = projectName ? `deployment-settings:${spaceId ?? 'Spaces-1'}:${projectName}` : ''
  const cached = cacheKey ? peekViewCache<DeploymentSettingsSnapshot>(cacheKey) : undefined

  const [loading, setLoading] = useState(() => !cached)
  const [saving, setSaving] = useState(false)
  const [projectId, setProjectId] = useState<number | null>(() => cached?.projectId ?? contextProject?.id ?? null)
  const [settings, setSettings] = useState<DeploymentSettingsDto>(() => cached?.settings ?? DEFAULT_SETTINGS)
  const [savedSettings, setSavedSettings] = useState<DeploymentSettingsDto>(() => cached?.settings ?? DEFAULT_SETTINGS)
  const [transientOpen, setTransientOpen] = useState(true)

  useEffect(() => {
    if (!projectName) return

    const warm = cacheKey ? peekViewCache<DeploymentSettingsSnapshot>(cacheKey) : undefined
    if (warm) {
      setProjectId(warm.projectId)
      setSettings(warm.settings)
      setSavedSettings(warm.settings)
      setLoading(false)
    } else {
      setLoading(true)
    }

    let cancelled = false
    const silent = Boolean(warm)

    void (async () => {
      try {
        const project = await resolveActiveProject(projectName, contextProject, { silentLoading: silent })

        if (!project) return

        const loaded = await getDeploymentSettings(project.id)

        if (cancelled) return

        const next = loaded ?? DEFAULT_SETTINGS
        setProjectId(project.id)
        setSettings(next)
        setSavedSettings(next)
        if (cacheKey) writeViewCache<DeploymentSettingsSnapshot>(cacheKey, { projectId: project.id, settings: next })
      } catch {
        if (!cancelled) message.error('Failed to load deployment settings')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [projectName, cacheKey, contextProject?.id])

  const transient = settings.transientDeploymentTargets

  const isDirty = useMemo(
    () =>
      transient.unavailableDeploymentTargets !== savedSettings.transientDeploymentTargets.unavailableDeploymentTargets ||
      transient.unhealthyDeploymentTargets !== savedSettings.transientDeploymentTargets.unhealthyDeploymentTargets,
    [transient, savedSettings],
  )

  const updateUnavailable = (value: UnavailableDeploymentTargetBehavior) =>
    setSettings((previous) => ({
      ...previous,
      transientDeploymentTargets: { ...previous.transientDeploymentTargets, unavailableDeploymentTargets: value },
    }))

  const updateUnhealthy = (value: UnhealthyDeploymentTargetBehavior) =>
    setSettings((previous) => ({
      ...previous,
      transientDeploymentTargets: { ...previous.transientDeploymentTargets, unhealthyDeploymentTargets: value },
    }))

  const handleSave = async () => {
    if (projectId == null) return

    setSaving(true)

    try {
      const saved = await saveDeploymentSettings(projectId, settings)
      const next = saved ?? settings
      setSettings(next)
      setSavedSettings(next)
      message.success('Deployment settings saved')
    } catch {
      message.error('Failed to save deployment settings')
    } finally {
      setSaving(false)
    }
  }

  useSaveShortcut(isDirty && !saving ? handleSave : undefined)
  useUnsavedLeaveWarning(isDirty)

  if (!loading && projectId == null) {
    return (
      <div className="px-6 py-16 text-center text-[13.5px] text-[var(--sq-text-tertiary)] sq-data-enter">
        Project not found.
      </div>
    )
  }

  return (
    <div className="flex min-h-full flex-col sq-page-enter">
      <ProjectPageHeader
        title="Deployment Settings"
        badge={
          isDirty ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/90 bg-amber-50 px-2.5 py-0.5 text-[11.5px] font-medium text-amber-700 animate-fade-in">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              Unsaved
            </span>
          ) : null
        }
        actions={
          <>
            <button
              type="button"
              className="sq-btn sq-btn-quiet sq-btn-sm"
              disabled={loading}
              onClick={() => setTransientOpen((previous) => !previous)}
            >
              {transientOpen ? 'Collapse all' : 'Expand all'}
            </button>
            <button
              type="button"
              title="Save (⌘S)"
              className="sq-btn sq-btn-primary min-w-[76px]"
              disabled={loading || !isDirty || saving}
              aria-busy={saving}
              onClick={handleSave}
            >
              {saving ? <><span className="sq-btn-spinner" aria-hidden />Saving…</> : 'Save'}
            </button>
          </>
        }
      />

      {loading ? (
        <CalmLoadingPlaceholder rows={2} minHeight={210} label="Loading deployment settings" variant="detail" />
      ) : (
        <div className="sq-data-enter">
          <SettingsDetailPanel
            title="Transient Deployment Targets"
            subtitle="Configure how deployments handle unavailable or unhealthy targets."
            isOpen={transientOpen}
            onToggle={() => setTransientOpen((previous) => !previous)}
        hasBorder={false}
      >
        <div className="max-w-[680px]">
          <div className="text-[13.5px] font-semibold text-[#18181b] mb-2">Unavailable deployment targets</div>

          <Radio.Group
            value={transient.unavailableDeploymentTargets}
            onChange={(event) => updateUnavailable(event.target.value as UnavailableDeploymentTargetBehavior)}
            className="grid gap-2"
          >
            <Radio value="SkipAndContinue">
              <span className="text-[13.5px] text-[#18181b]">Skip and continue <span className="text-[#a1a1aa]">(default)</span></span>
            </Radio>
            <Radio value="FailDeployment">
              <span className="text-[13.5px] text-[#18181b]">Fail deployment</span>
            </Radio>
          </Radio.Group>

          <p className="text-[12.5px] text-[#71717a] mt-2 pl-6 leading-relaxed">
            {transient.unavailableDeploymentTargets === 'SkipAndContinue'
              ? 'Targets that are unavailable at the start of a deployment, or disconnect during it, will be skipped so remaining targets continue.'
              : 'If any deployment target is unavailable at the start of a deployment or disconnects during it, the deployment fails immediately.'}
          </p>

          <div className="text-[13.5px] font-semibold text-[#18181b] mb-2 mt-6">Unhealthy deployment targets</div>

          <Radio.Group
            value={transient.unhealthyDeploymentTargets}
            onChange={(event) => updateUnhealthy(event.target.value as UnhealthyDeploymentTargetBehavior)}
            className="grid gap-2"
          >
            <Radio value="Exclude">
              <span className="text-[13.5px] text-[#18181b]">Exclude <span className="text-[#a1a1aa]">(default)</span></span>
            </Radio>
            <Radio value="DoNotExclude">
              <span className="text-[13.5px] text-[#18181b]">Do not exclude</span>
            </Radio>
          </Radio.Group>

          <p className="text-[12.5px] text-[#71717a] mt-2 pl-6 leading-relaxed">
            {transient.unhealthyDeploymentTargets === 'Exclude'
              ? 'Targets marked unhealthy at the start of the deployment are skipped and excluded from steps.'
              : 'Unhealthy targets remain included in the deployment and will still be attempted.'}
          </p>
        </div>
      </SettingsDetailPanel>
        </div>
      )}
    </div>
  )
}
