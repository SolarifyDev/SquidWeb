import { useRef, useState } from 'react'
import { Modal, Progress } from 'antd'
import type { AppDetail } from 'pages/apis/apps'
import type { DroppedContent } from 'pages/packages/dropEntries'
import { apiErrorMessage } from 'pages/packages/packageUi'
import { findingOf, packageProblemOf } from './appsModel'
import { DropZone } from './DropZone'
import { startPublish, type Started } from './setups'
import { discardProject, uploadProject } from './uploadProject'

interface NewVersionModalProps {
  app: AppDetail
  /** Uploads to the app itself, not to the space's packages. */
  toApp: boolean
  spaceId: number
  open: boolean
  onClose: () => void
  onPublished: (started: Started) => void
}

/** A new version keeps the app's name, server and settings, so there is nothing to review: it is uploaded and published. */
export function NewVersionModal({ app, toApp, spaceId, open, onClose, onPublished }: NewVersionModalProps) {
  const [percent, setPercent] = useState<number | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)

  const publish = async (content: DroppedContent) => {
    const controller = new AbortController()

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

      const started = await startPublish({ spaceId, projectId: app.projectId, packageId: project.packageId, version: project.version, packageSha256: project.sha256 }).catch(async (error) => {
        await discardProject(spaceId, project)
        throw error
      })
      onPublished(started)
    } catch (error) {
      if (!controller.signal.aborted) setFailure(apiErrorMessage(error, 'The new version could not be published.'))
    } finally {
      setPercent(null)
    }
  }

  const close = () => {
    abort.current?.abort()
    setFailure(null)
    onClose()
  }

  return (
    <Modal open={open} title={`Publish a new version of ${app.name}`} footer={null} width={620} destroyOnClose maskClosable={false} onCancel={close}>
      <p className="apps-muted mt-0">{app.version ? `Version ${app.version} stays online until the new one works.` : 'It goes online once it works.'}</p>
      {percent === null ? <DropZone compact onChosen={(content) => void publish(content)} /> : (
        <div className="py-8" aria-live="polite">
          <div className="mb-2 text-[13.5px]">{percent < 100 ? 'Uploading your project…' : 'Starting to publish…'}</div>
          <Progress percent={percent} showInfo={false} />
        </div>
      )}
      {failure ? <p className="apps-error" role="alert">{failure}</p> : null}
    </Modal>
  )
}
