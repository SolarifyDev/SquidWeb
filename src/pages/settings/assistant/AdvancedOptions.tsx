import { useId, type ReactNode } from 'react'
import { Button, Collapse, Input, InputNumber } from 'antd'
import { RightOutlined } from '@ant-design/icons'
import type { AssistantModelOptionDescriptor } from 'pages/apis/assistantModel'
import { changedCount, isEditableKind, JSON_OBJECT_EXAMPLE, type OptionDraft } from './assistantOptions'

const PANEL_KEY = 'advanced'

interface AdvancedOptionsProps {
  descriptors: AssistantModelOptionDescriptor[]
  open: boolean
  onOpenChange: (open: boolean) => void
  draftFor: (descriptor: AssistantModelOptionDescriptor) => OptionDraft
  onChange: (descriptor: AssistantModelOptionDescriptor, draft: OptionDraft) => void
  onBlur: (descriptor: AssistantModelOptionDescriptor) => void
  onReset: () => void
  errors: Record<string, string>
  disabled?: boolean
}

function readOnlyText(draft: OptionDraft) {
  if (draft == null) return ''

  return typeof draft === 'string' ? draft : JSON.stringify(draft)
}

interface FieldProps {
  descriptor: AssistantModelOptionDescriptor
  draft: OptionDraft
  error?: string
  disabled?: boolean
  onChange: (draft: OptionDraft) => void
  onBlur: () => void
}

function OptionField({ descriptor, draft, error, disabled, onChange, onBlur }: FieldProps) {
  const id = useId()
  const helpId = `${id}-help`
  const errorId = `${id}-error`
  const describedBy = [descriptor.helpText ? helpId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined
  const aria = { 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined }
  const status = error ? 'error' : undefined
  const editable = isEditableKind(descriptor.kind)

  const control = (): ReactNode => {
    if (descriptor.kind === 'Integer') {
      return <InputNumber id={id} {...aria} className="w-full" controls={false} value={typeof draft === 'number' ? draft : null} placeholder={descriptor.defaultText ?? undefined} status={status} disabled={disabled} onChange={(next) => onChange(next)} onBlur={onBlur} />
    }
    if (descriptor.kind === 'JsonObject') {
      return <Input.TextArea id={id} {...aria} className="font-mono" autoSize={{ minRows: 3, maxRows: 10 }} spellCheck={false} value={typeof draft === 'string' ? draft : ''} placeholder={descriptor.defaultText ?? undefined} status={status} disabled={disabled} onChange={(event) => onChange(event.target.value)} onBlur={onBlur} />
    }

    return <Input id={id} {...aria} readOnly className="font-mono" value={readOnlyText(draft)} />
  }

  return (
    <div className={descriptor.kind === 'Integer' ? '' : 'sm:col-span-2'}>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-[var(--sq-text-primary)]">{descriptor.label}</label>
      {control()}
      {descriptor.helpText ? <div id={helpId} className="mt-1 text-xs text-[var(--sq-text-tertiary)]">{descriptor.helpText}</div> : null}
      {editable && descriptor.defaultText ? <div className="mt-0.5 text-xs text-[var(--sq-text-tertiary)]">{`Empty uses the default: ${descriptor.defaultText}`}</div> : null}
      {descriptor.kind === 'JsonObject' ? <div className="mt-0.5 text-xs text-[var(--sq-text-tertiary)]">Example: <code className="font-mono text-[var(--sq-text-secondary)]">{JSON_OBJECT_EXAMPLE}</code></div> : null}
      {!editable ? <div className="mt-0.5 text-xs text-[var(--sq-warning)]">This version of the page cannot edit this setting. It is shown as the server sent it and kept when you save.</div> : null}
      {error ? <div id={errorId} role="alert" className="mt-1 text-xs text-[var(--sq-danger)]">{error}</div> : null}
    </div>
  )
}

/** The optional settings of the assistant, drawn from the descriptors the server sends: collapsed, with how many differ from the defaults in the header. */
export default function AdvancedOptions({ descriptors, open, onOpenChange, draftFor, onChange, onBlur, onReset, errors, disabled }: AdvancedOptionsProps) {
  const changed = changedCount(descriptors, draftFor)
  const header = changed > 0 ? `Advanced · ${changed} changed` : 'Advanced'

  const body = (
    <div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {descriptors.map((descriptor) => (
          <OptionField key={descriptor.key} descriptor={descriptor} draft={draftFor(descriptor)} error={errors[descriptor.key]} disabled={disabled} onChange={(draft) => onChange(descriptor, draft)} onBlur={() => onBlur(descriptor)} />
        ))}
      </div>
      <div className="mt-4">
        <Button size="small" onClick={onReset} disabled={disabled || changed === 0}>Reset to defaults</Button>
      </div>
    </div>
  )

  return (
    <Collapse
      className="mb-4"
      size="small"
      activeKey={open ? [PANEL_KEY] : []}
      expandIcon={({ isActive }) => <RightOutlined aria-hidden rotate={isActive ? 90 : 0} />}
      onChange={(keys) => onOpenChange((Array.isArray(keys) ? keys : [keys]).includes(PANEL_KEY))}
      items={[{ key: PANEL_KEY, label: header, children: body }]}
    />
  )
}
