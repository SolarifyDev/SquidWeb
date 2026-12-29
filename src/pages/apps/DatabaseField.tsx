import { Checkbox, Input } from 'antd'
import { variableNameError } from './appsModel'

interface DatabaseFieldProps {
  id: string
  wanted: boolean
  /** Whether the app has one now. */
  before?: boolean
  /** The variable the app reads its address from; empty for the one Squid finds. */
  variable: string
  /** The file that shows that the project needs one. */
  neededBy?: string
  tried: boolean
  disabled: boolean
  onChange: (wanted: boolean) => void
  onVariable: (name: string) => void
}

/** A database Squid makes for the app, on the server the app runs on. */
export function DatabaseField({ id, wanted, before = false, variable, neededBy, tried, disabled, onChange, onVariable }: DatabaseFieldProps) {
  const problem = tried && wanted ? variableNameError(variable) : null

  return (
    <div className="apps-field">
      <span className="apps-field-label">Database</span>
      <div>
        {neededBy && !wanted ? <p className="m-0 mb-2" role="status"><span className="apps-strong">Your app seems to need a PostgreSQL database.</span> <span className="apps-muted">Found in {neededBy}. Let Squid make one, or give your app the address of one you have, as a variable.</span></p> : null}
        <Checkbox checked={wanted} disabled={disabled} onChange={(event) => onChange(event.target.checked)}>{before ? 'The app has a PostgreSQL database made by Squid' : 'Make a PostgreSQL database for this app'}</Checkbox>
        {wanted ? (
          <>
            <p className="apps-muted m-0 mt-1">{before ? '' : 'It starts empty. '}It runs beside your app on the same server, and only your app reaches it. Squid backs it up every day, also on that server.</p>
            <label className="apps-field-label mt-2 block" htmlFor={id}>Variable with its address</label>
            <Input id={id} className="max-w-[320px]" value={variable} placeholder="The one your project names, else DATABASE_URL" disabled={disabled} status={problem ? 'error' : undefined} onChange={(event) => onVariable(event.target.value)} />
            {problem ? <p className="apps-error" role="alert">{problem}</p> : null}
          </>
        ) : null}
        {before && !wanted ? <p className="apps-muted m-0 mt-1" role="status">New versions no longer reach it. Its data and backups stay on the server until you delete them.</p> : null}
      </div>
    </div>
  )
}
