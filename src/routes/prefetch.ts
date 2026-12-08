// Central lazy route loader registry so route chunks can be both code-split AND
// silently prefetched on hover/focus (eliminating perceived transition delay).

type Loader = () => Promise<unknown>

const prefetched = new Set<Loader>()

export function triggerPrefetch(loader: Loader | undefined) {
  if (!loader || prefetched.has(loader)) return
  prefetched.add(loader)
  loader().catch(() => {
    prefetched.delete(loader)
  })
}

export const pageLoaders = {
  Project: () => import('pages/project'),
  ProjectGroupDetail: () => import('pages/project-group-detail'),
  ImportProjects: () => import('pages/project/ImportProjects'),
  NotFound: () => import('pages/notfound'),
  Tasks: () => import('pages/tasks'),
  VariableSets: () => import('pages/variablesets'),
  VariableSetDetail: () => import('pages/variablesets/detail'),
  LegacyVariableSetsRedirect: () => import('pages/variablesets/LegacyVariableSetsRedirect'),
  ExternalFeeds: () => import('pages/externalfeeds'),
  SquidPackages: () => import('pages/packages'),
  SquidPackageDetail: () => import('pages/packages/detail'),
  CertificatesPage: () => import('pages/certificates'),
  Lifecycles: () => import('pages/lifecycles'),
  DeploymentTargets: () => import('pages/deploymentTargets'),
  AddDeploymentTargetPage: () => import('pages/deploymentTargets/add'),
  DeploymentTargetDetailPage: () => import('pages/deploymentTargets/detail'),
  Environments: () => import('pages/Environments/index'),
  MachinePolicies: () => import('pages/machinePolicies'),
  MachinePolicyDetail: () => import('pages/machinePolicies/detail'),
  Accounts: () => import('pages/accounts'),
  AccountsCreatePage: () => import('pages/accounts/create'),
  AccountsDetailPage: () => import('pages/accounts/detail'),
  InfrastructureOverviewPage: () => import('pages/infrastructure/overview'),
  OpenClawDirectChatPage: () => import('pages/chat'),
  ChatEntryPage: () => import('pages/chat/entry'),
  ProjectDetail: () => import('pages/project-detail'),
  Deployments: () => import('pages/project-detail/Deployments'),
  Process: () => import('pages/project-detail/DeploymentProcess'),
  ProjectVariables: () => import('pages/project-detail/ProjectVariables'),
  ProjectVariableSets: () => import('pages/project-detail/ProjectVariableSets'),
  ProjectAllVariables: () => import('pages/project-detail/ProjectAllVariables'),
  ProjectVariablePreview: () => import('pages/project-detail/ProjectVariablePreview'),
  ProjectTasks: () => import('pages/project-detail/ProjectTasks'),
  ProjectTriggers: () => import('pages/project-detail/ProjectTriggers'),
  ProjectTaskDetail: () => import('pages/project-detail/ProjectTaskDetail'),
  ProjectTriggerRecord: () => import('pages/project-detail/ProjectTriggerRecord'),
  Channels: () => import('pages/project-detail/Channels'),
  ChannelDetail: () => import('pages/project-detail/ChannelDetail'),
  Releases: () => import('pages/project-detail/Releases'),
  ReleasesCreate: () => import('pages/project-detail/ReleasesCreate'),
  ReleaseDetail: () => import('pages/project-detail/ReleaseDetail'),
  DeployCreate: () => import('pages/project-detail/DeployCreate'),
  DeploymentDetail: () => import('pages/project-detail/DeploymentDetail'),
  LegacyProjectDetailRedirect: () => import('pages/project-detail/LegacyProjectDetailRedirect'),
  ProjectSettings: () => import('pages/project-detail/ProjectSettings'),
  DeploymentSettings: () => import('pages/project-detail/DeploymentSettings'),
  ProjectVersionControl: () => import('pages/project-detail/ProjectVersionControl'),
  SettingsPage: () => import('pages/settings'),
  PersonalSettingsPage: () => import('pages/account/PersonalSettingsPage'),
} as const

const ROUTE_PREFETCH_PATTERNS: Array<[RegExp, Loader[]]> = [
  [/^\/[^/]+\/projects\/?$/, [pageLoaders.Project]],
  [/^\/[^/]+\/projects\/import/, [pageLoaders.ImportProjects]],
  [/^\/[^/]+\/projects\/[^/]+\/deployments\/process/, [pageLoaders.Process]],
  [/^\/[^/]+\/projects\/[^/]+\/deployments\/channels/, [pageLoaders.Channels]],
  [/^\/[^/]+\/projects\/[^/]+\/deployments\/settings/, [pageLoaders.DeploymentSettings]],
  [/^\/[^/]+\/projects\/[^/]+\/deployments\/?$/, [pageLoaders.Deployments]],
  [/^\/[^/]+\/projects\/[^/]+\/releases\/create/, [pageLoaders.ReleasesCreate]],
  [/^\/[^/]+\/projects\/[^/]+\/releases\/?$/, [pageLoaders.Releases]],
  [/^\/[^/]+\/projects\/[^/]+\/variables\/library/, [pageLoaders.ProjectVariableSets]],
  [/^\/[^/]+\/projects\/[^/]+\/variables\/all/, [pageLoaders.ProjectAllVariables]],
  [/^\/[^/]+\/projects\/[^/]+\/variables\/preview/, [pageLoaders.ProjectVariablePreview]],
  [/^\/[^/]+\/projects\/[^/]+\/variables/, [pageLoaders.ProjectVariables]],
  [/^\/[^/]+\/projects\/[^/]+\/tasks\/[^/]+\/?$/, [pageLoaders.ProjectTaskDetail]],
  [/^\/[^/]+\/projects\/[^/]+\/tasks\/?$/, [pageLoaders.ProjectTasks]],
  [/^\/[^/]+\/projects\/[^/]+\/triggers(?:\/|$)/, [pageLoaders.ProjectTriggers]],
  [/^\/[^/]+\/projects\/[^/]+\/settings\/versioncontrol/, [pageLoaders.ProjectVersionControl]],
  [/^\/[^/]+\/projects\/[^/]+\/settings/, [pageLoaders.ProjectSettings]],
  [/^\/[^/]+\/projects\/[^/]+\/?$/, [pageLoaders.ProjectDetail, pageLoaders.Deployments]],
  [/^\/[^/]+\/library\/variables\/?$/, [pageLoaders.VariableSets]],
  [/^\/[^/]+\/library\/packages\/?$/, [pageLoaders.SquidPackages]],
  [/^\/[^/]+\/library\/certificates\/?$/, [pageLoaders.CertificatesPage]],
  [/^\/[^/]+\/infrastructure\/overview/, [pageLoaders.InfrastructureOverviewPage]],
  [/^\/[^/]+\/deployment\/targets\/add/, [pageLoaders.AddDeploymentTargetPage]],
  [/^\/[^/]+\/deployment\/targets\/?$/, [pageLoaders.DeploymentTargets]],
  [/^\/[^/]+\/environments\/?$/, [pageLoaders.Environments]],
  [/^\/[^/]+\/infrastructure\/machinepolicies\/?$/, [pageLoaders.MachinePolicies]],
  [/^\/[^/]+\/infrastructure\/accounts\/?$/, [pageLoaders.Accounts]],
  [/^\/[^/]+\/external\/feeds\/?$/, [pageLoaders.ExternalFeeds]],
  [/^\/[^/]+\/lifecycles\/?$/, [pageLoaders.Lifecycles]],
  [/^\/[^/]+\/settings/, [pageLoaders.SettingsPage]],
  [/^\/tasks\/?$/, [pageLoaders.Tasks]],
  [/^\/users\/me/, [pageLoaders.PersonalSettingsPage]],
]

export function prefetchRoute(path: string) {
  const cleanPath = path.split('?')[0].split('#')[0]
  for (const [pattern, loaders] of ROUTE_PREFETCH_PATTERNS) {
    if (pattern.test(cleanPath)) {
      for (const loader of loaders) triggerPrefetch(loader)
      return
    }
  }
}

function scheduleIdle(task: () => void, timeout = 1200): () => void {
  if (import.meta.env.MODE === 'test' || typeof window === 'undefined') {
    return () => {}
  }
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
    cancelIdleCallback?: (id: number) => void
  }
  if (typeof win.requestIdleCallback === 'function') {
    const id = win.requestIdleCallback(task, { timeout })
    return () => win.cancelIdleCallback?.(id)
  }
  const timer = window.setTimeout(task, 350)
  return () => window.clearTimeout(timer)
}

/** Silently warm core Deploy routes on browser idle so sidebar navigation never hits Suspense. */
export function prefetchDeployWorkspaceRoutes(): () => void {
  return scheduleIdle(() => {
    triggerPrefetch(pageLoaders.Project)
    triggerPrefetch(pageLoaders.Environments)
    triggerPrefetch(pageLoaders.Lifecycles)
    triggerPrefetch(pageLoaders.DeploymentTargets)
    triggerPrefetch(pageLoaders.VariableSets)
    triggerPrefetch(pageLoaders.Tasks)
    triggerPrefetch(pageLoaders.ProjectDetail)
  })
}

/** Silently warm sibling ProjectDetail tabs once inside a project so tab clicks feel native-instant. */
export function prefetchProjectSiblingRoutes(): () => void {
  return scheduleIdle(() => {
    triggerPrefetch(pageLoaders.Deployments)
    triggerPrefetch(pageLoaders.Process)
    triggerPrefetch(pageLoaders.Channels)
    triggerPrefetch(pageLoaders.Releases)
    triggerPrefetch(pageLoaders.ReleaseDetail)
    triggerPrefetch(pageLoaders.DeploymentSettings)
    triggerPrefetch(pageLoaders.ProjectVariables)
    triggerPrefetch(pageLoaders.ProjectTasks)
    triggerPrefetch(pageLoaders.ProjectSettings)
  })
}
