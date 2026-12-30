import React from 'react';
import { AppstoreOutlined, BranchesOutlined, CloudDownloadOutlined, CloudServerOutlined, ClusterOutlined, KeyOutlined, ProfileOutlined, SafetyCertificateOutlined, SafetyOutlined } from '@ant-design/icons';
import { ProjectAvatar } from 'pages/project/ProjectAvatar';
import { highlightSegments, type MatchRange, type SearchKind } from './searchModel';

const KIND_ICON: Record<Exclude<SearchKind, 'project'>, React.ReactNode> = {
  page: <AppstoreOutlined />,
  environment: <ClusterOutlined />,
  target: <CloudServerOutlined />,
  account: <KeyOutlined />,
  certificate: <SafetyCertificateOutlined />,
  feed: <CloudDownloadOutlined />,
  lifecycle: <BranchesOutlined />,
  policy: <SafetyOutlined />,
  variableSet: <ProfileOutlined />,
};

export function Highlighted({ text, ranges }: { text: string; ranges: MatchRange[] }) {
  return (
    <>
      {highlightSegments(text, ranges).map((segment, index) => (segment.match ? <mark key={index} className="sq-search-mark">{segment.text}</mark> : <React.Fragment key={index}>{segment.text}</React.Fragment>))}
    </>
  );
}

interface SearchRowProps {
  id: string;
  kind: SearchKind;
  title: string;
  subtitle?: string;
  ranges?: MatchRange[];
  active: boolean;
  onSelect: () => void;
  onHover: () => void;
}

export const SearchRow = React.forwardRef<HTMLButtonElement, SearchRowProps>(function SearchRow({ id, kind, title, subtitle, ranges = [], active, onSelect, onHover }, ref) {
  return (
    <button ref={ref} id={id} type="button" role="option" aria-selected={active} className="sq-search-row" data-active={active} onMouseDown={(event) => event.preventDefault()} onMouseMove={onHover} onClick={onSelect}>
      {kind === 'project' ? <ProjectAvatar name={title} size={32} /> : <span className="sq-search-kind">{KIND_ICON[kind]}</span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-medium text-slate-800"><Highlighted text={title} ranges={ranges} /></span>
        {subtitle ? <span className="block truncate text-[12px] text-slate-400">{subtitle}</span> : null}
      </span>
      {active ? <kbd className="sq-search-enter" aria-hidden>↵</kbd> : null}
    </button>
  );
});

export function SectionTitle({ title, note }: { title: string; note?: string }) {
  return (
    <div className="flex items-baseline gap-2 px-3 pb-1.5 pt-3">
      <span className="text-[12.5px] font-semibold text-slate-700">{title}</span>
      {note ? <span className="text-[12px] text-slate-400">{note}</span> : null}
    </div>
  );
}
