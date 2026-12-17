import { useEffect, useState } from 'react'
import { Alert, Spin, Switch, message } from 'antd'
import { getAssistantEngineSettings, saveAssistantEngineSettings } from 'pages/apis/assistantEngineSettings'
import { isNotFound } from 'utils/request'

/**
 * The administrator's switch for answering on people's own computers. It has its own load and its own save, so it works on a server
 * with no model connection yet and saving it never touches the model settings (and the other way round).
 */
export function LocalEnginesSwitch() {
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [unsupported, setUnsupported] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  useEffect(() => {
    let current = true

    getAssistantEngineSettings().then(
      (settings) => current && setAllowed(settings.allowLocalEngines !== false),
      (error) => {
        if (!current) return
        // A server from before computers could be paired has no such switch.
        if (isNotFound(error)) setUnsupported(true)
        else setLoadError((error as Error)?.message || 'Failed to load the setting.')
      },
    )

    return () => { current = false }
  }, [])

  const change = async (next: boolean) => {
    setSaving(true)
    setFailure(null)
    try {
      const saved = await saveAssistantEngineSettings(next)

      setAllowed(saved.allowLocalEngines !== false)
      message.success('Saved.')
    } catch (error) {
      setFailure((error as Error)?.message || 'The setting could not be saved. Try again.')
    } finally {
      setSaving(false)
    }
  }

  if (unsupported) return null

  return (
    <div className="mb-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm" data-testid="local-engines-card">
      <h2 className="m-0 text-xl font-semibold text-slate-900">People's own computers</h2>
      <p className="mt-1 mb-4 text-sm text-slate-600">Let people connect their own computer, so the AI tool on it (Claude Code, Codex, Gemini CLI, Antigravity, Copilot and others) answers their assistant conversations with their own subscription. It needs no model connection here.</p>

      {allowed == null && !loadError ? <Spin size="small" /> : null}
      {loadError ? <Alert type="error" showIcon message={loadError} /> : null}

      {allowed != null ? (
        <div className="flex items-center gap-3">
          <Switch id="assistant-local-engines" checked={allowed} loading={saving} disabled={saving} onChange={(checked) => void change(checked)} />
          <label htmlFor="assistant-local-engines" className="text-sm font-medium text-slate-700">Allow people to use their own computer</label>
        </div>
      ) : null}

      {allowed === false ? <div className="mt-3 text-xs text-slate-500">Switched off: nobody can connect a computer or start a conversation on one, and the computers already connected stop answering.</div> : null}
      {failure ? <Alert className="mt-3" type="error" showIcon message={failure} /> : null}
    </div>
  )
}
