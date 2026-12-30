import { Link } from 'react-router-dom'
import { WarningOutlined } from '@ant-design/icons'
import { usePermissions } from 'contexts/PermissionContext'
import { useSpace } from 'contexts/SpaceContext'
import { onlyPublishesApps } from './access'
import { scriptsText } from './appsModel'

interface ScriptsQuestionProps {
  /** The files in the project that Squid Apps does not run, as the server names them. */
  files: string
  busy?: boolean
  /** Absent where publishing cannot be started from. */
  onWithout?: () => void
}

/** The project holds scripts meant for the server. Publishing goes on only when somebody says it may go on without them. */
export function ScriptsQuestion({ files, busy, onWithout }: ScriptsQuestionProps) {
  const { space } = useSpace()
  const mayUseDeploy = !onlyPublishesApps(usePermissions())
  const { title, help } = scriptsText(files)
  const [it, isIt] = files.includes(', ') ? ['them', 'Are they'] : ['it', 'Is it']

  return (
    <div className="apps-banner" data-tone="warning" role="alert">
      <WarningOutlined className="apps-banner-icon" aria-hidden />
      <div className="min-w-0 flex-1 basis-[280px]">
        <div className="apps-strong break-words">{title}</div>
        <div className="text-[13px] leading-5 text-[var(--sq-text-secondary)]">{help}{onWithout ? '' : ` Publish it again, and Squid asks whether to go on without ${it}.`}{mayUseDeploy ? '' : ` ${isIt} needed on the server? Ask a space owner to set the project up in Deploy.`}</div>
      </div>
      <div className="flex flex-wrap gap-2">
        {onWithout ? <button type="button" className={`sq-btn sq-btn-primary ${busy ? 'is-loading' : ''}`} aria-busy={busy} disabled={busy} onClick={onWithout}>{busy ? <span className="sq-btn-spinner" aria-hidden /> : null}Publish without running {it}</button> : null}
        {mayUseDeploy ? <Link className="sq-btn sq-btn-neutral" to={`/${space.slug}/projects`}>Set it up in Deploy</Link> : null}
      </div>
    </div>
  )
}
