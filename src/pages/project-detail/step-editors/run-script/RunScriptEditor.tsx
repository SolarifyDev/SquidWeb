import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { Alert, AutoComplete, Checkbox, ConfigProvider, Input, Modal, Radio, Select, message } from 'antd'
import { CopyOutlined, FullscreenExitOutlined, FullscreenOutlined, ReloadOutlined } from '@ant-design/icons'
import CodeMirror from '@uiw/react-codemirror'
import {
  createDeploymentStep,
  getTargetRoles,
  updateDeploymentStep,
  type DeploymentActionDto,
  type DeploymentActionPropertyDto,
  type DeploymentStepDto,
  type DeploymentStepPropertyDto,
} from 'pages/apis/deploymentProcess'
import { getExternalFeeds, searchExternalFeedPackages, type ExternalFeedDto } from 'pages/apis/externalFeed'
import { CollapsibleSection } from '../shared/CollapsibleSection'
import { StepConditionsSection, type StepConditionsValue, type StepEnvironmentMode } from '../shared/StepConditionsSection'
import { TargetTagSelect } from '../shared/TargetTagSelect'
import type { StepEditorHandle, StepEditorProps } from '../shared/StepEditorTypes'
import { StepFormBody } from '../shared/StepFormBody'
import { SectionGroup } from '../shared/SectionGroup'
import { StepIcon } from '../shared/StepIcon'
import { StepField, useStepValidation, type StepFieldIssue } from '../shared/StepValidation'
import { Val, Default, Empty } from '../shared/Summary'
import { useProcessCapabilities, useRunbookProcessContext } from '../shared/RunbookProcessContext'
import { getRunbookApiErrorDetails } from 'pages/apis/runbook'

const ACTION_TYPE = 'Squid.Script'
const DEFAULT_STEP_NAME = 'Run a Script'
const STEP_CONDITION_EXPRESSION_PROPERTY = 'Squid.Step.ConditionExpression'
const STEP_RETRIES_ENABLED_PROPERTY = 'Squid.Step.RetriesEnabled'
const STEP_RETRIES_COUNT_PROPERTY = 'Squid.Step.RetriesCount'
const STEP_TIMEOUT_PROPERTY = 'Squid.Step.Timeout'
const STEP_TIMEOUT_MINUTES_LEGACY_PROPERTY = 'Squid.Step.TimeoutInMinutes'
const STEP_MAX_PARALLELISM_PROPERTY = 'Squid.Step.MaxParallelism'
const STEP_RUN_ON_SERVER_PROPERTY = 'Squid.Action.RunOnServer'
const TARGET_ROLE_PROPERTY_NAMES = ['Squid.Action.TargetRoles', 'TargetRoles'] as const

const ScriptProperties = {
  scriptSource: ['Squid.Action.Script.ScriptSource'],
  scriptBody: ['Squid.Action.Script.ScriptBody'],
  scriptSyntax: ['Squid.Action.Script.Syntax'],
  packageFeed: ['Squid.Action.Package.FeedId'],
  packageId: ['Squid.Action.Package.PackageId'],
  packageScriptFile: ['Squid.Action.Script.ScriptFileName'],
  gitRepositoryUrl: ['Squid.Action.Git.RepositoryUrl'],
  gitReference: ['Squid.Action.Git.Reference'],
  gitScriptPath: ['Squid.Action.Script.ScriptPath'],
  executionLocation: ['Squid.Action.Script.ExecutionLocation'],
} as const

const ActionPropertyFilterSet = new Set<string>(Object.values(ScriptProperties).flat())
const StepPropertyFilterSet = new Set<string>([
  STEP_CONDITION_EXPRESSION_PROPERTY,
  STEP_RETRIES_ENABLED_PROPERTY,
  STEP_RETRIES_COUNT_PROPERTY,
  STEP_TIMEOUT_PROPERTY,
  STEP_TIMEOUT_MINUTES_LEGACY_PROPERTY,
  STEP_MAX_PARALLELISM_PROPERTY,
  STEP_RUN_ON_SERVER_PROPERTY,
  ...TARGET_ROLE_PROPERTY_NAMES,
])

type ScriptSource = 'Inline' | 'GitRepository' | 'Package'
type ScriptSyntax = 'PowerShell' | 'Bash' | 'CSharp' | 'FSharp' | 'Python'
type ExecutionLocationMode = 'WorkerPool' | 'WorkerPoolForRoles' | 'DeploymentTarget'
type StartTriggerMode = 'StartAfterPrevious' | 'StartWithPrevious'

interface ScriptActionValues {
  scriptBody: string
  scriptSyntax: ScriptSyntax
  defaultExecutionLocation?: ExecutionLocationMode
  disabledDraftProperties?: Array<[string, string]>
}

function getActionProperty(action: DeploymentActionDto | undefined, names: readonly string[]): string | undefined {
  if (!action) return undefined
  for (const name of names) {
    const value = action.properties.find((property) => property.propertyName === name)?.propertyValue
    if (value != null) return value
  }
  return undefined
}

function getStepProperty(stepProperties: DeploymentStepPropertyDto[] | undefined, names: readonly string[]): string {
  if (!stepProperties) return ''
  for (const name of names) {
    const value = stepProperties.find((property) => property.propertyName === name)?.propertyValue
    if (value != null) return value
  }
  return ''
}

function normalizeScriptSource(value: string | undefined): ScriptSource {
  if (value === 'GitRepository') return 'GitRepository'
  if (value === 'Package') return 'Package'
  return 'Inline'
}

function normalizeScriptSyntax(value: string | undefined): ScriptSyntax {
  if (value === 'Bash') return 'Bash'
  if (value === 'CSharp') return 'CSharp'
  if (value === 'FSharp') return 'FSharp'
  if (value === 'Python') return 'Python'
  return 'PowerShell'
}

function normalizeExecutionLocation(value: string | undefined): ExecutionLocationMode {
  if (value === 'WorkerPool') return 'WorkerPool'
  if (value === 'WorkerPoolForRoles') return 'WorkerPoolForRoles'
  return 'DeploymentTarget'
}

function normalizeBoolean(value: string | undefined): boolean {
  if (!value?.trim()) return false
  const normalized = value.trim().toLowerCase()
  return normalized === 'true' || normalized === '1' || normalized === 'yes'
}

const SCRIPT_SYNTAX_LABELS: Record<ScriptSyntax, string> = { PowerShell: 'PowerShell', Bash: 'Bash', CSharp: 'C#', FSharp: 'F#', Python: 'Python' }
const RUN_CONDITION_PHRASES: Record<string, string> = { Success: 'when previous steps succeed', Failure: 'only when a previous step fails', Always: 'always', Variable: 'when a variable expression is true' }

function summarizeTargetTags(tags: string[]): React.ReactNode {
  if (tags.length === 0) return <Empty>No target tags</Empty>
  return <Val>{tags.join(', ')}</Val>
}

function summarizeScriptSource(source: ScriptSource, packageId: string): React.ReactNode {
  if (source === 'GitRepository') return <>Script from <Val>Git repository</Val></>
  if (source === 'Package') return packageId.trim() ? <>Script from package <Val>{packageId.trim()}</Val></> : <Empty>No package has been selected</Empty>
  return <><Val>Inline script</Val><Default /></>
}

function summarizeInlineScript(syntax: ScriptSyntax, body: string): React.ReactNode {
  if (!body.trim()) return <Empty>No script has been entered</Empty>
  const lines = body.split('\n').length
  return <><Val>{SCRIPT_SYNTAX_LABELS[syntax]}</Val> script, <Val>{lines}</Val> {lines === 1 ? 'line' : 'lines'}</>
}

function summarizeGitRepository(url: string, reference: string, path: string): React.ReactNode {
  if (!url.trim()) return <Empty>No repository has been configured</Empty>
  return <><Val>{path.trim() || '(no script path)'}</Val> from <Val>{url.trim()}</Val> at <Val>{reference.trim() || 'main'}</Val></>
}

function summarizeScriptPackage(feedName: string | undefined, packageId: string, scriptFile: string): React.ReactNode {
  if (!packageId.trim()) return <Empty>No package has been selected</Empty>
  return <><Val>{scriptFile.trim() || '(no script file)'}</Val> from package <Val>{packageId.trim()}</Val>{feedName ? <> in <Val>{feedName}</Val></> : null}</>
}

function summarizeExecutionLocation(location: ExecutionLocationMode): React.ReactNode {
  if (location === 'WorkerPool') return <>This step will run <Val>once on a worker</Val></>
  if (location === 'WorkerPoolForRoles') return <>This step will run <Val>on a worker on behalf of each deployment target</Val></>
  return <>This step will run <Val>on each deployment target</Val><Default /></>
}

function summarizeConditions(conditions: StepConditionsValue): React.ReactNode {
  const environments = conditions.environmentMode === 'all' || conditions.environmentIds.length === 0 ? 'all environments' : `${conditions.environmentIds.length} ${conditions.environmentMode === 'exclude' ? 'excluded' : 'selected'} environment(s)`
  return <>Run for <Val>{environments}</Val> <Val>{RUN_CONDITION_PHRASES[conditions.runCondition] ?? conditions.runCondition}</Val>{conditions.disabled ? <> (<Val>disabled</Val>)</> : null}</>
}

function summarizeStartTrigger(trigger: StartTriggerMode): React.ReactNode {
  if (trigger === 'StartWithPrevious') return <>Run <Val>in parallel</Val> with the previous step</>
  return <><Val>Wait</Val> for all previous steps to complete, then start<Default /></>
}

function summarizeRetries(enabled: boolean, count: number): React.ReactNode {
  if (!enabled) return <>No<Default /></>
  return <>Retry up to <Val>{count}</Val> {count === 1 ? 'time' : 'times'}</>
}

function summarizeRollingDeployment(maxParallelism: number): React.ReactNode {
  if (maxParallelism <= 0) return <>This step doesn&apos;t use a rolling deployment<Default /></>
  return <>Deploy to at most <Val>{maxParallelism}</Val> targets at once</>
}

function summarizeTimeout(seconds: number): React.ReactNode {
  if (seconds <= 0) return <>Never time out<Default /></>
  return <>Fail if still running after <Val>{seconds}</Val> seconds</>
}

function buildActionProperties(
  existingAction: DeploymentActionDto | undefined,
  values: ScriptActionValues,
): DeploymentActionPropertyDto[] {
  const preserved = (existingAction?.properties ?? []).filter(
    (property) => !ActionPropertyFilterSet.has(property.propertyName) && !property.propertyName.startsWith('Octopus.'),
  )
  const next: DeploymentActionPropertyDto[] = [...preserved]

  const pushProperty = (name: string, value: string, allowEmpty = false) => {
    if (!allowEmpty && value.trim() === '') return
    next.push({
      id: 0,
      actionId: existingAction?.id ?? 0,
      propertyName: name,
      propertyValue: value,
    })
  }

  pushProperty(ScriptProperties.scriptBody[0], values.scriptBody, true)
  pushProperty(ScriptProperties.scriptSyntax[0], values.scriptSyntax)
  if (values.disabledDraftProperties) {
    for (const [name, value] of values.disabledDraftProperties) pushProperty(name, value)
  } else if (values.defaultExecutionLocation) {
    pushProperty(ScriptProperties.executionLocation[0], values.defaultExecutionLocation)
  }

  return next
}

function buildStepProperties(
  existingStepProperties: DeploymentStepPropertyDto[] | undefined,
  stepId: number,
  conditions: StepConditionsValue,
  runOnServer: boolean,
  targetTags: string[],
  retriesEnabled: boolean,
  retryCount: number,
  timeoutSeconds: number,
  maxParallelism: number,
): DeploymentStepPropertyDto[] {
  const preserved = (existingStepProperties ?? []).filter(
    (property) => !StepPropertyFilterSet.has(property.propertyName),
  )
  const next: DeploymentStepPropertyDto[] = [...preserved]

  if (conditions.runCondition === 'Variable' && conditions.conditionExpression.trim()) {
    next.push({
      id: 0,
      stepId,
      propertyName: STEP_CONDITION_EXPRESSION_PROPERTY,
      propertyValue: conditions.conditionExpression.trim(),
    })
  }

  next.push({
    id: 0,
    stepId,
    propertyName: STEP_RUN_ON_SERVER_PROPERTY,
    propertyValue: runOnServer ? 'true' : 'false',
  })

  if (!runOnServer && targetTags.length > 0) {
    next.push({
      id: 0,
      stepId,
      propertyName: TARGET_ROLE_PROPERTY_NAMES[0],
      propertyValue: targetTags.join(','),
    })
  }

  if (retriesEnabled) {
    next.push({
      id: 0,
      stepId,
      propertyName: STEP_RETRIES_ENABLED_PROPERTY,
      propertyValue: 'true',
    })
    next.push({
      id: 0,
      stepId,
      propertyName: STEP_RETRIES_COUNT_PROPERTY,
      propertyValue: String(Math.min(Math.max(retryCount, 1), 3)),
    })
  }

  if (timeoutSeconds > 0) {
    next.push({
      id: 0,
      stepId,
      propertyName: STEP_TIMEOUT_PROPERTY,
      propertyValue: String(timeoutSeconds),
    })
  }

  if (maxParallelism > 0) {
    next.push({
      id: 0,
      stepId,
      propertyName: STEP_MAX_PARALLELISM_PROPERTY,
      propertyValue: String(maxParallelism),
    })
  }

  return next
}

export const RunScriptEditor = forwardRef<StepEditorHandle, StepEditorProps & { readOnly?: boolean }>(
  function RunScriptEditor({ step, processId, projectId, stepIndex, onSave, onStepNameChange, onPermissionDenied, readOnly = false }, ref) {
    const runbookContext = useRunbookProcessContext()
    const capabilities = useProcessCapabilities()
    const scriptCaps = capabilities.script
    const action = step?.actions[0]
    const includeEnvironments = action?.environments ?? []
    const excludeEnvironments = action?.excludedEnvironments ?? []
    const initialEnvironmentMode: StepEnvironmentMode = excludeEnvironments.length > 0
      ? 'exclude'
      : includeEnvironments.length > 0
        ? 'include'
        : 'all'

    const initialPackageFeed = getActionProperty(action, ScriptProperties.packageFeed) ?? ''
    const initialPackageId = getActionProperty(action, ScriptProperties.packageId) ?? ''
    const initialPackageScriptFile = getActionProperty(action, ScriptProperties.packageScriptFile) ?? ''
    const initialGitRepositoryUrl = getActionProperty(action, ScriptProperties.gitRepositoryUrl) ?? ''
    const initialGitScriptPath = getActionProperty(action, ScriptProperties.gitScriptPath) ?? ''
    const persistedSource = normalizeScriptSource(getActionProperty(action, ScriptProperties.scriptSource))
    const hasPackage = initialPackageFeed.trim().length > 0 && initialPackageId.trim().length > 0
    const hasGit = initialGitRepositoryUrl.trim().length > 0 || initialGitScriptPath.trim().length > 0
    const initialScriptSource: ScriptSource = hasPackage
      ? 'Package'
      : hasGit
        ? 'GitRepository'
        : persistedSource
    const initialTargetTags = step ? getTargetRoles(step) : []
    const initialRunOnServer = normalizeBoolean(getStepProperty(step?.properties, [STEP_RUN_ON_SERVER_PROPERTY]))
    const persistedExecutionLocation = normalizeExecutionLocation(getActionProperty(action, ScriptProperties.executionLocation))
    const initialExecutionLocation: ExecutionLocationMode = initialRunOnServer
      ? 'WorkerPool'
      : persistedExecutionLocation === 'WorkerPool'
        ? !scriptCaps.allowedExecutionLocations.includes('WorkerPool') ? 'WorkerPool' : initialTargetTags.length > 0
          ? 'WorkerPoolForRoles'
          : 'DeploymentTarget'
        : persistedExecutionLocation

    const [stepName, setStepName] = useState(step?.name ?? DEFAULT_STEP_NAME)
    const [scriptSource, setScriptSource] = useState<ScriptSource>(initialScriptSource)
    const [scriptSyntax, setScriptSyntax] = useState<ScriptSyntax>(
      !step ? scriptCaps.defaultSyntax : normalizeScriptSyntax(getActionProperty(action, ScriptProperties.scriptSyntax)),
    )
    const [inlineScript, setInlineScript] = useState(getActionProperty(action, ScriptProperties.scriptBody) ?? '')
    const [packageFeed, setPackageFeed] = useState(initialPackageFeed)
    const [packageId, setPackageId] = useState(initialPackageId)
    const [packageScriptFile, setPackageScriptFile] = useState(initialPackageScriptFile)
    const [gitRepositoryUrl, setGitRepositoryUrl] = useState(initialGitRepositoryUrl)
    const [gitReference, setGitReference] = useState(getActionProperty(action, ScriptProperties.gitReference) ?? 'main')
    const [gitScriptPath, setGitScriptPath] = useState(initialGitScriptPath)
    const [executionLocation, setExecutionLocation] = useState<ExecutionLocationMode>(initialExecutionLocation)
    const [targetTags, setTargetTags] = useState<string[]>(initialTargetTags)
    const [startTrigger, setStartTrigger] = useState<StartTriggerMode>(
      step?.startTrigger === 'StartWithPrevious' ? 'StartWithPrevious' : 'StartAfterPrevious',
    )
    const [conditions, setConditions] = useState<StepConditionsValue>({
      environmentMode: initialEnvironmentMode,
      environmentIds: initialEnvironmentMode === 'exclude' ? excludeEnvironments : includeEnvironments,
      channelIds: action?.channels ?? [],
      runCondition: step?.condition ?? 'Success',
      conditionExpression: getStepProperty(step?.properties, [STEP_CONDITION_EXPRESSION_PROPERTY]),
      packageRequirement: step?.packageRequirement ?? 'LetSquidDecide',
      required: step?.isRequired ?? scriptCaps.defaultRequired,
      disabled: step?.isDisabled ?? false,
    })
    const [retriesEnabled, setRetriesEnabled] = useState(
      normalizeBoolean(getStepProperty(step?.properties, [STEP_RETRIES_ENABLED_PROPERTY])),
    )
    const [retryCount, setRetryCount] = useState(() => {
      const parsed = Number.parseInt(getStepProperty(step?.properties, [STEP_RETRIES_COUNT_PROPERTY]), 10)
      return Number.isFinite(parsed) && parsed > 0 ? Math.min(Math.max(parsed, 1), 3) : 1
    })
    const [stepTimeoutSeconds, setStepTimeoutSeconds] = useState(() => {
      const timeoutSeconds = Number.parseInt(getStepProperty(step?.properties, [STEP_TIMEOUT_PROPERTY]), 10)
      if (Number.isFinite(timeoutSeconds) && timeoutSeconds > 0) return timeoutSeconds
      const timeoutMinutesLegacy = Number.parseInt(getStepProperty(step?.properties, [STEP_TIMEOUT_MINUTES_LEGACY_PROPERTY]), 10)
      return Number.isFinite(timeoutMinutesLegacy) && timeoutMinutesLegacy > 0 ? timeoutMinutesLegacy * 60 : 0
    })
    const [maxParallelism, setMaxParallelism] = useState(() => {
      const parsed = Number.parseInt(getStepProperty(step?.properties, [STEP_MAX_PARALLELISM_PROPERTY]), 10)
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
    })
    const [feedsLoading, setFeedsLoading] = useState(false)
    const [feeds, setFeeds] = useState<ExternalFeedDto[]>([])
    const [packageFeedOptions, setPackageFeedOptions] = useState<{ label: string; value: string }[]>([])
    const [packageSearchTerm, setPackageSearchTerm] = useState(initialPackageId)
    const [packageSearchOptions, setPackageSearchOptions] = useState<string[]>([])
    const [packageSearchLoading, setPackageSearchLoading] = useState(false)
    const [fullscreenEditor, setFullscreenEditor] = useState(false)
    const packageSearchRequestId = useRef(0)

    const loadFeeds = useCallback(async () => {
      setFeedsLoading(true)
      try {
        const response = await getExternalFeeds({ pageSize: 1000 })
        const sortedFeeds = [...(response.externalFeeds ?? [])].sort((a, b) => a.name.localeCompare(b.name))
        setFeeds(sortedFeeds)
        setPackageFeedOptions(sortedFeeds.map((feed) => ({ label: feed.name, value: String(feed.id) })))
      } catch {
        message.error('Failed to load feeds')
      } finally {
        setFeedsLoading(false)
      }
    }, [])

    useEffect(() => {
      onStepNameChange?.(stepName)
    }, [stepName, onStepNameChange])

    const needsFeeds = !readOnly && (scriptCaps.allowedSources.includes('Package') || scriptSource === 'Package')
    useEffect(() => {
      if (needsFeeds) void loadFeeds()
    }, [loadFeeds, needsFeeds])

    useEffect(() => {
      setPackageSearchTerm(packageId)
    }, [packageId])

    const packageFeedSelectOptions = useMemo(() => {
      if (!packageFeed.trim()) return packageFeedOptions
      if (packageFeedOptions.some((option) => option.value === packageFeed)) return packageFeedOptions
      return [...packageFeedOptions, { label: `Feed #${packageFeed}`, value: packageFeed }]
    }, [packageFeed, packageFeedOptions])

    const selectedPackageFeedId = useMemo(() => {
      const parsed = Number.parseInt(packageFeed, 10)
      if (!Number.isFinite(parsed) || parsed <= 0) return null
      return parsed
    }, [packageFeed])

    const selectedFeedName = useMemo(() => {
      if (!selectedPackageFeedId) return ''
      return feeds.find((feed) => feed.id === selectedPackageFeedId)?.name ?? ''
    }, [feeds, selectedPackageFeedId])

    useEffect(() => {
      const query = packageSearchTerm.trim()
      if (readOnly || scriptSource !== 'Package' || !selectedPackageFeedId || !query) {
        setPackageSearchOptions([])
        setPackageSearchLoading(false)
        return
      }

      const requestId = ++packageSearchRequestId.current
      const timer = window.setTimeout(() => {
        setPackageSearchLoading(true)
        searchExternalFeedPackages({ feedId: selectedPackageFeedId, query, take: 20 })
          .then((response) => {
            if (requestId !== packageSearchRequestId.current) return
            setPackageSearchOptions((response.packages ?? []).filter(Boolean))
          })
          .catch(() => {
            if (requestId !== packageSearchRequestId.current) return
            setPackageSearchOptions([])
          })
          .finally(() => {
            if (requestId !== packageSearchRequestId.current) return
            setPackageSearchLoading(false)
          })
      }, 300)

      return () => window.clearTimeout(timer)
    }, [readOnly, scriptSource, selectedPackageFeedId, packageSearchTerm])

    const handleCopyScript = async () => {
      try {
        await navigator.clipboard.writeText(inlineScript)
        message.success('Copied to clipboard')
      } catch {
        message.error('Failed to copy script')
      }
    }

    const validation = useStepValidation()

    const handleSave = async (): Promise<boolean> => {
      if (readOnly) return false
      const relaxedDisabledDraft = scriptCaps.allowDisabledDraftRelaxation && conditions.disabled
      const normalizedStepName = stepName.trim()
      const issues: StepFieldIssue[] = []

      if (!normalizedStepName) {
        issues.push({
          sectionId: 'step-name',
          fieldId: 'step-name',
          label: 'Step Name',
          message: 'Enter a clear name for this step',
        })
      }

      if (!relaxedDisabledDraft && executionLocation !== 'WorkerPool' && targetTags.length === 0) {
        issues.push({
          sectionId: 'target-tags',
          fieldId: 'target-tags',
          label: 'Target Tags',
          message: 'Add at least one target tag (or switch to Run once on a worker)',
        })
      }

      if (!relaxedDisabledDraft && scriptSource === 'Inline' && !inlineScript.trim()) {
        issues.push({
          sectionId: 'inline-script',
          fieldId: 'inline-script',
          label: 'Inline Source Code',
          message: 'Enter the script commands to run',
        })
      }

      if (scriptSource === 'GitRepository') {
        if (!gitRepositoryUrl.trim()) {
          issues.push({
            sectionId: 'git-repo',
            fieldId: 'git-repo-url',
            label: 'Repository URL',
            message: 'Enter the Git repository URL',
          })
        }
        if (!gitScriptPath.trim()) {
          issues.push({
            sectionId: 'git-repo',
            fieldId: 'git-script-path',
            label: 'Script path',
            message: 'Enter the path to the script inside the repository',
          })
        }
      }

      if (scriptSource === 'Package') {
        if (!packageFeed.trim()) {
          issues.push({
            sectionId: 'script-package',
            fieldId: 'package-feed',
            label: 'Package feed',
            message: 'Select a package feed',
          })
        }
        if (!packageId.trim()) {
          issues.push({
            sectionId: 'script-package',
            fieldId: 'package-id',
            label: 'Package ID',
            message: 'Enter or select a package ID',
          })
        }
        if (!packageScriptFile.trim()) {
          issues.push({
            sectionId: 'script-package',
            fieldId: 'package-script-file',
            label: 'Script file',
            message: 'Enter the script file path inside the package',
          })
        }
      }

      if (retriesEnabled && (!Number.isFinite(retryCount) || retryCount < 1 || retryCount > 3)) {
        issues.push({
          sectionId: 'retries',
          fieldId: 'retries-count',
          label: 'Retries',
          message: 'Retries must be between 1 and 3',
        })
      }

      if (!Number.isFinite(stepTimeoutSeconds) || stepTimeoutSeconds < 0) {
        issues.push({
          sectionId: 'timeout',
          fieldId: 'timeout-seconds',
          label: 'Time out',
          message: 'Time out must be zero or a positive integer',
        })
      }

      if (!Number.isFinite(maxParallelism) || maxParallelism < 0) {
        issues.push({
          sectionId: 'rolling',
          fieldId: 'max-parallelism',
          label: 'Rolling Deployment',
          message: 'Max parallelism must be zero or a positive integer',
        })
      }

      if (issues.length > 0) {
        validation.reportIssues(issues)
        return false
      }

      validation.clearAll()

      const violatesCapabilities = !relaxedDisabledDraft && (
        !scriptCaps.allowedExecutionLocations.includes(executionLocation)
        || !scriptCaps.allowedSources.includes(scriptSource)
        || !scriptCaps.allowedSyntaxes.includes(scriptSyntax)
        || (!scriptCaps.allowParallelStartTrigger && startTrigger !== 'StartAfterPrevious')
        || (scriptCaps.requireSuccessCondition && (conditions.runCondition || 'Success') !== 'Success')
        || (scriptCaps.lockRequiredWhenEnabled && !conditions.required)
        || (!scriptCaps.allowRetries && retriesEnabled)
        || (!scriptCaps.allowTimeout && stepTimeoutSeconds > 0)
        || (!scriptCaps.allowRollingDeployment && maxParallelism > 0)
      )
      if (violatesCapabilities) {
        message.warning(scriptCaps.restrictionWarning ?? 'This step uses options that are not supported by this process.')
        return false
      }
      if (!scriptCaps.allowVariableExpressions && !relaxedDisabledDraft && inlineScript.includes('#{')) {
        message.warning(scriptCaps.variableExpressionWarning ?? 'Variable expressions are not supported in this process.')
        return false
      }

      const disabledDraftProperties: Array<[string, string]> = []
      if (relaxedDisabledDraft) {
        disabledDraftProperties.push(
          [ScriptProperties.scriptSource[0], scriptSource],
          [ScriptProperties.executionLocation[0], executionLocation],
        )
        if (scriptSource === 'Package') {
          disabledDraftProperties.push(
            [ScriptProperties.packageFeed[0], packageFeed],
            [ScriptProperties.packageId[0], packageId],
            [ScriptProperties.packageScriptFile[0], packageScriptFile],
          )
        }
        if (scriptSource === 'GitRepository') {
          disabledDraftProperties.push(
            [ScriptProperties.gitRepositoryUrl[0], gitRepositoryUrl],
            [ScriptProperties.gitReference[0], gitReference],
            [ScriptProperties.gitScriptPath[0], gitScriptPath],
          )
        }
      }

      const actionValues: ScriptActionValues = {
        scriptBody: inlineScript,
        scriptSyntax,
        defaultExecutionLocation: scriptCaps.stripDeploymentOnlyActionFields ? scriptCaps.defaultExecutionLocation : undefined,
        disabledDraftProperties: relaxedDisabledDraft ? disabledDraftProperties : undefined,
      }

      const actionProperties = buildActionProperties(action, actionValues)
      const stepProperties = buildStepProperties(
        step?.properties,
        step?.id ?? 0,
        conditions,
        executionLocation === 'WorkerPool',
        targetTags,
        retriesEnabled,
        retryCount,
        stepTimeoutSeconds,
        maxParallelism,
      )
      const actionEnvironments = conditions.environmentMode === 'include' ? conditions.environmentIds : []
      const actionExcludedEnvironments = conditions.environmentMode === 'exclude' ? conditions.environmentIds : []
      const keepDeploymentOptions = !scriptCaps.stripDeploymentOnlyActionFields || relaxedDisabledDraft

      const nextAction: DeploymentActionDto = {
        id: action?.id ?? 0,
        stepId: step?.id ?? 0,
        actionOrder: action?.actionOrder ?? 0,
        name: normalizedStepName,
        actionType: ACTION_TYPE,
        workerPoolId: keepDeploymentOptions ? (action?.workerPoolId ?? null) : null,
        isDisabled: conditions.disabled,
        isRequired: conditions.required,
        canBeUsedForProjectVersioning: keepDeploymentOptions && (action?.canBeUsedForProjectVersioning ?? false),
        createdAt: action?.createdAt ?? new Date().toISOString(),
        properties: actionProperties,
        environments: actionEnvironments,
        excludedEnvironments: actionExcludedEnvironments,
        channels: keepDeploymentOptions ? conditions.channelIds : [],
      }

      const nextStep: DeploymentStepDto = {
        id: step?.id ?? 0,
        processId,
        stepOrder: step?.stepOrder ?? 0,
        name: normalizedStepName,
        stepType: 'RunScript',
        condition: conditions.runCondition,
        startTrigger,
        packageRequirement: keepDeploymentOptions ? conditions.packageRequirement : 'LetSquidDecide',
        isDisabled: conditions.disabled,
        isRequired: conditions.required,
        createdAt: step?.createdAt ?? new Date().toISOString(),
        properties: stepProperties,
        actions: [nextAction],
      }

      try {
        const saved = step
          ? await updateDeploymentStep({ id: step.id, projectId, runbookId: runbookContext?.runbookId, step: nextStep })
          : await createDeploymentStep({ processId, projectId, runbookId: runbookContext?.runbookId, step: nextStep })
        message.success(step ? 'Step updated' : 'Step created')
        onSave(saved)
        return true
      } catch (caught) {
        if (onPermissionDenied) {
          const details = getRunbookApiErrorDetails(caught)
          if (details.status === 403) {
            onPermissionDenied(details.message)
            return false
          }
        }
        message.error('Failed to save step')
        return false
      }
    }

    useImperativeHandle(ref, () => ({ save: handleSave }), [
      stepName,
      scriptSource,
      scriptSyntax,
      inlineScript,
      packageFeed,
      packageId,
      packageScriptFile,
      gitRepositoryUrl,
      gitReference,
      gitScriptPath,
      executionLocation,
      targetTags,
      startTrigger,
      conditions,
      retriesEnabled,
      retryCount,
      stepTimeoutSeconds,
      maxParallelism,
      step,
      processId,
      projectId,
      runbookContext?.runbookId,
      readOnly,
      onPermissionDenied,
    ])

    const displayName = stepName.trim() || DEFAULT_STEP_NAME

    const executionLocationDescription = executionLocation === 'DeploymentTarget'
      ? 'Execute on each deployment target with the selected target tags.'
      : executionLocation === 'WorkerPoolForRoles'
        ? 'Execute on a worker on behalf of each deployment target with selected target tags.'
        : 'Execute once on a worker.'

    return (
      <ConfigProvider componentDisabled={readOnly || undefined}>
      <div className="flex h-full flex-col bg-[#f6f6f4]">
        <div className="flex shrink-0 items-center justify-between border-b border-black/[0.07] bg-white px-6 py-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <StepIcon actionType={ACTION_TYPE} size={40} shape="circle" />
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase leading-tight tracking-[0.06em]">{readOnly ? action?.name || 'Run a Script' : 'Run a Script'}</div>
              <div className="mt-0.5 flex items-center gap-1.5">
                {stepIndex != null ? <span className="text-[17px] font-semibold text-[#a1a1aa] tabular-nums">{stepIndex + 1}.</span> : null}
                <span role={readOnly ? 'heading' : undefined} aria-level={readOnly ? 2 : undefined} className="truncate text-[17px] font-semibold tracking-[-0.015em] text-[#18181b]">{displayName}</span>
              </div>
            </div>
          </div>
          <span className="hidden sm:inline-flex items-center rounded-full border border-black/[0.07] bg-[#fafaf9] px-2.5 py-1 text-[11.5px] font-medium text-[#52525b]">
            {SCRIPT_SYNTAX_LABELS[scriptSyntax]}
          </span>
        </div>

        <StepFormBody validation={validation.contextValue}>
          <SectionGroup title="Essentials" description="Name and execution target">
            <CollapsibleSection
              sectionId="step-name"
              required
              title="Step Name"
              subtitle="A short, memorable name for this step."
              summary={<Val>{stepName.trim() || DEFAULT_STEP_NAME}</Val>}
              defaultOpen
            >
              <StepField
                label="Step name"
                required
                fieldId="step-name"
                hint="Shown in the deployment process and live task logs."
                error={validation.fieldError('step-name')}
              >
                <Input
                  value={stepName}
                  status={validation.fieldError('step-name') ? 'error' : undefined}
                  onChange={(event) => {
                    setStepName(event.target.value)
                    if (event.target.value.trim()) validation.clearField('step-name')
                  }}
                  placeholder={DEFAULT_STEP_NAME}
                />
              </StepField>
            </CollapsibleSection>

            <CollapsibleSection title="Execution Location" subtitle="Where should Squid run this script?" summary={summarizeExecutionLocation(executionLocation)} defaultOpen>
              <Radio.Group
                value={executionLocation}
                onChange={(event) => {
                  const nextMode = event.target.value as ExecutionLocationMode
                  setExecutionLocation(nextMode)
                  if (nextMode === 'WorkerPool') validation.clearSection('target-tags')
                }}
                className="flex flex-col gap-2"
              >
                <Radio value="WorkerPool" disabled={readOnly || (!scriptCaps.allowedExecutionLocations.includes('WorkerPool') && executionLocation !== 'WorkerPool')}>
                  <span className="text-[13.5px] text-[#18181b]">Run once on a worker</span>
                </Radio>
                <Radio value="WorkerPoolForRoles" disabled={readOnly || (!scriptCaps.allowedExecutionLocations.includes('WorkerPoolForRoles') && executionLocation !== 'WorkerPoolForRoles')}>
                  <span className="text-[13.5px] text-[#18181b]">Run on a worker on behalf of each deployment target</span>
                </Radio>
                <Radio value="DeploymentTarget" disabled={readOnly || (!scriptCaps.allowedExecutionLocations.includes('DeploymentTarget') && executionLocation !== 'DeploymentTarget')}>
                  <span className="text-[13.5px] text-[#18181b]">Run on each deployment target</span>
                </Radio>
              </Radio.Group>
              <p className="m-0 text-[12px] text-[#71717a]">{executionLocationDescription}</p>
            </CollapsibleSection>

            {executionLocation !== 'WorkerPool' ? (
              <CollapsibleSection
                sectionId="target-tags"
                required
                title="Target Tags"
                subtitle="Match deployment targets carrying any of these tags."
                summary={summarizeTargetTags(targetTags)}
                defaultOpen
              >
                <StepField
                  label="Target tags"
                  required
                  fieldId="target-tags"
                  hint='Add at least one tag, or switch Execution Location to "Run once on a worker".'
                  error={validation.fieldError('target-tags')}
                >
                  {readOnly ? <p className="m-0 text-[13px] text-[#52525b]">{targetTags.join(', ') || 'None'}</p> : <TargetTagSelect
                    value={targetTags}
                    onChange={(next) => {
                      setTargetTags(next)
                      if (next.length > 0) validation.clearField('target-tags')
                    }}
                    placeholder={executionLocation === 'WorkerPoolForRoles' ? 'On behalf of target tags (type to add new)' : 'Runs on targets with tags (type to add new)'}
                  />}
                </StepField>
              </CollapsibleSection>
            ) : null}
          </SectionGroup>

          {scriptCaps.restrictionNotice ? <Alert type="info" showIcon message={scriptCaps.restrictionNotice} /> : null}
          <SectionGroup title="Script" description="Source and code editor">
            <CollapsibleSection title="Script Source" subtitle="Select where the script is defined." summary={summarizeScriptSource(scriptSource, packageId)} defaultOpen={scriptSource !== 'Inline'}>
              <Radio.Group
                value={scriptSource}
                onChange={(event) => {
                  setScriptSource(event.target.value as ScriptSource)
                  validation.clearSection('inline-script')
                  validation.clearSection('git-repo')
                  validation.clearSection('script-package')
                }}
                className="flex flex-col gap-2"
              >
                <Radio value="Inline" disabled={readOnly || (!scriptCaps.allowedSources.includes('Inline') && scriptSource !== 'Inline')}>
                  <span className="text-[13.5px] text-[#18181b]">Inline script <span className="text-[#a1a1aa]">(default)</span></span>
                </Radio>
                <Radio value="GitRepository" disabled={readOnly || (!scriptCaps.allowedSources.includes('GitRepository') && scriptSource !== 'GitRepository')}>
                  <span className="text-[13.5px] text-[#18181b]">Git repository</span>
                </Radio>
                <Radio value="Package" disabled={readOnly || (!scriptCaps.allowedSources.includes('Package') && scriptSource !== 'Package')}>
                  <span className="text-[13.5px] text-[#18181b]">Package</span>
                </Radio>
              </Radio.Group>
            </CollapsibleSection>

            {scriptSource === 'Inline' ? (
              <CollapsibleSection
                sectionId="inline-script"
                required
                title="Inline Source Code"
                subtitle="Choose the script runtime and write the commands to execute."
                summary={summarizeInlineScript(scriptSyntax, inlineScript)}
                defaultOpen
                fullWidth
              >
                <StepField
                  fieldId="inline-script"
                  error={validation.fieldError('inline-script')}
                  hint="Supports Squid #{Variable} substitution syntax."
                >
                  <div className="sq-code-surface overflow-hidden rounded-[12px] border border-black/[0.1] bg-white shadow-[0_1px_2px_rgba(24,24,27,0.03)]">
                    <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-black/[0.07] bg-[#fafaf9] px-3.5 py-2">
                      <Select
                        value={scriptSyntax}
                        size="middle"
                        className="w-40"
                        options={[
                          { label: 'PowerShell', value: 'PowerShell' as const },
                          { label: 'Bash', value: 'Bash' as const },
                          { label: 'C#', value: 'CSharp' as const },
                          { label: 'F#', value: 'FSharp' as const },
                          { label: 'Python', value: 'Python' as const },
                        ].filter(({ value }) => scriptCaps.allowedSyntaxes.includes(value) || value === scriptSyntax)}
                        onChange={(value) => setScriptSyntax(value as ScriptSyntax)}
                      />
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={handleCopyScript}
                          className="sq-btn sq-btn-quiet sq-btn-sm"
                        >
                          <CopyOutlined />
                          <span>Copy</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setFullscreenEditor(true)}
                          className="sq-btn sq-btn-quiet sq-btn-sm"
                        >
                          <FullscreenOutlined />
                          <span>Expand</span>
                        </button>
                      </div>
                    </div>
                    <div className="min-h-[340px]">
                      <CodeMirror
                        value={inlineScript}
                        readOnly={readOnly}
                        editable={!readOnly}
                        onChange={(value) => {
                          setInlineScript(value)
                          if (value.trim()) validation.clearField('inline-script')
                        }}
                        basicSetup={{
                          lineNumbers: true,
                          foldGutter: true,
                          highlightActiveLine: true,
                          highlightActiveLineGutter: true,
                          indentOnInput: true,
                        }}
                        height="340px"
                        className="script-inline-codemirror"
                      />
                    </div>
                  </div>
                </StepField>
              </CollapsibleSection>
            ) : null}

            {scriptSource === 'GitRepository' ? (
              <CollapsibleSection
                sectionId="git-repo"
                required
                title="Git Repository"
                subtitle="Configure the repository that contains your script."
                summary={summarizeGitRepository(gitRepositoryUrl, gitReference, gitScriptPath)}
                defaultOpen
              >
                <div className="space-y-4">
                  <StepField
                    label="Repository URL"
                    required
                    fieldId="git-repo-url"
                    error={validation.fieldError('git-repo-url')}
                  >
                    <Input
                      value={gitRepositoryUrl}
                      status={validation.fieldError('git-repo-url') ? 'error' : undefined}
                      onChange={(event) => {
                        setGitRepositoryUrl(event.target.value)
                        if (event.target.value.trim()) validation.clearField('git-repo-url')
                      }}
                      placeholder="https://github.com/your-org/your-repo.git"
                    />
                  </StepField>
                  <StepField label="Reference" hint="Branch, tag, or commit SHA (defaults to main).">
                    <Input
                      value={gitReference}
                      onChange={(event) => setGitReference(event.target.value)}
                      placeholder="main"
                    />
                  </StepField>
                  <StepField
                    label="Script path"
                    required
                    fieldId="git-script-path"
                    hint="Path to the script file inside the repository."
                    error={validation.fieldError('git-script-path')}
                  >
                    <Input
                      value={gitScriptPath}
                      status={validation.fieldError('git-script-path') ? 'error' : undefined}
                      onChange={(event) => {
                        setGitScriptPath(event.target.value)
                        if (event.target.value.trim()) validation.clearField('git-script-path')
                      }}
                      placeholder="scripts/deploy.sh"
                    />
                  </StepField>
                </div>
              </CollapsibleSection>
            ) : null}

            {scriptSource === 'Package' ? (
              <CollapsibleSection
                sectionId="script-package"
                required
                title="Script Package"
                subtitle="Choose the package containing the script to execute."
                summary={summarizeScriptPackage(selectedFeedName, packageId, packageScriptFile)}
                defaultOpen
              >
                <div className="space-y-4">
                  <StepField
                    label="Package feed"
                    required
                    fieldId="package-feed"
                    error={validation.fieldError('package-feed')}
                  >
                    <div className="flex items-center gap-2">
                      <Select
                        value={packageFeed || undefined}
                        status={validation.fieldError('package-feed') ? 'error' : undefined}
                        options={packageFeedSelectOptions}
                        onChange={(value) => {
                          const normalizedValue = String(value ?? '').trim()
                          setPackageFeed(normalizedValue)
                          if (normalizedValue) validation.clearField('package-feed')
                          if (!normalizedValue) {
                            setPackageId('')
                            setPackageSearchTerm('')
                            setPackageSearchOptions([])
                            return
                          }
                          setPackageSearchTerm(packageId)
                        }}
                        className="flex-1"
                        showSearch
                        loading={feedsLoading}
                        allowClear
                        optionFilterProp="label"
                        placeholder="Select a feed..."
                      />
                      <button
                        disabled={readOnly}
                        type="button"
                        className="sq-btn sq-btn-square"
                        aria-label="Refresh feeds"
                        onClick={() => void loadFeeds()}
                      >
                        <ReloadOutlined style={{ fontSize: 13 }} />
                      </button>
                    </div>
                  </StepField>

                  <StepField
                    label="Package ID"
                    required
                    fieldId="package-id"
                    hint={
                      <>
                        Enter the ID of the package.
                        {selectedFeedName ? <> Searching in <code>{selectedFeedName}</code>.</> : null}
                      </>
                    }
                    error={validation.fieldError('package-id')}
                  >
                    <AutoComplete
                      className="w-full min-w-0"
                      value={packageId}
                      status={validation.fieldError('package-id') ? 'error' : undefined}
                      placeholder="script-package-id"
                      options={packageSearchOptions.map((value) => ({ value }))}
                      onSearch={setPackageSearchTerm}
                      onSelect={(value) => {
                        setPackageSearchTerm(value)
                        setPackageId(value)
                        if (value.trim()) validation.clearField('package-id')
                      }}
                      onChange={(value) => {
                        setPackageSearchTerm(value)
                        setPackageId(value)
                        if (value.trim()) validation.clearField('package-id')
                      }}
                      filterOption={false}
                      allowClear
                      notFoundContent={
                        selectedPackageFeedId && packageSearchTerm.trim()
                          ? packageSearchLoading
                            ? 'Searching packages...'
                            : 'No packages found'
                          : null
                      }
                    />
                  </StepField>

                  <StepField
                    label="Script file"
                    required
                    fieldId="package-script-file"
                    hint={<>Supports glob patterns, for example <code>scripts/*.sh</code>.</>}
                    error={validation.fieldError('package-script-file')}
                  >
                    <Input
                      value={packageScriptFile}
                      status={validation.fieldError('package-script-file') ? 'error' : undefined}
                      onChange={(event) => {
                        setPackageScriptFile(event.target.value)
                        if (event.target.value.trim()) validation.clearField('package-script-file')
                      }}
                      placeholder="scripts/deploy.sh"
                    />
                  </StepField>
                </div>
              </CollapsibleSection>
            ) : null}
          </SectionGroup>

          <CollapsibleSection
            sectionId="conditions-advanced"
            error={
              validation.sectionError('retries') ??
              validation.sectionError('rolling') ??
              validation.sectionError('timeout')
            }
            title="Conditions & Advanced"
            subtitle="Environments, channels, run conditions, retries, rolling deployment, and timeout."
            summary={summarizeConditions(conditions)}
            defaultOpen={false}
            fullWidth
          >
            <StepConditionsSection
              readOnly={readOnly}
              value={conditions}
              onChange={setConditions}
              projectId={projectId}
              successOnly={scriptCaps.requireSuccessCondition}
              hidePackageRequirement={scriptCaps.hidePackageRequirement}
              requiredLocked={scriptCaps.lockRequiredWhenEnabled && conditions.required}
              hideRootSection
              afterRunCondition={(
                <CollapsibleSection title="Start Trigger" subtitle="Control whether this step waits for the previous step to complete, or runs in parallel with it." summary={summarizeStartTrigger(startTrigger)} defaultOpen={false}>
                  <Radio.Group
                    value={startTrigger}
                    onChange={(event) => setStartTrigger(event.target.value as StartTriggerMode)}
                    className="flex flex-col gap-2"
                  >
                    <Radio value="StartWithPrevious" disabled={readOnly || (!scriptCaps.allowParallelStartTrigger && startTrigger !== 'StartWithPrevious')}>
                      <span className="text-[13.5px]">Run in parallel with the previous step</span>
                    </Radio>
                    <Radio value="StartAfterPrevious">
                      <span className="text-[13.5px]">Wait for all previous steps to complete, then start</span>
                    </Radio>
                  </Radio.Group>
                </CollapsibleSection>
              )}
            />

            {(scriptCaps.allowRetries || retriesEnabled) && <CollapsibleSection sectionId="retries" title="Retries" subtitle="Upon failure, this step will automatically retry." summary={summarizeRetries(retriesEnabled, retryCount)} defaultOpen={false}>
              <Checkbox checked={retriesEnabled} onChange={(event) => setRetriesEnabled(event.target.checked)}>
                <span className="text-[13.5px]">Allow retries (max. 3)</span>
              </Checkbox>
              {retriesEnabled ? (
                <div className="max-w-[180px]">
                  <label className="mb-1 block text-[12px] font-medium text-[#52525b]">Retries</label>
                  <Input
                    type="number"
                    min={1}
                    max={3}
                    value={String(retryCount)}
                    onChange={(event) => {
                      const parsed = Number.parseInt(event.target.value, 10)
                      if (!Number.isFinite(parsed)) {
                        setRetryCount(1)
                        return
                      }
                      setRetryCount(Math.min(Math.max(parsed, 1), 3))
                    }}
                  />
                </div>
              ) : null}
            </CollapsibleSection>}

            {(scriptCaps.allowRollingDeployment || maxParallelism > 0) && <CollapsibleSection
              sectionId="rolling"
              title="Rolling Deployment"
              subtitle="Control how many deployment targets this step deploys to simultaneously."
              summary={summarizeRollingDeployment(maxParallelism)}
              defaultOpen={false}
            >
              <Checkbox
                checked={maxParallelism > 0}
                onChange={(event) => setMaxParallelism(event.target.checked ? Math.max(maxParallelism, 1) : 0)}
              >
                <span className="text-[13.5px]">Configure a rolling deployment</span>
              </Checkbox>
              {maxParallelism > 0 ? (
                <div className="mt-2 max-w-[220px]">
                  <label className="mb-1 block text-[12px] font-medium text-[#52525b]">Maximum parallel targets</label>
                  <Input
                    type="number"
                    min={1}
                    value={String(maxParallelism)}
                    onChange={(event) => {
                      const parsed = Number.parseInt(event.target.value, 10)
                      if (!Number.isFinite(parsed) || parsed < 1) {
                        setMaxParallelism(1)
                        return
                      }
                      setMaxParallelism(parsed)
                    }}
                  />
                </div>
              ) : null}
            </CollapsibleSection>}

            {(scriptCaps.allowTimeout || stepTimeoutSeconds > 0) && <CollapsibleSection
              sectionId="timeout"
              title="Time out"
              subtitle="Fail the task if this step runs longer than the specified limit."
              summary={summarizeTimeout(stepTimeoutSeconds)}
              defaultOpen={false}
            >
              <label className="mb-1 block text-[12px] font-medium text-[#52525b]">Time out after seconds (0 means never time out)</label>
              <Input
                type="number"
                min={0}
                value={String(stepTimeoutSeconds)}
                onChange={(event) => {
                  const parsed = Number.parseInt(event.target.value, 10)
                  if (!Number.isFinite(parsed) || parsed < 0) {
                    setStepTimeoutSeconds(0)
                    return
                  }
                  setStepTimeoutSeconds(parsed)
                }}
              />
            </CollapsibleSection>}
          </CollapsibleSection>
        </StepFormBody>

        <Modal
          open={fullscreenEditor}
          onCancel={() => setFullscreenEditor(false)}
          footer={null}
          width="90vw"
          centered
          destroyOnHidden
          title={
            <div className="flex items-center justify-between pr-8">
              <div className="flex items-center gap-2.5">
                <span className="text-[15px] font-semibold text-[#18181b]">{displayName}</span>
                <span className="rounded-full bg-[#f4f4f5] px-2 py-0.5 text-[11px] font-medium text-[#52525b]">
                  {SCRIPT_SYNTAX_LABELS[scriptSyntax]}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button type="button" onClick={handleCopyScript} className="sq-btn sq-btn-quiet sq-btn-sm">
                  <CopyOutlined /> Copy
                </button>
                <button type="button" onClick={() => setFullscreenEditor(false)} className="sq-btn sq-btn-secondary sq-btn-sm">
                  <FullscreenExitOutlined /> Done
                </button>
              </div>
            </div>
          }
        >
          <div className="overflow-hidden rounded-[12px] border border-black/[0.09]">
            <CodeMirror
              value={inlineScript}
              readOnly={readOnly}
              editable={!readOnly}
              onChange={(value) => setInlineScript(value)}
              basicSetup={{
                lineNumbers: true,
                foldGutter: true,
                highlightActiveLine: true,
                highlightActiveLineGutter: true,
                indentOnInput: true,
              }}
              height="70vh"
              className="script-inline-codemirror"
            />
          </div>
        </Modal>

        <style>{`
          .script-inline-codemirror .cm-editor {
            min-height: 340px;
            border: 0 !important;
            outline: none !important;
          }
          .script-inline-codemirror .cm-scroller {
            font-family: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace !important;
            line-height: 1.6 !important;
          }
          .script-inline-codemirror .cm-content {
            font-size: 13.5px !important;
            padding: 10px 14px !important;
          }
          .script-inline-codemirror .cm-gutters {
            border-right: 1px solid rgba(24, 24, 27, 0.07) !important;
            background: #fafaf9 !important;
            color: #a1a1aa !important;
          }
          .script-inline-codemirror .cm-focused {
            outline: none !important;
          }
        `}</style>
      </div>
      </ConfigProvider>
    )
  },
)
