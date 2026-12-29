import { useEffect, useState, type FormEvent } from 'react'
import { Input } from 'antd'
import { listOpenAppSetups } from 'pages/apis/appSetups'
import { readGitAddress } from './appsModel'

interface GitSourceProps {
  /** What the button does with the address. */
  action: string
  onChosen: (address: string) => void
}

/** Takes the address of a repository. Whether it is private only shows when Squid reads it, and is asked about then. Not drawn for a server that cannot publish from one: that came together with the publishes that go on by themselves. */
export function GitSource({ action, onChosen }: GitSourceProps) {
  const [offered, setOffered] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let stopped = false
    listOpenAppSetups().then(() => { if (!stopped) setOffered(true) }, () => {})

    return () => { stopped = true }
  }, [])

  if (!offered) return null

  const choose = (event: FormEvent) => {
    event.preventDefault()
    const address = readGitAddress(text)

    setError(address ? null : 'Paste the https address of the repository, as your browser shows it.')
    if (address) onChosen(address)
  }

  return (
    <form className="apps-git" noValidate onSubmit={choose}>
      <label className="apps-strong block" htmlFor="app-git-address">Or publish from a Git repository</label>
      <div className="mt-2 flex flex-wrap gap-2">
        <Input id="app-git-address" className="min-w-0 flex-1 basis-[260px]" type="url" autoComplete="off" value={text} placeholder="https://github.com/you/your-app" status={error ? 'error' : undefined} aria-invalid={Boolean(error)} aria-describedby={error ? 'app-git-error app-git-help' : 'app-git-help'} onChange={(event) => { setText(event.target.value); setError(null) }} />
        <button type="submit" className="sq-btn sq-btn-neutral" disabled={!text.trim()}>{action}</button>
      </div>
      {error ? <p id="app-git-error" role="alert" className="apps-error">{error}</p> : null}
      <p id="app-git-help" className="apps-muted m-0 mt-1">From GitHub, GitLab, Gitee, Bitbucket or your own server. The address of a branch or of a folder in it works too.</p>
    </form>
  )
}
