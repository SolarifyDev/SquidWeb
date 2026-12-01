import type { DeploymentState, ProgressionDeployment, ProjectProgression, ReleaseProgression } from 'pages/apis/projectProgression';
import { currentDeploymentByEnvironment, describeDeployment, resolveDeploymentRoles } from './dashboardModel';

const TEST = 1;
const PRD = 2;

let nextId = 1;

function deployment(version: string, state: DeploymentState, day: number, isCurrent = false): ProgressionDeployment {
  return { deploymentId: nextId++, state, releaseVersion: version, createdDate: `2026-11-${String(day).padStart(2, '0')}T09:00:00Z`, completedTime: null, hasWarningsOrErrors: false, isCurrent };
}

function release(version: string, deployments: Record<number, ProgressionDeployment[]>): ReleaseProgression {
  return { release: { id: nextId++, version, createdDate: '2026-11-01T00:00:00Z', channelId: 1 }, channel: { id: 1, name: 'Default' }, deployments, nextDeployments: [] };
}

// PRD's newest deploy (1.0.3) failed, so 1.0.1 is what PRD still runs; TEST's newest (1.0.6) failed over 1.0.5.
function scenario() {
  const d = {
    test106: deployment('1.0.6', 'Failed', 11, true),
    test105: deployment('1.0.5', 'Success', 9),
    test104: deployment('1.0.4', 'Success', 7),
    test103: deployment('1.0.3', 'Success', 5),
    prd103: deployment('1.0.3', 'Failed', 5, true),
    test101: deployment('1.0.1', 'Success', 1),
    prd101: deployment('1.0.1', 'Success', 2),
  };

  const progression: ProjectProgression = {
    environments: [{ id: TEST, name: 'TEST' }, { id: PRD, name: 'PRD' }],
    channelEnvironments: { 1: [TEST, PRD] },
    releases: [
      release('1.0.6', { [TEST]: [d.test106] }),
      release('1.0.5', { [TEST]: [d.test105] }),
      release('1.0.4', { [TEST]: [d.test104] }),
      release('1.0.3', { [TEST]: [d.test103], [PRD]: [d.prd103] }),
      release('1.0.1', { [TEST]: [d.test101], [PRD]: [d.prd101] }),
    ],
  };

  return { d, progression };
}

describe('resolveDeploymentRoles', () => {
  it('marks the newest deployment per environment current, whatever its outcome', () => {
    const { d, progression } = scenario();
    const roles = resolveDeploymentRoles(progression);

    expect(roles.get(d.test106.deploymentId)).toBe('current');
    expect(roles.get(d.prd103.deploymentId)).toBe('current');
  });

  it('marks the newest non-current success per environment as previous — what is still running', () => {
    const { d, progression } = scenario();
    const roles = resolveDeploymentRoles(progression);

    expect(roles.get(d.test105.deploymentId)).toBe('previous');
    expect(roles.get(d.prd101.deploymentId)).toBe('previous');
  });

  it('fades everything older as history', () => {
    const { d, progression } = scenario();
    const roles = resolveDeploymentRoles(progression);

    expect([d.test104, d.test103, d.test101].map((item) => roles.get(item.deploymentId))).toEqual(['history', 'history', 'history']);
  });

  it('never marks a failed deployment as previous', () => {
    const failedOnly: ProjectProgression = { environments: [], channelEnvironments: {}, releases: [release('2.0.0', { [PRD]: [deployment('2.0.0', 'Failed', 20, true)] }), release('1.9.0', { [PRD]: [deployment('1.9.0', 'Failed', 19)] })] };

    expect(Array.from(resolveDeploymentRoles(failedOnly).values())).toEqual(['current', 'history']);
  });
});

describe('describeDeployment', () => {
  it('explains why an older success is still the one running', () => {
    const { d, progression } = scenario();
    const current = currentDeploymentByEnvironment(progression).get(PRD);

    expect(describeDeployment('previous', d.prd101, 'PRD', current)).toBe('1.0.1 was the last successful deployment to PRD — the latest deployment, 1.0.3, ended failed');
  });

  it('says the newer release is still deploying when the current one is in flight', () => {
    const inFlight = deployment('2.0.0', 'Executing', 30, true);

    expect(describeDeployment('previous', deployment('1.9.0', 'Success', 29), 'PRD', inFlight)).toBe('1.9.0 was the last successful deployment to PRD — 2.0.0 is still deploying');
  });
});
