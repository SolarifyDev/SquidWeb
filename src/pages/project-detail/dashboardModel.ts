import type { ProgressionDeployment, ProjectProgression } from 'pages/apis/projectProgression';

// How a deployment cell should read on the project dashboard (mirrors Octopus' progression semantics):
//  current  — the newest deployment to that environment, whatever its outcome
//  previous — the newest *successful* deployment to that environment that is not the current one,
//             i.e. what is still running there when the latest deploy failed or is in flight
//  history  — anything older; shown faded
export type DeploymentRole = 'current' | 'previous' | 'history';

interface EnvironmentDeployment {
  environmentId: number;
  deployment: ProgressionDeployment;
}

function allDeployments(progression: ProjectProgression): EnvironmentDeployment[] {
  return progression.releases.flatMap((item) => Object.entries(item.deployments ?? {}).flatMap(([environmentId, deployments]) => (deployments ?? []).map((deployment) => ({ environmentId: Number(environmentId), deployment }))));
}

function newestFirst(a: ProgressionDeployment, b: ProgressionDeployment): number {
  return b.createdDate.localeCompare(a.createdDate) || b.deploymentId - a.deploymentId;
}

function previousSuccessfulIds(entries: EnvironmentDeployment[]): Set<number> {
  const byEnvironment = new Map<number, ProgressionDeployment[]>();

  for (const { environmentId, deployment } of entries) {
    if (deployment.isCurrent || deployment.state !== 'Success') continue;
    byEnvironment.set(environmentId, [...(byEnvironment.get(environmentId) ?? []), deployment]);
  }

  return new Set(Array.from(byEnvironment.values()).map((candidates) => [...candidates].sort(newestFirst)[0].deploymentId));
}

export function resolveDeploymentRoles(progression: ProjectProgression): Map<number, DeploymentRole> {
  const entries = allDeployments(progression);
  const previous = previousSuccessfulIds(entries);

  return new Map(entries.map(({ deployment }) => [deployment.deploymentId, deployment.isCurrent ? 'current' : previous.has(deployment.deploymentId) ? 'previous' : 'history']));
}

// The environment's current deployment, used to explain why an older success is still the one running.
export function currentDeploymentByEnvironment(progression: ProjectProgression): Map<number, ProgressionDeployment> {
  return new Map(allDeployments(progression).filter(({ deployment }) => deployment.isCurrent).map(({ environmentId, deployment }) => [environmentId, deployment]));
}

const IN_FLIGHT = new Set(['Pending', 'Executing', 'Cancelling']);

export function describeDeployment(role: DeploymentRole, deployment: ProgressionDeployment, environmentName: string, current: ProgressionDeployment | undefined): string {
  if (role === 'current') return `${deployment.releaseVersion} is the latest deployment to ${environmentName} (${deployment.state.toLowerCase()})`;

  if (role === 'previous' && current) {
    const reason = IN_FLIGHT.has(current.state) ? `${current.releaseVersion} is still deploying` : `the latest deployment, ${current.releaseVersion}, ${current.state === 'Success' ? 'replaced it' : `ended ${current.state.toLowerCase()}`}`;
    return `${deployment.releaseVersion} was the last successful deployment to ${environmentName} — ${reason}`;
  }

  return `An earlier deployment of ${deployment.releaseVersion} to ${environmentName}`;
}
