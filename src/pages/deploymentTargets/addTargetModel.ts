import type { GenerateTentacleInstallScriptData, TentacleCommsProbeInfo, TentacleDownloadItem, TentacleInstallScriptItem } from 'pages/apis/machine'

// Pure logic behind "Add Deployment Target": the type catalogue, tag normalisation, input checks and install-script shaping.

// ── Catalogue ────────────────────────────────────────────────────────────────

export type TargetKind = 'kubernetes-agent' | 'kubernetes-api' | 'openclaw' | 'linux-tentacle' | 'ssh' | 'windows-tentacle'

export type TargetCategory = 'Kubernetes' | 'OpenClaw' | 'Linux' | 'Windows'

export interface TargetTypeCard {
  kind: TargetKind
  category: TargetCategory
  title: string
  description: string
  recommended?: boolean
}

export const TARGET_TYPE_CARDS: TargetTypeCard[] = [
  { kind: 'kubernetes-agent', category: 'Kubernetes', title: 'Kubernetes Agent', description: 'Install an agent to execute deployments on your cluster. No extra workers needed.', recommended: true },
  { kind: 'kubernetes-api', category: 'Kubernetes', title: 'Kubernetes API', description: 'Connect to your cluster via API and execute deployment tasks on workers.' },
  { kind: 'openclaw', category: 'OpenClaw', title: 'OpenClaw Gateway', description: 'Register an OpenClaw endpoint and authenticate with an account or inline tokens.' },
  { kind: 'linux-tentacle', category: 'Linux', title: 'Linux Tentacle', description: 'Install and register a Linux Tentacle to perform tasks from the Squid Server.' },
  { kind: 'ssh', category: 'Linux', title: 'SSH Connection', description: 'Connect to this target via Secure Shell (SSH).' },
  { kind: 'windows-tentacle', category: 'Windows', title: 'Windows Tentacle', description: 'Install and register a Windows Tentacle to perform tasks from the Squid Server.' },
]

export const CATEGORY_ORDER: TargetCategory[] = ['Kubernetes', 'OpenClaw', 'Linux', 'Windows']

// Kinds Octopus offers that Squid doesn't yet; shown greyed so nobody hunts for them.
export const COMING_SOON = ['Mac', 'Azure', 'AWS', 'Cloud Region', 'Offline Package Drop']

export function cardsByCategory(cards: TargetTypeCard[] = TARGET_TYPE_CARDS): Array<{ category: TargetCategory; cards: TargetTypeCard[] }> {
  return CATEGORY_ORDER.map((category) => ({ category, cards: cards.filter((card) => card.category === category) })).filter((group) => group.cards.length > 0)
}

export function matchesTypeQuery(card: TargetTypeCard, query: string): boolean {
  const needle = query.trim().toLowerCase()
  return !needle || [card.title, card.description, card.category].some((field) => field.toLowerCase().includes(needle))
}

export function targetDetailPath(spaceSlug: string, machineId: number | null | undefined): string {
  return machineId ? `/${spaceSlug}/deployment/targets/${machineId}/settings` : `/${spaceSlug}/deployment/targets`
}

// ── Target tags ──────────────────────────────────────────────────────────────

// Trims, drops blanks and duplicates (ignoring case), and uses the existing tag's spelling when there is one.
export function canonicalTagValues(values: string[], existingLabels: string[]): string[] {
  const existingByKey = new Map(existingLabels.map((label) => [label.trim().toLowerCase(), label]))
  const seen = new Set<string>()

  return values.reduce<string[]>((result, raw) => {
    const trimmed = raw.trim()
    const canonical = existingByKey.get(trimmed.toLowerCase()) ?? trimmed
    const key = canonical.toLowerCase()

    if (!trimmed || seen.has(key)) return result

    seen.add(key)
    return [...result, canonical]
  }, [])
}

export function splitKnownTags(values: string[], existingLabels: string[]): { known: string[]; unknown: string[] } {
  const existingKeys = new Set(existingLabels.map((label) => label.trim().toLowerCase()))
  return { known: values.filter((tag) => existingKeys.has(tag.toLowerCase())), unknown: values.filter((tag) => !existingKeys.has(tag.toLowerCase())) }
}

// ── Input checks ─────────────────────────────────────────────────────────────

// A whole port number 1–65535, or null.
export function parsePort(text: string): number | null {
  const parsed = Number(text)
  return Number.isFinite(parsed) && parsed > 0 && parsed <= 65535 ? Math.floor(parsed) : null
}

// A positive id from a select value, or null.
export function parsePositiveId(value: string | undefined): number | null {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : null
}

export type TentacleUrlCheck = { url: string } | { problem: string }

// The Tentacle's base URL (https, path/query stripped) or why it can't be used.
export function normalizeTentacleUrl(raw: string): TentacleUrlCheck {
  try {
    const parsed = new URL(raw.trim())
    if (parsed.protocol !== 'https:') return { problem: 'Tentacle URL must start with https://' }

    parsed.pathname = '/'
    parsed.search = ''
    parsed.hash = ''
    return { url: parsed.toString() }
  } catch {
    return { problem: 'Please enter a valid Tentacle URL (e.g. https://example:10933/)' }
  }
}

// The first rule a target's name / environments / tags break, or null.
export function basicsProblem(name: string, environmentCount: number, tagCount: number, nameNoun = 'a display name'): string | null {
  if (!name.trim()) return `Please enter ${nameNoun}`
  if (environmentCount === 0) return 'Please select at least one environment'
  if (tagCount === 0) return 'Please add at least one target tag'

  return null
}

// ── Server configuration ─────────────────────────────────────────────────────

export function defaultCommsUrl(origin: string): string {
  const url = new URL(origin)
  return `${url.protocol}//${url.hostname}:10943`
}

// The configured comms URL, else the server URL on the polling port, else ''.
export function deriveCommsUrl(serverUrl: string, commsUrl: string, pollingPort: unknown): string {
  if (commsUrl) return commsUrl
  if (!serverUrl) return ''

  try {
    const parsed = new URL(serverUrl)
    const port = Number(pollingPort)
    if (Number.isFinite(port) && port > 0) parsed.port = String(port)
    return parsed.toString()
  } catch {
    return ''
  }
}

// ── Install scripts ──────────────────────────────────────────────────────────

export function toShellScript(bash: string | null | undefined, shell: 'bash' | 'powershell'): string {
  if (!bash) return ''
  return shell === 'powershell' ? bash.replace(/ \\\n/g, ' `\n') : bash
}

function recommendedFirst<T extends { isRecommended?: boolean }>(items: T[]): T[] {
  return items.map((item, index) => ({ item, index })).sort((a, b) => Number(!a.item.isRecommended) - Number(!b.item.isRecommended) || a.index - b.index).map(({ item }) => item)
}

export function normalizeTentacleInstallScripts(data: GenerateTentacleInstallScriptData | null): TentacleInstallScriptItem[] {
  if (!data || !Array.isArray(data.scripts)) return []

  return recommendedFirst(data.scripts.filter((script) => script && String(script.id ?? '').trim() && String(script.content ?? '').trim()))
}

export function pickTentacleRecommendedScriptTab(data: GenerateTentacleInstallScriptData | null): string {
  const scripts = normalizeTentacleInstallScripts(data)
  return scripts.find((script) => script.isRecommended)?.id ?? scripts[0]?.id ?? ''
}

export function normalizeTentacleDownloads(data: GenerateTentacleInstallScriptData | null): TentacleDownloadItem[] {
  if (!data || !Array.isArray(data.downloads)) return []

  return recommendedFirst(data.downloads.filter((download) => download && String(download.downloadUrl ?? '').trim()))
}

export function readTentacleCommsProbe(data: GenerateTentacleInstallScriptData | null): TentacleCommsProbeInfo | null {
  return data?.commsUrlProbe ?? null
}

// The register-only part of the install script (from "# Step 2:"), for people who downloaded the binary themselves.
export function registerSnippet(fullScript: string): string {
  const markerIdx = fullScript.indexOf('# Step 2:')
  return markerIdx >= 0 ? fullScript.slice(markerIdx) : fullScript
}

// ── Form contract ────────────────────────────────────────────────────────────

// Every add form gets the space, a way back to the picker, and where to go once the target exists.
export interface AddTargetFormProps {
  spaceId: number
  spaceSlug: string
  onCancel: () => void
  onCreated: (machineId?: number | null) => void
}
