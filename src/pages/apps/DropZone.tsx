import { useRef, useState, type DragEvent } from 'react'
import { CloudUploadOutlined } from '@ant-design/icons'
import { filesFromDirectoryInput, readDrop, type DroppedContent } from 'pages/packages/dropEntries'
import { folderNameOf } from 'pages/packages/packFolder'
import { isSupportedArchiveName } from 'pages/packages/packageUi'

const directoryInputProps = { webkitdirectory: '', directory: '' } as Record<string, string>

export const WRONG_FILE = 'Drop one folder, one .zip or .tar.gz file, or a single .html page.'

/** One page on its own is a website of one page, whatever the file is called. */
function asProject(content: DroppedContent): DroppedContent {
  if (content.kind !== 'archive' || !/\.html?$/i.test(content.file.name)) return content

  const name = content.file.name.replace(/\.html?$/i, '')

  return { kind: 'folder', name, files: [{ path: `${name}/index.html`, file: content.file }] }
}

interface DropZoneProps {
  onChosen: (content: DroppedContent) => void
  compact?: boolean
}

/** Takes one project: a folder or an archive, dropped or chosen. */
export function DropZone({ onChosen, compact = false }: DropZoneProps) {
  const fileInput = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const choose = (chosen: DroppedContent) => {
    const content = asProject(chosen)
    const fits = content.kind === 'archive' ? isSupportedArchiveName(content.file.name) : content.files.length > 0

    setError(fits ? null : content.kind === 'archive' ? WRONG_FILE : 'That folder has no files in it.')
    if (fits) onChosen(content)
  }

  const drop = async (event: DragEvent) => {
    event.preventDefault()
    setOver(false)
    setReading(true)

    try {
      choose(await readDrop(event.dataTransfer.items))
    } catch {
      setError(WRONG_FILE)
    } finally {
      setReading(false)
    }
  }

  return (
    <div>
      <div
        data-testid="app-drop-zone"
        className={`apps-drop ${over ? 'is-over' : ''} ${compact ? 'is-compact' : ''}`}
        onDragOver={(event) => { event.preventDefault(); setOver(true) }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => void drop(event)}
      >
        <span className="apps-drop-icon" aria-hidden><CloudUploadOutlined /></span>
        <strong>{reading ? 'Reading your files…' : 'Drop your project here'}</strong>
        <span className="apps-muted">A folder, a .zip or .tar.gz file, or a single .html page. A folder needs a Dockerfile, the package.json of a Node project, or an index.html for a ready-made website.</span>
        <span className="mt-4 flex flex-wrap justify-center gap-2">
          <button type="button" className="sq-btn sq-btn-primary" disabled={reading} onClick={() => folderInput.current?.click()}>Choose a folder</button>
          <button type="button" className="sq-btn sq-btn-neutral" disabled={reading} onClick={() => fileInput.current?.click()}>Choose a file</button>
        </span>
      </div>
      {error ? <p role="alert" className="apps-error">{error}</p> : null}
      <input
        ref={fileInput}
        data-testid="app-file-input"
        type="file"
        accept=".zip,.tar.gz,.tgz,.html,.htm"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) choose({ kind: 'archive', file })
          event.target.value = ''
        }}
      />
      <input
        ref={folderInput}
        data-testid="app-folder-input"
        type="file"
        hidden
        {...directoryInputProps}
        onChange={(event) => {
          const files = event.target.files ? filesFromDirectoryInput(event.target.files) : []
          if (files.length > 0) choose({ kind: 'folder', name: folderNameOf(files[0].path), files })
          event.target.value = ''
        }}
      />
    </div>
  )
}
