import React, { useState } from 'react'
import { Checkbox, Input, InputNumber, Radio, Select } from 'antd'
import { Link } from 'react-router-dom'
import { CollapsibleSection } from 'pages/project-detail/step-editors/shared/CollapsibleSection'
import { CREDENTIAL_LABEL, FEED_TYPE_CHOICES, FeedCredentialType, FeedForm, FeedTypeGroup, awsCredentialsSummary, credentialChoices, credentialsSummary, feedSections, feedTypeMeta, feedUrlHelp, hasCredentialChoice, nameError, nugetSummary, regionSummary, registrySummary, retrySummary, secretLabel, showsAwsKeys, showsSecret, showsUsername, urlSummary, withCredentialType, withWorkerCredentials } from './externalFeedModel'

// ── Small pieces ─────────────────────────────────────────────────────────────

export function FeedTypeIcon({ feedType }: { feedType: string }) {
  const meta = feedTypeMeta(feedType)
  return <span className="select-none text-[11px] font-bold tracking-tight sq-tone" style={{ '--sq-tone': meta.color } as React.CSSProperties} aria-hidden>{meta.abbrev}</span>
}

function Field({ label, help, error, children }: { label: string; help?: React.ReactNode; error?: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="mb-1.5 block text-[13px] font-medium text-slate-700">{label}</label>
      {children}
      {error ? <div className="mt-1 text-xs text-red-600" role="alert">{error}</div> : null}
      {help && !error ? <div className="mt-1 text-xs leading-5 text-slate-500">{help}</div> : null}
    </div>
  )
}

interface SecretFieldProps {
  label: string
  stored: boolean
  value: string
  onChange: (value: string) => void
}

// A stored secret is never shown: it reads "Set" until the user chooses to replace it; blank keeps the stored value.
function SecretField({ label, stored, value, onChange }: SecretFieldProps) {
  const [replacing, setReplacing] = useState(!stored)

  const keepStored = () => { onChange(''); setReplacing(false) }

  if (stored && !replacing) {
    return (
      <Field label={label}>
        <div className="flex items-center gap-2">
          <span className="inline-flex h-8 flex-1 items-center rounded-md border border-slate-200 bg-slate-50 px-3 text-[13px] text-slate-500">•••••••• <span className="ml-2 text-xs">Set</span></span>
          <button type="button" className="sq-btn sq-btn-secondary sq-btn-sm" onClick={() => setReplacing(true)}>Change</button>
        </div>
      </Field>
    )
  }

  return (
    <Field label={label} help={stored ? `Leave blank to keep the current ${label.toLowerCase()}.` : undefined}>
      <div className="flex items-center gap-2">
        <Input.Password className="flex-1" aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} autoComplete="new-password" placeholder={stored ? `New ${label.toLowerCase()}` : label} />
        {stored ? <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={keepStored}>Keep current</button> : null}
      </div>
    </Field>
  )
}

// ── Form sections ────────────────────────────────────────────────────────────

export interface FeedSectionsProps {
  form: FeedForm
  onChange: (form: FeedForm) => void
  isNew: boolean
  hasStoredSecret: boolean
  showErrors: boolean
}

type SectionProps = FeedSectionsProps

function NameSection({ form, onChange, isNew, showErrors }: SectionProps) {
  const error = showErrors ? nameError(form) : undefined

  return (
    <CollapsibleSection title="Name" subtitle="A short, memorable, unique name." summary={form.name.trim() || 'Not set'} defaultOpen={isNew || !!error}>
      <Field label="Feed name" error={error} help="Example: ACME Builds.">
        <Input aria-label="Feed name" value={form.name} status={error ? 'error' : undefined} onChange={(event) => onChange({ ...form, name: event.target.value })} placeholder="Feed name" autoFocus={isNew} />
      </Field>
    </CollapsibleSection>
  )
}

function UrlSection({ form, onChange, isNew }: SectionProps) {
  return (
    <CollapsibleSection title="URL" subtitle="Where the feed lives." summary={urlSummary(form)} defaultOpen={isNew}>
      <Field label="Feed URL" help={feedUrlHelp(form.feedType)}>
        <Input aria-label="Feed URL" value={form.url} onChange={(event) => onChange({ ...form, url: event.target.value })} placeholder="https://example.com/feed" />
      </Field>
    </CollapsibleSection>
  )
}

const API_VERSION_OPTIONS = [{ value: '', label: 'Auto-detect' }, { value: 'v1', label: 'v1' }, { value: 'v2', label: 'v2' }]

function RegistrySection({ form, onChange }: SectionProps) {
  return (
    <CollapsibleSection title="Registry" subtitle="Container registry API version and an optional registry path." summary={registrySummary(form)}>
      <div className="space-y-4">
        <Field label="API version" help="Auto-detect tries v2, then v1.">
          <Select aria-label="API version" className="w-full" value={form.apiVersion} options={API_VERSION_OPTIONS} onChange={(apiVersion) => onChange({ ...form, apiVersion })} />
        </Field>
        <Field label="Registry path" help="Leave empty when it is the same as the URL host.">
          <Input aria-label="Registry path" value={form.registryPath} placeholder="localhost:5000" onChange={(event) => onChange({ ...form, registryPath: event.target.value })} />
        </Field>
      </div>
    </CollapsibleSection>
  )
}

function RetrySection({ form, onChange }: SectionProps) {
  return (
    <CollapsibleSection title="Download retries" subtitle="How deployments cope with a flaky feed." summary={retrySummary(form)}>
      <div className="flex flex-wrap gap-6">
        <Field label="Attempts" help="Tries before a package download fails.">
          <InputNumber aria-label="Download attempts" min={1} className="w-32" value={form.downloadAttempts} onChange={(value) => onChange({ ...form, downloadAttempts: value ?? 5 })} />
        </Field>
        <Field label="Backoff (seconds)" help="Linear wait between attempts.">
          <InputNumber aria-label="Download retry backoff" min={0} className="w-32" value={form.downloadRetryBackoff} onChange={(value) => onChange({ ...form, downloadRetryBackoff: value ?? 10 })} />
        </Field>
      </div>
    </CollapsibleSection>
  )
}

function AwsKeyFields({ form, onChange, hasStoredSecret }: SectionProps) {
  return (
    <>
      <Field label="Access key" help="See the AWS documentation for creating access and secret keys.">
        <Input aria-label="Access key" value={form.username} placeholder="AKIA…" onChange={(event) => onChange({ ...form, username: event.target.value })} />
      </Field>
      <SecretField label="Secret key" stored={hasStoredSecret} value={form.password} onChange={(password) => onChange({ ...form, password })} />
    </>
  )
}

function AwsCredentialsSection(props: SectionProps) {
  const { form, onChange, isNew } = props
  const offersWorker = form.feedType === 'AWS S3 Bucket Feed'

  return (
    <CollapsibleSection title="Credentials" subtitle="The AWS identity used to reach the feed." summary={awsCredentialsSummary(form)} defaultOpen={isNew}>
      <div className="space-y-4">
        {offersWorker ? (
          <Radio.Group className="flex flex-col gap-2" value={form.useWorkerCredentials} onChange={(event) => onChange(withWorkerCredentials(form, Boolean(event.target.value)))}>
            <Radio value={true}>Use the credentials configured on the worker</Radio>
            <Radio value={false}>Use an access key</Radio>
          </Radio.Group>
        ) : null}
        {showsAwsKeys(form) ? <AwsKeyFields {...props} /> : null}
      </div>
    </CollapsibleSection>
  )
}

function RegionSection({ form, onChange, isNew }: SectionProps) {
  return (
    <CollapsibleSection title="Region" subtitle="The AWS region the registry lives in." summary={regionSummary(form)} defaultOpen={isNew}>
      <Field label="Region" help="For example us-east-1 or ap-southeast-1.">
        <Input aria-label="Region" value={form.awsRegion} placeholder="us-east-1" onChange={(event) => onChange({ ...form, awsRegion: event.target.value })} />
      </Field>
    </CollapsibleSection>
  )
}

function CredentialChoice({ form, onChange }: SectionProps) {
  return (
    <Radio.Group className="flex flex-col gap-2" value={form.credentialType} onChange={(event) => onChange(withCredentialType(form, event.target.value as FeedCredentialType))}>
      {credentialChoices(form.feedType).map((choice) => <Radio key={choice} value={choice}>{CREDENTIAL_LABEL[choice]}</Radio>)}
    </Radio.Group>
  )
}

function CredentialsSection(props: SectionProps) {
  const { form, onChange, isNew, hasStoredSecret } = props
  const subtitle = hasCredentialChoice(form.feedType) ? 'How Squid signs in to the feed.' : 'Leave blank if the feed does not need authentication.'
  const label = secretLabel(form)

  return (
    <CollapsibleSection title="Credentials" subtitle={subtitle} summary={credentialsSummary(form, hasStoredSecret)} defaultOpen={isNew}>
      <div className="space-y-4">
        {hasCredentialChoice(form.feedType) ? <CredentialChoice {...props} /> : null}
        {showsUsername(form) ? (
          <Field label="Username">
            <Input aria-label="Username" value={form.username} autoComplete="off" onChange={(event) => onChange({ ...form, username: event.target.value })} />
          </Field>
        ) : null}
        {showsSecret(form) ? <SecretField key={label} label={label} stored={hasStoredSecret} value={form.password} onChange={(password) => onChange({ ...form, password })} /> : null}
      </div>
    </CollapsibleSection>
  )
}

function NuGetSection({ form, onChange }: SectionProps) {
  return (
    <CollapsibleSection title="Extended API" subtitle="Faster package lookups on feeds that support it." summary={nugetSummary(form)}>
      <Checkbox checked={form.nugetExtended} onChange={(event) => onChange({ ...form, nugetExtended: event.target.checked })}>Use the extended API</Checkbox>
      <div className="mt-1 text-xs leading-5 text-slate-500">Some older feeds do not support it. Turn it off if creating a release does not offer the latest package version.</div>
    </CollapsibleSection>
  )
}

export function FeedFormSections(props: FeedSectionsProps) {
  const visible = feedSections(props.form.feedType)

  return (
    <div className="space-y-3">
      <NameSection {...props} />
      {visible.url ? <UrlSection {...props} /> : null}
      {visible.awsCredentials ? <AwsCredentialsSection {...props} /> : null}
      {visible.awsRegion ? <RegionSection {...props} /> : null}
      {visible.credentials ? <CredentialsSection {...props} /> : null}
      {visible.registry ? <RegistrySection {...props} /> : null}
      {visible.retry ? <RetrySection {...props} /> : null}
      {visible.nuget ? <NuGetSection {...props} /> : null}
    </div>
  )
}

// ── Feed type picker (first step of "Add Feed") ──────────────────────────────

const GROUPS: FeedTypeGroup[] = ['Container registries', 'Package repositories']

export function FeedTypePicker({ linkFor }: { linkFor: (feedType: string) => string }) {
  return (
    <div className="space-y-6">
      {GROUPS.map((group) => (
        <section key={group}>
          <h2 className="m-0 mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">{group}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FEED_TYPE_CHOICES.filter((choice) => choice.group === group).map((choice) => (
              <Link key={choice.value} to={linkFor(choice.value)} className="sq-feed-type-card">
                <span className="sq-list-row-icon"><FeedTypeIcon feedType={choice.value} /></span>
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-semibold text-slate-800">{feedTypeMeta(choice.value).label}</span>
                  <span className="mt-0.5 block text-[12.5px] leading-5 text-slate-500">{choice.description}</span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
