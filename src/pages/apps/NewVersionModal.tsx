import { useCallback, useEffect, useRef, useState } from 'react'
import { Checkbox, Modal, Progress } from 'antd'
import type { AppDetail, AppSteps } from 'pages/apis/apps'
import type { DroppedContent } from 'pages/packages/dropEntries'
import { apiErrorMessage } from 'pages/packages/packageUi'
import { fieldErrorFor, readFieldErrors } from 'utils/apiErrors'
import { findingOf, packageProblemOf } from './appsModel'
import { DropZone } from './DropZone'
import { GitSource } from './GitSource'
import { ScriptsQuestion } from './ScriptsQuestion'
import { scriptsRefusedBy, startPublish, type Started } from './setups'
import { discardProject, uploadProject, type UploadedProject } from './uploadProject'

interface NewVersionModalProps {
  app: AppDetail
  /** Uploads to the app itself, not to the space's packages. */
  toApp: boolean
  spaceId: number
  /** Absent when they are not known. */
  steps?: AppSteps | null
  onStepsStale: () => void
  open: boolean
  onClose: () => void
  onPublished: (started: Started) => void
}

/** A new version keeps the app's name, server and settings, so there is nothing to review: it is uploaded and published. */
export function NewVersionModal({ app, toApp, spaceId, steps, onStepsStale, open, onClose, onPublished }: NewVersionModalProps) {
  const [percent, setPercent] = useState<number | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [scripts, setScripts] = useState<string | null>(null)
  // The steps that may be lost, by what they were when somebody said so.
  const [replaced, setReplaced] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)
  // Uploaded, and not published while the question about its scripts is open. It is removed again unless it gets published.
  const asked = useRef<UploadedProject | null>(null)

  // How often the dialog was closed or left: an answer that comes after that has nobody to ask.
  const closed = useRef(0)

  const forget = useCallback(() => {
    closed.current += 1
    if (asked.current) void discardProject(spaceId, asked.current)
    asked.current = null
    setScripts(null)
  }, [spaceId])

  useEffect(() => forget, [forget])

  const aboutSteps = replaced ? { steps: 'replace' as const, stepsSha256: replaced } : {}

  // The answer was about these steps and no others.
  const askAboutStepsAgain = () => {
    if (!replaced) return
    setReplaced(null)
    onStepsStale()
  }

  const start = async (project: UploadedProject, withoutScripts: boolean, openedAt: number) => {
    try {
      const started = await startPublish({ spaceId, projectId: app.projectId, packageId: project.packageId, version: project.version, packageSha256: project.sha256, ...aboutSteps, ...(withoutScripts ? { withoutPackageScripts: true } : {}) })
      setScripts(null)
      onPublished(started)
    } catch (error) {
      const refusedFor = scriptsRefusedBy(error)

      if (refusedFor && closed.current === openedAt) {
        asked.current = project
        setScripts(refusedFor)
        return
      }

      setScripts(null)
      askAboutStepsAgain()
      await discardProject(spaceId, project)
      throw error
    }
  }

  const publishWithout = async () => {
    const project = asked.current
    if (!project) return

    // Closing the dialog now must not remove what is being published.
    asked.current = null
    const openedAt = closed.current
    setFailure(null)
    setPercent(100)

    try {
      await start(project, true, openedAt)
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

      if (controller.signal.aborted || !findingOf(project.recommendations)) {
        await discardProject(spaceId, project)
        if (!controller.signal.aborted) setFailure(packageProblemOf(project.recommendations) ?? 'Squid found neither a Dockerfile nor an index.html in it, so it was not published.')
        return
      }

      await start(project, false, openedAt)
    } catch (error) {
      if (!controller.signal.aborted) setFailure(apiErrorMessage(error, 'The new version could not be published.'))
    } finally {
      setPercent(null)
    }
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
    setFailure(null)
    setReplaced(null)
    onClose()
  }

  return (
    <Modal open={open} title={`Publish a new version of ${app.name}`} footer={null} width={620} destroyOnClose maskClosable={false} onCancel={close}>
      <p className="apps-muted mb-3 mt-0">{app.version ? `Version ${app.version} stays online until the new one works.` : 'It goes online once it works.'}</p>
      {scripts ? <ScriptsQuestion files={scripts} busy={percent !== null} onWithout={() => void publishWithout()} /> : percent === null ? (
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
      )}
      {failure ? <p className="apps-error" role="alert">{failure}</p> : null}
    </Modal>
  )
}
