import { useCallback, useEffect, useRef, useState } from 'react'
import { Checkbox, Modal, Progress } from 'antd'
import { getAppVariables, type AppDetail, type AppSteps } from 'pages/apis/apps'
import type { DroppedContent } from 'pages/packages/dropEntries'
import { apiErrorMessage } from 'pages/packages/packageUi'
import { fieldErrorFor, readFieldErrors } from 'utils/apiErrors'
import { findingOf, folderError, isAboutDatabase, packageProblemOf, POSTGRESQL, variableNameError, type Finding } from './appsModel'
import { DatabaseField } from './DatabaseField'
import { DropZone } from './DropZone'
import { GitSource } from './GitSource'
import { KeepFolderField } from './KeepFolderField'
import { startPublish, type Started } from './setups'
import { discardProject, uploadProject, type UploadedProject } from './uploadProject'
import { usePublishQuestions, type Answers } from './usePublishQuestions'

interface NewVersionModalProps {
  app: AppDetail
  /** Uploads to the app itself, not to the space's packages. */
  toApp: boolean
  spaceId: number
  /** Whether the server can keep a folder of the app. */
  canKeep: boolean
  /** Whether the server can make a database for the app. */
  canHaveDatabase: boolean
  /** Absent when they are not known. */
  steps?: AppSteps | null
  onStepsStale: () => void
  open: boolean
  onClose: () => void
  onPublished: (started: Started) => void
}

/** Whether the app is given the address of a database already. What cannot be read is taken as one, so nobody is asked for nothing. */
const hasOwnDatabase = (projectId: number) => getAppVariables(projectId).then(({ items }) => items.some(({ name }) => isAboutDatabase(name)), () => true)

/** A new version keeps the app's name, server and settings, so there is nothing to review: it is uploaded and published. */
export function NewVersionModal({ app, toApp, spaceId, canKeep, canHaveDatabase, steps, onStepsStale, open, onClose, onPublished }: NewVersionModalProps) {
  const [percent, setPercent] = useState<number | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const { ask, questionOf, clear } = usePublishQuestions()
  // The new version writes files, and nobody said yet whether they are kept.
  const [writes, setWrites] = useState<Finding['writesFiles']>()
  const [folder, setFolder] = useState('')
  // The file that shows it needs a database, and nobody said yet where that is.
  const [neededBy, setNeededBy] = useState<string>()
  const [wantsDatabase, setWantsDatabase] = useState(false)
  const [databaseVariable, setDatabaseVariable] = useState('')
  const [tried, setTried] = useState(false)
  // The steps that may be lost, by what they were when somebody said so.
  const [replaced, setReplaced] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)
  // Uploaded, and not published while a question about it is open. It is removed again unless it gets published.
  const asked = useRef<UploadedProject | null>(null)

  // How often the dialog was closed or left: an answer that comes after that has nobody to ask.
  const closed = useRef(0)

  const forget = useCallback(() => {
    closed.current += 1
    if (asked.current) void discardProject(spaceId, asked.current)
    asked.current = null
  }, [spaceId])

  useEffect(() => forget, [forget])

  const aboutSteps = replaced ? { steps: 'replace' as const, stepsSha256: replaced } : {}

  // The answer was about these steps and no others.
  const askAboutStepsAgain = () => {
    if (!replaced) return
    setReplaced(null)
    onStepsStale()
  }

  const start = async (project: UploadedProject, answers: Answers, openedAt: number) => {
    try {
      const started = await startPublish({ spaceId, projectId: app.projectId, packageId: project.packageId, version: project.version, packageSha256: project.sha256, ...aboutSteps, ...answers })
      clear()
      onPublished(started)
    } catch (error) {
      if (closed.current === openedAt && ask(error, answers)) {
        asked.current = project
        return
      }

      clear()
      askAboutStepsAgain()
      await discardProject(spaceId, project)
      throw error
    }
  }

  const publishWith = async (answers: Answers) => {
    const project = asked.current
    if (!project) return

    // Closing the dialog now must not remove what is being published.
    asked.current = null
    const openedAt = closed.current
    setFailure(null)
    setPercent(100)

    try {
      await start(project, answers, openedAt)
    } catch (error) {
      if (closed.current === openedAt) setFailure(apiErrorMessage(error, 'The new version could not be published.'))
    } finally {
      setPercent(null)
    }
  }

  const publish = async (content: DroppedContent) => {
    const controller = new AbortController()
    const openedAt = closed.current

    abort.current = controller
    setFailure(null)
    setPercent(0)

    try {
      const project = await uploadProject(content, spaceId, { ...(toApp ? { appId: app.projectId } : { packageId: app.packageId }), onProgress: setPercent, signal: controller.signal })

      const finding = findingOf(project.recommendations)

      if (controller.signal.aborted || !finding) {
        await discardProject(spaceId, project)
        if (!controller.signal.aborted) setFailure(packageProblemOf(project.recommendations) ?? 'Squid found nothing in it that it knows how to run, so it was not published.')
        return
      }

      const newlyWrites = canKeep && typeof app.keepFolder !== 'string' ? finding.writesFiles : undefined
      const newlyNeeds = finding.needsDatabase && canHaveDatabase && typeof app.database !== 'string' && !(await hasOwnDatabase(app.projectId)) ? finding.needsDatabase : undefined

      if (controller.signal.aborted) return void discardProject(spaceId, project)

      if (newlyWrites || newlyNeeds) {
        asked.current = project
        setWrites(newlyWrites)
        setNeededBy(newlyNeeds)
        return
      }

      await start(project, {}, openedAt)
    } catch (error) {
      if (!controller.signal.aborted) setFailure(apiErrorMessage(error, 'The new version could not be published.'))
    } finally {
      setPercent(null)
    }
  }

  const publishWithData = () => {
    setTried(true)
    if ((writes && folderError(folder)) || (wantsDatabase && variableNameError(databaseVariable))) return

    setWrites(undefined)
    setNeededBy(undefined)
    void publishWith({ ...(writes ? { keepFolder: folder.trim() } : {}), ...(neededBy ? { database: wantsDatabase ? POSTGRESQL : '' } : {}), ...(neededBy && wantsDatabase && databaseVariable.trim() ? { databaseVariable: databaseVariable.trim() } : {}) })
  }

  // Nothing is uploaded, so there is nothing to take back either: a question about it is asked by its own page.
  const publishFrom = async (sourceAddress: string) => {
    const openedAt = closed.current
    setFailure(null)
    setPercent(100)

    try {
      onPublished(await startPublish({ spaceId, projectId: app.projectId, sourceAddress, ...aboutSteps }))
    } catch (error) {
      askAboutStepsAgain()
      if (closed.current === openedAt) setFailure(fieldErrorFor(readFieldErrors(error), 'sourceAddress') ?? apiErrorMessage(error, 'The new version could not be published.'))
    } finally {
      setPercent(null)
    }
  }

  const close = () => {
    abort.current?.abort()
    forget()
    clear()
    setFailure(null)
    setReplaced(null)
    setWrites(undefined)
    setFolder('')
    setNeededBy(undefined)
    setWantsDatabase(false)
    setDatabaseVariable('')
    setTried(false)
    onClose()
  }

  const without = [writes && !folder.trim() ? 'keeping files' : '', neededBy && !wantsDatabase ? 'a database' : ''].filter(Boolean)
  const aboutData = writes || neededBy ? (
    <>
      {writes ? <KeepFolderField id="version-keep" value={folder} writes={writes} tried={tried} disabled={percent !== null} onChange={setFolder} /> : null}
      {neededBy ? <DatabaseField id="version-database" wanted={wantsDatabase} variable={databaseVariable} neededBy={neededBy} tried={tried} disabled={percent !== null} onChange={setWantsDatabase} onVariable={setDatabaseVariable} /> : null}
      <button type="button" className="sq-btn sq-btn-primary mt-3" disabled={percent !== null} onClick={publishWithData}>{without.length > 0 ? `Publish without ${without.join(' or ')}` : 'Publish'}</button>
    </>
  ) : null
  const question = aboutData ?? questionOf(percent !== null, (answers) => void publishWith(answers))

  return (
    <Modal open={open} title={`Publish a new version of ${app.name}`} footer={null} width={620} destroyOnClose maskClosable={false} onCancel={close}>
      <p className="apps-muted mb-3 mt-0">{app.version ? `Version ${app.version} stays online until the new one works.` : 'It goes online once it works.'}</p>
      {app.database && app.version ? <p className="apps-muted mb-3 mt-0">Both use the same database: what the new version changes in it when it starts is changed for version {app.version} too. If you are not sure, back it up first, in the settings.</p> : null}
      {question ?? (percent === null ? (
        <>
          {steps?.kept && steps.sha256 ? (
            <div className="mb-3">
              <p className="m-0 text-[13.5px]">You manage the steps of this app. The new version goes online with them as they are.</p>
              <Checkbox className="mt-1" checked={replaced !== null} onChange={(event) => setReplaced(event.target.checked ? steps.sha256 ?? null : null)}>Let Squid make them again. What was changed in them is lost.</Checkbox>
            </div>
          ) : null}
          <DropZone compact onChosen={(content) => void publish(content)} />
          {toApp ? <GitSource action="Publish" onChosen={(address) => void publishFrom(address)} /> : null}
        </>
      ) : (
        <div className="py-8" aria-live="polite">
          <div className="mb-2 text-[13.5px]">{percent < 100 ? 'Uploading your project…' : 'Starting to publish…'}</div>
          <Progress percent={percent} showInfo={false} />
        </div>
      ))}
      {failure ? <p className="apps-error" role="alert">{failure}</p> : null}
    </Modal>
  )
}
