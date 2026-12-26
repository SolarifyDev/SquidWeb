import { createRef, forwardRef, useImperativeHandle } from 'react'
import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { STEP_EDITOR_MAP } from './registry'
import type { StepEditorHandle, StepEditorProps } from './shared/StepEditorTypes'

const save = vi.fn(async () => true)

vi.mock('./health-check/HealthCheckEditor', () => ({
  HealthCheckEditor: forwardRef<StepEditorHandle, StepEditorProps>(function FakeEditor({ processId }, ref) {
    useImperativeHandle(ref, () => ({ save }))
    return <p>Health check of process {processId}</p>
  }),
}))

// The page's Save button reaches the form through its ref, which has to survive the form being its own download.
it('shows a placeholder while a form downloads, and lets the page save through it afterwards', async () => {
  const Editor = STEP_EDITOR_MAP['Squid.HealthCheck']
  const editor = createRef<StepEditorHandle>()

  render(<Editor ref={editor} step={null} processId={2} spaceId="Spaces-1" stepIndex={null} onSave={vi.fn()} />)

  expect(screen.getByLabelText('Loading step')).toBeInTheDocument()
  expect(await screen.findByText('Health check of process 2')).toBeInTheDocument()
  await expect(editor.current?.save()).resolves.toBe(true)
})
