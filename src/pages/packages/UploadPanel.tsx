import { useEffect, useRef, useState } from 'react'
import type { DragEvent } from 'react'
import { Alert, Checkbox, Input, Progress } from 'antd'
import { CloudUploadOutlined } from '@ant-design/icons'
import { getPackageVersionRule, pushBuiltInPackage } from 'pages/apis/builtInPackages'
import { filesFromDirectoryInput, readDrop, type DroppedContent } from './dropEntries'
import { countPackable, findWithheld, folderNameOf, packFolder, type FolderFile } from './packFolder'
import {
  describePushFailure,
  describePushResult,
  formatBytes,
  isSupportedArchiveName,
  suggestPackageId,
  type UploadFailure,
  type UploadOutcome,
} from './packageUi'
import { dropZoneState, dropZoneText, uploadButtonLabel, type DropZoneState } from './packagesModel'

type Chosen = { kind: 'archive'; file: File } | { kind: 'folder'; name: string; files: FolderFile[]; withheld: string[] }
type Choice = { kind: 'archive'; file: File } | { kind: 'folder'; name: string; files: FolderFile[] }

interface UploadPanelProps {
  canEdit: boolean
  feedId: number | null
  spaceId: number
  /** On a package's own page: uploads always go to this package, and the id field is read-only. */
  fixedPackageId?: string
  /** Called after a push that stored (or deduplicated) a version, so the lists can refresh. */
  onUploaded: () => void
}

const MAX_LISTED_WITHHELD = 8

function describeFolder(name: string, files: FolderFile[], includeSecrets: boolean) {
  const { packed, skipped } = countPackable(files, includeSecrets)
  const skippedText = skipped > 0 ? `, ${skipped} skipped: version control, dependency and cache folders, .DS_Store` : ''

  return `Folder ${name} (${packed} ${packed === 1 ? 'file' : 'files'}${skippedText}; packed to .tar.gz on upload)`
}

function WithheldNotice({ paths, include, disabled, onChange }: { paths: string[]; include: boolean; disabled: boolean; onChange: (include: boolean) => void }) {
  const listed = paths.slice(0, MAX_LISTED_WITHHELD)

  return (
    <Alert
      data-testid="withheld-notice"
      type="warning"
      showIcon
      message={include ? 'Secret-like files are included in the package' : 'Secret-like files were left out of the package'}
      description={
        <div>
          <div>Anything in the package is copied to every target it is deployed to.</div>
          <ul className="my-1 list-disc pl-5">
            {listed.map((path) => (
              <li key={path}>
                <code>{path}</code>
              </li>
            ))}
          </ul>
          {paths.length > listed.length && <div>and {paths.length - listed.length} more</div>}
          <Checkbox checked={include} disabled={disabled} onChange={(event) => onChange(event.target.checked)}>
            Include these files anyway
          </Checkbox>
        </div>
      }
    />
  )
}

type Phase = 'idle' | 'packing' | 'uploading'

const directoryInputProps = { webkitdirectory: '', directory: '' } as Record<string, string>

const DROP_ZONE_STYLE: Record<DropZoneState, string> = {
  idle: 'border-slate-300 bg-slate-50/60 hover:border-slate-400',
  dragging: 'border-sky-500 bg-sky-50 ring-4 ring-sky-100',
  reading: 'border-sky-300 bg-sky-50/60',
  busy: 'border-slate-200 bg-slate-50/60 opacity-70',
}

function UploadProgress({ phase, percent }: { phase: Phase; percent: number }) {
  return (
    <div data-testid="upload-progress" aria-live="polite">
      <div className="mb-1 flex justify-between text-[12.5px] text-slate-500">
        <span>{phase === 'packing' ? 'Packing folder…' : 'Uploading…'}</span>
        <span className="tabular-nums">{percent}%</span>
      </div>
      <Progress percent={percent} size="small" showInfo={false} strokeColor="var(--sq-accent)" />
    </div>
  )
}

function UploadButton({ phase, onClick }: { phase: Phase; onClick: () => void }) {
  const busy = phase !== 'idle'

  return (
    <button type="button" className={`sq-btn sq-btn-primary ${busy ? 'is-loading' : ''}`} aria-busy={busy} disabled={busy} onClick={onClick}>
      {busy ? <span className="sq-btn-spinner" aria-hidden /> : null}
      {uploadButtonLabel(phase)}
    </button>
  )
}

export function UploadPanel({ canEdit, feedId, spaceId, fixedPackageId, onUploaded }: UploadPanelProps) {
  const [chosen, setChosen] = useState<Chosen | null>(null)
  const [packageId, setPackageId] = useState(fixedPackageId ?? '')
  const [version, setVersion] = useState('')
  const [replace, setReplace] = useState(false)
  const [deleteAfterDeploy, setDeleteAfterDeploy] = useState(false)
  const [includeSecrets, setIncludeSecrets] = useState(false)
  const [rule, setRule] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const [percent, setPercent] = useState(0)
  const [outcome, setOutcome] = useState<UploadOutcome | null>(null)
  const [failure, setFailure] = useState<UploadFailure | null>(null)
  const [dragging, setDragging] = useState(false)
  const [scanned, setScanned] = useState<number | null>(null)
  const alive = useRef(true)
  const abortRef = useRef<AbortController | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement>(null)

  const trimmedId = packageId.trim()

  // A page that goes away mid-upload must not be updated afterwards, and its upload should stop.
  useEffect(() => {
    alive.current = true

    return () => {
      alive.current = false
      abortRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    setRule(null)
    if (feedId == null || !trimmedId) return

    let cancelled = false
    const timer = setTimeout(() => {
      getPackageVersionRule(feedId, trimmedId)
        .then((result) => !cancelled && setRule(result.versionTemplate))
        .catch(() => undefined)
    }, 300)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [feedId, trimmedId])

  if (!canEdit) return null

  const choose = (next: Choice) => {
    setOutcome(null)
    setFailure(null)

    if (next.kind === 'archive' && !isSupportedArchiveName(next.file.name)) {
      setChosen(null)
      setFailure({ title: 'Unsupported format', detail: `"${next.file.name}" is not a .zip, .tar.gz or .tgz file. To upload a folder, drop the folder itself or use "Choose folder".` })
      return
    }

    setChosen(next.kind === 'folder' ? { ...next, withheld: findWithheld(next.files) } : next)
    setReplace(false)
    setIncludeSecrets(false)
    if (!fixedPackageId) setPackageId(suggestPackageId(next.kind === 'archive' ? next.file.name : next.name))
  }

  const chooseDropped = (content: DroppedContent) => choose(content)

  const handleDrop = async (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)

    setScanned(0)

    try {
      const dropped = await readDrop(event.dataTransfer.items, (found) => alive.current && setScanned(found))

      if (alive.current) chooseDropped(dropped)
    } catch (error) {
      if (alive.current) setFailure({ title: 'Cannot use what was dropped', detail: error instanceof Error ? error.message : 'Drop a .zip, .tar.gz or a folder.' })
    } finally {
      if (alive.current) setScanned(null)
    }
  }

  const upload = async () => {
    if (!chosen) return

    const controller = new AbortController()
    const sendReplace = replace && version.trim() !== ''

    abortRef.current = controller
    setOutcome(null)
    setFailure(null)
    setPercent(0)

    try {
      const { body, fileName } = await prepareBody(chosen, controller.signal)

      if (!alive.current) return

      setPhase('uploading')
      setPercent(0)

      const result = await pushBuiltInPackage(body, {
        spaceId,
        fileName,
        packageId,
        version,
        replace: sendReplace,
        deleteAfterDeploy,
        signal: controller.signal,
        onProgress: (sent, total) => alive.current && setPercent(total > 0 ? Math.round((sent / total) * 100) : 0),
      })

      if (!alive.current) return

      setOutcome(describePushResult(result))
      setChosen(null)
      setVersion('')
      setReplace(false)
      setDeleteAfterDeploy(false)
      onUploaded()
    } catch (error) {
      if (!alive.current) return

      if (controller.signal.aborted) setOutcome({ tone: 'info', title: 'Cancelled', detail: 'Nothing was uploaded.' })
      else setFailure(describePushFailure(error))
    } finally {
      if (abortRef.current === controller) abortRef.current = null
      if (alive.current) setPhase('idle')
    }
  }

  const prepareBody = async (content: Chosen, signal: AbortSignal): Promise<{ body: Blob; fileName: string }> => {
    if (content.kind === 'archive') return { body: content.file, fileName: content.file.name }

    setPhase('packing')

    const packed = await packFolder(
      content.files,
      ({ doneBytes, totalBytes }) => alive.current && setPercent(totalBytes > 0 ? Math.round((doneBytes / totalBytes) * 100) : 100),
      signal,
      includeSecrets,
    )

    return { body: packed.blob, fileName: packed.fileName }
  }

  const changeVersion = (value: string) => {
    setVersion(value)
    if (!value.trim()) setReplace(false)
  }

  const busy = phase !== 'idle'
  const zone = dropZoneState(dragging, scanned != null, busy)
  const summary = chosen ? (chosen.kind === 'archive' ? `${chosen.file.name} (${formatBytes(chosen.file.size)})` : describeFolder(chosen.name, chosen.files, includeSecrets)) : null

  return (
    <div data-testid="upload-panel">
      <div
        data-testid="drop-zone"
        data-state={zone}
        className={`mb-3 rounded-xl border-2 border-dashed px-6 py-7 text-center transition-colors duration-150 ${DROP_ZONE_STYLE[zone]}`}
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setDragging(false)}
        onDrop={(event) => void handleDrop(event)}
      >
        <CloudUploadOutlined aria-hidden className={`text-[28px] ${zone === 'dragging' ? 'text-sky-600' : 'text-slate-400'}`} />
        <div className="mt-1 text-[13.5px] font-medium text-slate-700">{dropZoneText(zone)}</div>
        {scanned != null && (
          <div data-testid="scan-progress" className="mt-1 text-[12.5px] text-slate-500" aria-live="polite">
            Reading folder… {scanned} {scanned === 1 ? 'file' : 'files'} found
          </div>
        )}
        <div className="mt-3 flex justify-center gap-2">
          <button type="button" className="sq-btn sq-btn-secondary sq-btn-sm" disabled={busy} onClick={() => fileInput.current?.click()}>
            Choose File
          </button>
          <button type="button" className="sq-btn sq-btn-secondary sq-btn-sm" disabled={busy} onClick={() => folderInput.current?.click()}>
            Choose Folder
          </button>
        </div>
        <input
          ref={fileInput}
          data-testid="file-input"
          type="file"
          accept=".zip,.tar.gz,.tgz"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) choose({ kind: 'archive', file })
            event.target.value = ''
          }}
        />
        <input
          ref={folderInput}
          data-testid="folder-input"
          type="file"
          hidden
          {...directoryInputProps}
          onChange={(event) => {
            const list = event.target.files
            if (list && list.length > 0) {
              const files = filesFromDirectoryInput(list)
              choose({ kind: 'folder', name: folderNameOf(files[0].path), files })
            }
            event.target.value = ''
          }}
        />
      </div>

      {chosen && (
        <div className="space-y-3">
          <div className="rounded-lg bg-slate-50 px-3 py-2 text-[13px] text-slate-700">{summary}</div>
          {chosen.kind === 'folder' && chosen.withheld.length > 0 && <WithheldNotice paths={chosen.withheld} include={includeSecrets} disabled={busy} onChange={setIncludeSecrets} />}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="mb-1 block text-[12.5px] font-medium text-slate-600">Package id</span>
              <Input aria-label="Package id" value={packageId} disabled={busy} readOnly={!!fixedPackageId} onChange={(event) => setPackageId(event.target.value)} />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-[12.5px] font-medium text-slate-600">Version (optional)</span>
              <Input aria-label="Version" value={version} disabled={busy} placeholder="Leave empty to use the version rule" onChange={(event) => changeVersion(event.target.value)} />
              {!version.trim() && rule && (
                <span data-testid="effective-rule" className="mt-1 block text-[12px] leading-4 text-slate-500">
                  Version rule: <code>{rule}</code>
                </span>
              )}
            </label>
          </div>
          {version.trim() && (
            <Checkbox checked={replace} disabled={busy} onChange={(event) => setReplace(event.target.checked)}>
              Replace this version if it already exists (not allowed when a release uses it)
            </Checkbox>
          )}
          <div>
            <Checkbox checked={deleteAfterDeploy} disabled={busy} onChange={(event) => setDeleteAfterDeploy(event.target.checked)}>
              Delete after deployment
            </Checkbox>
            <span data-testid="delete-after-deploy-hint" className="mt-1 block text-[12px] leading-4 text-slate-500">
              For a one-off deploy: the stored file is removed once the deployments that use it finish. The release and its history stay, but redeploying, promoting or
              retrying it needs the same file uploaded again.
            </span>
          </div>
          {busy && <UploadProgress phase={phase} percent={percent} />}
          <div className="flex gap-2">
            <UploadButton phase={phase} onClick={() => void upload()} />
            {busy && (
              <button type="button" className="sq-btn sq-btn-neutral" onClick={() => abortRef.current?.abort()}>
                Cancel
              </button>
            )}
          </div>
        </div>
      )}

      {outcome && <Alert className="mt-3" type={outcome.tone} showIcon message={outcome.title} description={outcome.detail} />}
      {failure && <Alert className="mt-3" type="error" showIcon message={failure.title} description={failure.detail} />}
    </div>
  )
}
