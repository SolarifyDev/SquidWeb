import { Suspense, forwardRef, lazy, type ForwardRefExoticComponent, type RefAttributes } from 'react'
import { PageErrorBoundary } from 'components/ui/PageErrorBoundary'
import { CalmLoadingPlaceholder } from 'components/ui/SmoothLoading'
import type { StepEditorHandle, StepEditorProps } from './shared/StepEditorTypes'

type StepEditorComponent = ForwardRefExoticComponent<StepEditorProps & RefAttributes<StepEditorHandle>>
type StepEditorLoader = () => Promise<StepEditorComponent>

const openClaw = () => import('./openclaw/OpenClawActionEditor')

// Every step type's form is its own download: a script step brings a code editor and a container step a YAML parser, which the
// process page itself never needs.
export const STEP_EDITOR_LOADERS: Record<string, StepEditorLoader> = {
  'Squid.KubernetesDeployContainers': () => import('./kubernetes-containers/KubernetesContainersEditor').then((m) => m.KubernetesContainersEditor as StepEditorComponent),
  'Squid.KubernetesDeployIngress':    () => import('./kubernetes-ingress/KubernetesIngressEditor').then((m) => m.KubernetesIngressEditor),
  'Squid.KubernetesDeployService':    () => import('./kubernetes-service/KubernetesServiceEditor').then((m) => m.KubernetesServiceEditor),
  'Squid.KubernetesDeployConfigMap':  () => import('./kubernetes-configmap/KubernetesConfigMapEditor').then((m) => m.KubernetesConfigMapEditor),
  'Squid.KubernetesDeploySecret':     () => import('./kubernetes-secret/KubernetesSecretEditor').then((m) => m.KubernetesSecretEditor),
  'Squid.KubernetesDeployRawYaml':    () => import('./kubernetes-raw-yaml/KubernetesRawYamlEditor').then((m) => m.KubernetesRawYamlEditor),
  'Squid.HelmChartUpgrade':           () => import('./helm-chart/HelmChartUpgradeEditor').then((m) => m.HelmChartUpgradeEditor),
  'Squid.KubernetesKustomize':        () => import('./kustomize/KustomizeEditor').then((m) => m.KustomizeEditor),
  'Squid.Kubernetes.Kustomize':       () => import('./kustomize/KustomizeEditor').then((m) => m.KustomizeEditor),
  'Squid.Script':                     () => import('./run-script/RunScriptEditor').then((m) => m.RunScriptEditor),
  'Squid.Manual':                     () => import('./manual/ManualInterventionEditor').then((m) => m.ManualInterventionEditor),
  'Squid.ManualIntervention':         () => import('./manual/ManualInterventionEditor').then((m) => m.ManualInterventionEditor),
  'Squid.HealthCheck':                () => import('./health-check/HealthCheckEditor').then((m) => m.HealthCheckEditor),
  'Squid.DeployToIISWebSite':         () => import('./iis/DeployToIisEditor').then((m) => m.DeployToIisEditor),
  'Squid.IIS':                        () => import('./iis/DeployToIisEditor').then((m) => m.DeployToIisEditor),
  'Squid.TentaclePackage':            () => import('./deploy-package/DeployPackageEditor').then((m) => m.DeployPackageEditor),
  'Squid.DeployWindowsService':       () => import('./windows-service/WindowsServiceEditor').then((m) => m.WindowsServiceEditor),
  'Squid.WindowsService':             () => import('./windows-service/WindowsServiceEditor').then((m) => m.WindowsServiceEditor),
  'Squid.OpenClaw.InvokeTool':        () => openClaw().then((m) => m.OpenClawInvokeToolEditor),
  'Squid.OpenClaw.ChatCompletion':    () => openClaw().then((m) => m.OpenClawChatCompletionEditor),
  'Squid.OpenClaw.RunAgent':          () => openClaw().then((m) => m.OpenClawRunAgentEditor),
  'Squid.OpenClaw.Wake':              () => openClaw().then((m) => m.OpenClawWakeEditor),
  'Squid.OpenClaw.WaitSession':       () => openClaw().then((m) => m.OpenClawWaitSessionEditor),
  'Squid.OpenClaw.Assert':            () => openClaw().then((m) => m.OpenClawAssertEditor),
  'Squid.OpenClaw.FetchResult':       () => openClaw().then((m) => m.OpenClawFetchResultEditor),
}

function toLazyEditor(load: StepEditorLoader): StepEditorComponent {
  const Editor = lazy(() => load().then((component) => ({ default: component })))

  return forwardRef<StepEditorHandle, StepEditorProps>(function LazyStepEditor(props, ref) {
    return (
      <PageErrorBoundary part>
        <Suspense fallback={<CalmLoadingPlaceholder rows={4} minHeight={320} label="Loading step" variant="detail" />}>
          <Editor {...props} ref={ref} />
        </Suspense>
      </PageErrorBoundary>
    )
  })
}

export const STEP_EDITOR_MAP: Record<string, StepEditorComponent> = Object.fromEntries(Object.entries(STEP_EDITOR_LOADERS).map(([actionType, load]) => [actionType, toLazyEditor(load)]))
