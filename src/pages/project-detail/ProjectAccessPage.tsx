import { useState } from 'react'
import { EmptyState, ListSkeleton } from 'components/listPage/ListPage'
import { decidesOf, type AccessChange } from 'pages/project-access/accessModel'
import { ProjectAccess } from 'pages/project-access/ProjectAccess'
import { ShareButton } from 'pages/project-access/ShareProject'
import { useProjectContext } from './ProjectContext'
import { ProjectPageHeader } from './ProjectPageHeader'

const ProjectAccessPage = () => {
  const { project, mine, reloadMine } = useProjectContext()
  const [shared, setShared] = useState<AccessChange | null>(null)
  const decides = decidesOf(mine)

  const content = () => {
    if (mine === undefined) return <ListSkeleton />
    if (!project) return <EmptyState title="This project could not be found" description="It may be gone, or you may not see it." />
    if (decides === 'no') return <EmptyState title="You do not decide who gets into this project" description="An owner of the project or of the space does." />

    return <ProjectAccess key={project.id} projectId={project.id} projectName={project.name} decides={decides} shared={shared} onChanged={() => { setShared(null); reloadMine?.() }} />
  }

  return (
    <div className="flex min-h-full flex-col sq-page-enter">
      <ProjectPageHeader title="Access" description="Who gets into this project, and what they may do." actions={project ? <ShareButton key={project.id} projectId={project.id} projectName={project.name} decides={decides} onShared={setShared} /> : undefined} />
      <div className="px-6 py-5">{content()}</div>
    </div>
  )
}

export default ProjectAccessPage
