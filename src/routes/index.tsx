import { lazy, type ComponentType } from 'react'
import { matchRoutes, parsePath, resolvePath } from 'react-router-dom'
import Home, { likelyHomePath } from 'pages/home'
import { findProject } from 'pages/project-detail/ProjectContext'
import { pageLoaders, triggerPrefetch } from './prefetch'

type PageLoader = () => Promise<{ default: ComponentType<any> }>

const loaderOf = new Map<ComponentType<any>, PageLoader>()

function lazyPage(loader: PageLoader) {
  const Page = lazy(loader)
  loaderOf.set(Page, loader)

  return Page
}

const Apps = lazyPage(pageLoaders.Apps)
const NewApp = lazyPage(pageLoaders.NewApp)
const AppPublishing = lazyPage(pageLoaders.AppPublishing)
const AppDetail = lazyPage(pageLoaders.AppDetail)
const Project = lazyPage(pageLoaders.Project)
const ProjectGroupDetail = lazyPage(pageLoaders.ProjectGroupDetail)
const ImportProjects = lazyPage(pageLoaders.ImportProjects)
const NotFound = lazyPage(pageLoaders.NotFound)
const Tasks = lazyPage(pageLoaders.Tasks)
const VariableSets = lazyPage(pageLoaders.VariableSets)
const VariableSetDetail = lazyPage(pageLoaders.VariableSetDetail)
const LegacyVariableSetsRedirect = lazyPage(pageLoaders.LegacyVariableSetsRedirect)
const ExternalFeeds = lazyPage(pageLoaders.ExternalFeeds)
const SquidPackages = lazyPage(pageLoaders.SquidPackages)
const SquidPackageDetail = lazyPage(pageLoaders.SquidPackageDetail)
const CertificatesPage = lazyPage(pageLoaders.CertificatesPage)
const Lifecycles = lazyPage(pageLoaders.Lifecycles)
const DeploymentTargets = lazyPage(pageLoaders.DeploymentTargets)
const AddDeploymentTargetPage = lazyPage(pageLoaders.AddDeploymentTargetPage)
const DeploymentTargetDetailPage = lazyPage(pageLoaders.DeploymentTargetDetailPage)
const Environments = lazyPage(pageLoaders.Environments)
const MachinePolicies = lazyPage(pageLoaders.MachinePolicies)
const MachinePolicyDetail = lazyPage(pageLoaders.MachinePolicyDetail)
const Accounts = lazyPage(pageLoaders.Accounts)
const AccountsCreatePage = lazyPage(pageLoaders.AccountsCreatePage)
const AccountsDetailPage = lazyPage(pageLoaders.AccountsDetailPage)
const InfrastructureOverviewPage = lazyPage(pageLoaders.InfrastructureOverviewPage)
const OpenClawDirectChatPage = lazyPage(pageLoaders.OpenClawDirectChatPage)
const ChatEntryPage = lazyPage(pageLoaders.ChatEntryPage)
const ProjectDetail = lazyPage(pageLoaders.ProjectDetail)
const Deployments = lazyPage(pageLoaders.Deployments)
const Process = lazyPage(pageLoaders.Process)
const ProjectVariables = lazyPage(pageLoaders.ProjectVariables)
const ProjectVariableSets = lazyPage(pageLoaders.ProjectVariableSets)
const ProjectAllVariables = lazyPage(pageLoaders.ProjectAllVariables)
const ProjectVariablePreview = lazyPage(pageLoaders.ProjectVariablePreview)
const RunbooksListPage = lazyPage(pageLoaders.RunbooksListPage)
const RunbookCreatePage = lazyPage(pageLoaders.RunbookCreatePage)
const RunbookDetailLayout = lazyPage(pageLoaders.RunbookDetailLayout)
const RunbookOverviewPage = lazyPage(pageLoaders.RunbookOverviewPage)
const RunbookProcessPage = lazyPage(pageLoaders.RunbookProcessPage)
const RunbookRunPage = lazyPage(pageLoaders.RunbookRunPage)
const RunbookAuditPage = lazyPage(pageLoaders.RunbookAuditPage)
const RunbookRunDetailPage = lazyPage(pageLoaders.RunbookRunDetailPage)
const RunbookRunsPage = lazyPage(pageLoaders.RunbookRunsPage)
const RunbookSettingsPage = lazyPage(pageLoaders.RunbookSettingsPage)
const ProjectTasks = lazyPage(pageLoaders.ProjectTasks)
const ProjectTriggers = lazyPage(pageLoaders.ProjectTriggers)
const ProjectTaskDetail = lazyPage(pageLoaders.ProjectTaskDetail)
const ProjectTriggerRecord = lazyPage(pageLoaders.ProjectTriggerRecord)
const Channels = lazyPage(pageLoaders.Channels)
const ChannelDetail = lazyPage(pageLoaders.ChannelDetail)
const Releases = lazyPage(pageLoaders.Releases)
const ReleasesCreate = lazyPage(pageLoaders.ReleasesCreate)
const ReleaseDetail = lazyPage(pageLoaders.ReleaseDetail)
const DeployCreate = lazyPage(pageLoaders.DeployCreate)
const DeploymentDetail = lazyPage(pageLoaders.DeploymentDetail)
const LegacyProjectDetailRedirect = lazyPage(pageLoaders.LegacyProjectDetailRedirect)
const ProjectSettings = lazyPage(pageLoaders.ProjectSettings)
const DeploymentSettings = lazyPage(pageLoaders.DeploymentSettings)
const ProjectAccessPage = lazyPage(pageLoaders.ProjectAccessPage)
const ProjectVersionControl = lazyPage(pageLoaders.ProjectVersionControl)
const SettingsPage = lazyPage(pageLoaders.SettingsPage)
const PersonalSettingsPage = lazyPage(pageLoaders.PersonalSettingsPage)

export interface RouteConfig {
  path: string
  component?: ComponentType<any>
  redirect?: string
  name?: string
  children?: RouteConfig[]
}

const routes: RouteConfig[] = [
  {
    path: "/users/me",
    component: PersonalSettingsPage,
    name: "PersonalSettings",
  },
  {
    path: "/",
    children: [
      {
        path: "",
        redirect: "Spaces-1",
      },
      {
        path: ":spaceId",
        children: [
          {
            path: "",
            component: Home,
            name: "Home",
          },
          {
            path: "apps",
            component: Apps,
            name: "Apps",
          },
          {
            path: "apps/new",
            component: NewApp,
            name: "NewApp",
          },
          {
            path: "apps/publishing/:setupId",
            component: AppPublishing,
            name: "AppPublishing",
          },
          {
            path: "apps/:projectId",
            component: AppDetail,
            name: "AppDetail",
          },
          {
            path: "projects",
            component: Project,
            name: "Project",
          },
          {
            path: "projects/import",
            component: ImportProjects,
            name: "ImportProjects",
          },
          {
            path: "projects/project-groups/:projectGroupId",
            component: ProjectGroupDetail,
            name: "ProjectGroupDetail",
          },
          {
            path: "chat",
            component: ChatEntryPage,
            name: "Chat",
          },
          {
            path: "chat/openclaw",
            component: OpenClawDirectChatPage,
            name: "OpenClaw Chat",
          },
          {
            path: "library/variables",
            component: VariableSets,
            name: "Variable Sets",
          },
          {
            path: "library/variables/:id/:tab?",
            component: VariableSetDetail,
            name: "Variable Set Detail",
          },
          {
            path: "variable",
            component: LegacyVariableSetsRedirect,
            name: "VariableSetsLegacyRedirect",
          },
          {
            path: "variable/:id",
            component: LegacyVariableSetsRedirect,
            name: "VariableSetLegacyRedirect",
          },
          {
            path: "deployment/targets/add",
            component: AddDeploymentTargetPage,
            name: "Add Deployment Target",
          },
          {
            path: "deployment/targets/:targetId/:tab?",
            component: DeploymentTargetDetailPage,
            name: "Deployment Target Detail",
          },
          {
            path: "deployment/targets",
            component: DeploymentTargets,
            name: "Deployment Targets",
          },
          {
            path: "environments",
            component: Environments,
            name: "Environments",
          },
          {
            path: "infrastructure/overview",
            component: InfrastructureOverviewPage,
            name: "Infrastructure Overview",
          },
          {
            path: "infrastructure/machinepolicies/:policyId/:tab?",
            component: MachinePolicyDetail,
            name: "MachinePolicyDetail",
          },
          {
            path: "infrastructure/machinepolicies",
            component: MachinePolicies,
            name: "MachinePoliciesInfrastructure",
          },
          {
            path: "machine/policies/:policyId/:tab?",
            component: MachinePolicyDetail,
            name: "MachinePolicyDetailLegacy",
          },
          {
            path: "machine/policies",
            component: MachinePolicies,
            name: "Machine Policies",
          },
          {
            path: "infrastructure/accounts",
            component: Accounts,
            name: "Accounts",
          },
          {
            path: "infrastructure/accounts/create",
            component: AccountsCreatePage,
            name: "AccountsCreate",
          },
          {
            path: "infrastructure/accounts/:accountSlug/:tab?",
            component: AccountsDetailPage,
            name: "AccountsDetail",
          },
          {
            path: "external/feeds",
            component: ExternalFeeds,
            name: "External Feeds",
          },
          {
            path: "library/packages",
            component: SquidPackages,
            name: "Squid Packages",
          },
          {
            path: "library/packages/:packageId",
            component: SquidPackageDetail,
            name: "Squid Package Detail",
          },
          {
            path: "library/certificates",
            component: CertificatesPage,
            name: "Certificates",
          },
          {
            path: "lifecycles",
            component: Lifecycles,
            name: "Lifecycles",
          },
          {
            path: 'settings/*',
            component: SettingsPage,
            name: 'Settings',
          },
          {
            path: "projects/:projectName/project-detail/*",
            component: LegacyProjectDetailRedirect,
            name: "ProjectDetailLegacyRedirect",
          },
          {
            path: "projects/:projectName",
            component: ProjectDetail,
            name: "ProjectDetail",
            children: [
              {
                path: "",
                redirect: "deployments",
              },
              {
                path: "deployments",
                component: Deployments,
                name: "Deployments",
              },
              {
                path: "process",
                redirect: "deployments/process",
                name: "ProcessLegacy",
              },
              {
                path: "process/*",
                component: Process,
                name: "ProcessLegacyWildcard",
              },
              {
                path: "deployments/process/*",
                component: Process,
                name: "Process",
              },
              {
                path: "channels",
                redirect: "deployments/channels",
                name: "ChannelsLegacy",
              },
              {
                path: "channels/edit/:channelId",
                component: ChannelDetail,
                name: "ChannelDetailLegacy",
              },
              {
                path: "deployments/channels",
                component: Channels,
                name: "Channels",
              },
              {
                path: "deployments/channels/edit/:channelId",
                component: ChannelDetail,
                name: "ChannelDetail",
              },
              {
                path: "deployments/settings",
                component: DeploymentSettings,
                name: "DeploymentSettings",
              },
              {
                path: "deployments/:deploymentId",
                component: ProjectTriggerRecord,
                name: "DeploymentDetailById",
              },
              {
                path: "releases",
                component: Releases,
                name: "Releases",
              },
              {
                path: "releases/create",
                component: ReleasesCreate,
                name: "ReleasesCreate",
              },
              {
                path: "releases/:version/deployments/create",
                component: DeployCreate,
                name: "DeployCreate",
              },
              {
                path: "releases/:version/deployments/:deploymentId",
                component: DeploymentDetail,
                name: "DeploymentDetail",
              },
              {
                // Backward-compatible route
                path: "releases/:version/deploy",
                component: DeployCreate,
                name: "DeployCreateLegacy",
              },
              {
                path: "releases/:version",
                component: ReleaseDetail,
                name: "ReleaseDetail",
              },
              {
                path: "releases/by-id/:releaseId",
                component: ProjectTriggerRecord,
                name: "ReleaseDetailById",
              },
              {
                path: "settings",
                component: ProjectSettings,
                name: "ProjectSettings",
              },
              {
                path: "access",
                component: ProjectAccessPage,
                name: "ProjectAccess",
              },
              {
                path: "settings/versioncontrol",
                component: ProjectVersionControl,
                name: "ProjectVersionControl",
              },
              {
                path: "variables/:tab?",
                component: ProjectVariables,
                name: "ProjectVariables",
              },
              {
                path: "variables/library",
                component: ProjectVariableSets,
                name: "ProjectVariableSets",
              },
              {
                path: "variables/all",
                component: ProjectAllVariables,
                name: "ProjectAllVariables",
              },
              {
                path: "variables/preview",
                component: ProjectVariablePreview,
                name: "ProjectVariablePreview",
              },
              {
                path: "tasks",
                component: ProjectTasks,
                name: "ProjectTasks",
              },
              {
                path: "tasks/:taskId",
                component: ProjectTaskDetail,
                name: "ProjectTaskDetail",
              },
              {
                path: "triggers/*",
                component: ProjectTriggers,
                name: "ProjectTriggers",
              },
              {
                path: "operations",
                redirect: "runbooks",
              },
              {
                path: "operations/runbooks",
                component: RunbooksListPage,
                name: "Runbooks",
              },
              {
                path: "operations/runbooks/create",
                component: RunbookCreatePage,
                name: "RunbookCreate",
              },
              {
                path: "operations/runbooks/:runbookId",
                component: RunbookDetailLayout,
                name: "RunbookDetail",
                children: [
                  {
                    path: "",
                    component: RunbookOverviewPage,
                    name: "RunbookOverview",
                  },
                  {
                    path: "runs",
                    component: RunbookRunsPage,
                    name: "RunbookRuns",
                  },
                  {
                    path: "runs/by-id/:runId",
                    component: RunbookRunDetailPage,
                    name: "RunbookRunDetailById",
                  },
                  {
                    path: "runs/:taskId",
                    component: RunbookRunDetailPage,
                    name: "RunbookRunDetail",
                  },
                  {
                    path: "run",
                    component: RunbookRunPage,
                    name: "RunbookRun",
                  },
                  {
                    path: "audit",
                    component: RunbookAuditPage,
                    name: "RunbookAudit",
                  },
                  {
                    path: "settings",
                    component: RunbookSettingsPage,
                    name: "RunbookSettings",
                  },
                  {
                    path: "process",
                    component: RunbookProcessPage,
                    name: "RunbookProcess",
                  },
                  {
                    path: "process/*",
                    component: RunbookProcessPage,
                    name: "RunbookProcessSteps",
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        path: "tasks",
        component: Tasks,
        name: "Tasks",
      },
      {
        path: "*",
        component: NotFound,
        name: "404",
      },
    ],
  },
];

/** Starts loading the code of every page a link shows, the project frame around a tab included. */
export function prefetchRoute(to: string) {
  const matches = matchRoutes(routes, parsePath(to).pathname ?? '/') ?? []

  for (const { route, params, pathnameBase } of matches) {
    if (route.redirect) prefetchRoute(resolvePath(route.redirect, pathnameBase).pathname)
    if (route.component === Home) prefetchRoute(likelyHomePath(params.spaceId ?? ''))
    else if (route.component) void triggerPrefetch(loaderOf.get(route.component))
  }
}

/** Everything else on a project's page waits for the project, so a page opened by its address asks for it before anything renders. */
export function prefetchProject(pathname: string) {
  const projectName = matchRoutes(routes, pathname)?.find(({ route }) => route.component === ProjectDetail)?.params.projectName

  if (projectName) findProject(projectName).catch(() => {})
}

export default routes;
