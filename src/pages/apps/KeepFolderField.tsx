import { Input } from 'antd'
import { folderError, type Finding } from './appsModel'

interface KeepFolderFieldProps {
  id: string
  value: string
  /** What the app keeps now. */
  before?: string
  /** Set when the project shows that it writes files. */
  writes?: Finding['writesFiles']
  tried: boolean
  disabled: boolean
  onChange: (value: string) => void
}

/** The one folder whose files every new version of an app gets. */
export function KeepFolderField({ id, value, before = '', writes, tried, disabled, onChange }: KeepFolderFieldProps) {
  const folder = value.trim()
  const problem = tried ? folderError(value) : null
  const losesFiles = Boolean(writes) && !folder

  return (
    <div className="apps-field">
      <label className="apps-field-label" htmlFor={id}>Folder to keep</label>
      <div>
        {losesFiles ? <p className="m-0 mb-2" role="status"><span className="apps-strong">Your app seems to write files, and they are lost with every new version.</span> <span className="apps-muted">Found in {writes?.file}. Say which folder it writes to if you want to keep them.</span></p> : null}
        <Input id={id} className="max-w-[320px]" value={value} placeholder="None" disabled={disabled} status={problem ? 'error' : undefined} onChange={(event) => onChange(event.target.value)} />
        {problem ? <p className="apps-error" role="alert">{problem}</p> : null}
        {losesFiles ? <p className="m-0 mt-1 flex flex-wrap gap-2">{writes?.folders.map((found) => <button key={found} type="button" className="sq-btn sq-btn-neutral sq-btn-sm" disabled={disabled} onClick={() => onChange(found)}>Keep {found}</button>)}</p> : null}
        <p className="apps-muted m-0 mt-1">The full path of a folder in your app, such as /app/data. Every new version gets its files; everything else your app writes is lost with a new version.{folder ? ' Your app is offline while they are copied. This is no backup: they stay on the same server.' : ''}</p>
        {before && folder !== before ? <p className="apps-muted m-0 mt-1" role="status">{folder ? `New versions start with what your app has in ${folder} now.` : 'New versions start without these files.'} The files of {before} stay on the server until you delete them.</p> : null}
      </div>
    </div>
  )
}
