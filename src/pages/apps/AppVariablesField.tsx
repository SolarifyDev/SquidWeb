import type { useAppVariables } from './useAppVariables'
import type { VariableRow } from './variables'
import { VariablesForm, VariablesShown } from './VariablesForm'

interface AppVariablesFieldProps {
  answer: ReturnType<typeof useAppVariables>['answer']
  rows: VariableRow[]
  tried: boolean
  disabled: boolean
  /** The version that is online. */
  version?: string | null
  variablesPage: string
  onChange: (rows: VariableRow[]) => void
}

const SAID: Record<string, string> = {
  loading: 'Looking for its variables…',
  new: 'Nothing of this app was deployed yet, so its variables are not known. They are here after its next publish.',
  hidden: 'You may not see the variables of this app. Somebody who may edit the project\'s variables can change them.',
  failed: 'The variables of this app could not be loaded. Open the page again in a moment.',
}

/** The variables of an app that exists, as far as the reader may see and change them. Nothing where it takes none. */
export function AppVariablesField({ answer, rows, tried, disabled, version, variablesPage, onChange }: AppVariablesFieldProps) {
  if (answer.state === 'none') return null

  return (
    <div className="apps-field">
      <span className="apps-field-label">Variables</span>
      <div className="min-w-0">
        {answer.state !== 'shown' ? <p className="apps-muted m-0 pt-1.5">{SAID[answer.state]}</p>
          : !answer.variables.canEdit ? <VariablesShown stored={answer.variables.items} variablesPage={variablesPage} />
            : <VariablesForm rows={rows} onChange={onChange} tried={tried} disabled={disabled} stored={answer.variables.items} buildTime={answer.known.filter((variable) => variable.buildTime).map(({ name }) => name)} version={version} variablesPage={variablesPage} />}
      </div>
    </div>
  )
}
