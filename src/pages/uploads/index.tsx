import { ChangeEvent, DragEvent, ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useLocation, useParams } from 'react-router-dom'
import { CheckCircleFilled, CloudUploadOutlined, ExclamationCircleFilled, InboxOutlined } from '@ant-design/icons'
import { readTicketDetails, uploadPackageFile, type DeclaredFile, type PackageUploadResult, type PackageUploadTicketDetails } from 'pages/apis/packageUpload'
import { formatTimeLeft } from 'pages/secrets/secretSlotModel'
import { clearAuthSession, getAuthToken, getAuthUser, isAuthenticated } from 'utils/auth'
import { canRetry, checkFile, checkFileWithinLimit, classifyUploadFailure, fileMismatchMessage, formatBytes, namesFile, sha256Hex, uploadFailureMessage } from './packageUploadModel'

// The ticket in the URL is the only credential: it is sent to the upload endpoint and nowhere else, never logged or stored. No sign-in is
// needed, and the app's API client (which adds the person's own credentials) is not used. A ticket that names its file (curl mode) is checked
// against the chosen file before anything is sent; one that names none (page mode, for an AI tool without a shell) takes the file the person
// chooses: the page measures its size and SHA-256 and declares both with the upload, and Squid checks the bytes it receives against them.
// Such a ticket binds no digest and its link passed through the AI tool, so it needs the person it was issued to, signed in: the page sends
// them to sign in (and back here), refuses another person's session, and sends their own token with the upload. A ticket that names its file
// needs no sign-in and sends no credential but itself.

type Stage =
  | { kind: 'choose' }
  | { kind: 'checking'; file: File; measuring: boolean; progress: number }
  | { kind: 'mismatch'; message: string }
  | { kind: 'uploading'; file: File; progress: number }
  | { kind: 'done'; result: PackageUploadResult }
  | { kind: 'failed'; message: string; retry: boolean }

function useNow(ticking: boolean) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!ticking) return

    const timer = window.setInterval(() => setNow(Date.now()), 1000)

    return () => window.clearInterval(timer)
  }, [ticking])

  return now
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-[var(--sq-bg-canvas)] px-5 py-12">
      <div className="w-full max-w-[520px] rounded-[22px] border border-slate-900/[0.07] bg-white/95 px-8 py-9 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_24px_60px_-14px_rgba(15,23,42,0.12)] animate-slide-up">
        <div className="mb-6 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-squid-blue">
          <CloudUploadOutlined />Package upload
        </div>
        {children}
      </div>
    </div>
  )
}

function Notice({ tone, children }: { tone: 'error' | 'success' | 'info'; children: ReactNode }) {
  const styles = { error: 'border-rose-200/80 bg-rose-50/80 text-rose-700', success: 'border-emerald-200/80 bg-emerald-50/80 text-emerald-700', info: 'border-slate-200 bg-slate-50 text-slate-600' }[tone]
  const icon = tone === 'success' ? <CheckCircleFilled className="mt-0.5 flex-shrink-0 text-emerald-500" /> : <ExclamationCircleFilled className={`mt-0.5 flex-shrink-0 ${tone === 'error' ? 'text-rose-500' : 'text-slate-400'}`} />

  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex items-start gap-2.5 rounded-[10px] border px-3.5 py-2.5 text-[13px] leading-relaxed ${styles}`}>
      {icon}
      <span>{children}</span>
    </div>
  )
}

function ExpectedFile({ details, now }: { details: PackageUploadTicketDetails; now: number }) {
  const named = namesFile(details)

  return (
    <div>
      <h1 className="m-0 text-[22px] font-semibold tracking-[-0.02em] text-slate-900">Upload a package to Squid</h1>
      <p className="mb-0 mt-2 text-[14px] leading-relaxed text-slate-500">
        {named ? 'Your AI tool asked for this file. Choose it below; it is checked in your browser before it is sent.' : 'Your AI tool asked you to upload this package. Choose the file below; its size and SHA-256 are measured in your browser and checked by Squid when it arrives.'}
      </p>

      <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-[12px] border border-squid-blue/25 bg-squid-blue/[0.05] px-4 py-3 text-[13px]">
        <dt className="text-slate-500">Package</dt>
        <dd data-testid="upload-package" className="m-0 break-all font-mono font-semibold text-slate-900">{details.packageId}{details.version ? ` ${details.version}` : ''}</dd>
        {named ? (
          <>
            <dt className="text-slate-500">Size</dt>
            <dd data-testid="upload-size" className="m-0 text-slate-900">{formatBytes(details.sizeBytes ?? 0)} <span className="text-slate-500">({(details.sizeBytes ?? 0).toLocaleString('en-US')} bytes)</span></dd>
            <dt className="text-slate-500">SHA-256</dt>
            <dd data-testid="upload-sha256" className="m-0 break-all font-mono text-[12px] text-slate-900">{details.sha256}</dd>
          </>
        ) : (
          <>
            {!details.version && <dt className="text-slate-500">Version</dt>}
            {!details.version && <dd data-testid="upload-version" className="m-0 text-slate-900">Picked by the package&apos;s version rule; shown once the file is stored</dd>}
            <dt className="text-slate-500">File</dt>
            <dd data-testid="upload-size" className="m-0 text-slate-900">Any .zip or .tar.gz up to {formatBytes(details.maxSizeBytes ?? 0)}</dd>
          </>
        )}
      </dl>

      <div className="mt-3 text-[12px] text-slate-500">
        Expires in <span data-testid="upload-countdown" className="font-medium tabular-nums text-slate-700">{formatTimeLeft(details.expiresAt.getTime() - now)}</span>
      </div>
    </div>
  )
}

function StoredFile({ result }: { result: PackageUploadResult }) {
  const stored = result.package

  if (!stored) return null

  return (
    <dl data-testid="upload-result" className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-[12px] border border-emerald-200/80 bg-emerald-50/40 px-4 py-3 text-[13px]">
      <dt className="text-slate-500">Stored as</dt>
      <dd data-testid="upload-result-version" className="m-0 break-all font-mono font-semibold text-slate-900">{stored.packageId} {stored.version}</dd>
      <dt className="text-slate-500">Size</dt>
      <dd className="m-0 text-slate-900">{formatBytes(stored.sizeBytes)} <span className="text-slate-500">({stored.sizeBytes.toLocaleString('en-US')} bytes)</span></dd>
      <dt className="text-slate-500">SHA-256</dt>
      <dd className="m-0 break-all font-mono text-[12px] text-slate-900">{stored.sha256}</dd>
      {result.deduplicated && <dd className="col-span-2 m-0 text-slate-500">Squid already held these exact bytes as this version, so nothing new was stored.</dd>}
    </dl>
  )
}

function FilePicker({ onFile }: { onFile: (file: File) => void }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)

  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (file) onFile(file)
  }

  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    const file = event.dataTransfer.files?.[0]
    if (file) onFile(file)
  }

  return (
    <div
      data-testid="upload-drop-zone"
      onDragOver={(event) => { event.preventDefault(); setDragging(true) }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={`mt-6 flex flex-col items-center gap-2 rounded-[14px] border-2 border-dashed px-5 py-7 text-center transition-colors ${dragging ? 'border-squid-blue bg-squid-blue/[0.06]' : 'border-slate-900/[0.14]'}`}
    >
      <InboxOutlined className="text-[28px] text-squid-blue" />
      <div className="text-[14px] text-slate-700">Drag the file here, or</div>
      <button type="button" className="sq-btn sq-btn-primary !h-10 !rounded-[10px] !px-4 !text-[14px]" onClick={() => inputRef.current?.click()}>Choose file</button>
      <label htmlFor="package-upload-file" className="sr-only">Package file</label>
      <input id="package-upload-file" ref={inputRef} type="file" accept=".zip,.tar.gz,.tgz,application/zip,application/gzip" className="hidden" onChange={onChange} />
    </div>
  )
}

function Progress({ file, progress }: { file: File; progress: number }) {
  const percent = Math.round(progress * 100)

  return (
    <div className="mt-6 space-y-2">
      <div className="flex justify-between text-[13px] text-slate-600"><span className="break-all">Uploading {file.name}</span><span className="tabular-nums">{percent}%</span></div>
      <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full bg-squid-blue transition-all" style={{ width: `${percent}%` }} />
      </div>
    </div>
  )
}

function SignInRedirect() {
  const location = useLocation()

  return <Navigate to={`/users/sign-in?redirect=${encodeURIComponent(`${location.pathname}${location.search}${location.hash}`)}`} replace />
}

// Signed in as someone else: this link is not theirs; they can switch to the person it was issued to.
function AnotherPersonsLink({ onSwitch }: { onSwitch: () => void }) {
  return (
    <div className="mt-6 space-y-3">
      <Notice tone="error">This upload link was issued to someone else. Only the person who asked their AI tool for it can upload with it: sign in as that person.</Notice>
      <button type="button" className="sq-btn sq-btn-secondary !h-10 !rounded-[10px] !px-4 !text-[14px]" onClick={onSwitch}>Sign in as someone else</button>
    </div>
  )
}

export default function PackageUploadPage() {
  const { ticket = '' } = useParams()
  const details = useMemo(() => readTicketDetails(ticket), [ticket])
  const [stage, setStage] = useState<Stage>({ kind: 'choose' })
  const [switching, setSwitching] = useState(false)
  const now = useNow(details != null && stage.kind !== 'done')

  if (!details) return <Shell><Notice tone="error">This upload link is not valid (it may be incomplete). Copy the whole link from your AI tool, or ask it for a new one.</Notice></Shell>

  const needsOwner = !namesFile(details)

  if (needsOwner && (switching || !isAuthenticated())) return <SignInRedirect />

  const anotherPerson = needsOwner && details.ownerUserId != null && getAuthUser()?.id !== details.ownerUserId

  const switchPerson = () => {
    clearAuthSession()
    setSwitching(true)
  }

  const expired = details.expiresAt.getTime() <= now && stage.kind !== 'uploading' && stage.kind !== 'done'

  // A ticket that names its file is compared with the chosen one before anything is sent; one that names none gets the file measured.
  const prepare = async (file: File): Promise<{ mismatch: string } | { declared?: DeclaredFile }> => {
    if (namesFile(details)) {
      setStage({ kind: 'checking', file, measuring: false, progress: 0 })
      const mismatch = await checkFile(file, details).catch(() => null)

      return mismatch ? { mismatch: fileMismatchMessage(mismatch, details, file) } : {}
    }

    const outOfLimit = checkFileWithinLimit(file, details)
    if (outOfLimit) return { mismatch: fileMismatchMessage(outOfLimit, details, file) }

    setStage({ kind: 'checking', file, measuring: true, progress: 0 })
    const sha256 = await sha256Hex(file, (progress) => setStage({ kind: 'checking', file, measuring: true, progress }))

    return { declared: { sizeBytes: file.size, sha256, sessionToken: getAuthToken() ?? '' } }
  }

  const send = async (file: File) => {
    const prepared = await prepare(file).catch(() => ({ mismatch: 'This file could not be read in your browser. Choose it again.' }))
    if ('mismatch' in prepared) return setStage({ kind: 'mismatch', message: prepared.mismatch })

    setStage({ kind: 'uploading', file, progress: 0 })

    try {
      const result = await uploadPackageFile(ticket, file, (progress) => setStage({ kind: 'uploading', file, progress }), prepared.declared)
      setStage({ kind: 'done', result })
    } catch (error) {
      const failure = classifyUploadFailure(error)
      setStage({ kind: 'failed', message: uploadFailureMessage(failure, error), retry: canRetry(failure) })
    }
  }

  const canChoose = !expired && !anotherPerson && (stage.kind === 'choose' || stage.kind === 'mismatch' || (stage.kind === 'failed' && stage.retry))

  return (
    <Shell>
      <ExpectedFile details={details} now={now} />

      {stage.kind === 'checking' && <div className="mt-6"><Notice tone="info">{stage.measuring ? 'Measuring' : 'Checking'} {stage.file.name}… {stage.progress > 0 && <span data-testid="upload-measure-progress" className="tabular-nums">{Math.round(stage.progress * 100)}%</span>}</Notice></div>}
      {stage.kind === 'mismatch' && <div className="mt-6"><Notice tone="error">{stage.message}</Notice></div>}
      {stage.kind === 'failed' && <div className="mt-6"><Notice tone="error">{stage.message}</Notice></div>}
      {stage.kind === 'uploading' && <Progress file={stage.file} progress={stage.progress} />}
      {stage.kind === 'done' && (
        <div className="mt-6">
          <Notice tone="success">Uploaded {stage.result.package?.packageId} {stage.result.package?.version} — return to your AI tool.</Notice>
          <StoredFile result={stage.result} />
        </div>
      )}
      {expired && <div className="mt-6"><Notice tone="info">This upload link has expired. Ask your AI tool for a new one.</Notice></div>}
      {anotherPerson && !expired && <AnotherPersonsLink onSwitch={switchPerson} />}

      {canChoose && <FilePicker onFile={send} />}
    </Shell>
  )
}
