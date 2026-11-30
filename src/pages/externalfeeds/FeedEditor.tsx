import React, { useEffect, useState } from 'react'
import { message } from 'antd'
import { Link } from 'react-router-dom'
import PageContainer from 'components/PageContainer'
import { DetailHeader, StatusChip, confirmDelete } from 'components/listPage/ListPage'
import { isDirty } from 'components/listPage/listModel'
import { showDeleteFailure } from 'components/deleteFailure'
import { ExternalFeedDto, createExternalFeed, deleteExternalFeed, updateExternalFeed } from 'pages/apis/externalFeed'
import { apiErrorMessage } from 'utils/apiErrors'
import { FeedForm, buildCreateCommand, buildUpdateCommand, feedTypeMeta, nameError, readFeedForm } from './externalFeedModel'
import { FeedFormSections, FeedTypeIcon } from './ExternalFeedSections'
import { FeedTestModal } from './FeedTestModal'

interface FeedEditorProps {
  spaceId: number
  feedType: string
  feed?: ExternalFeedDto
  listPath: string
  changeTypePath: string
  onSaved: (feed: ExternalFeedDto, created: boolean) => void
  onDeleted: (feed: ExternalFeedDto) => void
}

function useFeedForm(feedType: string, feed?: ExternalFeedDto) {
  const [loaded, setLoaded] = useState<FeedForm>(() => readFeedForm(feedType, feed))
  const [form, setForm] = useState<FeedForm>(loaded)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    const next = readFeedForm(feedType, feed)
    setLoaded(next)
    setForm(next)
    setVersion((current) => current + 1)
  }, [feedType, feed])

  return { form, setForm, version, dirty: isDirty(loaded, form) }
}

async function saveFeed(form: FeedForm, spaceId: number, feed?: ExternalFeedDto): Promise<ExternalFeedDto> {
  if (feed) return updateExternalFeed(buildUpdateCommand(form, feed, spaceId))

  return createExternalFeed(buildCreateCommand(form, spaceId))
}

function TestButton({ dirty, onClick }: { dirty: boolean; onClick: () => void }) {
  return (
    <button type="button" className="sq-btn sq-btn-secondary" disabled={dirty} onClick={onClick} title={dirty ? 'Save your changes first — Test uses the saved feed' : 'Check the connection and search the feed'}>
      Test
    </button>
  )
}

// Create and edit share one page: a sticky header (Save greyed until dirty, ⋮ Delete) above Octopus-style expander sections.
export function FeedEditor({ spaceId, feedType, feed, listPath, changeTypePath, onSaved, onDeleted }: FeedEditorProps) {
  const { form, setForm, version, dirty } = useFeedForm(feedType, feed)
  const [saving, setSaving] = useState(false)
  const [showErrors, setShowErrors] = useState(false)
  const [testing, setTesting] = useState(false)
  const isNew = !feed

  const handleSave = async () => {
    if (nameError(form)) { setShowErrors(true); return }

    setSaving(true)
    try {
      const saved = await saveFeed(form, spaceId, feed)
      message.success(isNew ? 'Feed created' : 'Saved')
      onSaved(saved, isNew)
    } catch (error) {
      message.error(apiErrorMessage(error, 'The feed could not be saved'))
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = () => {
    if (!feed) return

    confirmDelete({
      kind: 'feed',
      name: feed.name,
      consequence: 'Steps and channels that pull packages from this feed will fail until they are pointed at another feed.',
      onConfirm: () => deleteExternalFeed(feed.id).then(() => onDeleted(feed)).catch((error) => showDeleteFailure(error, 'The feed could not be deleted')),
    })
  }

  const typeBadge = (
    <span className="flex items-center gap-2">
      <StatusChip tone="neutral" dot={false}>{feedTypeMeta(feedType).label}</StatusChip>
      {isNew ? <Link to={changeTypePath} className="text-[12.5px] text-squid-blue hover:underline">Change type</Link> : null}
    </span>
  )

  return (
    <PageContainer>
      <DetailHeader
        backTo={listPath}
        backLabel="External Feeds"
        title={form.name.trim() || (feed?.name ?? 'New feed')}
        icon={<FeedTypeIcon feedType={feedType} />}
        badges={typeBadge}
        dirty={dirty}
        saving={saving}
        onSave={() => void handleSave()}
        saveLabel={isNew ? 'Create' : 'Save'}
        menu={isNew ? undefined : [{ key: 'delete', label: 'Delete', danger: true, onClick: handleDelete }]}
        extra={isNew ? undefined : <TestButton dirty={dirty} onClick={() => setTesting(true)} />}
      />

      <div key={version} className="max-w-[920px]">
        <FeedFormSections form={form} onChange={setForm} isNew={isNew} hasStoredSecret={!!feed?.passwordHasValue} showErrors={showErrors} />
      </div>

      <FeedTestModal feed={testing ? feed ?? null : null} onClose={() => setTesting(false)} />
    </PageContainer>
  )
}
