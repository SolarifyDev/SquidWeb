import React, { useState } from 'react'
import { WindowsOutlined } from '@ant-design/icons'
import { EmptyState, ListSearch } from 'components/listPage/ListPage'
import { COMING_SOON, cardsByCategory, matchesTypeQuery, TARGET_TYPE_CARDS, type TargetKind, type TargetTypeCard } from './addTargetModel'
import { KubernetesGlyph, OpenClawGlyph, TargetTypeIcon } from './targetVisuals'

const CATEGORY_BLURB: Record<string, string> = {
  Kubernetes: 'Deploy to a Kubernetes cluster.',
  OpenClaw: 'Run agent tools through an OpenClaw gateway.',
  Linux: 'Deploy to Linux servers through a Tentacle or SSH.',
  Windows: 'Deploy to Windows servers through a Tentacle.',
}

function CardIcon({ card }: { card: TargetTypeCard }) {
  if (card.category === 'Kubernetes') return <span className="text-[#326ce5]"><KubernetesGlyph size={22} /></span>
  if (card.category === 'OpenClaw') return <OpenClawGlyph size={24} />
  if (card.category === 'Windows') return <WindowsOutlined className="text-[20px] text-[#1e3a8a]" />

  return <span className="text-[18px] text-slate-700"><TargetTypeIcon type={card.title} /></span>
}

function TypeCard({ card, onChoose }: { card: TargetTypeCard; onChoose: (kind: TargetKind) => void }) {
  return (
    <button type="button" onClick={() => onChoose(card.kind)} className="group flex w-full items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:-translate-y-px hover:border-emerald-600/60 hover:shadow-[0_4px_14px_rgba(15,23,42,0.06)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500">
      <span className="inline-flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-[10px] bg-slate-50 ring-1 ring-slate-200/70"><CardIcon card={card} /></span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="text-[14px] font-semibold text-slate-900">{card.title}</span>
          {card.recommended ? <span className="sq-chip" style={{ background: 'rgba(0, 135, 77, 0.09)', color: '#006b3d' }}>Recommended</span> : null}
        </span>
        <span className="mt-0.5 block text-[13px] leading-5 text-slate-500">{card.description}</span>
      </span>
    </button>
  )
}

function ComingSoon() {
  return (
    <section>
      <h3 className="m-0 mb-2 text-[12px] font-semibold uppercase tracking-[0.06em] text-slate-400">Coming soon</h3>
      <div className="flex flex-wrap gap-2">
        {COMING_SOON.map((name) => <span key={name} className="rounded-full border border-dashed border-slate-300 px-3 py-1 text-[12.5px] text-slate-400">{name}</span>)}
      </div>
    </section>
  )
}

// "What kind of target?" — one card per type, grouped by platform, with a filter for people who know what they want.
export default function TargetTypePicker({ onChoose }: { onChoose: (kind: TargetKind) => void }) {
  const [query, setQuery] = useState('')
  const groups = cardsByCategory(TARGET_TYPE_CARDS.filter((card) => matchesTypeQuery(card, query)))

  return (
    <div className="space-y-6">
      <ListSearch value={query} onChange={setQuery} placeholder="Filter target types…" />
      {groups.length === 0 ? <EmptyState title={`No target type matches “${query.trim()}”`} description="Try Kubernetes, Linux, Windows, SSH or OpenClaw." /> : null}
      {groups.map((group) => (
        <section key={group.category}>
          <div className="mb-2 flex items-baseline gap-2">
            <h3 className="m-0 text-[14px] font-semibold text-slate-800">{group.category}</h3>
            <span className="text-[12.5px] text-slate-500">{CATEGORY_BLURB[group.category]}</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {group.cards.map((card) => <TypeCard key={card.kind} card={card} onChoose={onChoose} />)}
          </div>
        </section>
      ))}
      {query.trim() ? null : <ComingSoon />}
    </div>
  )
}
