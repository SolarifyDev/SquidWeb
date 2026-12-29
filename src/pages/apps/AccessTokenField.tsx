import { Input } from 'antd'
import { readGitAddress } from './appsModel'

export interface AccessTokenGiven {
  token: string
  user: string
}

interface HostHelp {
  /** Which token, with the smallest right that is enough. */
  text: string
  link?: string
  /** Its tokens can have a user name of their own. */
  hasUser?: boolean
}

const HOSTS: Record<string, HostHelp> = {
  'github.com': { text: 'On GitHub: a fine-grained token for only this repository, with “Contents” set to “Read-only”. An organization may have to approve it first.', link: 'https://github.com/settings/personal-access-tokens/new' },
  'gitlab.com': { text: 'On GitLab: a token with only the scope “read_repository”.', hasUser: true },
  'bitbucket.org': { text: 'On Bitbucket: an access token of this repository, with only the right to read repositories.' },
}

const OTHER_HOST: HostHelp = { text: 'Make one that may only read this repository. On a GitLab server that is the scope “read_repository”.', hasUser: true }

function helpFor(address: string): HostHelp {
  const read = readGitAddress(address)

  return (read && HOSTS[new URL(read).hostname]) || OTHER_HOST
}

const isWord = (text: string) => /^[!-~]+$/.test(text)

/** What is wrong with it, before it is sent; null for one that can be tried, and for none. */
export function accessTokenProblem({ token, user }: AccessTokenGiven) {
  if (!token.trim()) return user.trim() ? 'Give the access token that goes with the user name.' : null
  if (!isWord(token.trim())) return 'An access token is one word. Copy it once more.'
  if (user.trim() && (!isWord(user.trim()) || user.includes(':'))) return 'The user name is one word without a colon.'

  return null
}

/** The part of a publish that gives it; empty for none. */
export const accessTokenOf = ({ token, user }: AccessTokenGiven) => (token.trim() ? { accessToken: token.trim(), ...(user.trim() ? { accessTokenUser: user.trim() } : {}) } : {})

interface AccessTokenFieldProps {
  given: AccessTokenGiven
  /** The repository it is for, which decides what is said about it. */
  address: string
  problem: string | null
  disabled: boolean
  onChange: (given: AccessTokenGiven) => void
}

/** Asks for the access token of a private repository. It goes to the server with the publish and is kept nowhere in the browser. */
export function AccessTokenField({ given, address, problem, disabled, onChange }: AccessTokenFieldProps) {
  const { text, link, hasUser } = helpFor(address)

  return (
    <div className="apps-field">
      <label className="apps-field-label" htmlFor="change-accessToken">Access token</label>
      <div>
        <Input.Password id="change-accessToken" className="max-w-[420px]" autoComplete="off" value={given.token} disabled={disabled} status={problem ? 'error' : undefined} aria-invalid={Boolean(problem)} aria-describedby="change-accessToken-help" onChange={(event) => onChange({ ...given, token: event.target.value })} />
        <p id="change-accessToken-help" className="apps-muted m-0 mt-1">
          Only for a private repository. {text}{link ? <> <a href={link} target="_blank" rel="noopener noreferrer">Make one</a></> : null}
        </p>
        <p className="apps-muted m-0 mt-1">You give it once. Squid keeps it encrypted, for this app and this repository only, and never shows it again. Everybody who may publish this app can then publish from this repository, also from its other branches and folders.</p>
        {hasUser || given.user ? (
          <>
            <label className="apps-strong mt-3 block" htmlFor="change-accessTokenUser">User name of the token</label>
            <Input id="change-accessTokenUser" className="mt-1 max-w-[420px]" autoComplete="off" value={given.user} disabled={disabled} onChange={(event) => onChange({ ...given, user: event.target.value })} />
            <p className="apps-muted m-0 mt-1">Leave it empty, unless the token has one of its own, as a GitLab deploy token does.</p>
          </>
        ) : null}
        {problem ? <p className="apps-error" role="alert">{problem}</p> : null}
      </div>
    </div>
  )
}
