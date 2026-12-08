import React, { useEffect, useState } from 'react'
import { message } from 'antd'
import { PlusOutlined, SafetyCertificateOutlined } from '@ant-design/icons'
import { Link } from 'react-router-dom'
import { EmptyState, ListPage, ListPagination, ListRows, ListSearch, ListSkeleton, NoMatches, ResourceRow, StatusChip } from 'components/listPage/ListPage'
import { useClientList } from 'components/listPage/useClientList'
import { MachinePolicyDto, getMachinePolicies } from 'pages/apis/machinePolicy'
import { useSpace } from 'contexts/SpaceContext'
import { peekViewCache, writeViewCache } from 'utils/readCache'
import { policyListSummary, policyMatches, policyPath, sortPolicies } from './machinePolicyModel'

const NO_POLICIES: MachinePolicyDto[] = []

function useMachinePolicies(spaceId: number): MachinePolicyDto[] | null {
  const cacheKey = `machine-policies:${spaceId}`
  const [policies, setPolicies] = useState<MachinePolicyDto[] | null>(() => peekViewCache<MachinePolicyDto[]>(cacheKey) ?? null)

  useEffect(() => {
    let mounted = true
    const warm = peekViewCache<MachinePolicyDto[]>(cacheKey)
    if (warm) setPolicies(warm)

    getMachinePolicies()
      .then((response) => {
        if (!mounted) return
        const next = sortPolicies(response.machinePolicies ?? [])
        writeViewCache(cacheKey, next)
        setPolicies(next)
      })
      .catch(() => {
        if (!mounted) return
        if (!warm) {
          setPolicies([])
          message.error('Failed to load machine policies')
        }
      })

    return () => { mounted = false }
  }, [cacheKey])

  return policies
}

const MachinePolicies: React.FC = () => {
  const { space } = useSpace()
  const policies = useMachinePolicies(space.id)
  const list = useClientList(policies ?? NO_POLICIES, policyMatches)

  const addButton = <Link to={`/${space.slug}/infrastructure/machinepolicies/new`} className="sq-btn sq-btn-primary no-underline hover:no-underline"><PlusOutlined />Add Machine Policy</Link>

  const renderBody = () => {
    if (!policies) return <ListSkeleton />
    if (policies.length === 0) return <EmptyState icon={<SafetyCertificateOutlined />} title="No machine policies yet" description="Machine policies decide how often targets are health checked, what happens when they're unavailable, and how their agents are updated." action={addButton} />
    if (list.filtered.length === 0) return <NoMatches query={list.query} onClear={() => list.setQuery('')} />

    return (
      <ListRows>
        {list.visible.map((policy) => (
          <ResourceRow
            key={policy.id ?? policy.name}
            to={policyPath(space.slug, policy.id)}
            icon={<SafetyCertificateOutlined />}
            title={policy.name}
            badges={policy.isDefault ? <StatusChip tone="neutral" dot={false}>Default</StatusChip> : null}
            description={policy.description?.trim() || policyListSummary(policy)}
          />
        ))}
      </ListRows>
    )
  }

  return (
    <ListPage
      title="Machine Policies"
      description="Health checks, connectivity, updates and clean-up rules that deployment targets follow."
      actions={addButton}
      toolbar={policies && policies.length > 0 ? <ListSearch value={list.query} onChange={list.setQuery} placeholder="Filter by name or description…" /> : undefined}
      footer={<ListPagination page={list.page} pageSize={list.pageSize} total={list.filtered.length} onChange={list.setPage} />}
    >
      {renderBody()}
    </ListPage>
  )
}

export default MachinePolicies
