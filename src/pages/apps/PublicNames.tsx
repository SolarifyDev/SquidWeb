import { useState } from 'react'
import { Checkbox } from 'antd'
import { WarningOutlined } from '@ant-design/icons'
import type { PublicName } from './setups'

interface PublicNamesProps {
  asked: PublicName[]
  confirmed: string[]
  onChange: (confirmed: string[]) => void
  /** Shows which still need an answer. */
  tried: boolean
  disabled?: boolean
}

export const unconfirmedOf = (asked: PublicName[], confirmed: string[]) => [...new Set(asked.map(({ name }) => name))].filter((name) => !confirmed.includes(name))

/** Asks about each value that the build makes public and that looks private. Nothing is confirmed for the person. */
export function PublicNames({ asked, confirmed, onChange, tried, disabled }: PublicNamesProps) {
  const names = [...new Set(asked.map(({ name }) => name))]
  const filesOf = (name: string) => [...new Set(asked.filter((value) => value.name === name).flatMap(({ file }) => file ?? []))].join(' and ')

  return (
    <div>
      <p className="m-0 text-[13.5px]">The build puts {names.length === 1 ? 'this value' : 'these values'} into files that everybody who opens your app can read, and {names.length === 1 ? 'it looks' : 'they look'} private.</p>
      <ul className="apps-variables mt-2">
        {names.map((name) => (
          <li key={name} className="break-words py-1">
            <Checkbox checked={confirmed.includes(name)} disabled={disabled} onChange={(event) => onChange(event.target.checked ? [...confirmed, name] : confirmed.filter((other) => other !== name))}>
              Everybody may read {name}{filesOf(name) ? ` (${filesOf(name)})` : ''}
            </Checkbox>
          </li>
        ))}
      </ul>
      <p className="apps-muted m-0">Is it a password or a key? Take it out of the file, then choose the project again.</p>
      {tried && unconfirmedOf(asked, confirmed).length > 0 ? <p className="apps-error" role="alert">Say for each of them that everybody may read it, or take it out of your project.</p> : null}
    </div>
  )
}

/** The same as a question of its own, where publishing was refused for it. */
export function PublicNamesQuestion({ asked, busy, onPublish }: { asked: PublicName[]; busy?: boolean; onPublish: (confirmed: string[]) => void }) {
  const [confirmed, setConfirmed] = useState<string[]>([])
  const [tried, setTried] = useState(false)

  const publish = () => {
    setTried(true)
    if (unconfirmedOf(asked, confirmed).length === 0) onPublish(confirmed)
  }

  return (
    <div className="apps-banner" data-tone="warning" role="group" aria-label="Values everybody could read">
      <WarningOutlined className="apps-banner-icon" aria-hidden />
      <div className="min-w-0 flex-1 basis-[280px]"><PublicNames asked={asked} confirmed={confirmed} onChange={setConfirmed} tried={tried} disabled={busy} /></div>
      <button type="button" className={`sq-btn sq-btn-primary ${busy ? 'is-loading' : ''}`} aria-busy={busy} disabled={busy} onClick={publish}>{busy ? <span className="sq-btn-spinner" aria-hidden /> : null}Publish</button>
    </div>
  )
}
