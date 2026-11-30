import React, { useRef, useState } from 'react'
import { Input, message } from 'antd'
import { UploadOutlined } from '@ant-design/icons'
import type { DeploymentAccountDto } from 'pages/apis/deploymentAccount'
import { CollapsibleSection } from 'pages/project-detail/step-editors/shared/CollapsibleSection'
import { fieldErrorFor, type ApiFieldError } from 'utils/apiErrors'
import { credentialFieldPath, credentialFieldsFor, secretIsStored, type CredentialField, type CredentialValues } from './accountCredentials'
import { FIELD_HELP, KEY_FILE_UPLOADS, credentialRowSummary, readKeyFile } from './accountFormModel'
import { FieldError } from './AccountSections'

interface AccountCredentialsEditorProps {
  accountType: number
  values: CredentialValues
  onChange: (key: string, value: string) => void
  fieldErrors?: ApiFieldError[]
  /** The stored account when editing; without it the editor is a blank create form with every row open. */
  account?: Pick<DeploymentAccountDto, 'credentials'>
  cleared?: ReadonlySet<string>
  onToggleClear?: (key: string) => void
}

/**
 * One section row per credential field of the account type. Editing a saved account shows a stored secret masked with
 * "Change" (type a replacement) and "Clear" (empty it on save); left alone it keeps the stored value.
 */
export default function AccountCredentialsEditor({ accountType, values, onChange, fieldErrors = [], account, cleared = new Set(), onToggleClear }: AccountCredentialsEditorProps) {
  const fields = credentialFieldsFor(accountType)

  if (fields.length === 0) return <div className="text-sm text-slate-500">This account type has no credentials that can be edited here.</div>

  return (
    <>
      {fields.map((field) => (
        <CredentialRow
          key={field.key}
          field={field}
          value={values[field.key] ?? ''}
          onChange={(next) => onChange(field.key, next)}
          error={fieldErrorFor(fieldErrors, credentialFieldPath(field.key))}
          stored={!!account && secretIsStored(field, account)}
          editing={!!account}
          cleared={cleared.has(field.key)}
          onToggleClear={onToggleClear ? () => onToggleClear(field.key) : undefined}
        />
      ))}
    </>
  )
}

interface CredentialRowProps {
  field: CredentialField
  value: string
  onChange: (value: string) => void
  error?: string
  stored: boolean
  editing: boolean
  cleared: boolean
  onToggleClear?: () => void
}

function CredentialRow({ field, value, onChange, error, stored, editing, cleared, onToggleClear }: CredentialRowProps) {
  return (
    <CollapsibleSection key={error ? 'error' : 'ok'} title={field.label} subtitle={FIELD_HELP[field.key]} summary={credentialRowSummary(field, value, { stored, cleared })} defaultOpen={!editing || !!error}>
      {field.secret
        ? <SecretField field={field} value={value} onChange={onChange} stored={stored} cleared={cleared} onToggleClear={onToggleClear} />
        : <Input aria-label={field.label} autoComplete="off" placeholder={field.placeholder ?? field.label} value={value} onChange={(event) => onChange(event.target.value)} status={error ? 'error' : undefined} />}
      <FieldError error={error} />
    </CollapsibleSection>
  )
}

interface SecretFieldProps {
  field: CredentialField
  value: string
  onChange: (value: string) => void
  stored: boolean
  cleared: boolean
  onToggleClear?: () => void
}

function SecretField({ field, value, onChange, stored, cleared, onToggleClear }: SecretFieldProps) {
  const [changing, setChanging] = useState(false)

  if (cleared) return <ClearedSecret onUndo={onToggleClear} />

  if (stored && !changing && !value) return <MaskedSecret field={field} onChange={() => setChanging(true)} onClear={onToggleClear} />

  const keepCurrent = () => { onChange(''); setChanging(false) }

  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1"><SecretInput field={field} value={value} onChange={onChange} placeholder={stored ? 'Enter a new value' : (field.placeholder ?? field.label)} autoFocus={stored} /></div>
      {KEY_FILE_UPLOADS[field.key] ? <UploadKeyFileButton field={field} onLoaded={onChange} /> : null}
      {stored ? <button type="button" className="sq-btn sq-btn-quiet" onClick={keepCurrent}>Keep current</button> : null}
    </div>
  )
}

function SecretInput({ field, value, onChange, placeholder, autoFocus }: { field: CredentialField; value: string; onChange: (value: string) => void; placeholder: string; autoFocus: boolean }) {
  if (field.multiline) return <Input.TextArea aria-label={field.label} autoFocus={autoFocus} autoSize={{ minRows: 2, maxRows: 10 }} placeholder={placeholder} value={value} onChange={(event) => onChange(event.target.value)} />

  return <Input.Password aria-label={field.label} autoFocus={autoFocus} autoComplete="new-password" placeholder={placeholder} value={value} onChange={(event) => onChange(event.target.value)} />
}

function MaskedSecret({ field, onChange, onClear }: { field: CredentialField; onChange: () => void; onClear?: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <span className="flex-1 font-mono text-[13px] tracking-[0.2em] text-slate-500" aria-label={`${field.label} is set`}>••••••••</span>
      <button type="button" className="sq-btn sq-btn-secondary sq-btn-sm" aria-label={`Change ${field.label}`} onClick={onChange}>Change</button>
      {onClear ? <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" aria-label={`Clear ${field.label}`} onClick={onClear}>Clear</button> : null}
    </div>
  )
}

function ClearedSecret({ onUndo }: { onUndo?: () => void }) {
  return (
    <div className="flex items-center gap-3 text-[13px] text-slate-600">
      <span>Will be cleared when you save.</span>
      <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={onUndo}>Undo</button>
    </div>
  )
}

// Reads a key file into the field; a JSON key must parse. Errors stay readable as a toast next to the action.
function UploadKeyFileButton({ field, onLoaded }: { field: CredentialField; onLoaded: (value: string) => void }) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const upload = KEY_FILE_UPLOADS[field.key]

  const onFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    const result = readKeyFile(await file.text(), upload)

    if (result.error) message.error(result.error)
    else onLoaded(result.value ?? '')
  }

  return (
    <>
      <button type="button" className="sq-btn sq-btn-neutral" aria-label={`Upload ${field.label}`} onClick={() => inputRef.current?.click()}><UploadOutlined />Upload</button>
      <input ref={inputRef} type="file" accept={upload.accept} className="hidden" onChange={(event) => void onFile(event)} />
    </>
  )
}
