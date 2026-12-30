import { useOutletContext } from 'react-router-dom'
import Process from 'pages/project-detail/DeploymentProcess'
import { RunbookProcessContextProvider } from 'pages/project-detail/step-editors/shared/RunbookProcessContext'
import type { RunbookDetailOutletContext } from './RunbookDetailLayout'

export default function RunbookProcessPage() {
  const { runbook, project, canEdit, processState, onEditDenied } = useOutletContext<RunbookDetailOutletContext>()
  const runbookContext = {
    runbookId: runbook.id,
    projectId: project.id,
    processId: runbook.processId,
    runbookName: runbook.name,
    spaceId: runbook.spaceId,
  }

  return (
    <RunbookProcessContextProvider value={runbookContext}>
      <Process
        embedded
        runbookContext={{
          ...runbookContext,
          project,
          canEdit,
          onProcessChanged: processState.reload,
          onEditDenied,
        }}
      />
    </RunbookProcessContextProvider>
  )
}
