export type ProcessScriptSource = 'Inline' | 'GitRepository' | 'Package'
export type ProcessScriptSyntax = 'PowerShell' | 'Bash' | 'CSharp' | 'FSharp' | 'Python'
export type ProcessExecutionLocation = 'WorkerPool' | 'WorkerPoolForRoles' | 'DeploymentTarget'

export interface ScriptStepCapabilities {
  allowedSources: readonly ProcessScriptSource[]
  allowedSyntaxes: readonly ProcessScriptSyntax[]
  allowedExecutionLocations: readonly ProcessExecutionLocation[]
  defaultSyntax: ProcessScriptSyntax
  defaultExecutionLocation: ProcessExecutionLocation
  defaultRequired: boolean
  allowVariableExpressions: boolean
  allowParallelStartTrigger: boolean
  allowRetries: boolean
  allowRollingDeployment: boolean
  allowTimeout: boolean
  requireSuccessCondition: boolean
  lockRequiredWhenEnabled: boolean
  hidePackageRequirement: boolean
  allowDisabledDraftRelaxation: boolean
  stripDeploymentOnlyActionFields: boolean
  restrictionNotice?: string
  restrictionWarning?: string
  variableExpressionWarning?: string
}

export interface ProcessTerminology {
  processTitle: string
  editorTitle: string
  addStepSubtitle: string
  searchStepsPlaceholder: string
  emptyProcessTitle: string
  emptyProcessDescription: string
  environmentSubtitle: string
  environmentDefaultSummary: string
  requiredSubtitle: string
  requiredCheckboxLabel: string
  disabledSubtitle: string
}

export interface ProcessCapabilities {
  /** Action types available in the step picker; null means all registered templates are allowed. */
  supportedActionTypes: readonly string[] | null
  showPickerCategories: boolean
  supportsLifecycle: boolean
  supportsChannels: boolean
  supportsReleases: boolean
  supportsExcludedEnvironmentsSummary: boolean
  script: ScriptStepCapabilities
  terminology: ProcessTerminology
}

export const DEPLOYMENT_PROCESS_CAPABILITIES: ProcessCapabilities = {
  supportedActionTypes: null,
  showPickerCategories: true,
  supportsLifecycle: true,
  supportsChannels: true,
  supportsReleases: true,
  supportsExcludedEnvironmentsSummary: false,
  script: {
    allowedSources: ['Inline', 'GitRepository', 'Package'],
    allowedSyntaxes: ['PowerShell', 'Bash', 'CSharp', 'FSharp', 'Python'],
    allowedExecutionLocations: ['WorkerPool', 'WorkerPoolForRoles', 'DeploymentTarget'],
    defaultSyntax: 'PowerShell',
    defaultExecutionLocation: 'DeploymentTarget',
    defaultRequired: false,
    allowVariableExpressions: true,
    allowParallelStartTrigger: true,
    allowRetries: true,
    allowRollingDeployment: true,
    allowTimeout: true,
    requireSuccessCondition: false,
    lockRequiredWhenEnabled: false,
    hidePackageRequirement: false,
    allowDisabledDraftRelaxation: false,
    stripDeploymentOnlyActionFields: false,
  },
  terminology: {
    processTitle: 'Process',
    editorTitle: 'Process Editor',
    addStepSubtitle: 'Pick a template to add to your deployment process.',
    searchStepsPlaceholder: 'Search all steps (e.g. script, helm, manual)...',
    emptyProcessTitle: 'Define your deployment process',
    emptyProcessDescription: 'Add scripts, Kubernetes manifests, Helm charts, packages, or manual approvals in clear sequential order.',
    environmentSubtitle: 'Choose which environments this step applies to.',
    environmentDefaultSummary: 'all applicable Lifecycle environments',
    requiredSubtitle: 'Required steps cannot be skipped when deploying a release.',
    requiredCheckboxLabel: 'Prevent this step from being skipped when deploying',
    disabledSubtitle: 'Disabled steps are skipped during deployment.',
  },
}

export const RUNBOOK_PROCESS_CAPABILITIES: ProcessCapabilities = {
  supportedActionTypes: ['Squid.Script'],
  showPickerCategories: false,
  supportsLifecycle: false,
  supportsChannels: false,
  supportsReleases: false,
  supportsExcludedEnvironmentsSummary: true,
  script: {
    allowedSources: ['Inline'],
    allowedSyntaxes: ['Bash'],
    allowedExecutionLocations: ['DeploymentTarget'],
    defaultSyntax: 'Bash',
    defaultExecutionLocation: 'DeploymentTarget',
    defaultRequired: true,
    allowVariableExpressions: false,
    allowParallelStartTrigger: false,
    allowRetries: false,
    allowRollingDeployment: false,
    allowTimeout: false,
    requireSuccessCondition: true,
    lockRequiredWhenEnabled: true,
    hidePackageRequirement: true,
    allowDisabledDraftRelaxation: true,
    stripDeploymentOnlyActionFields: true,
    restrictionNotice: 'Published Runbooks run required, sequential inline Bash scripts on Tentacle targets.',
    restrictionWarning: 'Runbooks require a sequential, required inline Bash script on deployment targets.',
    variableExpressionWarning: 'Published Runbooks do not support Squid variable expressions.',
  },
  terminology: {
    processTitle: 'Draft Process',
    editorTitle: 'Runbook Process Editor',
    addStepSubtitle: 'Pick a template to add to your Runbook process.',
    searchStepsPlaceholder: 'Search steps...',
    emptyProcessTitle: 'Define your Runbook process',
    emptyProcessDescription: 'Add the inline Bash steps that make up this Runbook.',
    environmentSubtitle: 'Choose which environments this Runbook step applies to.',
    environmentDefaultSummary: 'any allowed environment',
    requiredSubtitle: 'Required steps cannot be skipped when running a Runbook.',
    requiredCheckboxLabel: 'Prevent this step from being skipped when running',
    disabledSubtitle: 'Disabled steps are skipped when running this Runbook.',
  },
}

export function isActionTypeSupported(capabilities: ProcessCapabilities, actionType: string): boolean {
  return capabilities.supportedActionTypes == null || capabilities.supportedActionTypes.includes(actionType)
}
