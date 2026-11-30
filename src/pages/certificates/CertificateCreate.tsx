import React, { useRef, useState } from 'react'
import { Input, Radio, Select, message } from 'antd'
import { CloudUploadOutlined, SafetyCertificateOutlined } from '@ant-design/icons'
import PageContainer from 'components/PageContainer'
import { DetailHeader } from 'components/listPage/ListPage'
import { isDirty } from 'components/listPage/listModel'
import { CollapsibleSection } from 'pages/project-detail/step-editors/shared/CollapsibleSection'
import { SectionGroup } from 'pages/project-detail/step-editors/shared/SectionGroup'
import { createCertificate, type CertificateDto } from 'pages/apis/certificate'
import type { EnvironmentDto } from 'pages/apis/environment'
import { apiErrorMessage } from 'utils/apiErrors'
import { DATA_MODE_LABELS, KEY_ALGORITHMS, buildCreateCommand, bytesToBase64, draftErrors, emptyDraft, environmentSummary, type CertificateDataMode, type CertificateDraft, type DraftErrors } from './certificatesModel'

interface CertificateCreateProps {
  backTo: string
  spaceId: number
  environments: EnvironmentDto[]
  onCreated: (certificate: CertificateDto) => void
}

function FieldError({ error }: { error?: string }) {
  return error ? <div className="mt-1 text-xs text-red-600" role="alert">{error}</div> : null
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <label className="mb-1 block text-[13px] font-medium text-slate-700">{children}</label>
}

// Click or drop a certificate file; shows the chosen file name once read.
function UploadArea({ fileName, onFile }: { fileName: string; onFile: (file: File) => void }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault()
    setDragging(false)
    const file = event.dataTransfer.files?.[0]
    if (file) onFile(file)
  }

  return (
    <div role="button" tabIndex={0} aria-label="Choose certificate file" onClick={() => inputRef.current?.click()} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') inputRef.current?.click() }} onDragOver={(event) => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={onDrop} className={`flex cursor-pointer flex-col items-center rounded-lg border border-dashed px-4 py-5 text-center transition-colors ${dragging ? 'border-squid-blue bg-sky-50' : 'border-slate-300 hover:border-slate-400'}`}>
      <CloudUploadOutlined className="text-[22px] text-slate-400" />
      <div className="mt-1 text-[13px] text-slate-700">{fileName || 'Drop a file here, or click to choose'}</div>
      <div className="text-xs text-slate-400">.pfx, .p12, .cer, .crt or .pem</div>
      <input ref={inputRef} type="file" className="hidden" accept=".pfx,.p12,.cer,.crt,.pem" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) onFile(file) }} />
    </div>
  )
}

function DataModeFields({ draft, update }: { draft: CertificateDraft; update: (patch: Partial<CertificateDraft>) => void }) {
  const onFile = async (file: File) => update({ fileName: file.name, fileBase64: bytesToBase64(new Uint8Array(await file.arrayBuffer())) })

  if (draft.dataMode === 'upload-file') {
    return (
      <div className="space-y-3">
        <UploadArea fileName={draft.fileName} onFile={(file) => void onFile(file)} />
        <div><FieldLabel>Password</FieldLabel><Input.Password aria-label="Password" autoComplete="new-password" placeholder="Only if the file is password protected" value={draft.password} onChange={(event) => update({ password: event.target.value })} /></div>
      </div>
    )
  }

  if (draft.dataMode === 'paste-text') {
    return (
      <div className="space-y-3">
        <Input.TextArea aria-label="Certificate text" autoSize={{ minRows: 3, maxRows: 12 }} placeholder="Base64 or PEM (-----BEGIN CERTIFICATE-----)" value={draft.certificateText} onChange={(event) => update({ certificateText: event.target.value })} />
        <div><FieldLabel>Password</FieldLabel><Input.Password aria-label="Password" autoComplete="new-password" placeholder="Optional" value={draft.password} onChange={(event) => update({ password: event.target.value })} /></div>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div><FieldLabel>Common name</FieldLabel><Input aria-label="Common name" placeholder="A domain name (FQDN) or a person's name" value={draft.selfSignedCommonName} onChange={(event) => update({ selfSignedCommonName: event.target.value })} /></div>
      <div>
        <FieldLabel>Key algorithm</FieldLabel>
        <Select aria-label="Key algorithm" className="w-full" value={draft.selfSignedKeyAlgorithm} onChange={(selfSignedKeyAlgorithm) => update({ selfSignedKeyAlgorithm })} options={KEY_ALGORITHMS.map((value) => ({ value, label: value }))} />
        <div className="mt-1 text-xs text-slate-400">P-256 and P-384 work with the widest range of browsers and servers. Valid for 365 days.</div>
      </div>
    </div>
  )
}

function dataSummary(draft: CertificateDraft): string {
  if (draft.dataMode === 'upload-file') return draft.fileName || 'No file chosen'
  if (draft.dataMode === 'paste-text') return draft.certificateText.trim() ? 'Pasted text' : 'Nothing pasted yet'

  return draft.selfSignedCommonName.trim() ? `Self-signed for ${draft.selfSignedCommonName.trim()}` : 'Self-signed'
}

function CertificateSections({ draft, update, errors, environments }: { draft: CertificateDraft; update: (patch: Partial<CertificateDraft>) => void; errors: DraftErrors; environments: EnvironmentDto[] }) {
  const names = new Map(environments.map((environment) => [environment.id, environment.name]))

  return (
    <div className="space-y-4">
      <SectionGroup title="Certificate">
        <CollapsibleSection title="Name" subtitle="A short, memorable, unique name for this certificate." summary={draft.name || 'Not set'} defaultOpen>
          <Input aria-label="Name" placeholder="Certificate name" value={draft.name} onChange={(event) => update({ name: event.target.value })} status={errors.name ? 'error' : undefined} />
          <FieldError error={errors.name} />
        </CollapsibleSection>
        <CollapsibleSection title="Notes" subtitle="Where this certificate is used, who owns it, when to renew it." summary={draft.notes || 'No notes'} defaultOpen>
          <Input.TextArea aria-label="Notes" autoSize={{ minRows: 2, maxRows: 8 }} placeholder="Optional" value={draft.notes} onChange={(event) => update({ notes: event.target.value })} />
        </CollapsibleSection>
        <CollapsibleSection title="Certificate Data" subtitle="Upload a file, paste the certificate, or have Squid create a self-signed one." summary={dataSummary(draft)} defaultOpen>
          <Radio.Group value={draft.dataMode} onChange={(event) => update({ dataMode: event.target.value as CertificateDataMode })} className="mb-3 flex flex-wrap gap-x-4 gap-y-1">
            {(Object.keys(DATA_MODE_LABELS) as CertificateDataMode[]).map((mode) => <Radio key={mode} value={mode}>{DATA_MODE_LABELS[mode]}</Radio>)}
          </Radio.Group>
          <DataModeFields draft={draft} update={update} />
          <FieldError error={errors.data} />
        </CollapsibleSection>
      </SectionGroup>

      <SectionGroup title="Restrictions">
        <CollapsibleSection title="Environments" subtitle="Limit which environments can use this certificate. Recommended for production certificates." summary={environmentSummary(draft.environmentIds, names)} defaultOpen>
          <Select mode="multiple" aria-label="Environments" className="w-full" placeholder="Any environment" value={draft.environmentIds} onChange={(environmentIds: number[]) => update({ environmentIds })} options={environments.map((environment) => ({ value: environment.id, label: environment.name }))} />
        </CollapsibleSection>
      </SectionGroup>
    </div>
  )
}

export default function CertificateCreate({ backTo, spaceId, environments, onCreated }: CertificateCreateProps) {
  const [initial] = useState(emptyDraft)
  const [draft, setDraft] = useState<CertificateDraft>(initial)
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)

  // Errors show after the first save attempt, then follow the input as it is fixed.
  const errors: DraftErrors = attempted ? draftErrors(draft) : {}
  const update = (patch: Partial<CertificateDraft>) => setDraft((prev) => ({ ...prev, ...patch }))

  const handleSave = async () => {
    setAttempted(true)
    if (Object.keys(draftErrors(draft)).length > 0) return

    setSaving(true)
    try {
      onCreated(await createCertificate(buildCreateCommand(draft, spaceId)))
      message.success('Certificate added')
    } catch (error) {
      message.error(apiErrorMessage(error, 'The certificate could not be added'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <PageContainer>
      <DetailHeader backTo={backTo} backLabel="Certificates" icon={<SafetyCertificateOutlined />} title="Add Certificate" dirty={isDirty(initial, draft)} saving={saving} onSave={() => void handleSave()} />
      <CertificateSections draft={draft} update={update} errors={errors} environments={environments} />
    </PageContainer>
  )
}
