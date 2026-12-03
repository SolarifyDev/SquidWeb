import { useRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { DownOutlined } from '@ant-design/icons'
import { Button, Form, type FormInstance } from 'antd'

interface TriggerEditorFormProps<T extends object> {
  form: FormInstance<T>
  initial: T
  title: string
  cancelPath: string
  editing: boolean
  saving: boolean
  saveDisabled: boolean
  onFinish: (values: T) => void
  showSectionControls?: boolean
  sections: { title: string; hint: string; content: ReactNode }[]
  children?: ReactNode
}

export default function TriggerEditorForm<T extends object>({
  form, initial, title, cancelPath, editing, saving, saveDisabled, onFinish, sections, showSectionControls, children,
}: TriggerEditorFormProps<T>) {
  const sectionList = useRef<HTMLDivElement>(null)
  return (
    <Form<T>
      className="mx-auto min-h-full w-full max-w-5xl overflow-hidden rounded-xl border border-slate-200 bg-white"
      form={form}
      layout="vertical"
      initialValues={initial}
      onFinish={onFinish}
      onFinishFailed={({ errorFields }) => {
        const firstError = errorFields[0]
        if (!firstError) return
        const field = form.getFieldInstance(firstError.name)?.nativeElement as HTMLElement | undefined
        const section = field?.closest('details')
        if (section) section.open = true
        form.scrollToField(firstError.name, { focus: true })
      }}
      disabled={saving}
    >
      <div className="border-b border-slate-200 px-4 pt-3 sm:px-6">
        <nav aria-label="Trigger navigation">
          <Link to={cancelPath} className="text-sm font-medium text-squid-blue hover:underline">
            {editing ? 'Trigger details' : 'Choose a type'}
          </Link>
        </nav>
        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
          <h1 className="m-0 min-w-0 break-words text-xl font-semibold text-slate-800">
            {title}
          </h1>
          <Button
            className="ml-auto shrink-0"
            color="green"
            variant="solid"
            htmlType="submit"
            loading={saving}
            disabled={saveDisabled}
          >
            {editing ? 'Save changes' : 'Create Trigger'}
          </Button>
        </div>
      </div>
      <div ref={sectionList} className="w-full space-y-4 p-4 sm:p-6">
        {children}
        {showSectionControls && (
          <div className="flex justify-end gap-1">
            {['Expand all', 'Collapse all'].map((label) => (
              <Button key={label} size="small" type="text" onClick={() => {
                sectionList.current?.querySelectorAll('details').forEach((section) => { section.open = label === 'Expand all' })
              }}>{label}</Button>
            ))}
          </div>
        )}
        {sections.map(({ title, hint, content }) => (
          <details key={title} open className="group overflow-hidden rounded-lg border border-slate-200">
            <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 bg-slate-50 px-4 py-3 text-left hover:bg-slate-100 md:grid-cols-[11rem_minmax(0,1fr)_auto] [&::-webkit-details-marker]:hidden">
              <span className="text-sm font-semibold text-slate-700">{title}</span>
              <span className="col-start-1 row-start-2 text-xs text-slate-500 md:col-start-2 md:row-start-1">{hint}</span>
              <DownOutlined aria-hidden className="col-start-2 row-start-1 -rotate-90 text-slate-400 transition-transform group-open:rotate-0 md:col-start-3" />
            </summary>
            <div className="grid gap-x-4 px-4 py-4 md:grid-cols-[11rem_minmax(0,1fr)]">
              <div className="min-w-0 md:col-start-2 [&_.ant-form-item:last-child]:mb-0">{content}</div>
            </div>
          </details>
        ))}
      </div>
    </Form>
  )
}
