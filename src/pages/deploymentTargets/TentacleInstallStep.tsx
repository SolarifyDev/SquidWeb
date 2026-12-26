import React, { useMemo, useState } from 'react'
import { StatusChip } from 'components/listPage/ListPage'
import type { GenerateTentacleInstallScriptData, TentacleDownloadItem } from 'pages/apis/machine'
import { ScriptBlock, copyText } from './AddTargetFormParts'
import { normalizeTentacleDownloads, normalizeTentacleInstallScripts, pickTentacleRecommendedScriptTab, readTentacleCommsProbe, registerSnippet } from './addTargetModel'

type InstallView = 'script' | 'download'

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: Array<{ value: T; label: React.ReactNode }>; onChange: (value: T) => void }) {
  return (
    <div className="inline-flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1" role="tablist">
      {options.map((option) => (
        <button key={option.value} type="button" role="tab" aria-selected={value === option.value} onClick={() => onChange(option.value)} className={`rounded-md px-3 py-1 text-[13px] transition-colors ${value === option.value ? 'bg-white font-medium text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>
          {option.label}
        </button>
      ))}
    </div>
  )
}

function DownloadRow({ download }: { download: TentacleDownloadItem }) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 px-4 py-2.5 first:border-t-0">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-[13px] font-medium text-slate-800">
          {download.label || download.fileName}
          {download.isRecommended ? <StatusChip tone="success" dot={false}>Recommended</StatusChip> : null}
        </div>
        <div className="truncate font-mono text-[12px] text-slate-500">{download.fileName}</div>
      </div>
      <a href={download.downloadUrl} target="_blank" rel="noopener noreferrer" className="sq-btn sq-btn-secondary sq-btn-sm">Download</a>
      {download.sha256Url ? <a href={download.sha256Url} target="_blank" rel="noopener noreferrer" className="sq-btn sq-btn-quiet sq-btn-sm">SHA256</a> : null}
    </div>
  )
}

function DownloadList({ downloads, stepped }: { downloads: TentacleDownloadItem[]; stepped: boolean }) {
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200">
      <div className="border-b border-slate-200 bg-slate-50 px-4 py-2">
        <div className="text-[13px] font-medium text-slate-800">{stepped ? 'Step 1: Download the installer' : 'Or download manually'}</div>
        <div className="text-[12px] text-slate-500">Choose a package matching your target architecture.</div>
      </div>
      {downloads.map((download) => <DownloadRow key={download.downloadUrl} download={download} />)}
    </div>
  )
}

function ServerThumbprint({ thumbprint }: { thumbprint: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
      <span className="text-[13px] text-slate-600">Server thumbprint</span>
      <span className="break-all font-mono text-[12px] text-slate-800">{thumbprint || '(unavailable)'}</span>
      <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm ml-auto" disabled={!thumbprint} onClick={() => { void copyText(thumbprint, 'Server thumbprint copied', 'Server thumbprint is unavailable') }}>Copy</button>
    </div>
  )
}

interface TentacleInstallStepProps {
  generated: GenerateTentacleInstallScriptData
  serverThumbprint: string
}

// The generated one-liner (or the download + register path), the comms probe warning and the server thumbprint.
export default function TentacleInstallStep({ generated, serverThumbprint }: TentacleInstallStepProps) {
  const scripts = useMemo(() => normalizeTentacleInstallScripts(generated), [generated])
  const downloads = useMemo(() => normalizeTentacleDownloads(generated), [generated])
  const probe = readTentacleCommsProbe(generated)
  const [tab, setTab] = useState(() => pickTentacleRecommendedScriptTab(generated))
  const [view, setView] = useState<InstallView>('script')

  const active = scripts.find((script) => script.id === tab) ?? null
  const switcher = scripts.length > 0 && downloads.length > 0
  const showScript = !switcher || view === 'script'
  const showDownloads = downloads.length > 0 && (!switcher || view === 'download')
  const snippet = registerSnippet(active?.content ?? '')

  return (
    <div className="space-y-4">
      {switcher ? <Segmented value={view} onChange={setView} options={[{ value: 'script', label: 'Run script' }, { value: 'download', label: 'Download manually' }]} /> : null}
      {showScript && !switcher && scripts.length > 1 ? <Segmented value={tab} onChange={setTab} options={scripts.map((script) => ({ value: script.id, label: <>{script.label}{script.isRecommended ? <span className="ml-1 text-sky-700">· Recommended</span> : null}</> }))} /> : null}
      {showScript && scripts.length === 0 ? <p className="m-0 text-[13px] text-slate-500">No install scripts returned.</p> : null}
      {showScript && active ? <ScriptBlock label={<span className="text-slate-500">{active.operatingSystem || 'Unknown OS'} · {active.scriptType || 'plain'}</span>} script={active.content} onCopy={() => { void copyText(active.content, 'Script copied', 'No script content to copy') }} /> : null}
      {showDownloads ? <DownloadList downloads={downloads} stepped={switcher} /> : null}
      {switcher && view === 'download' && snippet ? <ScriptBlock label="Step 2: After installation, run this command on the target" script={snippet} onCopy={() => { void copyText(snippet, 'Script copied', 'No script content to copy') }} /> : null}
      {probe && !probe.skipped && !probe.reachable ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-800" role="alert">
          <div className="font-medium">The server communications URL could not be reached</div>
          <div className="mt-1">{probe.detail || 'Unable to reach server communications endpoint. Please check network and certificate settings.'}</div>
        </div>
      ) : null}
      <ServerThumbprint thumbprint={serverThumbprint} />
    </div>
  )
}
