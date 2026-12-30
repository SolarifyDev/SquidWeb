import React from 'react'
import { CodeOutlined, DesktopOutlined } from '@ant-design/icons'
import openClawIcon from 'assets/openclaw-icon.webp'
import { StatusChip, type StatusTone } from 'components/listPage/ListPage'

// Icons and health chips shared by the target list, the add picker and the target page.

export function KubernetesGlyph({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <circle cx="16" cy="16" r="12" />
      <circle cx="16" cy="16" r="3" fill="currentColor" stroke="none" />
      <path d="M16 4v6M16 22v6M4 16h6M22 16h6M7.5 7.5l4.3 4.3M20.2 20.2l4.3 4.3M24.5 7.5l-4.3 4.3M11.8 20.2l-4.3 4.3" />
    </svg>
  )
}

export function OpenClawGlyph({ size = 20, muted = false }: { size?: number; muted?: boolean }) {
  return <img src={openClawIcon} alt="" width={size} height={size} style={{ objectFit: 'contain', filter: muted ? 'grayscale(1)' : 'none', opacity: muted ? 0.65 : 1 }} />
}

function isKubernetesType(type: string): boolean {
  return type.toLowerCase().includes('kubernetes')
}

function isOpenClawType(type: string): boolean {
  return type.toLowerCase().includes('openclaw')
}

function isSshType(type: string): boolean {
  return type.toLowerCase().includes('ssh')
}

// The icon for a target, from its type label ("Kubernetes API", "Listening Tentacle", "SSH Connection", …).
export function TargetTypeIcon({ type, disabled = false }: { type: string; disabled?: boolean }) {
  if (isKubernetesType(type)) return <span className="sq-tone inline-flex" style={{ '--sq-tone': disabled ? '#94a3b8' : '#326ce5' } as React.CSSProperties}><KubernetesGlyph /></span>
  if (isOpenClawType(type)) return <OpenClawGlyph muted={disabled} />
  if (isSshType(type)) return <CodeOutlined />

  return <DesktopOutlined />
}

const HEALTH_TONE: Record<string, StatusTone> = {
  Healthy: 'success',
  Unhealthy: 'danger',
  Unavailable: 'warning',
  Disabled: 'neutral',
  Unknown: 'neutral',
}

export function healthTone(state: string): StatusTone {
  return HEALTH_TONE[state] ?? 'neutral'
}

export function HealthChip({ state }: { state: string }) {
  return <StatusChip tone={healthTone(state)}>{state}</StatusChip>
}
