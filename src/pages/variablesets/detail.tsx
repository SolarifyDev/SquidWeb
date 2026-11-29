import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { message } from 'antd';
import { useSpace } from 'contexts/SpaceContext';
import PageContainer from 'components/PageContainer';
import { VARIABLES_TABS, VariablesTab, VariablesWorkspace } from 'components/variables/VariablesWorkspace';
import { ScopeDimension, ScopeOption, uniqueScopeOptions } from 'components/variables/variableModel';
import { getEnvironments } from 'pages/apis/environment';
import { getMachines } from 'pages/apis/machine';
import { getTargetTags } from 'pages/apis/targetTag';
import { VariableScopeType, VariableSetDto, getVariableSetDisplayName } from 'pages/apis/variableSet';

interface LibraryScopeOptions {
  environments: ScopeOption[];
  targetTags: ScopeOption[];
  targets: ScopeOption[];
}

const EMPTY_OPTIONS: LibraryScopeOptions = { environments: [], targetTags: [], targets: [] };

function parseVariableSetId(rawId: string | undefined): number | null {
  const text = String(rawId ?? '').trim();
  if (!text) return null;

  const direct = Number(text);
  if (Number.isFinite(direct)) return direct;

  const tail = text.match(/(\d+)$/);
  return tail ? Number(tail[1]) : null;
}

function preferScoped<T>(items: T[], inScope: (item: T) => boolean): T[] {
  const scoped = items.filter(inScope);
  return scoped.length > 0 ? scoped : items;
}

function byName(names: string[]): ScopeOption[] {
  return uniqueScopeOptions(names.map((name) => ({ value: name, label: name })));
}

// Library variable sets are shared across projects, so their scopes are stored by name rather than by id.
async function loadScopeOptions(spaceId: number): Promise<LibraryScopeOptions> {
  const [envRes, tagRes, machineRes] = await Promise.all([
    getEnvironments({ pageIndex: 1, pageSize: 1000, spaceId }),
    getTargetTags(),
    getMachines({ pageIndex: 1, pageSize: 1000, spaceId }),
  ]);

  return {
    environments: byName((envRes.environments ?? []).map((env) => env.name)),
    targetTags: byName(preferScoped(tagRes.targetTags ?? [], (tag) => tag.spaceId === spaceId).map((tag) => tag.name)),
    targets: byName(preferScoped(machineRes.machines ?? [], (machine) => machine.spaceId === spaceId).map((machine) => machine.name)),
  };
}

function buildDimensions(options: LibraryScopeOptions): ScopeDimension[] {
  return [
    { type: VariableScopeType.Environment, label: 'Environments', placeholder: 'Any environment', options: options.environments },
    { type: VariableScopeType.Role, label: 'Target tags', placeholder: 'Any target tag', options: options.targetTags },
    { type: VariableScopeType.Machine, label: 'Deployment targets', placeholder: 'Any target', options: options.targets },
  ];
}

const VariableSetDetail: React.FC = () => {
  const { id, tab } = useParams<{ id: string; tab?: string }>();
  const navigate = useNavigate();
  const { space } = useSpace();
  const [variableSet, setVariableSet] = useState<VariableSetDto | null>(null);
  const [options, setOptions] = useState<LibraryScopeOptions>(EMPTY_OPTIONS);
  const [optionsLoading, setOptionsLoading] = useState(false);

  const variableSetId = parseVariableSetId(id);

  useEffect(() => {
    if (id && variableSetId == null) message.error('Invalid variable set id');
  }, [id, variableSetId]);

  useEffect(() => {
    if (!space.id) return;

    setOptionsLoading(true);
    loadScopeOptions(space.id).then(setOptions).catch(() => message.error('Failed to load scope options')).finally(() => setOptionsLoading(false));
  }, [space.id]);

  const dimensions = useMemo(() => buildDimensions(options), [options]);
  const activeTab: VariablesTab = VARIABLES_TABS.includes(tab as VariablesTab) ? (tab as VariablesTab) : 'variables';

  const changeTab = (key: VariablesTab) => navigate(`/${space.slug}/library/variables/${id}${key === 'variables' ? '' : `/${key}`}`, { replace: true });

  const breadcrumb = (
    <button type="button" onClick={() => navigate(`/${space.slug}/library/variables`)} className="cursor-pointer border-0 bg-transparent p-0 text-sm text-squid-blue hover:underline">
      Variable Sets
    </button>
  );

  return (
    <PageContainer>
      <VariablesWorkspace variableSetId={variableSetId} title={variableSet ? getVariableSetDisplayName(variableSet) : '…'} breadcrumb={breadcrumb} dimensions={dimensions} scopeOptionsLoading={optionsLoading} activeTab={activeTab} onTabChange={changeTab} onLoaded={setVariableSet} />
    </PageContainer>
  );
};

export default VariableSetDetail;
