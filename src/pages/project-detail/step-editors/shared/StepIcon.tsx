import React from 'react'
import openClawIcon from 'assets/openclaw-icon.webp'

// Step logos drawn in-app: a platform mark on a white tile, with an optional corner badge for the resource kind.

type Badge = 'ingress' | 'service' | 'configmap' | 'secret' | 'yaml' | 'kustomize' | 'site' | 'gear'

interface IconSpec {
  mark: React.ReactNode
  badge?: Badge
}

const K8S_BLUE = '#326CE5'

const HEPTAGON = '16,1.6 27.3,7.1 30.1,19.4 22.3,29.2 9.7,29.2 1.9,19.4 4.7,7.1'

function KubernetesMark() {
  const spokes = Array.from({ length: 7 }, (_, i) => (i * 360) / 7)

  return (
    <svg viewBox="0 0 32 32" className="h-full w-full">
      <polygon points={HEPTAGON} fill={K8S_BLUE} stroke={K8S_BLUE} strokeWidth="1.6" strokeLinejoin="round" />
      <g stroke="#fff" strokeLinecap="round" fill="none">
        <circle cx="16" cy="16.4" r="6.6" strokeWidth="1.9" />
        {spokes.map((deg) => (
          <line key={deg} x1="16" y1="16.4" x2="16" y2="6.6" strokeWidth="1.7" transform={`rotate(${deg} 16 16.4)`} />
        ))}
      </g>
      <circle cx="16" cy="16.4" r="2.1" fill="#fff" />
    </svg>
  )
}

function HelmMark() {
  const spokes = Array.from({ length: 8 }, (_, i) => i * 45)

  return (
    <svg viewBox="0 0 32 32" className="h-full w-full">
      <g stroke="#0F1689" strokeLinecap="round" fill="none">
        {spokes.map((deg) => (
          <line key={deg} x1="16" y1="16" x2="16" y2="3" strokeWidth="2.2" transform={`rotate(${deg} 16 16)`} />
        ))}
        <circle cx="16" cy="16" r="8.5" strokeWidth="2.6" fill="#fff" />
      </g>
      <circle cx="16" cy="16" r="3" fill="#0F1689" />
    </svg>
  )
}

function ScriptMark() {
  return (
    <svg viewBox="0 0 32 32" className="h-full w-full">
      <rect x="3" y="5" width="26" height="22" rx="4" fill="#1E293B" />
      <path d="M8.5 12.5l4 3.5-4 3.5" stroke="#5EEAD4" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="15" y1="20.5" x2="22.5" y2="20.5" stroke="#E2E8F0" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  )
}

function WindowsMark() {
  return (
    <svg viewBox="0 0 32 32" className="h-full w-full">
      <rect x="4" y="4" width="11.2" height="11.2" rx="1" fill="#F25022" />
      <rect x="16.8" y="4" width="11.2" height="11.2" rx="1" fill="#7FBA00" />
      <rect x="4" y="16.8" width="11.2" height="11.2" rx="1" fill="#00A4EF" />
      <rect x="16.8" y="16.8" width="11.2" height="11.2" rx="1" fill="#FFB900" />
    </svg>
  )
}

function PackageMark() {
  return (
    <svg viewBox="0 0 32 32" className="h-full w-full">
      <path d="M16 3.5l11 5.5v14L16 28.5 5 23V9z" fill="#F59E0B" />
      <path d="M5 9l11 5.5L27 9" stroke="#B45309" strokeWidth="1.4" fill="none" strokeLinejoin="round" />
      <path d="M16 14.5v14" stroke="#B45309" strokeWidth="1.4" />
      <path d="M10.5 6.3l11 5.5" stroke="#FDE68A" strokeWidth="2" />
    </svg>
  )
}

function ManualMark() {
  return (
    <svg viewBox="0 0 32 32" className="h-full w-full">
      <circle cx="16" cy="16" r="13" fill="#FEF3C7" />
      <circle cx="16" cy="12.5" r="4" fill="#D97706" />
      <path d="M8.5 24c1.2-4 4-5.8 7.5-5.8s6.3 1.8 7.5 5.8" fill="#D97706" />
    </svg>
  )
}

function HealthMark() {
  return (
    <svg viewBox="0 0 32 32" className="h-full w-full">
      <path d="M16 27.5S4 20.4 4 12.2A6.2 6.2 0 0116 9a6.2 6.2 0 0112 3.2c0 8.2-12 15.3-12 15.3z" fill="#10B981" />
      <path d="M7.5 15.5h5l2-3.5 3 6.5 2-3h5" stroke="#fff" strokeWidth="1.9" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function OpenClawMark() {
  return <img src={openClawIcon} alt="" className="h-full w-full object-contain" />
}

function GenericMark() {
  return (
    <svg viewBox="0 0 32 32" className="h-full w-full">
      <rect x="5" y="5" width="22" height="22" rx="5" fill="#E2E8F0" />
      <path d="M11 16h10M16 11v10" stroke="#64748B" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  )
}

const BADGE_GLYPHS: Record<Badge, React.ReactNode> = {
  ingress: <path d="M3 8h7m-2.5-2.8L10 8l-2.5 2.8M12.5 4v8" />,
  service: <><circle cx="8" cy="4.2" r="1.6" /><circle cx="4.2" cy="11.6" r="1.6" /><circle cx="11.8" cy="11.6" r="1.6" /><path d="M8 5.8v2.4M8 8.2L4.8 10.2M8 8.2l3.2 2" /></>,
  configmap: <path d="M4.5 5h7M4.5 8h7M4.5 11h4.5" />,
  secret: <><rect x="4.3" y="7.3" width="7.4" height="5.4" rx="1" /><path d="M5.8 7.3V5.8a2.2 2.2 0 014.4 0v1.5" /></>,
  yaml: <path d="M6.2 4.5L3.6 8l2.6 3.5M9.8 4.5L12.4 8l-2.6 3.5" />,
  kustomize: <path d="M8 3.6l4.6 2.4L8 8.4 3.4 6zM3.4 9l4.6 2.4L12.6 9" />,
  site: <><circle cx="8" cy="8" r="4.6" /><path d="M3.4 8h9.2M8 3.4c1.6 1.6 1.6 7.6 0 9.2M8 3.4c-1.6 1.6-1.6 7.6 0 9.2" /></>,
  gear: <><circle cx="8" cy="8" r="2" /><path d="M8 3.2v1.6M8 11.2v1.6M3.2 8h1.6M11.2 8h1.6M4.6 4.6l1.1 1.1M10.3 10.3l1.1 1.1M4.6 11.4l1.1-1.1M10.3 5.7l1.1-1.1" /></>,
}

const ICONS: Record<string, IconSpec> = {
  'Squid.KubernetesDeployContainers': { mark: <KubernetesMark /> },
  'Squid.KubernetesDeployIngress': { mark: <KubernetesMark />, badge: 'ingress' },
  'Squid.KubernetesDeployService': { mark: <KubernetesMark />, badge: 'service' },
  'Squid.KubernetesDeployConfigMap': { mark: <KubernetesMark />, badge: 'configmap' },
  'Squid.KubernetesDeploySecret': { mark: <KubernetesMark />, badge: 'secret' },
  'Squid.KubernetesDeployRawYaml': { mark: <KubernetesMark />, badge: 'yaml' },
  'Squid.KubernetesKustomize': { mark: <KubernetesMark />, badge: 'kustomize' },
  'Squid.Kubernetes.Kustomize': { mark: <KubernetesMark />, badge: 'kustomize' },
  'Squid.HelmChartUpgrade': { mark: <HelmMark /> },
  'Squid.Script': { mark: <ScriptMark /> },
  'Squid.AzurePowerShell': { mark: <ScriptMark /> },
  'Squid.AwsRunScript': { mark: <ScriptMark /> },
  'Squid.DeployToIISWebSite': { mark: <WindowsMark />, badge: 'site' },
  'Squid.IIS': { mark: <WindowsMark />, badge: 'site' },
  'Squid.DeployWindowsService': { mark: <WindowsMark />, badge: 'gear' },
  'Squid.WindowsService': { mark: <WindowsMark />, badge: 'gear' },
  'Squid.TentaclePackage': { mark: <PackageMark /> },
  'Squid.Manual': { mark: <ManualMark /> },
  'Squid.ManualIntervention': { mark: <ManualMark /> },
  'Squid.HealthCheck': { mark: <HealthMark /> },
}

function resolveIcon(actionType: string): IconSpec {
  if (ICONS[actionType]) return ICONS[actionType]
  if (actionType.startsWith('Squid.OpenClaw.')) return { mark: <OpenClawMark /> }

  return { mark: <GenericMark /> }
}

function CornerBadge({ badge, size }: { badge: Badge; size: number }) {
  return (
    <span className="sq-step-icon-badge absolute -bottom-[3px] -right-[3px] flex items-center justify-center rounded-full bg-white ring-1 ring-slate-300" style={{ width: size, height: size }}>
      <svg viewBox="0 0 16 16" width={size - 3} height={size - 3} fill="none" stroke="#334155" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        {BADGE_GLYPHS[badge]}
      </svg>
    </span>
  )
}

interface StepIconProps {
  actionType: string
  size?: number
  shape?: 'tile' | 'circle'
  dimmed?: boolean
  className?: string
}

export function StepIcon({ actionType, size = 28, shape = 'tile', dimmed = false, className = '' }: StepIconProps) {
  const { mark, badge } = resolveIcon(actionType)
  const frame = shape === 'circle'
    ? 'sq-step-icon-circle rounded-full bg-[#eef5fc]'
    : 'sq-step-icon-tile rounded-[5px] bg-white ring-1 ring-slate-200'
  const inset = Math.round(size * (shape === 'circle' ? 0.2 : 0.12))
  const badgeSize = Math.max(12, Math.round(size * 0.46))

  return (
    <span className={`relative inline-flex flex-shrink-0 ${frame} ${dimmed ? 'opacity-50 grayscale' : ''} ${className}`} style={{ width: size, height: size, padding: inset }} aria-hidden>
      {mark}
      {badge && <CornerBadge badge={badge} size={badgeSize} />}
    </span>
  )
}
