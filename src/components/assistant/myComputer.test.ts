import { describe, expect, it } from 'vitest'
import { actionCommand, connectCommand, NOT_SIGNED_IN_TEXT, onlineText, platformText, signInCommand, toolState } from './myComputer'

describe('myComputer', () => {
  it('buildsTheConnectCommandWithTheServerAddressAndCode_WithoutADoubleSlash', () => {
    expect(connectCommand('https://squid.example.com', 'ABCD-1234')).toBe('npx github:SolarifyDev/squid-agent-plugins connect --server https://squid.example.com --code ABCD-1234')
    expect(connectCommand('https://squid.example.com/', 'ABCD-1234')).toContain('--server https://squid.example.com --code')
  })

  it('namesTheSignInCommandByTheToolsId', () => {
    expect(signInCommand('antigravity')).toBe('npx github:SolarifyDev/squid-agent-plugins sign-in antigravity')
  })

  it.each([
    [{ id: 'antigravity', displayName: 'Antigravity', ready: true, problem: null }, { kind: 'ready' }],
    [{ id: 'antigravity', displayName: 'Antigravity', ready: false, problem: 'Not signed in for Squid yet' }, { kind: 'action', action: 'sign-in', text: NOT_SIGNED_IN_TEXT, intro: 'Run this on that computer to sign in:', command: 'npx github:SolarifyDev/squid-agent-plugins sign-in antigravity' }],
    [{ id: 'antigravity', displayName: 'Antigravity', ready: false, problem: 'not signed in' }, { kind: 'action', action: 'sign-in', text: NOT_SIGNED_IN_TEXT, intro: 'Run this on that computer to sign in:', command: 'npx github:SolarifyDev/squid-agent-plugins sign-in antigravity' }],
    [{ id: 'antigravity', displayName: 'Antigravity', ready: false, problem: null }, { kind: 'action', action: 'sign-in', text: NOT_SIGNED_IN_TEXT, intro: 'Run this on that computer to sign in:', command: 'npx github:SolarifyDev/squid-agent-plugins sign-in antigravity' }],
    [{ id: 'antigravity', displayName: 'Antigravity', ready: false, problem: 'Antigravity is not installed (no "agy" command found)' }, { kind: 'problem', text: 'Antigravity is not installed (no "agy" command found)' }],
  ])('readsAToolsState_%#', (tool, expected) => {
    expect(toolState(tool)).toEqual(expected)
  })

  it.each([
    ['sign-in', 'Not signed in for Squid yet', 'Run this on that computer to sign in:', 'npx github:SolarifyDev/squid-agent-plugins sign-in claude-code'],
    ['check', 'Needs a quick safety check', 'Run a quick safety check once, on that computer:', 'npx github:SolarifyDev/squid-agent-plugins check claude-code'],
    ['install-adapter', 'Needs a small add-on', 'Install the small add-on for this tool on that computer:', 'npx github:SolarifyDev/squid-agent-plugins install claude-code'],
  ])('readsTheActionAToolNames_%s', (action, text, intro, command) => {
    expect(toolState({ id: 'claude-code', displayName: 'Claude Code', ready: false, problem: 'whatever the computer says', action })).toEqual({ kind: 'action', action, text, intro, command })
    expect(actionCommand(action as never, 'claude-code')).toBe(command)
  })

  it('letsTheActionWinOverAProblemTextAndIgnoresItOnAReadyTool_AndAnUnknownActionIsNone', () => {
    expect(toolState({ id: 'x', displayName: 'X', ready: false, problem: 'not signed in', action: 'check' })).toMatchObject({ action: 'check' })
    expect(toolState({ id: 'x', displayName: 'X', ready: true, action: 'check' })).toEqual({ kind: 'ready' })
    expect(toolState({ id: 'x', displayName: 'X', ready: false, problem: 'Could not start', action: 'dance' })).toEqual({ kind: 'problem', text: 'Could not start' })
    expect(toolState({ id: 'x', displayName: 'X', ready: false, problem: 'Could not start', action: null })).toEqual({ kind: 'problem', text: 'Could not start' })
  })

  it('saysOnlineOrWhenLastSeen', () => {
    const now = Date.parse('2026-12-16T12:00:00Z')

    expect(onlineText({ online: true, lastSeenDate: null }, now)).toBe('Online')
    expect(onlineText({ online: false, lastSeenDate: null }, now)).toBe('Offline')
    expect(onlineText({ online: false, lastSeenDate: '2026-12-16T10:00:00Z' }, now)).toBe('Offline · last seen 2 hours ago')
  })

  it('callsAComputerByItsKindInPlainWords', () => {
    expect(platformText('darwin-arm64')).toBe('Mac (Apple silicon)')
    expect(platformText('darwin-x64')).toBe('Mac')
    expect(platformText('win32-x64')).toBe('Windows')
    expect(platformText('linux-x64')).toBe('Linux')
    expect(platformText('freebsd')).toBe('freebsd')
    expect(platformText(null)).toBe('')
  })
})
