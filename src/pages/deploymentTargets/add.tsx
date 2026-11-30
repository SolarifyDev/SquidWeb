import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { LeftOutlined } from '@ant-design/icons'
import PageContainer from 'components/PageContainer'
import { useSpace } from 'contexts/SpaceContext'
import TargetTypePicker from './TargetTypePicker'
import AddKubernetesAgentForm from './AddKubernetesAgentForm'
import AddKubernetesApiForm from './AddKubernetesApiForm'
import AddOpenClawForm from './AddOpenClawForm'
import AddSshForm from './AddSshForm'
import AddTentacleForm from './AddTentacleForm'
import { targetDetailPath, type AddTargetFormProps, type TargetKind } from './addTargetModel'

function AddTargetForm({ kind, ...props }: AddTargetFormProps & { kind: TargetKind }) {
  if (kind === 'kubernetes-agent') return <AddKubernetesAgentForm {...props} />
  if (kind === 'kubernetes-api') return <AddKubernetesApiForm {...props} />
  if (kind === 'openclaw') return <AddOpenClawForm {...props} />
  if (kind === 'ssh') return <AddSshForm {...props} />

  return <AddTentacleForm {...props} operatingSystem={kind === 'windows-tentacle' ? 'Windows' : 'Linux'} />
}

function PageHeading({ backTo, backLabel, onBack, title, description }: { backTo: string; backLabel: string; onBack?: () => void; title: string; description: string }) {
  const back = <><LeftOutlined style={{ fontSize: 10 }} />{backLabel}</>
  const backClass = 'inline-flex items-center gap-1 border-0 bg-transparent p-0 text-[12.5px] text-slate-500 hover:text-slate-800 cursor-pointer'

  return (
    <div className="mb-5">
      {onBack ? <button type="button" className={backClass} onClick={onBack}>{back}</button> : <Link to={backTo} className={backClass}>{back}</Link>}
      <h1 className="m-0 mt-1.5 text-[22px] font-semibold tracking-[-0.02em] text-slate-900">{title}</h1>
      <p className="m-0 mt-1 max-w-[680px] text-[13.5px] leading-5 text-slate-500">{description}</p>
    </div>
  )
}

// Octopus flow: choose a target type, fill in its settings, land on the new target.
const AddDeploymentTargetPage: React.FC = () => {
  const navigate = useNavigate()
  const { space } = useSpace()
  const [kind, setKind] = useState<TargetKind | null>(null)
  const listPath = `/${space.slug}/deployment/targets`

  return (
    <PageContainer>
      {kind
        ? <PageHeading backTo={listPath} backLabel="Choose another type" onBack={() => setKind(null)} title="Add Deployment Target" description="Fill in the settings below. Everything except the name, environments and tags has a sensible default." />
        : <PageHeading backTo={listPath} backLabel="Deployment Targets" title="Add Deployment Target" description="What kind of deployment target do you want to set up?" />}
      <div className="rounded-xl border border-slate-900/[0.08] bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        {kind
          ? <AddTargetForm key={kind} kind={kind} spaceId={space.id} spaceSlug={space.slug} onCancel={() => setKind(null)} onCreated={(machineId) => navigate(targetDetailPath(space.slug, machineId))} />
          : <TargetTypePicker onChoose={setKind} />}
      </div>
    </PageContainer>
  )
}

export default AddDeploymentTargetPage
