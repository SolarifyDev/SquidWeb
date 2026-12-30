import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Select, Spin, Switch, message } from 'antd'
import { CheckCircleFilled, CloseCircleFilled } from '@ant-design/icons'
import ProviderForm from 'components/providerForm/ProviderForm'
import { buildInitialValue, validateProviderForm, type ProviderFormErrors, type ProviderFormValue } from 'components/providerForm/providerFormValues'
import {
  getAssistantModelFormats,
  getAssistantModelSettings,
  saveAssistantModelSettings,
  testAssistantModelConnection,
  type AssistantModelFormat,
  type AssistantModelOptionDescriptor,
  type AssistantModelSettings,
  type AssistantModelTestResult,
} from 'pages/apis/assistantModel'
import AdvancedOptions from './assistant/AdvancedOptions'
import { LocalEnginesSwitch } from './assistant/LocalEnginesSwitch'
import { buildOptions, draftOf, insecureEndpointWarning, optionErrorsFromMessage, validateOption, validateOptions, type OptionDraft } from './assistant/assistantOptions'
import { buildConnection, buildSaveCommand, formatFields, saveFailure } from './assistant/assistantSettingsForm'

const NO_DESCRIPTORS: AssistantModelOptionDescriptor[] = []

function elapsedText(seconds: number) {
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`
}

function TestProgress({ seconds }: { seconds: number }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--sq-text-secondary)]" role="status" data-testid="test-progress">
      <span className="tabular-nums">{`Testing the connection… ${elapsedText(seconds)}`}</span>
      <span className="text-[var(--sq-text-tertiary)]">A model that has to queue can take up to 5 minutes to answer.</span>
    </div>
  )
}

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

/** The errors with one key replaced by its new problem (or dropped when it has none). */
function withoutKey(errors: Record<string, string>, key: string, problem: string | null) {
  const next = { ...errors }

  if (problem) next[key] = problem
  else delete next[key]

  return next
}

function initialValue(format: AssistantModelFormat | undefined, settings: AssistantModelSettings): ProviderFormValue {
  const stored = format && settings.format === format.kind ? { endpoint: settings.endpoint ?? '', model: settings.model ?? '' } : undefined

  return buildInitialValue(formatFields(format), stored)
}

function ModelSettings() {
  const [settings, setSettings] = useState<AssistantModelSettings | null>(null)
  const [formats, setFormats] = useState<AssistantModelFormat[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)

  const [enabled, setEnabled] = useState(false)
  const [formatKind, setFormatKind] = useState<string | undefined>()
  const [value, setValue] = useState<ProviderFormValue>({ properties: {}, secrets: {} })
  const [edits, setEdits] = useState<Record<string, OptionDraft>>({})
  const [optionErrors, setOptionErrors] = useState<Record<string, string>>({})
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [errors, setErrors] = useState<ProviderFormErrors>({})

  const [busy, setBusy] = useState<'test' | 'save' | null>(null)
  const [testResult, setTestResult] = useState<AssistantModelTestResult | null>(null)
  const [testedThisSession, setTestedThisSession] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [pointAtTest, setPointAtTest] = useState(false)
  const [testCancelled, setTestCancelled] = useState(false)
  const [testSeconds, setTestSeconds] = useState(0)
  const testAbort = useRef<AbortController | null>(null)

  const format = useMemo(() => formats.find((item) => item.kind === formatKind), [formats, formatKind])
  const fields = useMemo(() => formatFields(format), [format])
  const secretHasValue = { apiKey: Boolean(settings?.apiKeyConfigured && settings.format === formatKind) }
  const descriptors = format?.options ?? NO_DESCRIPTORS
  const draftFor = (descriptor: AssistantModelOptionDescriptor): OptionDraft => (descriptor.key in edits ? edits[descriptor.key] : draftOf(descriptor, settings?.options))
  // A server from before `options` has none to show: its basic fields work and its limits are sent back as they came.
  const sendsOptions = settings?.options !== undefined || descriptors.length > 0
  const hasOptionError = Object.keys(optionErrors).length > 0
  const endpointWarning = insecureEndpointWarning(value.properties.endpoint ?? '', Boolean(value.secrets.apiKey?.trim()) || secretHasValue.apiKey)

  const apply = (next: AssistantModelSettings, available: AssistantModelFormat[]) => {
    const kind = next.format ?? available[0]?.kind
    setSettings(next)
    setEnabled(next.enabled)
    setFormatKind(kind)
    setValue(initialValue(available.find((item) => item.kind === kind), next))
    setEdits({})
    setOptionErrors({})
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

  useEffect(() => () => testAbort.current?.abort(), [])

  useEffect(() => {
    if (busy !== 'test') return

    const started = Date.now()
    setTestSeconds(0)
    const timer = setInterval(() => setTestSeconds(Math.floor((Date.now() - started) / 1000)), 1000)

    return () => clearInterval(timer)
  }, [busy])

  // The section opens by itself only when something in it is wrong; closing it again by hand is left alone.
  useEffect(() => {
    if (hasOptionError) setAdvancedOpen(true)
  }, [hasOptionError])

  const clearOutcome = () => {
    setTestResult(null)
    setFailure(null)
    setPointAtTest(false)
    setTestCancelled(false)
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

  // The options are part of what a test proves, so a change to one asks for a new test.
  const changeOption = (descriptor: AssistantModelOptionDescriptor, draft: OptionDraft) => {
    clearOutcome()
    setTestedThisSession(false)
    setEdits((current) => ({ ...current, [descriptor.key]: draft }))
    if (descriptor.key in optionErrors) setOptionErrors((current) => withoutKey(current, descriptor.key, validateOption(descriptor, draft)))
  }

  const checkOption = (descriptor: AssistantModelOptionDescriptor) => {
    setOptionErrors((current) => withoutKey(current, descriptor.key, validateOption(descriptor, draftFor(descriptor))))
  }

  const resetOptions = () => {
    clearOutcome()
    setTestedThisSession(false)
    setOptionErrors({})
    setEdits((current) => ({ ...current, ...Object.fromEntries(descriptors.filter((item) => item.kind === 'Integer' || item.kind === 'JsonObject').map((item) => [item.key, item.kind === 'JsonObject' ? '' : null])) }))
  }

  const validate = () => {
    const found = validateProviderForm(fields, value, secretHasValue)
    const optionProblems = validateOptions(descriptors, draftFor)

    setErrors(found)
    setOptionErrors(optionProblems)

    return Object.keys(found).length === 0 && Object.keys(optionProblems).length === 0
  }

  const currentConnection = (kind: string) => buildConnection(kind, fields, value, sendsOptions ? buildOptions(settings?.options, descriptors, draftFor) : undefined)

  const runTest = async () => {
    clearOutcome()
    if (!formatKind || !validate()) return

    const controller = new AbortController()
    testAbort.current = controller
    setBusy('test')
    try {
      const result = await testAssistantModelConnection(currentConnection(formatKind), controller.signal)
      if (testAbort.current !== controller) return

      setTestResult(result)
      setTestedThisSession(result.passed)
    } catch (error) {
      if (testAbort.current === controller) setFailure(errorMessage(error, 'Failed to test the connection.'))
    } finally {
      if (testAbort.current === controller) {
        testAbort.current = null
        setBusy(null)
      }
    }
  }

  // The request is dropped and its answer, if one still comes, is ignored.
  const cancelTest = () => {
    testAbort.current?.abort()
    testAbort.current = null
    setBusy(null)
    setTestCancelled(true)
  }

  const save = async () => {
    clearOutcome()
    if (!formatKind || !validate()) return

    setBusy('save')
    try {
      const next = await saveAssistantModelSettings(buildSaveCommand(enabled, currentConnection(formatKind), sendsOptions ? undefined : settings?.limits))
      apply(next, formats)
      message.success('Settings saved.')
    } catch (error) {
      const refused = saveFailure(error)

      setFailure(refused.text)
      setPointAtTest(Boolean(refused.pointAtTest))
      if (refused.field) setErrors({ [refused.field]: 'Enter the API key again' })
      setOptionErrors(optionErrorsFromMessage(refused.text, descriptors))
    } finally {
      setBusy(null)
    }
  }

  if (loadError) return <Alert type="error" showIcon message={loadError} />
  if (!settings) return <Spin />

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

      {endpointWarning ? <Alert className="mb-4" type="warning" showIcon message={endpointWarning} /> : null}

      {descriptors.length > 0 ? (
        <AdvancedOptions descriptors={descriptors} open={advancedOpen} onOpenChange={setAdvancedOpen} draftFor={draftFor} onChange={changeOption} onBlur={checkOption} onReset={resetOptions} errors={optionErrors} disabled={busy != null} />
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button type={pointAtTest ? 'primary' : 'default'} data-highlight={pointAtTest ? 'true' : undefined} className={pointAtTest ? 'ring-2 ring-amber-400' : undefined} onClick={runTest} loading={busy === 'test'} disabled={busy === 'save'}>Test connection</Button>
        <Button type={pointAtTest ? 'default' : 'primary'} onClick={save} loading={busy === 'save'} disabled={busy === 'test'}>Save</Button>
        {busy === 'test' ? <Button onClick={cancelTest}>Cancel test</Button> : null}
      </div>

      {/* Messages sit below the buttons, so they never move when they appear. */}
      <div className="mt-4">
        {busy === 'test' ? <TestProgress seconds={testSeconds} /> : null}
        {testCancelled ? <div className="mb-3 text-xs text-[var(--sq-text-secondary)]" role="status">Test cancelled.</div> : null}
        {testResult ? <CheckList result={testResult} /> : null}
        {failure ? <Alert className="mb-3" type="error" showIcon message={failure} /> : null}
        {needsTest ? <div className="mb-3 text-xs text-amber-700">Run Test connection before saving with the assistant enabled.</div> : null}
      </div>
    </div>
  )
}

/** The assistant's settings: the switch for people's own computers, and the model behind the built-in assistant. */
export function AssistantSettings() {
  return (
    <>
      <LocalEnginesSwitch />
      <ModelSettings />
    </>
  )
}
