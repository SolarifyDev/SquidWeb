import type { BuildDescription } from 'pages/apis/builtInPackages'
import { listed } from './variables'

const CHOICES: Record<string, string> = { node: 'Node', 'package-manager': 'Packages are installed with', start: 'It is started with' }

/** How Squid builds the project, and what made it decide so. */
export function BuildShown({ build, ignoresIgnoreFile }: { build: BuildDescription; ignoresIgnoreFile?: boolean }) {
  const harmless = build.publicValues.filter(({ looksPrivate }) => !looksPrivate)

  return (
    <div className="min-w-0 pt-1.5">
      <ul className="m-0 list-none p-0">
        {build.choices.map(({ name, value, asked, source }) => (
          <li key={name} className="break-words pb-1.5 text-[13.5px]">
            {CHOICES[name] ?? name} {value}{' '}
            <span className="apps-muted">({source ? `${source.file}${source.line ? `, line ${source.line}` : ''}` : 'chosen by Squid'}){asked ? `. Your project asks for ${asked}, which Squid does not have.` : ''}</span>
          </li>
        ))}
      </ul>
      {harmless.length > 0 ? <p className="apps-muted m-0 mb-1.5 break-words">Everybody who opens your app can read {listed([...new Set(harmless.map(({ name, file }) => `${name} (${file})`))])}: the build puts {harmless.length === 1 ? 'it' : 'them'} into its files.</p> : null}
      {ignoresIgnoreFile ? <p className="m-0 mb-1.5 text-[13.5px]">Squid does not use this project&apos;s .dockerignore, so the files it leaves out become part of the app&apos;s image. Remove keys and other private files before uploading.</p> : null}
      <details>
        <summary className="cursor-pointer text-[13.5px] text-[var(--sq-accent-text)]">Show the Dockerfile Squid writes</summary>
        <pre className="apps-log" tabIndex={0} aria-label="The Dockerfile Squid writes">{build.dockerfile}</pre>
      </details>
    </div>
  )
}
