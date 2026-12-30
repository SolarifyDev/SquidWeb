import { getAppVariables, type AppDetail } from 'pages/apis/apps'
import { getRecipeRecommendations } from 'pages/apis/builtInPackages'
import { failureStatus } from 'pages/packages/packageUi'
import { VariablesForm } from './VariablesForm'
import { listed, missingIn, rowsOf, type NamedVariable, type VariableRow } from './variables'

/** What a new version needs and the app has no value of. `reason`: why no value can be given here; then only the names are said. */
export interface NewVariables {
  rows: VariableRow[]
  reason?: 'steps' | 'not-allowed' | 'not-readable'
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** What the version that is online names. It runs with what it has, so nobody is asked about that again. */
const namedOnline = ({ packageId, version }: AppDetail): Promise<string[]> =>
  version ? getRecipeRecommendations(packageId, version).then(({ facts }) => (facts?.variables ?? []).map(({ name }) => name), () => []) : Promise.resolve([])

/**
 * The variables somebody has to give that the version online does not name and the app does not have; null when there are none.
 * Of an app of several parts it cannot be told here which part one is for, so nothing is asked.
 */
export async function newVariablesOf(app: AppDetail, named: NamedVariable[] | null, keepsSteps: boolean): Promise<NewVariables | null> {
  const needed = (named ?? []).filter(({ needsPerson, buildTime }) => needsPerson && !buildTime)
  if (needed.length === 0 || app.parts?.length) return null

  const online = await namedOnline(app)
  const fresh = needed.filter(({ name }) => !online.some((other) => sameName(other, name)))
  if (fresh.length === 0) return null

  // Never deployed, so it has none, and the server does not say who may give it one.
  if (app.versions.length === 0) return { rows: rowsOf(fresh) }

  try {
    const { items, canEdit } = await getAppVariables(app.projectId)
    const rows = rowsOf(fresh.filter(({ name }) => !items.some((item) => !item.part && sameName(item.name, name))))

    return rows.length === 0 ? null : { rows, ...(keepsSteps ? { reason: 'steps' } : canEdit ? {} : { reason: 'not-allowed' }) }
  } catch (error) {
    // This server or this kind of app has no variables.
    return failureStatus(error) === 404 ? null : { rows: rowsOf(fresh), reason: 'not-readable' }
  }
}

const reasonText = (names: string, one: boolean, reason: NonNullable<NewVariables['reason']>) => ({
  steps: `The new version needs ${names}, and the app has no value for ${one ? 'it' : 'them'}. You manage the steps of this app, so give ${one ? 'it' : 'them'} there, in Deploy.`,
  'not-allowed': `The new version needs ${names}, and the app has no value for ${one ? 'it' : 'them'}. Somebody who may edit the project's variables can give ${one ? 'it' : 'them'}.`,
  'not-readable': `The new version needs ${names}. Squid cannot tell you whether the app has ${one ? 'it' : 'them'}, so it may miss ${one ? 'it' : 'some'}.`,
})[reason]

/** The names it would be published without. */
export const leftOutOf = ({ rows, reason }: NewVariables) => (reason ? [] : missingIn(rows))

interface NewVariablesFieldProps {
  asked: NewVariables
  disabled: boolean
  tried: boolean
  onChange: (asked: NewVariables) => void
}

export function NewVariablesField({ asked, disabled, tried, onChange }: NewVariablesFieldProps) {
  const { rows, reason } = asked
  const names = listed(rows.map(({ name }) => name))
  const one = rows.length === 1

  if (reason) return <p className="m-0 text-[13.5px]">{reasonText(names, one, reason)}</p>

  return (
    <>
      <p className="mb-2 mt-0 text-[13.5px]">The new version needs {names}, and the app has no value for {one ? 'it' : 'them'} yet. Without {one ? 'it' : 'them'} it may not start.</p>
      <VariablesForm rows={rows} onChange={(changed) => onChange({ rows: changed })} tried={tried} disabled={disabled} canAdd={false} />
    </>
  )
}
