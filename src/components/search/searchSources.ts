import { getEnvironments } from 'pages/apis/environment';
import { getMachines } from 'pages/apis/machine';
import { getDeploymentAccounts } from 'pages/apis/deploymentAccount';
import { getCertificates } from 'pages/apis/certificate';
import { getExternalFeeds } from 'pages/apis/externalFeed';
import { getLifecycles } from 'pages/apis/lifecycle';
import { getMachinePolicies } from 'pages/apis/machinePolicy';
import { GetVariableSets, VariableSetOwnerType, formatVariableSetRouteId, getVariableSetDisplayName } from 'pages/apis/variableSet';
import type { SearchEntry, SearchKind } from './searchModel';

const PAGE_SIZE = 1000;

// Search loads in the background; it must not drive the page's top progress bar.
const QUIET = { silentLoading: true };

function entry(kind: SearchKind, id: number | string, title: string, subtitle: string, path: string): SearchEntry {
  return { key: `${kind}:${id}`, kind, title, subtitle, path };
}

// Each source on its own: one failing list (or a missing permission) never empties the others.
async function settle(sources: Array<Promise<SearchEntry[]>>): Promise<SearchEntry[]> {
  const results = await Promise.allSettled(sources);
  return results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
}

export function loadResourceEntries(spaceId: number, spaceSlug: string): Promise<SearchEntry[]> {
  const base = `/${spaceSlug}`;

  return settle([
    getEnvironments({ pageSize: PAGE_SIZE, spaceId }, QUIET).then((res) => (res.environments ?? []).map((item) => entry('environment', item.id, item.name, 'Environment', `${base}/environments`))),
    getMachines({ pageSize: PAGE_SIZE, spaceId }, QUIET).then((res) => (res.machines ?? []).map((item) => entry('target', item.id, item.name, 'Deployment target', `${base}/deployment/targets/${item.id}/settings`))),
    getDeploymentAccounts({ pageSize: PAGE_SIZE, spaceId }, QUIET).then((res) => (res.deploymentAccounts ?? []).map((item) => entry('account', item.id, item.name, 'Account', `${base}/infrastructure/accounts/${item.slug || `Accounts-${item.id}`}`))),
    getCertificates({ pageSize: PAGE_SIZE, spaceId }, QUIET).then((res) => (res.certificates ?? []).map((item) => entry('certificate', item.id, item.name, 'Certificate', `${base}/library/certificates?certificate=${item.id}`))),
    getExternalFeeds({ pageSize: PAGE_SIZE, spaceId }, QUIET).then((res) => (res.externalFeeds ?? []).map((item) => entry('feed', item.id, item.name, 'External feed', `${base}/external/feeds?feedId=${item.id}`))),
    getLifecycles({ pageIndex: 1, pageSize: PAGE_SIZE }, QUIET).then((res) => (res.lifecycles ?? []).map((item) => entry('lifecycle', item.id, item.name, 'Lifecycle', `${base}/lifecycles?lifecycleId=${item.id}`))),
    getMachinePolicies(QUIET).then((res) => (res.machinePolicies ?? []).filter((item) => item.id != null).map((item) => entry('policy', item.id as number, item.name, 'Machine policy', `${base}/infrastructure/machinepolicies/MachinePolicies-${item.id}`))),
    GetVariableSets({ pageSize: PAGE_SIZE, spaceId, ownerType: VariableSetOwnerType.LibraryVariableSet }, QUIET).then((res) => (res.variableSets ?? []).map((item) => entry('variableSet', item.id, getVariableSetDisplayName(item), 'Variable set', `${base}/library/variables/${formatVariableSetRouteId(item.id)}`))),
  ]);
}
