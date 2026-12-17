import { useId, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Link } from 'react-router-dom'
import { Form, type FormInstance } from 'antd'
import { useSaveShortcut, useUnsavedLeaveWarning } from 'components/ui/useSaveShortcut'
import { useUnsavedChangesGuard } from 'contexts/UnsavedChangesContext'
import { SettingsDetailPanel } from 'pages/settings/components/DetailFormTemplate'
import { ProjectPageHeader } from './ProjectPageHeader'

interface TriggerEditorFormProps<T extends object> {
  form: FormInstance<T>
  initial: T
  title: string
  cancelPath: string
  editing: boolean
  saving: boolean
  saveDisabled: boolean
  /** Changes made outside the antd form (for example row selections) that still count as unsaved. */
  extraDirty?: boolean
  onFinish: (values: T) => void
  sections: { title: string; hint: string; defaultOpen?: boolean; content: ReactNode }[]
  children?: ReactNode
}

export default function TriggerEditorForm<T extends object>({
  form, initial, title, cancelPath, editing, saving, saveDisabled, extraDirty = false, onFinish, sections, children,
}: TriggerEditorFormProps<T>) {
  const formId = useId()
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [formDirty, setFormDirty] = useState(false)
  const dirty = formDirty || extraDirty

  const handleExpandChange = (open: boolean) => {
    setExpanded(Object.fromEntries(sections.map((section) => [section.title, open])))
  }

  useSaveShortcut(!saveDisabled && !saving ? () => form.submit() : undefined)
  useUnsavedLeaveWarning(dirty && !saving)
  useUnsavedChangesGuard(dirty && !saving)

  return (
    <div className="flex min-h-full flex-col sq-page-enter">
      <ProjectPageHeader
        breadcrumb={
          <nav aria-label="Breadcrumb" className="text-[13px]">
            <Link to={cancelPath} className="text-[var(--sq-accent-text)] hover:underline">
              {editing ? 'Trigger details' : 'Choose a type'}
            </Link>
          </nav>
        }
        title={title}
        badge={
          dirty ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/90 bg-amber-50 px-2.5 py-0.5 text-[11.5px] font-medium text-amber-700 animate-fade-in">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              Unsaved
            </span>
          ) : null
        }
        actions={
          <>
            <div className="mr-1 inline-flex items-center rounded-lg border border-[var(--sq-border-hairline)] bg-[var(--sq-bg-subtle)] p-0.5">
              <button
                type="button"
                className="cursor-pointer rounded-[6px] border-0 bg-transparent px-2.5 py-1 text-[11.5px] font-medium text-[var(--sq-text-secondary)] transition-colors hover:bg-[var(--sq-bg-surface)] hover:text-[var(--sq-text-primary)]"
                onClick={() => handleExpandChange(true)}
              >
                Expand all
              </button>
              <span className="h-3 w-px bg-[var(--sq-border-hairline)]" aria-hidden />
              <button
                type="button"
                className="cursor-pointer rounded-[6px] border-0 bg-transparent px-2.5 py-1 text-[11.5px] font-medium text-[var(--sq-text-secondary)] transition-colors hover:bg-[var(--sq-bg-surface)] hover:text-[var(--sq-text-primary)]"
                onClick={() => handleExpandChange(false)}
              >
                Collapse all
              </button>
            </div>
            <button
              type="submit"
              form={formId}
              title={editing ? 'Save changes (⌘S)' : 'Create Trigger (⌘S)'}
              className="sq-btn sq-btn-primary min-w-[76px]"
              disabled={saveDisabled || saving}
              aria-busy={saving}
            >
              {saving ? <><span className="sq-btn-spinner" aria-hidden />Saving…</> : editing ? 'Save changes' : 'Create Trigger'}
            </button>
          </>
        }
      />
      <Form<T>
        id={formId}
        form={form}
        layout="vertical"
        initialValues={initial}
        onValuesChange={() => setFormDirty(true)}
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
        {sections.map(({ title: sectionTitle, hint, defaultOpen = true, content }, index) => {
          const open = expanded[sectionTitle] ?? defaultOpen
          return (
            <SettingsDetailPanel
              key={sectionTitle}
              title={sectionTitle}
              subtitle={hint}
              isOpen={open}
              onToggle={() => setExpanded((prev) => ({ ...prev, [sectionTitle]: !open }))}
              hasBorder={index < sections.length - 1}
            >
              <div
                data-trigger-section={sectionTitle}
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
