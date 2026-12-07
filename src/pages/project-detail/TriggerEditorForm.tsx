import { useId, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Form, type FormInstance } from 'antd'
import { SettingsDetailFormHeader, SettingsDetailPanel } from 'pages/settings/components/DetailFormTemplate'

interface TriggerEditorFormProps<T extends object> {
  form: FormInstance<T>
  initial: T
  title: string
  cancelPath: string
  editing: boolean
  saving: boolean
  saveDisabled: boolean
  onFinish: (values: T) => void
  sections: { title: string; hint: string; defaultOpen?: boolean; content: ReactNode }[]
  children?: ReactNode
}

export default function TriggerEditorForm<T extends object>({
  form, initial, title, cancelPath, editing, saving, saveDisabled, onFinish, sections, children,
}: TriggerEditorFormProps<T>) {
  const formId = useId()
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})

  return (
    <div className="flex min-h-full flex-col sq-page-enter">
      <SettingsDetailFormHeader
        title={title}
        backTo={cancelPath}
        backLabel={editing ? 'Trigger details' : 'Choose a type'}
        onExpandChange={(open) => setExpanded(Object.fromEntries(sections.map((section) => [section.title, open])))}
        saveButton={
          <button
            type="submit"
            form={formId}
            className="sq-btn sq-btn-primary min-w-[76px]"
            disabled={saveDisabled || saving}
            aria-busy={saving}
          >
            {saving ? <><span className="sq-btn-spinner" aria-hidden />Saving…</> : editing ? 'Save changes' : 'Create Trigger'}
          </button>
        }
      />
      <Form<T>
        id={formId}
        form={form}
        layout="vertical"
        initialValues={initial}
        onFinish={onFinish}
        onFinishFailed={({ errorFields }) => {
          const firstError = errorFields[0]
          if (!firstError) return
          const instance = form.getFieldInstance(firstError.name)
          const field: HTMLElement | null = instance?.nativeElement ?? document.getElementById(firstError.name.join('_'))
          const section = field?.closest<HTMLElement>('[data-trigger-section]')?.dataset.triggerSection
          if (section) flushSync(() => setExpanded((prev) => ({ ...prev, [section]: true })))
          form.scrollToField(firstError.name, { focus: true })
        }}
        disabled={saving}
      >
        <div className="space-y-3 px-6 py-4 empty:hidden">{children}</div>
        {sections.map(({ title, hint, defaultOpen = true, content }, index) => {
          const open = expanded[title] ?? defaultOpen
          return (
            <SettingsDetailPanel
              key={title}
              title={title}
              subtitle={hint}
              isOpen={open}
              onToggle={() => setExpanded((prev) => ({ ...prev, [title]: !open }))}
              hasBorder={index < sections.length - 1}
            >
              <div
                data-trigger-section={title}
                ref={(node) => { if (node) node.inert = !open }}
                className="max-w-[640px] [&>.ant-form-item:last-child]:mb-0 [&_.ant-select]:max-w-[420px]"
              >
                {content}
              </div>
            </SettingsDetailPanel>
          )
        })}
      </Form>
    </div>
  )
}
