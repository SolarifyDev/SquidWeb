import { Link } from 'react-router-dom'
import { Modal } from 'antd'
import { WarningOutlined } from '@ant-design/icons'
import { usePermissions } from 'contexts/PermissionContext'
import { useSpace } from 'contexts/SpaceContext'
import type { AppSteps } from 'pages/apis/apps'
import { onlyPublishesApps } from './access'
import { stepsText } from './appsModel'

interface StepsQuestionProps {
  /** The steps as the publish named them, shown until they are read. */
  names: string[]
  /** As they are now. Undefined while they are read, null when that failed. */
  steps: AppSteps | null | undefined
  /** They were to be kept, and this version cannot go online with them. */
  cannotKeep: boolean
  slug?: string
  busy: boolean
  /** Both absent where publishing cannot be started from. */
  onKeep?: () => void
  onReplace?: (sha256: string) => void
}

/** Somebody changed the steps Squid made, and this version needs new ones. Only a person may say that the changes can go. */
export function StepsQuestion({ names: named, steps, cannotKeep, slug, busy, onKeep, onReplace }: StepsQuestionProps) {
  const { space } = useSpace()
  const mayUseDeploy = !onlyPublishesApps(usePermissions())
  const names = steps?.names ?? named
  const { title, help } = stepsText(names)
  const keep = cannotKeep || names.length === 0 ? undefined : onKeep
  const sha256 = steps?.sha256
  const them = names.length === 1 ? 'it' : 'them'

  const says = [
    help,
    cannotKeep && names.length > 0 ? `It cannot go online with ${them} as ${names.length === 1 ? 'it is' : 'they are'}.` : '',
    steps?.versionWithThem ? `Version ${steps.versionWithThem} was published with ${them}, so its release still shows ${them}.` : '',
    onReplace ? '' : `Publish it again, and Squid asks what becomes of ${them}.`,
    onReplace && steps === null ? 'Squid could not read the steps, so it cannot make them again now. Load this page again.' : '',
  ].filter(Boolean).join(' ')

  const askToReplace = () => {
    if (!sha256 || !onReplace) return

    Modal.confirm({
      title: 'Let Squid make the steps again?',
      content: names.length === 0 ? 'Squid makes new ones and publishes the app.' : `What somebody changed in ${names.join(', ')} is lost.`,
      okText: 'Make them again',
      cancelText: 'Not now',
      centered: true,
      onOk: () => onReplace(sha256),
    })
  }

  return (
    <div className="apps-banner" data-tone="warning" role="alert">
      <WarningOutlined className="apps-banner-icon" aria-hidden />
      <div className="min-w-0 flex-1 basis-[280px]">
        <div className="apps-strong break-words">{title}</div>
        <div className="text-[13px] leading-5 text-[var(--sq-text-secondary)]">{says}</div>
      </div>
      <div className="flex flex-wrap gap-2">
        {keep ? <button type="button" className="sq-btn sq-btn-primary" disabled={busy} onClick={keep}>Keep {them} and publish</button> : null}
        {onReplace && steps !== null ? <button type="button" className="sq-btn sq-btn-neutral" disabled={busy || !sha256} onClick={askToReplace}>Let Squid make {them} again</button> : null}
        {mayUseDeploy && slug ? <Link className="sq-btn sq-btn-neutral" to={`/${space.slug}/projects/${encodeURIComponent(slug)}/deployments/process`}>Look at {them} in Deploy</Link> : null}
      </div>
    </div>
  )
}
