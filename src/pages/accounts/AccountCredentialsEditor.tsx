import React from 'react'
import { Button, Input } from 'antd'
import type { DeploymentAccountDto } from 'pages/apis/deploymentAccount'
import { fieldErrorFor, type ApiFieldError } from 'utils/apiErrors'
import { credentialFieldPath, credentialFieldsFor, secretIsStored, type CredentialField, type CredentialValues } from './accountCredentials'

export const SECRET_KEEP_PLACEHOLDER = 'Unchanged — leave blank to keep'

interface AccountCredentialsEditorProps {
  accountType: number
  values: CredentialValues
  onChange: (key: string, value: string) => void
  fieldErrors?: ApiFieldError[]
  /** The stored account when editing; without it the editor is a blank create form. */
  account?: Pick<DeploymentAccountDto, 'credentials'>
  cleared?: ReadonlySet<string>
  onToggleClear?: (key: string) => void
}

function SecretInput({ field, value, onChange, stored, cleared, onToggleClear }: { field: CredentialField; value: string; onChange: (value: string) => void; stored: boolean; cleared: boolean; onToggleClear?: () => void }) {
  if (cleared) {
    return (
      <div className="flex items-center gap-3 text-sm text-gray-600">
        <span>Will be cleared when you save.</span>
        <Button size="small" type="link" className="!p-0" onClick={onToggleClear}>Undo</Button>
      </div>
    )
  }

  const placeholder = stored ? SECRET_KEEP_PLACEHOLDER : (field.placeholder ?? field.label)
  const input = field.multiline
    ? <Input.TextArea aria-label={field.label} autoSize={{ minRows: 2, maxRows: 10 }} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
    : <Input.Password aria-label={field.label} autoComplete="new-password" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />

  return (
    <div className="flex items-start gap-2">
      <div className="flex-1">{input}</div>
      {stored && onToggleClear && (
        <Button aria-label={`Clear ${field.label}`} onClick={onToggleClear}>Clear</Button>
      )}
    </div>
  )
}

/**
 * The credential inputs of one account type. Editing a saved account starts every secret empty: left blank it keeps the
 * stored value, typed it replaces it, and "Clear" empties it on save.
 */
export default function AccountCredentialsEditor({ accountType, values, onChange, fieldErrors = [], account, cleared = new Set(), onToggleClear }: AccountCredentialsEditorProps) {
  const fields = credentialFieldsFor(accountType)

  if (fields.length === 0) return <div className="text-sm text-gray-500">This account type has no credentials that can be edited here.</div>

  return (
    <div className="space-y-4 max-w-[600px]">
      {fields.map((field) => {
        const error = fieldErrorFor(fieldErrors, credentialFieldPath(field.key))
        const value = values[field.key] ?? ''

        return (
          <div key={field.key}>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              {field.label}{field.required ? '' : <span className="text-gray-400 font-normal"> (optional)</span>}
            </label>
            {field.secret ? (
              <SecretInput
                field={field}
                value={value}
                onChange={(next) => onChange(field.key, next)}
                stored={!!account && secretIsStored(field, account)}
                cleared={cleared.has(field.key)}
                onToggleClear={onToggleClear ? () => onToggleClear(field.key) : undefined}
              />
            ) : (
              <Input aria-label={field.label} autoComplete="off" placeholder={field.placeholder ?? field.label} value={value} onChange={(e) => onChange(field.key, e.target.value)} status={error ? 'error' : undefined} />
            )}
            {error && <div className="text-xs text-red-600 mt-1" role="alert">{error}</div>}
          </div>
        )
      })}
    </div>
  )
}
