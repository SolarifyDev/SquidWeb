import { useEffect, useState } from 'react'
import type { AppDetail, AppPart } from 'pages/apis/apps'
import { getRecipeRecommendations } from 'pages/apis/builtInPackages'
import { hasTopDockerfile } from './appsModel'
import { hasPartProblem, partsOf, partsRefusedBy, rowsOfParts, withSetting, type PartRow } from './parts'

interface PartsFormOptions {
  /** The project has a Dockerfile from which it can be published as one program. */
  canBeOne?: boolean
  /** What the app has now. */
  saved?: Pick<AppDetail, 'parts' | 'healthPath'>
  /** Its settings are what is asked for, so they are not hidden. */
  alwaysOpen?: boolean
}

/** The public part's page is stored with the app, and the server keeps it when none is given. So it is given as it will be. */
const withPage = (parts: AppPart[], page?: string | null) => (page ? parts.map((part) => (part.public ? { ...part, healthPath: part.healthPath ?? page } : part)) : parts)

/** The parts of an app while a person looks at them and changes them. It only holds them, a publish sends them. */
export function usePartsForm(initial: () => PartRow[], { canBeOne = false, saved, alwaysOpen = false }: PartsFormOptions = {}) {
  const [rows, setRows] = useState(initial)
  const [hasParts] = useState(rows.length > 0)
  const [asOne, setAsOne] = useState(false)
  const [editing, setEditing] = useState(alwaysOpen)
  const [refusal, setRefusal] = useState<string | null>(null)
  const isUsed = hasParts && !asOne
  const open = isUsed ? rows.find(({ isPublic }) => isPublic) : undefined
  const given = withPage(partsOf(rows), saved?.healthPath)

  /** Whether the parts can be sent; shows what is wrong with them when not. */
  const check = () => {
    const isWrong = isUsed && hasPartProblem(rows, alwaysOpen)

    setRefusal(null)
    if (isWrong) setEditing(true)

    return !isWrong && (!isUsed || open !== undefined)
  }

  /** Whether the publish was refused for its parts, which is then said beside them. */
  const refuse = (error: unknown) => {
    const reason = isUsed ? partsRefusedBy(error) : null

    setRefusal(reason)
    if (reason) setEditing(true)

    return reason !== null
  }

  /** The port or the page: of the public part while there are parts, else of the app itself. */
  const settingOf = (name: 'port' | 'healthPath', own: string, setOwn: (value: string) => void): [string, (value: string) => void] =>
    (isUsed ? [open?.[name] ?? '', (value) => setRows((now) => (open ? withSetting(now, open.key, { [name]: value }) : now))] : [own, setOwn])

  return {
    rows, setRows, hasParts, isUsed, asOne, setAsOne, canBeOne, editing, setEditing, alwaysOpen, open, given, refusal, check, refuse, settingOf,
    isChanged: hasParts && (asOne || JSON.stringify(given) !== JSON.stringify(withPage(partsOf(rowsOfParts(saved?.parts ?? [])), saved?.healthPath))),
  }
}

export type PartsForm = ReturnType<typeof usePartsForm>

/** Whether an app of several parts could be one program, by the files of the version to publish. Not when that cannot be read. */
export function useCanBeOne({ packageId, parts }: AppDetail, version: string | undefined) {
  const [can, setCan] = useState(false)
  const wanted = Boolean(parts?.length)

  useEffect(() => {
    if (!wanted || !version) return
    let stopped = false
    getRecipeRecommendations(packageId, version).then((found) => { if (!stopped) setCan(hasTopDockerfile(found)) }, () => {})

    return () => { stopped = true }
  }, [wanted, packageId, version])

  return can
}
