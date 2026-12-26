import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { lazyDialog } from './lazyDialog'

function Dialog({ open, title }: { open: boolean; title: string }) {
  return <div role="dialog" hidden={!open}>{title}</div>
}

it('loads its code the first time it opens, and stays mounted afterwards so that closing still animates', async () => {
  const load = vi.fn(async () => Dialog)
  const LazyDialog = lazyDialog(load)
  const { rerender } = render(<LazyDialog open={false} title="New project" />)

  expect(load).not.toHaveBeenCalled()

  rerender(<LazyDialog open title="New project" />)
  expect(await screen.findByRole('dialog')).toHaveTextContent('New project')

  rerender(<LazyDialog open={false} title="New project" />)
  expect(screen.getByRole('dialog', { hidden: true })).not.toBeVisible()

  rerender(<LazyDialog open title="New project" />)
  expect(screen.getByRole('dialog')).toBeVisible()
  expect(load).toHaveBeenCalledTimes(1)
})
