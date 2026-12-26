import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import squidLogo from 'assets/squid-logo.webp';
import type { SpaceDto } from 'pages/apis/space';
import { matchesQuery } from 'components/listPage/listModel';
import { SpacesIllustration } from './spaces/SpacesIllustration';
import { showsSpacesIntro } from './spaces/spaceModel';
import './spaces/spaces.css';

interface SpaceSwitcherDropdownProps {
  spaces: SpaceDto[];
  currentSpaceId: number;
  onSelectSpace: (space: SpaceDto) => void;
  onAddSpace: () => void;
  onClose: () => void;
}

const FILTER_FROM = 6;

const SpaceSwitcherDropdown: React.FC<SpaceSwitcherDropdownProps> = ({ spaces, currentSpaceId, onSelectSpace, onAddSpace, onClose }) => {
  useEscapeToClose(onClose);

  return (
    <div role="dialog" aria-label="Spaces" className="sq-spaces-panel">
      {showsSpacesIntro(spaces.length) ? <SpacesIntro onAddSpace={onAddSpace} /> : <SpaceList spaces={spaces} currentSpaceId={currentSpaceId} onSelectSpace={onSelectSpace} onAddSpace={onAddSpace} />}
    </div>
  );
};

function useEscapeToClose(onClose: () => void) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
}

// One space: nothing to switch to yet, so explain what spaces are for.
function SpacesIntro({ onAddSpace }: { onAddSpace: () => void }) {
  return (
    <div className="flex flex-col items-center px-8 pb-8 pt-7 text-center">
      <SpacesIllustration />
      <h3 className="m-0 mt-5 text-[17px] font-semibold leading-snug tracking-[-0.01em] text-slate-900">Give each team a space of its own</h3>
      <p className="m-0 mt-2 max-w-[300px] text-[13.5px] leading-[1.55] text-slate-500">A space keeps a team's projects, environments, targets and settings together, separate from everyone else's.</p>
      <button type="button" className="sq-btn sq-btn-primary mt-5" onClick={onAddSpace}><PlusOutlined />Add Space</button>
    </div>
  );
}

function SpaceList({ spaces, currentSpaceId, onSelectSpace, onAddSpace }: { spaces: SpaceDto[]; currentSpaceId: number; onSelectSpace: (space: SpaceDto) => void; onAddSpace: () => void }) {
  const [query, setQuery] = useState('');
  const visible = useMemo(() => spaces.filter((space) => matchesQuery(query, space.name, space.description)), [spaces, query]);

  return (
    <>
      {spaces.length >= FILTER_FROM ? <SpaceFilter value={query} onChange={setQuery} /> : <div className="px-4 pb-1 pt-3 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-slate-400">Spaces</div>}
      <div className="max-h-[360px] overflow-y-auto px-1.5 pb-1.5" role="listbox" aria-label="Spaces">
        {visible.map((space) => <SpaceRow key={space.id} space={space} current={space.id === currentSpaceId} onSelect={() => onSelectSpace(space)} />)}
        {visible.length === 0 ? <div className="px-3 py-6 text-center text-[13px] text-slate-400">No space matches “{query.trim()}”.</div> : null}
      </div>
      <div className="sq-spaces-footer">
        <button type="button" className="sq-btn sq-btn-quiet sq-btn-sm" onClick={onAddSpace}><PlusOutlined />Add Space</button>
      </div>
    </>
  );
}

function SpaceFilter({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);

  return (
    <label className="sq-spaces-filter">
      <SearchOutlined className="text-slate-400" />
      <input ref={ref} type="text" className="border-0" placeholder="Find a space…" value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function SpaceRow({ space, current, onSelect }: { space: SpaceDto; current: boolean; onSelect: () => void }) {
  return (
    <button type="button" role="option" aria-selected={current} className="sq-spaces-row" data-current={current} onClick={onSelect}>
      <span className="sq-spaces-logo"><img src={squidLogo} alt="" width="20" height="20" /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium">{space.name}</span>
        {space.description ? <span className="block truncate text-[12px] text-slate-400">{space.description}</span> : null}
      </span>
      {current ? <CheckOutlined className="text-squid-blue" /> : null}
    </button>
  );
}

export default SpaceSwitcherDropdown;
