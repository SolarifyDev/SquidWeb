import React from 'react'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import UpgradeEventsTab from './UpgradeEventsTab'

const show = (...kinds: string[]) => render(
  <UpgradeEventsTab machineName="web-1" events={kinds.map((kind, i) => ({ timestamp: `2026-12-23T00:08:0${i}Z`, phase: 'B', kind, message: `line ${kind}` }))} loading={false} active stalled={false} error={null} legacyFallback={false} targetVersion="1.9.15" pollIntervalMs={3000} lastPolledAt={null} pollCount={1} live />,
)

describe('UpgradeEventsTab while an upgrade runs', () => {
  it.each(['healthz-fail', 'restart-fail'])('keepsShowingTheRun_WhileItGoesBackAfter_%s', (failure) => {
    show('start', 'restart-start', failure, 'rollback-start')

    expect(screen.getByText('line rollback-start')).toBeTruthy()
    expect(screen.queryByText(/Waiting for the agent/)).toBeNull()
  })

  it.each([['success', 'gc'], ['healthz-fail', 'rollback-start', 'rollback-ok']])('hidesTheRunBefore_ThatEndedWith_%s', (...kinds) => {
    show('start', ...kinds)

    expect(screen.getByText(/Waiting for the agent/)).toBeTruthy()
    expect(screen.queryByText('line start')).toBeNull()
  })
})
