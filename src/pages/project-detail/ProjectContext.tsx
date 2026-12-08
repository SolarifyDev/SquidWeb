import { createContext, useContext } from 'react'
import { getProjects, type ProjectDto } from 'pages/apis/project'
import type { ProjectGroupDto } from 'pages/apis/projectGroup'

export interface ProjectContextValue {
  project: ProjectDto | null
  projectGroup: ProjectGroupDto | null
}

export const ProjectContext = createContext<ProjectContextValue>({
  project: null,
  projectGroup: null,
})

export function useProjectContext(): ProjectContextValue {
  return useContext(ProjectContext)
}

/**
 * Resolves the active project immediately from ProjectContext when already loaded
 * (eliminating redundant per-tab `getProjects` waterfalls), falling back cleanly to
 * `getProjects` when a child route mounts directly or in isolated unit tests.
 */
export async function resolveActiveProject(
  projectName: string,
  contextProject: ProjectDto | null,
  options?: { silentLoading?: boolean },
): Promise<ProjectDto | null> {
  if (
    contextProject &&
    (contextProject.slug === projectName || contextProject.name === projectName)
  ) {
    return contextProject
  }
  const { projects } = await getProjects(
    { pageSize: 500 },
    options?.silentLoading ? { silentLoading: true } : undefined,
  )
  return projects.find((p) => p.slug === projectName || p.name === projectName) ?? null
}
