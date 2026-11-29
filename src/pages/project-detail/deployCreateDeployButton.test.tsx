import { describe, it, expect, vi } from 'vitest'
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { DeployButton, useDeployShortcut, useDeploySubmit, type DeployOutcome } from './deployCreateDeployButton'

function deferred() {
  let resolve: (outcome: DeployOutcome) => void = () => {}
  const promise = new Promise<DeployOutcome>((done) => { resolve = done })

  return { promise, resolve }
}

describe('DeployButton', () => {
  it('shows the waiting state while deploying', () => {
    render(<DeployButton deploying disabledReason={null} onDeploy={() => {}} />)

    const button = screen.getByRole('button', { name: 'Deploying…' })
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
    expect(button.querySelector('.sq-btn-spinner')).not.toBeNull()
  })

  it('is disabled with the reason as its tooltip', () => {
    render(<DeployButton deploying={false} disabledReason="Select at least one environment" onDeploy={() => {}} />)

    expect(screen.getByRole('button', { name: 'Deploy' })).toBeDisabled()
    expect(screen.getByTitle('Select at least one environment')).toBeInTheDocument()
  })

  it('deploys on click when enabled', () => {
    const onDeploy = vi.fn()
    render(<DeployButton deploying={false} disabledReason={null} onDeploy={onDeploy} />)

    fireEvent.click(screen.getByRole('button', { name: 'Deploy' }))

    expect(onDeploy).toHaveBeenCalledOnce()
  })
})

describe('useDeploySubmit', () => {
  it('ignores a second submit while the first is in flight', async () => {
    const pending = deferred()
    const deploy = vi.fn(() => pending.promise)
    const { result } = renderHook(() => useDeploySubmit(deploy))

    act(() => { void result.current.submit(); void result.current.submit() })

    expect(deploy).toHaveBeenCalledOnce()
    expect(result.current.deploying).toBe(true)

    await act(async () => pending.resolve('stayed'))
  })

  it.each([
    ['stayed', false],
    ['navigated', true],
  ] as const)('after the deploy %s, deploying is %s', async (outcome, expected) => {
    const { result } = renderHook(() => useDeploySubmit(async () => outcome))

    await act(() => result.current.submit())

    expect(result.current.deploying).toBe(expected)
  })

  it('restores the button when the deploy throws', async () => {
    const { result } = renderHook(() => useDeploySubmit(() => Promise.reject(new Error('boom'))))

    await act(() => result.current.submit())

    expect(result.current.deploying).toBe(false)
  })
})

describe('useDeployShortcut', () => {
  it.each([
    [true, { metaKey: true }, 1],
    [true, { ctrlKey: true }, 1],
    [true, {}, 0],
    [false, { metaKey: true }, 0],
  ])('enabled %s with modifiers %j deploys %i time(s)', (enabled, modifiers, expected) => {
    const onDeploy = vi.fn()
    renderHook(() => useDeployShortcut(enabled, onDeploy))

    fireEvent.keyDown(window, { key: 'Enter', ...modifiers })

    expect(onDeploy).toHaveBeenCalledTimes(expected)
  })
})
