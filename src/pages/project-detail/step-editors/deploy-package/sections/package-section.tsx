import React from 'react'
import { AutoComplete, Input, Select } from 'antd'
import type { ExternalFeedDto } from 'pages/apis/externalFeed'
import { CollapsibleSection } from '../../shared/CollapsibleSection'
import { StepField, useStepValidationContext } from '../../shared/StepValidation'
import { isUnsupportedDeployPackageFeedType } from '../deploy-package-model'
import { Val, Empty } from '../../shared/Summary'

interface PackageSectionProps {
  feeds: ExternalFeedDto[]
  feedId: number | null
  feedType: string | null
  packageId: string
  packageVersion: string
  packageQuery: string
  packageOptions: string[]
  packageSearchLoading: boolean
  onFeedChange: (feedId: number, feedType: string | null) => void
  onPackageQueryChange: (value: string) => void
  onPackageIdChange: (value: string) => void
  onPackageVersionChange: (value: string) => void
}

function summarizePackage(feeds: ExternalFeedDto[], feedId: number | null, packageId: string, packageVersion: string): React.ReactNode {
  if (!packageId.trim()) return <Empty>No package has been selected</Empty>
  const feedName = feeds.find((f) => f.id === feedId)?.name
  return <>Deploy package <Val>{packageId.trim()}</Val>{packageVersion.trim() ? <> version <Val>{packageVersion.trim()}</Val></> : null}{feedName ? <> from feed <Val>{feedName}</Val></> : null}</>
}

export function PackageSection({
  feeds,
  feedId,
  feedType,
  packageId,
  packageVersion,
  packageQuery,
  packageOptions,
  packageSearchLoading,
  onFeedChange,
  onPackageQueryChange,
  onPackageIdChange,
  onPackageVersionChange,
}: PackageSectionProps) {
  const validation = useStepValidationContext()
  const feedError = validation.fieldError('package-feed')
  const packageIdError = validation.fieldError('package-id')

  return (
    <CollapsibleSection sectionId='package' required title='Package' subtitle='Select the package containing your application.' summary={summarizePackage(feeds, feedId, packageId, packageVersion)} defaultOpen>
      <div className='space-y-4'>
        <StepField label='Package feed' required fieldId='package-feed' error={feedError}>
          <Select
            className='w-full'
            showSearch
            optionFilterProp='label'
            placeholder='Select a feed'
            value={feedId ?? undefined}
            status={feedError ? 'error' : undefined}
            options={feeds.map((f) => ({ value: f.id, label: f.name }))}
            onChange={(value) => {
              const selected = feeds.find((f) => f.id === value)
              onFeedChange(value, selected?.feedType ?? null)
            }}
          />
          {feedId && isUnsupportedDeployPackageFeedType(feedType) ? (
            <div className='mt-1 text-xs text-amber-600'>
              This feed type cannot be installed by Deploy a Package. Use an archive-capable feed (NuGet/GitHub/HTTP).
            </div>
          ) : null}
        </StepField>
        <StepField label='Package ID' required fieldId='package-id' error={packageIdError}>
          <AutoComplete
            className='w-full'
            disabled={!feedId}
            status={packageIdError ? 'error' : undefined}
            placeholder={feedId ? 'Search or enter a package ID' : 'Select a feed first'}
            value={packageId}
            options={packageOptions.map((value) => ({ value }))}
            onSearch={onPackageQueryChange}
            onSelect={(value) => {
              onPackageQueryChange(value)
              onPackageIdChange(value)
            }}
            onChange={(value) => {
              onPackageQueryChange(value)
              onPackageIdChange(value)
              if (!value) onPackageVersionChange('')
            }}
            filterOption={false}
            allowClear
            notFoundContent={
              feedId && packageQuery.trim()
                ? packageSearchLoading
                  ? 'Searching packages...'
                  : 'No packages found'
                : feedId
                  ? null
                  : 'Select a feed first'
            }
          />
        </StepField>
        <div>
          <div className='mb-1 text-sm text-slate-700'>Version (optional)</div>
          <Input
            value={packageVersion}
            onChange={(e) => onPackageVersionChange(e.target.value)}
            placeholder='Leave empty to choose during release creation'
            disabled={!feedId || !packageId}
          />
          <div className='mt-1 text-xs text-slate-500'>
            Optional default for release creation. If set, the package can still be overridden when creating a release.
          </div>
        </div>
      </div>
    </CollapsibleSection>
  )
}
