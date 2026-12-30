import { subscribeInFlight } from 'utils/request'

// Central lazy route loader registry so route chunks can be both code-split AND
// silently prefetched on hover/focus (eliminating perceived transition delay).

type Loader = () => Promise<unknown>

const prefetched = new Set<Loader>()

export async function triggerPrefetch(loader: Loader | undefined) {
  if (!loader || prefetched.has(loader)) return
  prefetched.add(loader)
  await loader().catch(() => {
    prefetched.delete(loader)
  })
}

export const pageLoaders = {
  Apps: () => import('pages/apps'),
  NewApp: () => import('pages/apps/new'),
  AppDetail: () => import('pages/apps/detail'),
  AppPublishing: () => import('pages/apps/publishing'),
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
  RunbooksListPage: () => import('pages/runbooks/RunbooksListPage'),
  RunbookCreatePage: () => import('pages/runbooks/RunbookCreatePage'),
  RunbookDetailLayout: () => import('pages/runbooks/RunbookDetailLayout'),
  RunbookOverviewPage: () => import('pages/runbooks/RunbookOverviewPage'),
  RunbookProcessPage: () => import('pages/runbooks/RunbookProcessPage'),
  RunbookRunPage: () => import('pages/runbooks/RunbookWorkflowPage').then((module) => ({ default: module.RunbookRunPage })),
  RunbookAuditPage: () => import('pages/runbooks/RunbookHistoryPages').then((module) => ({ default: module.RunbookAuditPage })),
  RunbookRunDetailPage: () => import('pages/runbooks/RunbookHistoryPages').then((module) => ({ default: module.RunbookRunDetailPage })),
  RunbookRunsPage: () => import('pages/runbooks/RunbookRunsPage'),
  RunbookSettingsPage: () => import('pages/runbooks/RunbookSettingsPage'),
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
  ProjectAccessPage: () => import('pages/project-detail/ProjectAccessPage'),
  ProjectVersionControl: () => import('pages/project-detail/ProjectVersionControl'),
  SettingsPage: () => import('pages/settings'),
  PersonalSettingsPage: () => import('pages/account/PersonalSettingsPage'),
} as const

/** Longer than the gap between two waves of a page's own requests. */
const QUIET_MS = 400

/** Runs the task once, as soon as no request the user is waiting for has been in flight for a moment. */
export function whenQuiet(task: () => void): () => void {
  let timer: number | undefined

  const stop = subscribeInFlight(({ inFlight }) => {
    window.clearTimeout(timer)
    if (inFlight === 0) timer = window.setTimeout(run, QUIET_MS)
  })

  function cancel() {
    window.clearTimeout(timer)
    stop()
  }

  function run() {
    cancel()
    task()
  }

  return cancel
}

/** Fetches code the user is likely to need next, one piece at a time so that a real request never has to queue behind it. */
export function prefetchWhenQuiet(loaders: Array<Loader | undefined>): () => void {
  if (import.meta.env.MODE === 'test') return () => {}

  return whenQuiet(async () => {
    for (const loader of loaders) await triggerPrefetch(loader)
  })
}

/** Warm the sidebar's pages so that navigation never hits Suspense. */
export function prefetchDeployWorkspaceRoutes(): () => void {
  return prefetchWhenQuiet([
    pageLoaders.Project,
    pageLoaders.ProjectDetail,
    pageLoaders.Deployments,
    pageLoaders.Environments,
    pageLoaders.Lifecycles,
    pageLoaders.DeploymentTargets,
    pageLoaders.VariableSets,
    pageLoaders.Tasks,
  ])
}

/** Warm the other tabs once inside a project so that tab clicks feel native-instant. */
export function prefetchProjectSiblingRoutes(): () => void {
  return prefetchWhenQuiet([
    pageLoaders.Deployments,
    pageLoaders.Process,
    pageLoaders.Releases,
    pageLoaders.ReleaseDetail,
    pageLoaders.ProjectVariables,
    pageLoaders.Channels,
    pageLoaders.DeploymentSettings,
    pageLoaders.ProjectTasks,
    pageLoaders.ProjectSettings,
  ])
}
