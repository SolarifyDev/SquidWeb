import { useEffect, useMemo, useState } from 'react'
import { Alert, Button, InputNumber, Select, Spin, Switch } from 'antd'
import { CheckCircleFilled, CloseCircleFilled } from '@ant-design/icons'
import ProviderForm from 'components/providerForm/ProviderForm'
import { buildInitialValue, validateProviderForm, type ProviderFormErrors, type ProviderFormValue } from 'components/providerForm/providerFormValues'
import {
  getAssistantModelFormats,
  getAssistantModelSettings,
  saveAssistantModelSettings,
  testAssistantModelConnection,
  type AssistantModelFormat,
  type AssistantModelLimits,
  type AssistantModelSettings,
  type AssistantModelTestResult,
} from 'pages/apis/assistantModel'
import { buildConnection, buildSaveCommand, formatFields, LIMIT_FIELDS, saveFailure } from './assistant/assistantSettingsForm'

function errorMessage(error: unknown, fallback: string) {
  return (error as { message?: string })?.message || fallback
}

function CheckList({ result }: { result: AssistantModelTestResult }) {
  return (
    <div className="mb-4" data-testid="test-result">
      <Alert className="mb-2" type={result.passed ? 'success' : 'error'} showIcon message={result.passed ? 'Every check passed.' : 'Some checks failed.'} />
      <ul className="m-0 list-none space-y-2 p-0" aria-label="Connection checks">
        {result.checks.map((check) => (
          <li key={check.name} className="flex items-start gap-2 text-sm">
            {check.passed ? <CheckCircleFilled className="mt-1 text-emerald-600" aria-label="Passed" /> : <CloseCircleFilled className="mt-1 text-red-600" aria-label="Failed" />}
            <div>
              <div className="font-medium text-slate-900">{check.name}</div>
              <div className="text-slate-600">{check.reason}</div>
              {!check.passed && check.suggestion ? <div className="text-slate-800">Fix: {check.suggestion}</div> : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

function initialValue(format: AssistantModelFormat | undefined, settings: AssistantModelSettings): ProviderFormValue {
  const stored = format && settings.format === format.kind ? { endpoint: settings.endpoint ?? '', model: settings.model ?? '' } : undefined

  return buildInitialValue(formatFields(format), stored)
}

export function AssistantSettings() {
  const [settings, setSettings] = useState<AssistantModelSettings | null>(null)
  const [formats, setFormats] = useState<AssistantModelFormat[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)

  const [enabled, setEnabled] = useState(false)
  const [formatKind, setFormatKind] = useState<string | undefined>()
  const [value, setValue] = useState<ProviderFormValue>({ properties: {}, secrets: {} })
  const [limits, setLimits] = useState<AssistantModelLimits | null>(null)
  const [errors, setErrors] = useState<ProviderFormErrors>({})

  const [busy, setBusy] = useState<'test' | 'save' | null>(null)
  const [testResult, setTestResult] = useState<AssistantModelTestResult | null>(null)
  const [testedThisSession, setTestedThisSession] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [pointAtTest, setPointAtTest] = useState(false)
  const [saved, setSaved] = useState(false)

  const format = useMemo(() => formats.find((item) => item.kind === formatKind), [formats, formatKind])
  const fields = useMemo(() => formatFields(format), [format])
  const secretHasValue = { apiKey: Boolean(settings?.apiKeyConfigured && settings.format === formatKind) }

  const apply = (next: AssistantModelSettings, available: AssistantModelFormat[]) => {
    const kind = next.format ?? available[0]?.kind
    setSettings(next)
    setEnabled(next.enabled)
    setFormatKind(kind)
    setValue(initialValue(available.find((item) => item.kind === kind), next))
    setLimits(next.limits)
  }

  useEffect(() => {
    let current = true

    Promise.all([getAssistantModelSettings(), getAssistantModelFormats()])
      .then(([loaded, available]) => {
        if (!current) return
        setFormats(available)
        apply(loaded, available)
      })
      .catch((error) => current && setLoadError(errorMessage(error, 'Failed to load the AI Agent settings.')))

    return () => { current = false }
  }, [])

  const clearOutcome = () => {
    setTestResult(null)
    setFailure(null)
    setPointAtTest(false)
    setSaved(false)
  }

  const changeValue = (next: ProviderFormValue) => {
    clearOutcome()
    setTestedThisSession(false)
    setValue(next)
  }

  const changeFormat = (kind: string) => {
    clearOutcome()
    setTestedThisSession(false)
    setErrors({})
    setFormatKind(kind)
    setValue(settings ? initialValue(formats.find((item) => item.kind === kind), settings) : { properties: {}, secrets: {} })
  }

  const changeLimit = (key: keyof AssistantModelLimits, next: number | null) => {
    clearOutcome()
    setLimits((current) => (current && next != null ? { ...current, [key]: next } : current))
  }

  const validate = () => {
    const found = validateProviderForm(fields, value, secretHasValue)
    setErrors(found)
    return Object.keys(found).length === 0
  }

  const runTest = async () => {
    clearOutcome()
    if (!formatKind || !validate()) return

    setBusy('test')
    try {
      const result = await testAssistantModelConnection(buildConnection(formatKind, fields, value))
      setTestResult(result)
      setTestedThisSession(result.passed)
    } catch (error) {
      setFailure(errorMessage(error, 'Failed to test the connection.'))
    } finally {
      setBusy(null)
    }
  }

  const save = async () => {
    clearOutcome()
    if (!formatKind || !limits || !validate()) return

    setBusy('save')
    try {
      const next = await saveAssistantModelSettings(buildSaveCommand(enabled, buildConnection(formatKind, fields, value), limits))
      apply(next, formats)
      setSaved(true)
    } catch (error) {
      const refused = saveFailure(error)

      setFailure(refused.text)
      setPointAtTest(Boolean(refused.pointAtTest))
      if (refused.field) setErrors({ [refused.field]: 'Enter the API key again' })
    } finally {
      setBusy(null)
    }
  }

  if (loadError) return <Alert type="error" showIcon message={loadError} />
  if (!settings || !limits) return <Spin />

  const needsTest = enabled && !testedThisSession && !settings.testedSuccessfully

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="m-0 text-xl font-semibold text-slate-900">AI Agent</h2>
      <p className="mt-1 mb-4 text-sm text-slate-600">The model behind the in-product assistant. It runs as the person who asks, so it can never do more than they can. Enabling it needs a passing connection test for exactly these settings.</p>

      <div className="mb-4 flex items-center gap-3">
        <Switch id="assistant-enabled" checked={enabled} disabled={busy != null} onChange={(checked) => { clearOutcome(); setEnabled(checked) }} />
        <label htmlFor="assistant-enabled" className="text-sm font-medium text-slate-700">Enable the assistant</label>
      </div>

      <div className="mb-4">
        <label htmlFor="assistant-format" className="mb-1 block text-sm font-medium text-slate-700">Model API format</label>
        <Select id="assistant-format" className="w-full" value={formatKind} disabled={busy != null} options={formats.map((item) => ({ value: item.kind, label: item.displayName }))} onChange={changeFormat} />
        {format?.description ? <div className="mt-2 text-xs text-slate-500">{format.description}</div> : null}
      </div>

      <ProviderForm fields={fields} value={value} onChange={changeValue} secretHasValue={secretHasValue} errors={errors} disabled={busy != null} />

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {LIMIT_FIELDS.map((limit) => (
          <div key={limit.key}>
            <label htmlFor={`assistant-limit-${limit.key}`} className="mb-1 block text-sm font-medium text-slate-700">{limit.label}</label>
            <InputNumber id={`assistant-limit-${limit.key}`} className="w-full" min={limit.min} max={limit.max} value={limits[limit.key]} disabled={busy != null} onChange={(next) => changeLimit(limit.key, next)} />
          </div>
        ))}
      </div>

      {testResult ? <CheckList result={testResult} /> : null}
      {failure ? <Alert className="mb-4" type="error" showIcon message={failure} /> : null}
      {saved ? <Alert className="mb-4" type="success" showIcon message="Settings saved." /> : null}
      {needsTest ? <div className="mb-3 text-xs text-amber-700">Run Test connection before saving with the assistant enabled.</div> : null}

      <div className="flex gap-2">
        <Button type={pointAtTest ? 'primary' : 'default'} data-highlight={pointAtTest ? 'true' : undefined} className={pointAtTest ? 'ring-2 ring-amber-400' : undefined} onClick={runTest} loading={busy === 'test'} disabled={busy === 'save'}>Test connection</Button>
        <Button type={pointAtTest ? 'default' : 'primary'} onClick={save} loading={busy === 'save'} disabled={busy === 'test'}>Save</Button>
      </div>
    </div>
  )
}
