import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useState } from 'react'
import { Checkbox, Input, Modal, message } from 'antd'
import { MoreOutlined } from '@ant-design/icons'
import { createDeploymentStep, updateDeploymentStep } from 'pages/apis/deploymentProcess'
import { getExternalFeeds, type ExternalFeedDto } from 'pages/apis/externalFeed'
import { CollapsibleSection } from '../shared/CollapsibleSection'
import { StepConditionsSection } from '../shared/StepConditionsSection'
import type { StepEditorHandle, StepEditorProps } from '../shared/StepEditorTypes'
import { useRunbookProcessContext } from '../shared/RunbookProcessContext'
import {
  ACTION_TYPE,
  DEFAULT_STEP_NAME,
  DEPLOY_PACKAGE_FEATURES,
  buildDeployPackageStepDto,
  hasDeployPackageFeature,
  normalizeDeployPackageForm,
  validateDeployPackageForm,
  type DeployPackageFeatureId,
  type InstallationDirectoryMode,
  type StartTriggerMode,
} from './deploy-package-model'
import { usePackageSearch } from './use-package-search'
import { PackageSection } from './sections/package-section'
import { ConfigurationRewriteSections } from './sections/configuration-rewrite-sections'
import { InstallationOptionsSection } from './sections/installation-options-section'
import {
  ExecutionLocationSection,
  RetriesAndTimeoutSection,
  RollingDeploymentControl,
  StartTriggerControl,
  TargetTagsSection,
} from './sections/execution-controls-section'
import { StepFormBody } from '../shared/StepFormBody'
import { SectionGroup } from '../shared/SectionGroup'
import { StepIcon } from '../shared/StepIcon'
import { StepField, useStepValidation, type StepFieldIssue } from '../shared/StepValidation'
import { Val } from '../shared/Summary'


export const DeployPackageEditor = forwardRef<StepEditorHandle, StepEditorProps>(function DeployPackageEditor(
  { step, processId, projectId, spaceId, stepIndex, onSave, onStepNameChange },
  ref,
) {
  const runbookContext = useRunbookProcessContext()
  const initial = useMemo(() => normalizeDeployPackageForm(step), [step])
  const [stepName, setStepName] = useState(initial.stepName)
  const [feedId, setFeedId] = useState<number | null>(initial.feedId)
  const [feedType, setFeedType] = useState<string | null>(initial.feedType ?? null)
  const [packageId, setPackageId] = useState(initial.packageId)
  const [targetRoles, setTargetRoles] = useState<string[]>(initial.targetRoles)
  const [installationDirectoryMode, setInstallationDirectoryMode] = useState<InstallationDirectoryMode>(
    initial.installationDirectoryMode,
  )
  const [customInstallationDirectory, setCustomInstallationDirectory] = useState(initial.customInstallationDirectory)
  const [startTrigger, setStartTrigger] = useState<StartTriggerMode>(initial.startTrigger)
  const [conditions, setConditions] = useState(initial.conditions)
  const [retriesEnabled, setRetriesEnabled] = useState(initial.retriesEnabled)
  const [retryCount, setRetryCount] = useState(initial.retryCount)
  const [maxParallelism, setMaxParallelism] = useState(initial.maxParallelism)
  const [packageVersion, setPackageVersion] = useState(initial.packageVersion)
  const [timeoutMinutes, setTimeoutMinutes] = useState(initial.timeoutMinutes)
  const [configurationVariablesEnabled, setConfigurationVariablesEnabled] = useState(
    initial.configurationVariablesEnabled,
  )
  const [configurationTransformsEnabled, setConfigurationTransformsEnabled] = useState(
    initial.configurationTransformsEnabled,
  )
  const [configurationTransformsEnvironmentName, setConfigurationTransformsEnvironmentName] = useState(
    initial.configurationTransformsEnvironmentName,
  )
  const [additionalTransforms, setAdditionalTransforms] = useState(initial.additionalTransforms)
  const [substituteInFilesEnabled, setSubstituteInFilesEnabled] = useState(initial.substituteInFilesEnabled)
  const [substituteInFilesTargetFiles, setSubstituteInFilesTargetFiles] = useState(initial.substituteInFilesTargetFiles)
  const [substituteFailOnUnresolved, setSubstituteFailOnUnresolved] = useState(initial.substituteFailOnUnresolved)
  const [structuredConfigEnabled, setStructuredConfigEnabled] = useState(initial.structuredConfigEnabled)
  const [structuredConfigTargets, setStructuredConfigTargets] = useState(initial.structuredConfigTargets)
  const [purgeBeforeInstall, setPurgeBeforeInstall] = useState(initial.purgeBeforeInstall)
  const [preservePaths, setPreservePaths] = useState(initial.preservePaths)
  const [skipIfAlreadyInstalled, setSkipIfAlreadyInstalled] = useState(initial.skipIfAlreadyInstalled)
  const [retentionCount, setRetentionCount] = useState(initial.retentionCount)
  const [useCurrentPointer, setUseCurrentPointer] = useState(initial.useCurrentPointer)
  const [rollbackOnFailure, setRollbackOnFailure] = useState(initial.rollbackOnFailure)
  const [enabledFeatures, setEnabledFeatures] = useState<DeployPackageFeatureId[]>(initial.enabledFeatures)
  const [featuresDraft, setFeaturesDraft] = useState<DeployPackageFeatureId[]>(initial.enabledFeatures)
  const [featuresModalOpen, setFeaturesModalOpen] = useState(false)

  const [feeds, setFeeds] = useState<ExternalFeedDto[]>([])
  const packageSearch = usePackageSearch(feedId)
  const validation = useStepValidation()

  useEffect(() => {
    if (initial.packageId) packageSearch.setQuery(initial.packageId)
    // only seed once from initial package id on mount/step switch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial.packageId])

  useEffect(() => {
    getExternalFeeds({ pageSize: 1000 })
      .then((res) => setFeeds(res.externalFeeds ?? []))
      .catch(() => setFeeds([]))
  }, [])

  useEffect(() => {
    if (!feedId) {
      setFeedType(null)
      return
    }
    const matched = feeds.find((f) => f.id === feedId)
    if (matched) setFeedType(matched.feedType ?? null)
  }, [feedId, feeds])

  useEffect(() => {
    onStepNameChange?.(stepName)
  }, [stepName, onStepNameChange])

  const isFeatureEnabled = useCallback(
    (featureId: DeployPackageFeatureId) => hasDeployPackageFeature(enabledFeatures, featureId),
    [enabledFeatures],
  )

  const openFeaturesModal = useCallback(() => {
    setFeaturesDraft(enabledFeatures)
    setFeaturesModalOpen(true)
  }, [enabledFeatures])

  const closeFeaturesModal = useCallback(() => setFeaturesModalOpen(false), [])

  const toggleFeatureDraft = useCallback((featureId: DeployPackageFeatureId, checked: boolean) => {
    setFeaturesDraft((current) => {
      if (checked) return current.includes(featureId) ? current : [...current, featureId]
      return current.filter((item) => item !== featureId)
    })
  }, [])

  const saveFeatures = useCallback(() => {
    setEnabledFeatures(featuresDraft)
    setFeaturesModalOpen(false)
  }, [featuresDraft])

  const handleSave = useCallback(async () => {
    const form = {
      stepName,
      feedId,
      feedType,
      packageId,
      packageVersion,
      targetRoles,
      installationDirectoryMode,
      customInstallationDirectory,
      executionLocation: 'DeploymentTarget' as const,
      startTrigger,
      retriesEnabled,
      retryCount,
      maxParallelism,
      timeoutMinutes,
      conditions,
      configurationVariablesEnabled,
      configurationTransformsEnabled,
      configurationTransformsEnvironmentName,
      additionalTransforms,
      substituteInFilesEnabled,
      substituteInFilesTargetFiles,
      substituteFailOnUnresolved,
      structuredConfigEnabled,
      structuredConfigTargets,
      purgeBeforeInstall,
      preservePaths,
      skipIfAlreadyInstalled,
      retentionCount,
      useCurrentPointer,
      rollbackOnFailure,
      enabledFeatures,
    }
    const issues: StepFieldIssue[] = []
    if (!stepName.trim()) {
      issues.push({
        sectionId: 'step-name',
        fieldId: 'step-name',
        label: 'Step Name',
        message: 'Enter a clear name for this step',
      })
    }
    if (targetRoles.length === 0) {
      issues.push({
        sectionId: 'target-tags',
        fieldId: 'target-tags',
        label: 'Target Tags',
        message: 'Select at least one target tag',
      })
    }
    if (!feedId) {
      issues.push({
        sectionId: 'package',
        fieldId: 'package-feed',
        label: 'Package feed',
        message: 'Select the feed containing your package',
      })
    }
    if (!packageId.trim()) {
      issues.push({
        sectionId: 'package',
        fieldId: 'package-id',
        label: 'Package ID',
        message: 'Search or enter the package ID',
      })
    }
    const validationResult = validateDeployPackageForm(form)
    if (!validationResult.ok && issues.length === 0) {
      issues.push({
        sectionId: 'package',
        fieldId: 'package-feed',
        label: 'Package',
        message: validationResult.message ?? 'Please check the required package settings',
      })
    }
    if (issues.length > 0) {
      validation.reportIssues(issues)
      return false
    }
    validation.clearAll()

    const nextStep = buildDeployPackageStepDto({
      form,
      processId,
      existingStep: step,
    })

    try {
      const saved = step
        ? await updateDeploymentStep({ id: step.id, projectId, runbookId: runbookContext?.runbookId, step: nextStep })
        : await createDeploymentStep({ processId, projectId, runbookId: runbookContext?.runbookId, step: nextStep })
      message.success(step ? 'Step updated' : 'Step created')
      onSave(saved)
      return true
    } catch {
      message.error('Failed to save step')
      return false
    }
  }, [
    stepName,
    feedId,
    feedType,
    packageId,
    packageVersion,
    targetRoles,
    installationDirectoryMode,
    customInstallationDirectory,
    startTrigger,
    retriesEnabled,
    retryCount,
    maxParallelism,
    timeoutMinutes,
    conditions,
    configurationVariablesEnabled,
    configurationTransformsEnabled,
    configurationTransformsEnvironmentName,
    additionalTransforms,
    substituteInFilesEnabled,
    substituteInFilesTargetFiles,
    substituteFailOnUnresolved,
    structuredConfigEnabled,
    structuredConfigTargets,
    purgeBeforeInstall,
    preservePaths,
    skipIfAlreadyInstalled,
    retentionCount,
    useCurrentPointer,
    rollbackOnFailure,
    enabledFeatures,
    processId,
    projectId,
    runbookContext?.runbookId,
    step,
    onSave,
  ])

  useImperativeHandle(ref, () => ({ save: handleSave }), [handleSave])

  const displayName = stepName.trim() || DEFAULT_STEP_NAME
  const configurationVariablesFeatureEnabled = isFeatureEnabled('Squid.Features.ConfigurationVariables')
  const configurationTransformsFeatureEnabled = isFeatureEnabled('Squid.Features.ConfigurationTransforms')
  const customDirectoryFeatureEnabled = isFeatureEnabled('Squid.Features.CustomDirectory')
  const installationOptionsFeatureEnabled = isFeatureEnabled('Squid.Features.InstallationOptions')
  const substituteInFilesFeatureEnabled = isFeatureEnabled('Squid.Features.SubstituteInFiles')
  const structuredConfigFeatureEnabled = isFeatureEnabled('Squid.Features.JsonConfigurationVariables')
  const channelsFeatureEnabled = isFeatureEnabled('Squid.Features.Channels')

  return (
    <div className='flex h-full flex-col'>
      <div className='flex shrink-0 items-center justify-between border-b border-slate-200 px-6 py-4'>
        <div className='flex min-w-0 items-center gap-3'>
          <StepIcon actionType={ACTION_TYPE} size={44} shape="circle" />
          <div className='min-w-0'>
            <div className='text-[11px] font-semibold uppercase leading-tight tracking-[0.06em] text-slate-500'>Deploy a Package</div>
            <div className='flex items-center gap-1.5'>
              {stepIndex != null ? <span className='text-lg font-semibold text-slate-400 tabular-nums'>{stepIndex + 1}.</span> : null}
              <span className='truncate text-lg font-semibold text-slate-900'>{displayName}</span>
            </div>
          </div>
        </div>

        <div className='flex items-center gap-2'>
          <button
            type='button'
            className='sq-btn sq-btn-secondary'
            onClick={openFeaturesModal}
          >
            Configure features
          </button>
          <button
            className='sq-btn sq-btn-icon'
            aria-label='More Step Actions'
          >
            <MoreOutlined style={{ fontSize: 18 }} />
          </button>
        </div>
      </div>

      <StepFormBody validation={validation.contextValue}>
        <SectionGroup title='Essentials' description='Name and target matching'>
          <CollapsibleSection sectionId='step-name' required title='Step Name' subtitle='A short, memorable, unique name for this step.' summary={<Val>{stepName.trim() || DEFAULT_STEP_NAME}</Val>} defaultOpen>
            <StepField
              label='Step name'
              required
              fieldId='step-name'
              error={validation.fieldError('step-name')}
            >
              <Input
                value={stepName}
                status={validation.fieldError('step-name') ? 'error' : undefined}
                onChange={(e) => {
                  setStepName(e.target.value)
                  if (e.target.value.trim()) validation.clearField('step-name')
                }}
                placeholder={DEFAULT_STEP_NAME}
              />
            </StepField>
          </CollapsibleSection>

          <ExecutionLocationSection />
          <TargetTagsSection
            targetRoles={targetRoles}
            onTargetRolesChange={(next) => {
              setTargetRoles(next)
              if (next.length > 0) validation.clearField('target-tags')
            }}
          />
        </SectionGroup>

        <PackageSection
          feeds={feeds}
          feedId={feedId}
          feedType={feedType}
          packageId={packageId}
          packageVersion={packageVersion}
          packageQuery={packageSearch.query}
          packageOptions={packageSearch.options}
          packageSearchLoading={packageSearch.loading}
          onFeedChange={(nextFeedId, nextFeedType) => {
            setFeedId(nextFeedId)
            setFeedType(nextFeedType)
            packageSearch.clear()
            setPackageId('')
            setPackageVersion('')
            if (nextFeedId) validation.clearField('package-feed')
          }}
          onPackageQueryChange={packageSearch.setQuery}
          onPackageIdChange={(val) => {
            setPackageId(val)
            if (val.trim()) validation.clearField('package-id')
          }}
          onPackageVersionChange={setPackageVersion}
        />

        <InstallationOptionsSection
          showInstallationDirectory={customDirectoryFeatureEnabled}
          showInstallationOptions={installationOptionsFeatureEnabled}
          installationDirectoryMode={installationDirectoryMode}
          customInstallationDirectory={customInstallationDirectory}
          purgeBeforeInstall={purgeBeforeInstall}
          preservePaths={preservePaths}
          skipIfAlreadyInstalled={skipIfAlreadyInstalled}
          retentionCount={retentionCount}
          useCurrentPointer={useCurrentPointer}
          rollbackOnFailure={rollbackOnFailure}
          onInstallationDirectoryModeChange={setInstallationDirectoryMode}
          onCustomInstallationDirectoryChange={setCustomInstallationDirectory}
          onPurgeBeforeInstallChange={setPurgeBeforeInstall}
          onPreservePathsChange={setPreservePaths}
          onSkipIfAlreadyInstalledChange={setSkipIfAlreadyInstalled}
          onRetentionCountChange={setRetentionCount}
          onUseCurrentPointerChange={setUseCurrentPointer}
          onRollbackOnFailureChange={setRollbackOnFailure}
        />

        <ConfigurationRewriteSections
          showConfigurationVariables={configurationVariablesFeatureEnabled}
          showConfigurationTransforms={configurationTransformsFeatureEnabled}
          showSubstituteInFiles={substituteInFilesFeatureEnabled}
          showStructuredConfig={structuredConfigFeatureEnabled}
          configurationVariablesEnabled={configurationVariablesEnabled}
          configurationTransformsEnabled={configurationTransformsEnabled}
          configurationTransformsEnvironmentName={configurationTransformsEnvironmentName}
          additionalTransforms={additionalTransforms}
          substituteInFilesEnabled={substituteInFilesEnabled}
          substituteInFilesTargetFiles={substituteInFilesTargetFiles}
          substituteFailOnUnresolved={substituteFailOnUnresolved}
          structuredConfigEnabled={structuredConfigEnabled}
          structuredConfigTargets={structuredConfigTargets}
          onConfigurationVariablesEnabledChange={setConfigurationVariablesEnabled}
          onConfigurationTransformsEnabledChange={setConfigurationTransformsEnabled}
          onConfigurationTransformsEnvironmentNameChange={setConfigurationTransformsEnvironmentName}
          onAdditionalTransformsChange={setAdditionalTransforms}
          onSubstituteInFilesEnabledChange={setSubstituteInFilesEnabled}
          onSubstituteInFilesTargetFilesChange={setSubstituteInFilesTargetFiles}
          onSubstituteFailOnUnresolvedChange={setSubstituteFailOnUnresolved}
          onStructuredConfigEnabledChange={setStructuredConfigEnabled}
          onStructuredConfigTargetsChange={setStructuredConfigTargets}
        />

        <StepConditionsSection
          value={conditions}
          onChange={setConditions}
          projectId={projectId}
          hideRootSection
          hideChannels={!channelsFeatureEnabled}
          hidePackageRequirement
          hideDisabled
          afterChannels={
            <RollingDeploymentControl maxParallelism={maxParallelism} onMaxParallelismChange={setMaxParallelism} />
          }
          afterRunCondition={<StartTriggerControl startTrigger={startTrigger} onStartTriggerChange={setStartTrigger} />}
        />

        <RetriesAndTimeoutSection
          retriesEnabled={retriesEnabled}
          retryCount={retryCount}
          timeoutMinutes={timeoutMinutes}
          onRetriesEnabledChange={setRetriesEnabled}
          onRetryCountChange={setRetryCount}
          onTimeoutMinutesChange={setTimeoutMinutes}
        />
      </StepFormBody>

      <Modal
        title='Enabled Features'
        open={featuresModalOpen}
        onCancel={closeFeaturesModal}
        onOk={saveFeatures}
        okText='OK'
        cancelText='Cancel'
        width={720}
      >
        <table className='w-full border-collapse text-sm'>
          <thead>
            <tr className='border-b border-slate-200'>
              <th className='w-[44%] py-2 pr-4 text-left text-xs font-medium uppercase tracking-wide text-slate-500'>
                Feature
              </th>
              <th className='py-2 pl-4 text-left text-xs font-medium uppercase tracking-wide text-slate-500'>
                Description
              </th>
            </tr>
          </thead>
          <tbody>
            {DEPLOY_PACKAGE_FEATURES.map((feature) => (
              <tr key={feature.id} className='border-b border-slate-100 last:border-b-0'>
                <td className='py-3 pr-4 align-top'>
                  <Checkbox
                    checked={featuresDraft.includes(feature.id)}
                    onChange={(event) => toggleFeatureDraft(feature.id, event.target.checked)}
                  >
                    <span className='text-sm text-slate-700'>{feature.name}</span>
                  </Checkbox>
                </td>
                <td className='py-3 pl-4 align-top text-sm leading-relaxed text-slate-600'>{feature.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className='mt-3 text-xs leading-relaxed text-slate-500'>
          Each selected feature exposes its configuration section. Clearing a feature hides that section and drops its
          property values the next time this step is saved.
        </div>
      </Modal>
    </div>
  )
})
