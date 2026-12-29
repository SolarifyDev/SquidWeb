import { useState } from 'react'
import { Checkbox, Input, message, Modal, Radio } from 'antd'
import { usePermissions } from 'contexts/PermissionContext'
import { getServerHttps, turnOffServerHttps, turnOnServerHttps, type ServerHttps } from 'pages/apis/serverHttps'
import { timeAgo } from 'pages/apps/appsModel'
import { usePolling } from 'pages/apps/usePolling'
import { apiErrorMessage } from 'pages/packages/packageUi'
import { CollapsibleSection } from 'pages/project-detail/step-editors/shared/CollapsibleSection'
import { SectionGroup } from 'pages/project-detail/step-editors/shared/SectionGroup'

const WORKING_POLL_MS = 3_000

const isWorking = ({ state }: ServerHttps) => state === 'starting' || state === 'stopping'

function summaryOf({ state, baseDomain, message: problem }: ServerHttps) {
  switch (state) {
    case 'on': return problem ? 'On, with a problem' : `On, under ${baseDomain}`
    case 'starting': return 'Being turned on'
    case 'stopping': return 'Being turned off'
    case 'failed': return 'Did not work'
    default: return 'Off'
  }
}

/** Https addresses for the apps of a server. Nothing is shown for a Squid that cannot give them. */
export function ServerHttpsSection({ machineId, machineName }: { machineId: number; machineName: string }) {
  const { data, reload } = usePolling(() => getServerHttps(machineId), String(machineId), (shown) => (shown && isWorking(shown) ? WORKING_POLL_MS : null))

  if (!data) return null

  return (
    <SectionGroup title="Apps" description="The addresses of the apps on this server">
      <CollapsibleSection title="Https addresses" subtitle="Each app gets an https address of its own, with a certificate that renews itself." summary={summaryOf(data)} fullWidth>
        <Content key={data.state} https={data} machineId={machineId} machineName={machineName} onChanged={reload} />
      </CollapsibleSection>
    </SectionGroup>
  )
}

interface ContentProps {
  https: ServerHttps
  machineId: number
  machineName: string
  onChanged: () => void
}

function Content({ https, machineId, machineName, onChanged }: ContentProps) {
  const { hasPermission } = usePermissions()
  const canEdit = hasPermission('MachineEdit')
  const names = https.names ?? []

  if (isWorking(https)) {
    return <p className="m-0 text-[13px] text-slate-600" role="status">{https.state === 'starting' ? `Squid is setting it up on ${machineName}. This takes a minute or two, longer while a deployment runs there.` : `Squid is removing the web server from ${machineName}.`} You can leave this page.</p>
  }

  return (
    <div className="space-y-4 text-[13px] text-slate-700">
      {https.message ? <p className="m-0 text-red-700" role="alert">{https.message}</p> : null}
      {https.state === 'on' ? <p className="m-0">An app gets its name under <strong>{https.baseDomain}</strong> the next time it is published.</p> : null}
      {names.length > 0 ? <Names names={names} /> : null}
      {https.checkedDate ? <p className="m-0 text-slate-500">Squid last looked at it {timeAgo(https.checkedDate)}.</p> : null}
      {canEdit && https.state === 'on' && (https.message || https.hasNewerWebServer) ? <TurnOnAgain https={https} machineId={machineId} onChanged={onChanged} /> : null}
      {canEdit && https.state !== 'on' ? <TurnOn https={https} machineId={machineId} onChanged={onChanged} /> : null}
      {canEdit && https.state !== 'off' ? <TurnOff names={names} machineId={machineId} machineName={machineName} onChanged={onChanged} /> : null}
      {canEdit ? null : <p className="m-0 text-slate-500">Changing this needs the permission to edit deployment targets.</p>}
    </div>
  )
}

function Names({ names }: { names: string[] }) {
  return (
    <ul className="m-0 list-none space-y-1 p-0" aria-label="Addresses">
      {names.map((name) => <li key={name}><a className="break-all" href={`https://${name}`} target="_blank" rel="noopener noreferrer">{name}</a></li>)}
    </ul>
  )
}

function TurnOn({ https, machineId, onChanged }: { https: ServerHttps; machineId: number; onChanged: () => void }) {
  const [by, setBy] = useState<'domain' | 'ip'>('domain')
  const [domain, setDomain] = useState(https.baseDomain ?? '')
  const [ip, setIp] = useState('')
  const [accepted, setAccepted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const value = (by === 'domain' ? domain : ip).trim()

  const turnOn = async () => {
    setBusy(true)
    setFailure(null)

    try {
      await turnOnServerHttps(machineId, { ...(by === 'domain' ? { baseDomain: value } : { publicIp: value }), accepted })
      onChanged()
    } catch (error) {
      setFailure(apiErrorMessage(error, 'It could not be turned on.'))
    } finally {
      setBusy(false)
    }
  }

  if (https.refusal) return <p className="m-0">It cannot be turned on now. {https.refusal}</p>

  return (
    <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void turnOn() }}>
      <Radio.Group value={by} disabled={busy} onChange={(event) => setBy(event.target.value as 'domain' | 'ip')}>
        <Radio value="domain">I have a domain</Radio>
        <Radio value="ip">Use the server’s IP address</Radio>
      </Radio.Group>
      {by === 'domain' ? (
        <div>
          <label htmlFor="https-domain">Domain for the apps</label>
          <Input id="https-domain" className="mt-1" value={domain} disabled={busy} autoComplete="off" placeholder="apps.example.com" onChange={(event) => setDomain(event.target.value)} />
          <p className="mb-0 mt-1 text-slate-500">Where your domain is managed, first add an A record for <code>*.{domain.trim() || 'apps.example.com'}</code> with the public IP address of this server.</p>
        </div>
      ) : (
        <div>
          <label htmlFor="https-ip">Public IP address of this server</label>
          <Input id="https-ip" className="mt-1" value={ip} disabled={busy} autoComplete="off" placeholder="198.12.34.56" onChange={(event) => setIp(event.target.value)} />
          <p className="mb-0 mt-1 text-slate-500">The names then look like <code>shop.198-12-34-56.sslip.io</code>. A domain of your own is better for apps other people use.</p>
        </div>
      )}
      <ul className="m-0 space-y-1 pl-5">
        <li>Ports 80 and 443 of the server are opened to everybody. Docker opens them also where ufw closes them.</li>
        <li>The name of every app is listed in public certificate logs for good{by === 'ip' ? ', and with it the address of this server' : ''}.</li>
        {by === 'ip' ? <li>The names depend on sslip.io, a service of somebody else.</li> : null}
        <li>The certificates come from Let’s Encrypt, whose <a href="https://letsencrypt.org/repository/" target="_blank" rel="noopener noreferrer">terms</a> then hold for you.</li>
      </ul>
      <Checkbox checked={accepted} disabled={busy} onChange={(event) => setAccepted(event.target.checked)}>I agree to this</Checkbox>
      {failure ? <p className="m-0 text-red-700" role="alert">{failure}</p> : null}
      <div><button type="submit" className="sq-btn sq-btn-primary" disabled={busy || !accepted || !value}>{https.state === 'failed' ? 'Try again' : 'Turn on'}</button></div>
    </form>
  )
}

/** With what was agreed to when it was turned on: nothing new is opened and no name changes. */
function TurnOnAgain({ https, machineId, onChanged }: { https: ServerHttps; machineId: number; onChanged: () => void }) {
  const [busy, setBusy] = useState(false)

  const turnOn = async () => {
    setBusy(true)

    try {
      await turnOnServerHttps(machineId, { baseDomain: https.baseDomain ?? '', accepted: true })
      onChanged()
    } catch (error) {
      message.error(apiErrorMessage(error, 'It could not be turned on.'))
    } finally {
      setBusy(false)
    }
  }

  if (https.refusal) return <p className="m-0">Nothing can be changed on it now. {https.refusal}</p>

  return (
    <div className="space-y-2">
      {https.hasNewerWebServer ? <p className="m-0">There is a newer version of the web server that gives the apps these addresses. While it is changed, the addresses do not answer for some seconds.</p> : null}
      <button type="button" className="sq-btn sq-btn-primary" disabled={busy} onClick={() => void turnOn()}>{https.message ? 'Try again' : 'Change to the newer version'}</button>
    </div>
  )
}

function TurnOff({ names, machineId, machineName, onChanged }: { names: string[]; machineId: number; machineName: string; onChanged: () => void }) {
  const ask = () => Modal.confirm({
    title: `Give back ports 80 and 443 of ${machineName}?`,
    content: (
      <>
        <p className="m-0">{names.length > 0 ? 'These addresses stop working. The apps stay online at their other address, with the port.' : 'No app has an https address here.'}</p>
        {names.length > 0 ? <ul className="mb-0 mt-2 pl-5">{names.map((name) => <li key={name} className="break-all">{name}</li>)}</ul> : null}
      </>
    ),
    okText: 'Give back the ports',
    okButtonProps: { danger: true },
    centered: true,
    autoFocusButton: 'cancel',
    onOk: async () => {
      try {
        await turnOffServerHttps(machineId)
        onChanged()
      } catch (error) {
        message.error(apiErrorMessage(error, 'It could not be turned off.'))
      }
    },
  })

  return <button type="button" className="sq-btn sq-btn-neutral" onClick={ask}>Give back ports 80 and 443</button>
}
