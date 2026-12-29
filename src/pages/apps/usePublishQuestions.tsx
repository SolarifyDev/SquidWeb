import { useState } from 'react'
import type { PublishAppCommand } from 'pages/apis/apps'
import { PublicNamesQuestion } from './PublicNames'
import { ScriptsQuestion } from './ScriptsQuestion'
import { publicNamesRefusedBy, scriptsRefusedBy, type PublicName } from './setups'

/** What a person said about a project when publishing it was refused until they do, and what they asked of that publish alone. */
export type Answers = Pick<PublishAppCommand, 'withoutPackageScripts' | 'confirmedPublicNames' | 'steps' | 'stepsSha256' | 'buildAgain'>

interface Open {
  scripts: string | null
  names: PublicName[]
  /** Given already: one question can come after the other. */
  answers: Answers
}

/** The questions publishing a stored version can be refused with, one at a time. */
export function usePublishQuestions() {
  const [open, setOpen] = useState<Open | null>(null)

  /** Whether the refusal is a question; `answers` are those it was published with. */
  const ask = (error: unknown, answers: Answers) => {
    const scripts = scriptsRefusedBy(error)
    const names = publicNamesRefusedBy(error, answers.confirmedPublicNames)
    const asks = scripts !== null || names.length > 0
    setOpen(asks ? { scripts, names, answers } : null)

    return asks
  }

  const questionOf = (busy: boolean, onAnswer: (answers: Answers) => void) => {
    if (!open) return null
    if (open.scripts) return <ScriptsQuestion files={open.scripts} busy={busy} onWithout={() => onAnswer({ ...open.answers, withoutPackageScripts: true })} />

    return <PublicNamesQuestion asked={open.names} busy={busy} onPublish={(confirmed) => onAnswer({ ...open.answers, confirmedPublicNames: [...(open.answers.confirmedPublicNames ?? []), ...confirmed] })} />
  }

  return { ask, questionOf, clear: () => setOpen(null) }
}
