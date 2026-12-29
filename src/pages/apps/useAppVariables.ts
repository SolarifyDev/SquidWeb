import { useEffect, useState } from 'react'
import { getAppVariables, type AppDetail, type AppVariables } from 'pages/apis/apps'
import { getRecipeRecommendations, type PackageVariable } from 'pages/apis/builtInPackages'
import { failureStatus } from 'pages/packages/packageUi'
import { rowsOf, type VariableRow } from './variables'

/** `none`: this server or this kind of app has no variables. `new`: it was never deployed, so nothing is known yet, also not what the caller may do. `hidden`: the caller may not see them. */
type Answer = { state: 'loading' | 'none' | 'new' | 'hidden' | 'failed' } | { state: 'shown'; variables: AppVariables; known: PackageVariable[] }

const TAKES_NONE = 'static-site'

/** What the files of one version name. Only a help, so without it the app's own variables are still shown. */
const knownIn = (packageId: string, version: string | undefined): Promise<PackageVariable[]> =>
  version ? getRecipeRecommendations(packageId, version).then(({ facts }) => facts?.variables ?? [], () => []) : Promise.resolve([])

async function read(app: Pick<AppDetail, 'projectId' | 'packageId'>, version: string | undefined): Promise<Answer> {
  try {
    const [variables, known] = await Promise.all([getAppVariables(app.projectId), knownIn(app.packageId, version)])

    return { state: 'shown', variables, known }
  } catch (error) {
    const status = failureStatus(error)

    return { state: status === 404 ? 'none' : status === 403 ? 'hidden' : 'failed' }
  }
}

/** The variables of an app, with what the files of the version to publish name besides, and what the person changes in them. `filled`: what was changed in them already. */
export function useAppVariables({ projectId, packageId, kind, versions }: AppDetail, version: string | undefined, filled?: VariableRow[]) {
  const [answer, setAnswer] = useState<Answer>({ state: 'loading' })
  const [changed, setRows] = useState<VariableRow[] | null>(filled ?? null)
  const wanted = kind !== TAKES_NONE && versions.length > 0

  useEffect(() => {
    if (!wanted) return
    let stopped = false
    void read({ projectId, packageId }, version).then((found) => { if (!stopped) setAnswer(found) })

    return () => { stopped = true }
  }, [wanted, projectId, packageId, version])

  const rows = changed ?? (answer.state === 'shown' ? rowsOf(answer.known, answer.variables.items) : [])

  return { answer: wanted ? answer : { state: kind === TAKES_NONE ? 'none' as const : 'new' as const }, rows, setRows }
}
