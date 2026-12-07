import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { message } from 'antd';
import { useSpace } from 'contexts/SpaceContext';
import { VARIABLES_TABS, VariablesTab, VariablesWorkspace } from 'components/variables/VariablesWorkspace';
import { ScopeDimension, ScopeOption, uniqueScopeOptions } from 'components/variables/variableModel';
import { useProjectContext } from './ProjectContext';
import { getChannels } from 'pages/apis/channel';
import { getEnvironments } from 'pages/apis/environment';
import { getDeploymentSteps } from 'pages/apis/deploymentProcess';
import { getMachines } from 'pages/apis/machine';
import { getTargetTags } from 'pages/apis/targetTag';
import { VariableScopeType } from 'pages/apis/variableSet';

interface ProjectScopeContext {
  id: number;
  name: string;
  variableSetId: number;
  deploymentProcessId: number;
}

interface ProjectScopeOptions {
  environments: ScopeOption[];
  targetTags: ScopeOption[];
  targets: ScopeOption[];
  channels: ScopeOption[];
  actions: ScopeOption[];
  processes: ScopeOption[];
}

const EMPTY_OPTIONS: ProjectScopeOptions = { environments: [], targetTags: [], targets: [], channels: [], actions: [], processes: [] };

function formatActionScopeLabel(stepOrder: number, stepName: string, actionName: string, actionId: number): string {
  const step = (stepName ?? '').trim();
  const action = (actionName ?? '').trim();
  const prefix = Number.isFinite(stepOrder) && stepOrder > 0 ? `${stepOrder}. ` : '';

  if (!action || action.toLowerCase() === step.toLowerCase()) return `${prefix}${step || `Action #${actionId}`}`.trim();
  return step ? `${prefix}${step} / ${action}`.trim() : `${prefix}${action}`.trim();
}

function preferScoped<T>(items: T[], inScope: (item: T) => boolean): T[] {
  const scoped = items.filter(inScope);
  return scoped.length > 0 ? scoped : items;
}

async function loadScopeOptions(spaceId: number, project: ProjectScopeContext): Promise<ProjectScopeOptions> {
  const [envRes, tagRes, machineRes, channelRes, stepRes] = await Promise.all([
    getEnvironments({ pageIndex: 1, pageSize: 1000, spaceId }),
    getTargetTags(),
    getMachines({ pageIndex: 1, pageSize: 1000, spaceId }),
    getChannels({ pageSize: 1000, projectId: project.id }),
    getDeploymentSteps({ processId: project.deploymentProcessId, pageIndex: 1, pageSize: 1000 }),
  ]);

  return {
    environments: uniqueScopeOptions((envRes.environments ?? []).map((env) => ({ value: String(env.id), label: env.name }))),
    targetTags: uniqueScopeOptions(preferScoped(tagRes.targetTags ?? [], (tag) => tag.spaceId === spaceId).map((tag) => ({ value: tag.name.trim(), label: tag.name }))),
    targets: uniqueScopeOptions(preferScoped(machineRes.machines ?? [], (machine) => machine.spaceId === spaceId).map((machine) => ({ value: String(machine.id), label: machine.name }))),
    channels: uniqueScopeOptions(preferScoped(channelRes.channels ?? [], (channel) => channel.projectId === project.id).map((channel) => ({ value: String(channel.id), label: channel.name }))),
    actions: uniqueScopeOptions((stepRes.steps ?? []).flatMap((step) => (step.actions ?? []).map((action) => ({ value: String(action.id), label: formatActionScopeLabel(step.stepOrder, step.name, action.name, action.id) })))),
    processes: [{ value: String(project.deploymentProcessId), label: `${project.name} deployment process` }],
  };
}

function buildDimensions(options: ProjectScopeOptions): ScopeDimension[] {
  return [
    { type: VariableScopeType.Environment, label: 'Environments', placeholder: 'Any environment', options: options.environments },
    { type: VariableScopeType.Role, label: 'Target tags', placeholder: 'Any target tag', options: options.targetTags },
    { type: VariableScopeType.Machine, label: 'Deployment targets', placeholder: 'Any target', options: options.targets },
    { type: VariableScopeType.Channel, label: 'Channels', placeholder: 'Any channel', options: options.channels },
    { type: VariableScopeType.Action, label: 'Deployment steps', placeholder: 'Any step', options: options.actions },
    { type: VariableScopeType.Process, label: 'Processes', placeholder: 'Any process', options: options.processes },
  ];
}

function useProjectScope(projectName: string | undefined): ProjectScopeContext | null {
  const { project: contextProject } = useProjectContext();
  const [project, setProject] = useState<ProjectScopeContext | null>(() => {
    if (contextProject && projectName && (contextProject.slug === projectName || contextProject.name === projectName)) {
      return {
        id: contextProject.id,
        name: contextProject.name,
        variableSetId: contextProject.variableSetId,
        deploymentProcessId: contextProject.deploymentProcessId,
      };
    }
    return null;
  });

  useEffect(() => {
    if (!projectName) return;
    if (contextProject && (contextProject.slug === projectName || contextProject.name === projectName)) {
      setProject({
        id: contextProject.id,
        name: contextProject.name,
        variableSetId: contextProject.variableSetId,
        deploymentProcessId: contextProject.deploymentProcessId,
      });
      return;
    }

    let cancelled = false;
    import('pages/apis/project').then(({ getProjects }) =>
      getProjects({ pageSize: 500 }).then((res) => {
        if (cancelled) return;
        const match = res.projects.find((p) => p.slug === projectName || p.name === projectName);
        setProject(match ? { id: match.id, name: match.name, variableSetId: match.variableSetId, deploymentProcessId: match.deploymentProcessId } : null);
      }),
    ).catch(() => { if (!cancelled) setProject(null); });

    return () => {
      cancelled = true;
    };
  }, [projectName, contextProject]);

  return project;
}

const ProjectVariables: React.FC = () => {
  const { projectName, tab } = useParams<{ projectName: string; tab?: string }>();
  const navigate = useNavigate();
  const { space } = useSpace();
  const project = useProjectScope(projectName);
  const [options, setOptions] = useState<ProjectScopeOptions>(EMPTY_OPTIONS);
  const [optionsLoading, setOptionsLoading] = useState(false);

  useEffect(() => {
    if (!space.id || !project) return;

    setOptionsLoading(true);
    loadScopeOptions(space.id, project).then(setOptions).catch(() => message.error('Failed to load scope options')).finally(() => setOptionsLoading(false));
  }, [space.id, project]);

  const dimensions = useMemo(() => buildDimensions(options), [options]);
  const activeTab: VariablesTab = VARIABLES_TABS.includes(tab as VariablesTab) ? (tab as VariablesTab) : 'variables';

  const changeTab = (key: VariablesTab) => navigate(`/${space.slug}/projects/${encodeURIComponent(projectName ?? '')}/variables${key === 'variables' ? '' : `/${key}`}`, { replace: true });

  return (
    <VariablesWorkspace
      variableSetId={project?.variableSetId ?? null}
      title="Project Variables"
      subtitle="Scoped values injected into deployment steps and configuration files."
      embedded
      headerExtra={
        <button
          type="button"
          className="sq-btn sq-btn-secondary"
          onClick={() => navigate(`/${space.slug}/projects/${encodeURIComponent(projectName ?? '')}/variables/preview`)}
        >
          Preview
        </button>
      }
      dimensions={dimensions}
      scopeOptionsLoading={optionsLoading}
      activeTab={activeTab}
      onTabChange={changeTab}
    />
  );
};

export default ProjectVariables;
