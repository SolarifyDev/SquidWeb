import React from 'react'
import { Link, useParams } from 'react-router-dom'
import { ProjectPageHeader } from './ProjectPageHeader'

const ProjectVersionControl: React.FC = () => {
  const { spaceId, projectName } = useParams<{ spaceId: string; projectName: string }>()
  const projectSettingsPath = `/${spaceId}/projects/${projectName}/settings`

  return (
    <div className="flex min-h-full flex-col sq-page-enter">
      <ProjectPageHeader
        title="Version Control"
        badge={
          <span className="rounded-full border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--sq-text-tertiary)]">
            Coming soon
          </span>
        }
      />

      <div className="px-6 py-6 border-b border-[var(--sq-border-hairline)]">
        <div className="text-[14.5px] font-semibold text-[var(--sq-text-primary)] mb-1.5">Store project process in Git</div>
        <p className="m-0 max-w-[680px] text-[13.5px] text-[var(--sq-text-secondary)] leading-relaxed">
          Git-backed project synchronization will allow connecting this project to a repository, configuring branch policies, and managing deployment processes as code.
        </p>
      </div>

      <div className="px-6 py-4">
        <Link to={projectSettingsPath} className="text-[13px] font-medium text-[var(--sq-accent-text)] no-underline hover:underline">
          ← Back to Project Settings
        </Link>
      </div>
    </div>
  )
}

export default ProjectVersionControl
