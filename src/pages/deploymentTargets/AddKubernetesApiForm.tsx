import React, { useEffect, useState } from 'react'
import { Alert, message } from 'antd'
import { registerKubernetesApi, testKubernetesApiConnection, type RegisterKubernetesApiCommand } from 'pages/apis/machine'
import type { ConnectionTestResult } from 'pages/apis/connectionTest'
import { ConnectionFailure, ConnectionTestResultView } from 'components/connectionTest/ConnectionTestResultView'
import { apiErrorMessage, readFieldErrors, unmatchedFieldErrors, type ApiFieldError } from 'utils/apiErrors'
import { ActionButton, ExpandableFormCard, FormField, SectionHeading } from './targetFormFields'
import { AddFormFrame, TargetBasicsSections, useSectionToggles } from './AddTargetFormParts'
import { basicsProblem, type AddTargetFormProps } from './addTargetModel'
import KubernetesApiConnectionForm from './KubernetesApiConnectionForm'
import { KUBERNETES_API_FORM_FIELDS, buildKubernetesApiConnection, emptyKubernetesApiConnection } from './kubernetesApiConnection'
import { useCertificateOptions, useDeploymentAccountOptions, useEnvironmentOptions, useTargetTagOptions } from './useTargetFormOptions'

function CheckResults({ result, error, fieldErrors }: { result: ConnectionTestResult | null; error: string | null; fieldErrors: ApiFieldError[] }) {
  const unmatched = unmatchedFieldErrors(fieldErrors, KUBERNETES_API_FORM_FIELDS)
  if (!result && !error && unmatched.length === 0) return null

  return (
    <div className="space-y-3" data-testid="kubernetes-api-test-result">
      {unmatched.length > 0 && <Alert type="error" showIcon message="The target was not accepted" description={<ul className="m-0 pl-4">{unmatched.map((fieldError) => <li key={fieldError.field}>{fieldError.field}: {fieldError.message}</li>)}</ul>} />}
      {error && <ConnectionFailure title="Test could not run" cause={error} />}
      {result && <ConnectionTestResultView result={result} />}
    </div>
  )
}

export default function AddKubernetesApiForm({ spaceId, spaceSlug, onCancel, onCreated }: AddTargetFormProps) {
  const toggles = useSectionToggles({ displayName: true, environments: true, targetTags: true, authentication: true, kubernetesDetails: true, proxy: false, containerOptions: true })
  const environments = useEnvironmentOptions(spaceId)
  const tagOptions = useTargetTagOptions(spaceId)
  const accounts = useDeploymentAccountOptions(spaceId)
  const certificates = useCertificateOptions(spaceId)

  const [name, setName] = useState('')
  const [environmentIds, setEnvironmentIds] = useState<number[]>([])
  const [tags, setTags] = useState<string[]>([])
  const [connection, setConnection] = useState(emptyKubernetesApiConnection)
  const [containerOptions, setContainerOptions] = useState('')
  const [fieldErrors, setFieldErrors] = useState<ApiFieldError[]>([])
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null)
  const [testError, setTestError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Certificates may have been added in another tab since the form opened.
  useEffect(() => {
    if (connection.authType === 'certificate') void certificates.reload()
  }, [connection.authType]) // eslint-disable-line react-hooks/exhaustive-deps

  // The register body, or null after showing why it cannot be sent yet.
  const buildCommand = (): RegisterKubernetesApiCommand | null => {
    const problem = basicsProblem(name, environmentIds.length, tags.length)
    if (problem) { message.warning(problem); return null }

    const { payload, errors } = buildKubernetesApiConnection(connection)
    setFieldErrors(errors)

    if (errors.length > 0) {
      toggles.open('authentication', 'kubernetesDetails', 'proxy')
      message.warning(errors[0].message)
      return null
    }

    return { machineName: name.trim(), spaceId, roles: tags, environmentIds, ...payload }
  }

  const save = async () => {
    const command = buildCommand()
    if (!command) return

    setSaving(true)
    try {
      const result = await registerKubernetesApi(command)
      message.success('Kubernetes API target added')
      onCreated(result?.machineId)
    } catch (error) {
      const errors = readFieldErrors(error)
      setFieldErrors(errors)
      message.error(errors.length > 0 ? 'The target was not saved: fix the highlighted fields.' : apiErrorMessage(error, 'Failed to register Kubernetes API target'))
    } finally {
      setSaving(false)
    }
  }

  // Runs the real health check against the unsaved target, without saving it.
  const test = async () => {
    const command = buildCommand()
    if (!command) return

    setTesting(true)
    setTestResult(null)
    setTestError(null)
    try {
      setTestResult(await testKubernetesApiConnection(command))
    } catch (error) {
      setFieldErrors(readFieldErrors(error))
      setTestError(apiErrorMessage(error, 'The connection test could not be run'))
    } finally {
      setTesting(false)
    }
  }

  const footer = (
    <>
      <ActionButton onClick={onCancel}>Cancel</ActionButton>
      <ActionButton variant="secondary" busy={testing} busyLabel="Testing…" onClick={() => { void test() }}>Test connection</ActionButton>
      <ActionButton variant="primary" busy={saving} busyLabel="Saving…" onClick={() => { void save() }}>Save</ActionButton>
    </>
  )

  return (
    <AddFormFrame title="Add Kubernetes API" toggles={toggles} footer={footer} after={<CheckResults result={testResult} error={testError} fieldErrors={fieldErrors} />}>
      <TargetBasicsSections toggles={toggles} name={name} onName={setName} environments={environmentIds} onEnvironments={setEnvironmentIds} environmentOptions={environments.byId} loadingEnvironments={environments.loading} tags={tags} setTags={setTags} tagOptions={tagOptions} />

      <SectionHeading>Communication</SectionHeading>

      <KubernetesApiConnectionForm
        value={connection}
        onChange={setConnection}
        accounts={accounts.options}
        certificates={certificates.options}
        loadingAccounts={accounts.loading}
        loadingCertificates={certificates.loading}
        onRefreshAccounts={() => { void accounts.reload() }}
        onRefreshCertificates={() => { void certificates.reload() }}
        fieldErrors={fieldErrors}
        expanded={{ authentication: toggles.expanded.authentication, kubernetesDetails: toggles.expanded.kubernetesDetails, proxy: toggles.expanded.proxy }}
        onToggle={toggles.toggle}
        spaceSlug={spaceSlug}
      />

      <ExpandableFormCard title="Container Options" subtitle="Docker run options for container creation." summary={containerOptions.trim() || 'None (default)'} expanded={toggles.expanded.containerOptions} onToggle={() => toggles.toggle('containerOptions')}>
        <FormField label="Container Options" value={containerOptions} onChange={setContainerOptions} />
      </ExpandableFormCard>
    </AddFormFrame>
  )
}
