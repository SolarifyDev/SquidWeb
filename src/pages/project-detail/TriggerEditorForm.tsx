import { Fragment, useId, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Link } from 'react-router-dom'
import { InfoCircleOutlined } from '@ant-design/icons'
import { Form, type FormInstance } from 'antd'
import { useSaveShortcut, useUnsavedLeaveWarning } from 'components/ui/useSaveShortcut'
import { useUnsavedChangesGuard } from 'contexts/UnsavedChangesContext'
import { SettingsDetailPanel } from 'pages/settings/components/DetailFormTemplate'
import { ProjectPageHeader } from './ProjectPageHeader'

export interface TriggerEditorSection {
  title: string
  /** Summary shown in the collapsed row. */
  hint: ReactNode
  /** Replaces the collapsed summary while the section is expanded, mirroring Octopus' row copy. */
  expandedHint?: ReactNode
  group?: string
  defaultOpen?: boolean
  content: ReactNode
}

export interface TriggerSectionExpansion {
  isOpen: (title: string) => boolean
  toggle: (title: string) => void
}

interface TriggerEditorFormProps<T extends object> {
  form: FormInstance<T>
  initial: T
  title: string
  cancelPath: string
  /** Breadcrumb label; defaults to the trigger list wording shared by every trigger type. */
  backLabel?: string
  editing: boolean
  saving: boolean
  saveDisabled: boolean
  /** Octopus labels the commit button "Save" for existing triggers. */
  saveLabel?: string
  /** Full-width notice under the page header, e.g. "This trigger is currently disabled". */
  banner?: ReactNode
  /** Octopus keeps Save greyed out until the form has actually changed. */
  requireDirty?: boolean
  /** Current dirty state when the editor tracks both form fields and programmatic edits. */
  dirty?: boolean
  headerActions?: ReactNode
  /** Changes made outside the antd form (for example row selections) that still count as unsaved. */
  extraDirty?: boolean
  onFinish: (values: T) => void
  sections: TriggerEditorSection[]
  children?: ReactNode
  /** Extra sections that participate in Expand all / Collapse all. */
  afterSections?: (expansion: TriggerSectionExpansion) => ReactNode
}

export default function TriggerEditorForm<T extends object>({
  form, initial, title, cancelPath, backLabel, editing, saving, saveDisabled, saveLabel, banner,
  requireDirty = false, dirty: externalDirty, extraDirty = false, headerActions, onFinish, sections, children, afterSections,
}: TriggerEditorFormProps<T>) {
  const formId = useId()
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [afterSectionsOpen, setAfterSectionsOpen] = useState(true)
  const [localDirty, setLocalDirty] = useState(false)
  const dirty = (externalDirty ?? localDirty) || extraDirty
  const submitDisabled = saveDisabled || saving || (requireDirty && !dirty)

  const sectionOpen = (section: TriggerEditorSection) => expanded[section.title] ?? section.defaultOpen ?? true

  const handleExpandChange = (open: boolean) => {
    setExpanded(Object.fromEntries(sections.map((section) => [section.title, open])))
    setAfterSectionsOpen(open)
  }

  useSaveShortcut(!submitDisabled ? () => form.submit() : undefined)
  useUnsavedLeaveWarning(dirty && !saving)
  useUnsavedChangesGuard(dirty && !saving)

  return (
    <div className="flex min-h-full min-w-0 flex-col sq-page-enter">
      <ProjectPageHeader
        breadcrumb={
          <nav aria-label="Breadcrumb" className="text-[13px]">
            <Link to={cancelPath} className="text-[var(--sq-accent-text)] hover:underline">
              {backLabel ?? (editing ? 'Trigger details' : 'Choose a type')}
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
            {sections.length > 0 && (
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
            )}
            <button
              type="submit"
              form={formId}
              title={editing ? 'Save changes (⌘S)' : 'Create Trigger (⌘S)'}
              className="sq-btn sq-btn-primary min-w-[76px]"
              disabled={submitDisabled}
              aria-busy={saving}
            >
              {saving ? <><span className="sq-btn-spinner" aria-hidden />Saving…</> : editing ? (saveLabel ?? 'Save changes') : 'Create Trigger'}
            </button>
            {headerActions}
          </>
        }
      />
      {banner ? (
        <div className="flex items-center gap-2 border-b border-amber-200/90 bg-amber-50 px-6 py-2.5 text-[13px] text-amber-800">
          <InfoCircleOutlined aria-hidden />
          <span>{banner}</span>
        </div>
      ) : null}
      <Form<T>
        id={formId}
        form={form}
        layout="vertical"
        initialValues={initial}
        onValuesChange={externalDirty == null ? () => setLocalDirty(true) : undefined}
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
        {sections.map(({ title: sectionTitle, hint, expandedHint, group, content }, index) => {
          const open = sectionOpen(sections[index])
          const startsGroup = !!group && sections[index - 1]?.group !== group
          return (
            <Fragment key={sectionTitle}>
              {startsGroup && (
                <div className="flex min-h-[39px] items-center border-b border-[var(--sq-border-hairline)] bg-[#fbfaf8] px-6 py-2 text-[13px] font-semibold leading-5 text-[var(--sq-text-primary)]">
                  {group}
                </div>
              )}
              <SettingsDetailPanel
                title={sectionTitle}
                subtitle={open && expandedHint ? expandedHint : hint}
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
            </Fragment>
          )
        })}
      </Form>
      {afterSections?.({
        isOpen: (title) => expanded[title] ?? afterSectionsOpen,
        toggle: (title) => setExpanded((current) => ({ ...current, [title]: !(current[title] ?? afterSectionsOpen) })),
      })}
    </div>
  )
}
