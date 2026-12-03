import { useState } from 'react'
import { Alert, Button, DatePicker, Form, Input, Modal, Radio, Select } from 'antd'
import type { DatePickerProps } from 'antd'
import { API_KEY_KIND_USER, createApiKey, type ApiKeyOwnerSource } from 'pages/apis/apiKey'
import { apiErrorCode, apiErrorMessage, fieldErrorFor, permissionDeniedMessage, readFieldErrors, unmatchedFieldErrors } from 'utils/apiErrors'
import { buildCreateCommand, DEFAULT_EXPIRY_CHOICE, EXPIRY_CHOICES, KEY_KIND_CHOICES, KEY_KIND_NOTE, validateCreateKeyForm, type CreateKeyFormErrors, type ExpiryChoice } from './apiKeyModel'

type PickerValue = DatePickerProps['value']

interface CreateApiKeyDialogProps {
  open: boolean
  source: ApiKeyOwnerSource
  onCancel: () => void
  /** Receives the raw key; the caller shows it once and must not keep it anywhere else. */
  onCreated: (rawKey: string) => void
}

const PURPOSE_HELP = 'Record the purpose of this key so that you can revoke it when no longer required.'
const SERVER_FIELDS = { purpose: ['Purpose'], customDate: ['ExpiresAt', 'ExpiresInDays'] }

function serverFieldErrors(error: unknown): { fields: CreateKeyFormErrors; other: string[] } {
  const all = readFieldErrors(error)
  const fields: CreateKeyFormErrors = {
    purpose: fieldErrorFor(all, ...SERVER_FIELDS.purpose),
    customDate: fieldErrorFor(all, ...SERVER_FIELDS.customDate),
  }
  const other = unmatchedFieldErrors(all, [...SERVER_FIELDS.purpose, ...SERVER_FIELDS.customDate]).map((item) => item.message)

  return { fields, other }
}

function failureText(error: unknown): string {
  if (apiErrorCode(error) === 403) return permissionDeniedMessage(error)

  return apiErrorMessage(error, 'Failed to generate the API key.')
}

export function CreateApiKeyDialog({ open, source, onCancel, onCreated }: CreateApiKeyDialogProps) {
  const [purpose, setPurpose] = useState('')
  const [kind, setKind] = useState(API_KEY_KIND_USER)
  const [expiry, setExpiry] = useState<ExpiryChoice>(DEFAULT_EXPIRY_CHOICE)
  const [customDate, setCustomDate] = useState<PickerValue>(null)
  const [errors, setErrors] = useState<CreateKeyFormErrors>({})
  const [failure, setFailure] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const reset = () => {
    setPurpose('')
    setKind(API_KEY_KIND_USER)
    setExpiry(DEFAULT_EXPIRY_CHOICE)
    setCustomDate(null)
    setErrors({})
    setFailure(null)
  }

  const cancel = () => {
    if (submitting) return
    reset()
    onCancel()
  }

  const showFailure = (error: unknown) => {
    const { fields, other } = serverFieldErrors(error)
    const hasFieldErrors = Boolean(fields.purpose || fields.customDate)

    setErrors(fields)
    setFailure(other.length > 0 ? other.join(' ') : hasFieldErrors ? null : failureText(error))
  }

  const submit = async () => {
    const form = { purpose, kind, expiry, customDate: customDate ? customDate.toDate() : null }
    const invalid = validateCreateKeyForm(form)

    setErrors(invalid)
    setFailure(null)

    if (Object.keys(invalid).length > 0) return

    try {
      setSubmitting(true)
      const created = await createApiKey(source, buildCreateCommand(form))
      reset()
      onCreated(created.apiKey)
    } catch (error) {
      showFailure(error)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={open}
      title="Generate New API Key"
      onCancel={cancel}
      destroyOnHidden
      footer={[
        <Button key="cancel" onClick={cancel} disabled={submitting}>Cancel</Button>,
        <Button key="generate" type="primary" className="!bg-green-700 hover:!bg-green-800 !border-green-700" loading={submitting} onClick={() => void submit()}>
          Generate New
        </Button>,
      ]}
    >
      <p className="mt-1 mb-4 text-sm leading-6 text-slate-600">
        An API key lets a script or tool act as this account without a password. Generate a separate key for each use, so each one can be
        revoked on its own when no longer needed.
      </p>

      {failure ? <Alert className="mb-4" type="error" showIcon message={failure} /> : null}

      <Form layout="vertical" component="div">
        <Form.Item label="Purpose" required validateStatus={errors.purpose ? 'error' : undefined} help={errors.purpose} extra={PURPOSE_HELP}>
          <Input aria-label="Purpose" value={purpose} onChange={(event) => setPurpose(event.target.value)} maxLength={200} autoFocus />
        </Form.Item>

        <Form.Item label="Key type" extra={KEY_KIND_NOTE}>
          <Radio.Group aria-label="Key type" value={kind} onChange={(event) => setKind(event.target.value)} className="grid gap-3">
            {KEY_KIND_CHOICES.map((choice) => (
              <div key={choice.value}>
                <Radio value={choice.value}>{choice.label}</Radio>
                <div className="mt-1 pl-6 text-sm text-slate-600">{choice.description}</div>
              </div>
            ))}
          </Radio.Group>
        </Form.Item>

        <Form.Item label="Set expiry date">
          <Select aria-label="Set expiry date" value={expiry} onChange={(value) => setExpiry(value)} options={EXPIRY_CHOICES} />
        </Form.Item>

        {expiry === 'custom' ? (
          <Form.Item label="Expiry date" required validateStatus={errors.customDate ? 'error' : undefined} help={errors.customDate}>
            <DatePicker
              aria-label="Expiry date"
              className="w-full"
              value={customDate}
              onChange={(value) => setCustomDate(value)}
              disabledDate={(current) => current != null && current.endOf('day').valueOf() <= Date.now()}
            />
          </Form.Item>
        ) : errors.customDate ? (
          <Alert type="error" showIcon message={errors.customDate} />
        ) : null}
      </Form>
    </Modal>
  )
}
