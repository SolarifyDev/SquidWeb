import React, { useEffect, useState } from 'react'
import { message } from 'antd'
import { ClusterOutlined } from '@ant-design/icons'
import { EmptyState, ListRows, ListSkeleton, ResourceRow } from 'components/listPage/ListPage'
import { getMachines, type MachineDto } from 'pages/apis/machine'

function useTargetsUsingPolicy(policyId: number, spaceId: number): MachineDto[] | null {
  const [targets, setTargets] = useState<MachineDto[] | null>(null)

  useEffect(() => {
    let mounted = true

    getMachines({ pageIndex: 1, pageSize: 1000, spaceId })
      .then((response) => {
        if (!mounted) return
        setTargets((response.machines ?? []).filter((machine) => machine.machinePolicyId === policyId).sort((left, right) => left.name.localeCompare(right.name, undefined, { sensitivity: 'base' })))
      })
      .catch(() => {
        if (!mounted) return
        setTargets([])
        message.error('Failed to load the targets using this policy')
      })

    return () => { mounted = false }
  }, [policyId, spaceId])

  return targets
}

// Deployment targets that use this policy, each linking to its target page.
export function PolicyUsage({ policyId, spaceId, spaceSlug }: { policyId: number; spaceId: number; spaceSlug: string }) {
  const targets = useTargetsUsingPolicy(policyId, spaceId)

  if (!targets) return <ListSkeleton rows={3} />
  if (targets.length === 0) return <EmptyState icon={<ClusterOutlined />} title="No targets use this policy" description="Choose this policy on a deployment target's settings to apply its health checks, updates and clean-up rules." />

  return (
    <ListRows>
      {targets.map((target) => <ResourceRow key={target.id} to={`/${spaceSlug}/deployment/targets/${target.id}`} icon={<ClusterOutlined />} title={target.name} description={target.roles?.join(', ') || undefined} />)}
    </ListRows>
  )
}
