import { lazy } from 'react'
import { pageLoaders } from './prefetch'

const Project = lazy(pageLoaders.Project)
const ProjectGroupDetail = lazy(pageLoaders.ProjectGroupDetail)
const ImportProjects = lazy(pageLoaders.ImportProjects)
const NotFound = lazy(pageLoaders.NotFound)
const Tasks = lazy(pageLoaders.Tasks)
const VariableSets = lazy(pageLoaders.VariableSets)
const VariableSetDetail = lazy(pageLoaders.VariableSetDetail)
const LegacyVariableSetsRedirect = lazy(pageLoaders.LegacyVariableSetsRedirect)
const ExternalFeeds = lazy(pageLoaders.ExternalFeeds)
const SquidPackages = lazy(pageLoaders.SquidPackages)
const SquidPackageDetail = lazy(pageLoaders.SquidPackageDetail)
const CertificatesPage = lazy(pageLoaders.CertificatesPage)
const Lifecycles = lazy(pageLoaders.Lifecycles)
const DeploymentTargets = lazy(pageLoaders.DeploymentTargets)
const AddDeploymentTargetPage = lazy(pageLoaders.AddDeploymentTargetPage)
const DeploymentTargetDetailPage = lazy(pageLoaders.DeploymentTargetDetailPage)
const Environments = lazy(pageLoaders.Environments)
const MachinePolicies = lazy(pageLoaders.MachinePolicies)
const MachinePolicyDetail = lazy(pageLoaders.MachinePolicyDetail)
const Accounts = lazy(pageLoaders.Accounts)
const AccountsCreatePage = lazy(pageLoaders.AccountsCreatePage)
const AccountsDetailPage = lazy(pageLoaders.AccountsDetailPage)
const InfrastructureOverviewPage = lazy(pageLoaders.InfrastructureOverviewPage)
const OpenClawDirectChatPage = lazy(pageLoaders.OpenClawDirectChatPage)
const ChatEntryPage = lazy(pageLoaders.ChatEntryPage)
const ProjectDetail = lazy(pageLoaders.ProjectDetail)
const Deployments = lazy(pageLoaders.Deployments)
const Process = lazy(pageLoaders.Process)
const ProjectVariables = lazy(pageLoaders.ProjectVariables)
const ProjectVariableSets = lazy(pageLoaders.ProjectVariableSets)
const ProjectAllVariables = lazy(pageLoaders.ProjectAllVariables)
const ProjectVariablePreview = lazy(pageLoaders.ProjectVariablePreview)
const ProjectTasks = lazy(pageLoaders.ProjectTasks)
const Channels = lazy(pageLoaders.Channels)
const ChannelDetail = lazy(pageLoaders.ChannelDetail)
const Releases = lazy(pageLoaders.Releases)
const ReleasesCreate = lazy(pageLoaders.ReleasesCreate)
const ReleaseDetail = lazy(pageLoaders.ReleaseDetail)
const DeployCreate = lazy(pageLoaders.DeployCreate)
const DeploymentDetail = lazy(pageLoaders.DeploymentDetail)
const LegacyProjectDetailRedirect = lazy(pageLoaders.LegacyProjectDetailRedirect)
const ProjectSettings = lazy(pageLoaders.ProjectSettings)
const DeploymentSettings = lazy(pageLoaders.DeploymentSettings)
const ProjectVersionControl = lazy(pageLoaders.ProjectVersionControl)
const SettingsPage = lazy(pageLoaders.SettingsPage)
const PersonalSettingsPage = lazy(pageLoaders.PersonalSettingsPage)
const RunbooksListPage = lazy(() => import('pages/runbooks/RunbooksListPage'))
const RunbookCreatePage = lazy(() => import('pages/runbooks/RunbookCreatePage'))
const RunbookDetailLayout = lazy(() => import('pages/runbooks/RunbookDetailLayout'))
const RunbookOverviewPage = lazy(() => import('pages/runbooks/RunbookOverviewPage'))
const RunbookProcessPage = lazy(() => import('pages/runbooks/RunbookProcessPage'))
const RunbookPublishPage = lazy(() => import('pages/runbooks/RunbookWorkflowPage').then((module) => ({ default: module.RunbookPublishPage })))
const RunbookRunPage = lazy(() => import('pages/runbooks/RunbookWorkflowPage').then((module) => ({ default: module.RunbookRunPage })))
const RunbookAuditPage = lazy(() => import('pages/runbooks/RunbookHistoryPages').then((module) => ({ default: module.RunbookAuditPage })))
const RunbookRunDetailPage = lazy(() => import('pages/runbooks/RunbookHistoryPages').then((module) => ({ default: module.RunbookRunDetailPage })))
const RunbookRunsPage = lazy(() => import('pages/runbooks/RunbookRunsPage'))
const RunbookSettingsPage = lazy(() => import('pages/runbooks/RunbookSettingsPage'))
const RunbookTriggersPage = lazy(() => import('pages/runbooks/RunbookTriggersPage'))

const routes = [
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
        redirect: "Spaces-1/projects",
      },
      {
        path: ":spaceId",
        children: [
          {
            path: "",
            redirect: "projects",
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
                path: "settings",
                component: ProjectSettings,
                name: "ProjectSettings",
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
                path: "operations",
                redirect: "runbooks",
              },
              {
                path: "operations/triggers",
                component: RunbookTriggersPage,
                name: "RunbookTriggers",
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
                    path: "runs/preview/:previewId",
                    component: RunbookRunDetailPage,
                    name: "RunbookRunPreview",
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
                    path: "publish",
                    component: RunbookPublishPage,
                    name: "RunbookPublish",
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

export default routes;
