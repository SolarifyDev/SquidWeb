import React from 'react'
import { SafetyCertificateOutlined } from '@ant-design/icons'
import PageContainer from 'components/PageContainer'
import { DetailHeader, StatusChip } from 'components/listPage/ListPage'
import { CollapsibleSection } from 'pages/project-detail/step-editors/shared/CollapsibleSection'
import { SectionGroup } from 'pages/project-detail/step-editors/shared/SectionGroup'
import type { EnvironmentDto } from 'pages/apis/environment'
import { environmentSummary, expiryStatus, formatDay, type CertificateItem } from './certificatesModel'

interface CertificateDetailProps {
  cert: CertificateItem
  backTo: string
  environments: EnvironmentDto[]
  onDelete: () => void
}

function detailRows(cert: CertificateItem): [string, string][] {
  return [
    ['Subject', cert.subject],
    ['Issuer', cert.issuer],
    ['Valid from', formatDay(cert.notBefore)],
    ['Valid until', formatDay(cert.notAfter)],
    ['Thumbprint', cert.thumbprint],
    ['Has private key', cert.hasPrivateKey ? 'Yes' : 'No'],
    ['Self-signed', cert.selfSigned ? 'Yes' : 'No'],
    ['Format', cert.format],
    ['Version', cert.version ? String(cert.version) : ''],
    ['Serial number', cert.serialNumber],
    ['Signature algorithm', cert.signatureAlgorithmName],
  ]
}

function DetailList({ cert }: { cert: CertificateItem }) {
  return (
    <dl className="m-0 grid gap-x-6 gap-y-2 text-[13px]" style={{ gridTemplateColumns: '150px 1fr' }}>
      {detailRows(cert).map(([label, value]) => (
        <React.Fragment key={label}>
          <dt className="text-slate-500">{label}</dt>
          <dd className={`m-0 break-all ${value ? 'text-slate-800' : 'text-slate-400'}`}>{value || '—'}</dd>
        </React.Fragment>
      ))}
    </dl>
  )
}

function ReadOnlyText({ value, empty }: { value: string; empty: string }) {
  return <div className={`whitespace-pre-wrap text-[13px] ${value ? 'text-slate-700' : 'text-slate-400'}`}>{value || empty}</div>
}

// The server has no certificate update yet, so the detail is read-only: what the certificate is, where it may be used, and Delete.
export default function CertificateDetail({ cert, backTo, environments, onDelete }: CertificateDetailProps) {
  const expiry = expiryStatus(cert, new Date())
  const names = new Map(environments.map((environment) => [environment.id, environment.name]))
  const badges = <>{expiry ? <StatusChip tone={expiry.tone}>{expiry.label}</StatusChip> : null}{cert.archived ? <StatusChip tone="neutral" dot={false}>Archived</StatusChip> : null}</>

  return (
    <PageContainer>
      <DetailHeader backTo={backTo} backLabel="Certificates" icon={<SafetyCertificateOutlined />} title={cert.name} badges={badges} menu={[{ key: 'delete', label: 'Delete', danger: true, onClick: onDelete }]} />

      <div className="space-y-4">
        <SectionGroup title="Certificate">
          <CollapsibleSection title="Notes" subtitle="Notes about where this certificate is used." summary={cert.notes || 'No notes'}><ReadOnlyText value={cert.notes} empty="No notes" /></CollapsibleSection>
          <CollapsibleSection title="Details" subtitle="Read from the certificate itself." summary={cert.subjectCommonName || cert.subject || cert.thumbprint} defaultOpen><DetailList cert={cert} /></CollapsibleSection>
        </SectionGroup>

        <SectionGroup title="Restrictions">
          <CollapsibleSection title="Environments" subtitle="The environments that can use this certificate." summary={environmentSummary(cert.environmentIds, names)}><ReadOnlyText value={environmentSummary(cert.environmentIds, names)} empty="" /></CollapsibleSection>
        </SectionGroup>

        <p className="m-0 text-xs text-slate-400">Certificates cannot be edited yet. To change one, add a new certificate and delete this one.</p>
      </div>
    </PageContainer>
  )
}
