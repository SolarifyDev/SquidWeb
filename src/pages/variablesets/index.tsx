import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Input, Modal, Tooltip, message } from 'antd'
import {
  BoldOutlined,
  CodeOutlined,
  FontSizeOutlined,
  ItalicOutlined,
  LinkOutlined,
  OrderedListOutlined,
  PictureOutlined,
  PlusOutlined,
  ProfileOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons'
import {
  CreateVariableSet,
  formatVariableSetRouteId,
  GetVariableSet,
  loadVariableSets,
  VariableSetItem,
  VariableSetOwnerType,
} from 'pages/apis/variableSet'
import { useSpace } from 'contexts/SpaceContext'
import {
  EmptyState,
  ListPage,
  ListRows,
  ListSearch,
  ListSkeleton,
  NoMatches,
  ResourceRow,
} from 'components/listPage/ListPage'

const { TextArea } = Input

function parseVariableSetId(rawId: unknown): number | null {
  if (typeof rawId === 'number' && Number.isFinite(rawId)) return rawId

  const text = String(rawId ?? '').trim()
  if (!text) return null

  const direct = Number(text)
  if (Number.isFinite(direct)) return direct

  const tailMatch = text.match(/(\d+)$/)
  if (!tailMatch) return null

  const parsed = Number(tailMatch[1])
  return Number.isFinite(parsed) ? parsed : null
}

const VariableSets: React.FC = () => {
  const navigate = useNavigate()
  const { space } = useSpace()

  const [searchText, setSearchText] = useState('')
  const [showAddModal, setShowAddModal] = useState(false)
  const [newSetName, setNewSetName] = useState('')
  const [newSetDescription, setNewSetDescription] = useState('')
  const [showMarkdown, setShowMarkdown] = useState(false)
  const textAreaRef = useRef<any>(null)
  const [variableSets, setVariableSets] = useState<VariableSetItem[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const fetchVariableSets = async () => {
    const items = await loadVariableSets(setLoading, space.id)
    setVariableSets(items)
  }

  useEffect(() => {
    void fetchVariableSets()
  }, [space.id])

  const filteredSets = useMemo(() => {
    const query = searchText.trim().toLowerCase()
    if (!query) return variableSets
    return variableSets.filter(
      (set) =>
        set.name.toLowerCase().includes(query)
        || (set.description ?? '').toLowerCase().includes(query),
    )
  }, [searchText, variableSets])

  const handleSaveVariableSet = async () => {
    if (!newSetName.trim()) {
      message.warning('Please enter a variable set name')
      return
    }

    setSaving(true)
    try {
      await CreateVariableSet({
        ownerId: 0,
        ownerType: VariableSetOwnerType.LibraryVariableSet,
        spaceId: space.id,
        Name: newSetName.trim(),
        Description: newSetDescription.trim(),
        variables: [],
      })

      message.success('Variable set created')
      handleCancelModal()
      await fetchVariableSets()
    } catch (error) {
      console.error('Failed to create variable set', error)
      message.error('Failed to create variable set')
    } finally {
      setSaving(false)
    }
  }

  const handleCancelModal = () => {
    setShowAddModal(false)
    setNewSetName('')
    setNewSetDescription('')
    setShowMarkdown(false)
  }

  const handleItemClick = (item: VariableSetItem) => {
    const parsedId = parseVariableSetId((item as unknown as { id?: unknown }).id)
    if (parsedId == null) {
      message.error('Invalid variable set id')
      return
    }

    GetVariableSet(parsedId)
      .then(() => {
        navigate(`/${space.slug}/library/variables/${formatVariableSetRouteId(parsedId)}`)
      })
      .catch((error) => {
        console.error('Failed to load variable set detail', error)
        message.error('Failed to load variable set detail')
      })
  }

  const insertMarkdown = (before: string, after = '') => {
    const textarea = textAreaRef.current?.resizableTextArea?.textArea
    if (!textarea) return

    const start = textarea.selectionStart
    const end = textarea.selectionEnd
    const selectedText = newSetDescription.substring(start, end)
    const newText =
      newSetDescription.substring(0, start)
      + before
      + selectedText
      + after
      + newSetDescription.substring(end)

    setNewSetDescription(newText)

    setTimeout(() => {
      textarea.focus()
      const newCursorPos = start + before.length + selectedText.length
      textarea.setSelectionRange(newCursorPos, newCursorPos)
    }, 0)
  }

  const addButton = (
    <button type="button" className="sq-btn sq-btn-primary" onClick={() => setShowAddModal(true)}>
      <PlusOutlined />Add Variable Set
    </button>
  )

  const renderBody = () => {
    if (loading && variableSets.length === 0) return <ListSkeleton rows={4} />
    if (variableSets.length === 0) {
      return (
        <EmptyState
          icon={<ProfileOutlined />}
          title="No variable sets yet"
          description="Share common configuration values and secrets across multiple projects with reusable library variable sets."
          action={addButton}
        />
      )
    }
    if (filteredSets.length === 0) return <NoMatches query={searchText} onClear={() => setSearchText('')} />

    return (
      <ListRows>
        {filteredSets.map((item) => (
          <ResourceRow
            key={item.id}
            icon={<ProfileOutlined />}
            title={item.name}
            description={item.description || undefined}
            onClick={() => handleItemClick(item)}
          />
        ))}
      </ListRows>
    )
  }

  return (
    <>
      <ListPage
        title="Variable Sets"
        description="Shared variable collections that can be included across any project in this space."
        actions={addButton}
        toolbar={variableSets.length > 0 ? <ListSearch value={searchText} onChange={setSearchText} placeholder="Filter by name…" /> : undefined}
      >
        {renderBody()}
      </ListPage>

      <Modal
        title="Add Variable Set"
        open={showAddModal}
        onCancel={handleCancelModal}
        footer={
          <div className="flex items-center justify-end gap-2">
            <button type="button" className="sq-btn sq-btn-neutral" onClick={handleCancelModal} disabled={saving}>
              Cancel
            </button>
            <button
              type="button"
              className={`sq-btn sq-btn-primary ${saving ? 'is-loading' : ''}`}
              disabled={!newSetName.trim() || saving}
              aria-busy={saving}
              onClick={() => void handleSaveVariableSet()}
            >
              {saving ? <span className="sq-btn-spinner" aria-hidden /> : null}
              {saving ? 'Creating…' : 'Create'}
            </button>
          </div>
        }
        width={520}
        centered
      >
        <div className="space-y-4 pt-1">
          <div>
            <label className="mb-1.5 block text-[13px] font-medium text-slate-700">Name</label>
            <Input
              placeholder="e.g. Shared Database Config"
              value={newSetName}
              onChange={(e) => setNewSetName(e.target.value)}
              autoFocus
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-[13px] font-medium text-slate-700">Description</label>
              <button
                type="button"
                onClick={() => setShowMarkdown(!showMarkdown)}
                className="border-0 bg-transparent p-0 text-[12px] font-medium text-squid-blue hover:underline cursor-pointer"
              >
                {showMarkdown ? 'Hide formatting' : 'Markdown toolbar'}
              </button>
            </div>

            <div className={showMarkdown ? 'overflow-hidden rounded-[9px] border border-slate-900/[0.14]' : ''}>
              {showMarkdown && (
                <div className="flex items-center gap-1 px-2 py-1.5 bg-[#f8f9fb] border-b border-slate-900/[0.08] flex-wrap">
                  <Tooltip title="Bold"><Button type="text" size="small" icon={<BoldOutlined />} onClick={() => insertMarkdown('**', '**')} /></Tooltip>
                  <Tooltip title="Italic"><Button type="text" size="small" icon={<ItalicOutlined />} onClick={() => insertMarkdown('*', '*')} /></Tooltip>
                  <Tooltip title="Heading"><Button type="text" size="small" icon={<FontSizeOutlined />} onClick={() => insertMarkdown('### ', '')} /></Tooltip>
                  <Tooltip title="Ordered List"><Button type="text" size="small" icon={<OrderedListOutlined />} onClick={() => insertMarkdown('1. ', '')} /></Tooltip>
                  <Tooltip title="Bullet List"><Button type="text" size="small" icon={<UnorderedListOutlined />} onClick={() => insertMarkdown('- ', '')} /></Tooltip>
                  <Tooltip title="Link"><Button type="text" size="small" icon={<LinkOutlined />} onClick={() => insertMarkdown('[', '](url)')} /></Tooltip>
                  <Tooltip title="Image"><Button type="text" size="small" icon={<PictureOutlined />} onClick={() => insertMarkdown('![alt text](', ')')} /></Tooltip>
                  <Tooltip title="Inline Code"><Button type="text" size="small" icon={<CodeOutlined />} onClick={() => insertMarkdown('`', '`')} /></Tooltip>
                </div>
              )}

              <TextArea
                ref={textAreaRef}
                placeholder="Optional description of what these variables configure"
                value={newSetDescription}
                onChange={(e) => setNewSetDescription(e.target.value)}
                autoSize={{ minRows: 3, maxRows: 12 }}
                variant={showMarkdown ? 'borderless' : 'outlined'}
              />
            </div>
          </div>
        </div>
      </Modal>
    </>
  )
}

export default VariableSets
