import { createContext, useContext } from 'react'
import { getProjects, type ProjectDto } from 'pages/apis/project'
import type { MyProjectPermissions } from 'pages/apis/projectAccess'
import type { RequestConfig } from 'utils/request'
import type { ProjectGroupDto } from 'pages/apis/projectGroup'

export interface ProjectContextValue {
  project: ProjectDto | null
  projectGroup: ProjectGroupDto | null
  /** What the caller may do with it: undefined until it is read, null when the server cannot tell or there is no such project. */
  mine?: MyProjectPermissions | null
  /** Reads `mine` again, after a change that may have changed it. */
  reloadMine?: () => void
}

export const ProjectContext = createContext<ProjectContextValue>({
  project: null,
  projectGroup: null,
})

export function useProjectContext(): ProjectContextValue {
  return useContext(ProjectContext)
}

/** The project a URL names, by its slug or its name. Reads only the projects that match, not every project of the space. */
export async function findProject(projectName: string, config?: RequestConfig): Promise<ProjectDto | null> {
  const { projects } = await getProjects({ keyword: projectName, pageSize: 500 }, config)

  return projects.find((p) => p.slug === projectName || p.name === projectName) ?? null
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
  return findProject(projectName, options?.silentLoading ? { silentLoading: true } : undefined)
}
