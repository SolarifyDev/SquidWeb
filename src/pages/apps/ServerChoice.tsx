import { Link } from 'react-router-dom'
import type { AppServer } from 'pages/apis/apps'

export function ServerChoice({ servers, chosen, slug, onChoose }: { servers: AppServer[] | null; chosen: number | null; slug: string; onChoose: (id: number) => void }) {
  if (!servers) return <p className="apps-muted m-0 pt-2">Looking for your servers…</p>
  if (servers.length === 0) return <p className="apps-muted m-0 pt-2">Squid has no server to run apps on yet. <Link to={`/${slug}/deployment/targets/add`}>Add a Linux server with Docker</Link>, then come back.</p>

  return (
    <div className="grid gap-2" role="radiogroup" aria-label="Where it runs">
      {servers.map((server) => (
        <label key={server.id} className="apps-option">
          <input type="radio" name="server" checked={chosen === server.id} disabled={!server.available} onChange={() => onChoose(server.id)} />
          <span className="min-w-0">
            <span className="apps-strong block">{server.name}</span>
            <span className="apps-muted block">{server.reason ?? 'Your own Linux server'}</span>
          </span>
        </label>
      ))}
    </div>
  )
}
