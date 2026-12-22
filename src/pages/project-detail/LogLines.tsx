import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ServerTaskLogElementDto } from 'pages/apis/serverTask';
import { formatLogLine, type FormattedLogLine } from './logLineText';

/** Lines are drawn in blocks, and only the blocks near the part in sight, so a log of 100,000 lines scrolls like a short one. */
export const BLOCK_LINES = 100;
const LINE_HEIGHT = 24;
/** How far outside the part in sight blocks are drawn already. */
const AHEAD_PX = 1200;

const formattedLines = new WeakMap<ServerTaskLogElementDto, FormattedLogLine>();

function formatted(line: ServerTaskLogElementDto): FormattedLogLine {
  let result = formattedLines.get(line);
  if (!result) formattedLines.set(line, (result = formatLogLine(line)));
  return result;
}

export interface LogLinesProps {
  /** In the order they are shown. */
  lines: ServerTaskLogElementDto[];
  depth: number;
  verbose: boolean;
  issuesOnly: boolean;
  /** Trimmed and in lower case. */
  query: string;
}

const detailOf = (line: ServerTaskLogElementDto, verbose: boolean) => formatted(line).detail ?? (verbose ? line.detail : null);

function isShown(line: ServerTaskLogElementDto, { verbose, issuesOnly, query }: LogLinesProps): boolean {
  const { text, category } = formatted(line);

  if (issuesOnly && category !== 'Warning' && category !== 'Error') return false;
  return !query || text.toLowerCase().includes(query) || (detailOf(line, verbose) ?? '').toLowerCase().includes(query);
}

/** The step's lines that pass the filter, as their places in the list; null when all do. */
function shownPlaces(props: LogLinesProps): number[] | null {
  if (!props.issuesOnly && !props.query) return null;
  return props.lines.flatMap((line, place) => (isShown(line, props) ? [place] : []));
}

export const LogLines = React.memo(function LogLines(props: LogLinesProps) {
  const { lines, depth, verbose, issuesOnly, query } = props;
  const places = useMemo(() => shownPlaces(props), [lines, verbose, issuesOnly, query]); // eslint-disable-line react-hooks/exhaustive-deps
  const count = places?.length ?? lines.length;

  return (
    <>
      {Array.from({ length: Math.ceil(count / BLOCK_LINES) }, (_, block) => (
        <LogBlock key={block} lines={lines} places={places} from={block * BLOCK_LINES} to={Math.min(count, (block + 1) * BLOCK_LINES)} depth={depth} verbose={verbose} />
      ))}
    </>
  );
});

interface LogBlockProps {
  lines: ServerTaskLogElementDto[];
  places: number[] | null;
  from: number;
  to: number;
  depth: number;
  verbose: boolean;
}

function LogBlock({ lines, places, from, to, depth, verbose }: LogBlockProps) {
  const ref = useRef<HTMLDivElement>(null);
  const height = useHeightWhileFar(ref, (to - from) * LINE_HEIGHT);

  return (
    <div ref={ref} style={height == null ? undefined : { height }}>
      {height == null && Array.from({ length: to - from }, (_, i) => {
        const place = places ? places[from + i] : from + i;
        return <LogLine key={lines[place].id} line={lines[place]} number={place + 1} depth={depth} detail={detailOf(lines[place], verbose)} />;
      })}
    </div>
  );
}

const LogLine = React.memo(function LogLine({ line, number, depth, detail }: { line: ServerTaskLogElementDto; number: number; depth: number; detail: string | null | undefined }) {
  const { text, category } = formatted(line);

  return (
    <div className="sq-task-line" data-category={category} style={{ paddingLeft: depth * 18 + 22 }}>
      <span className="sq-task-line-no">{number}</span>
      <div className="min-w-0 whitespace-pre-wrap break-words">
        {text}
        {detail ? <div className="text-[#71717a]">{detail}</div> : null}
      </div>
    </div>
  );
});

/** The element that scrolls around this one; null for the page itself. */
export function scrollerOf(element: HTMLElement | null): HTMLElement | null {
  for (let parent = element?.parentElement; parent; parent = parent.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent;
  }
  return null;
}

/** Null while the element is near the part in sight and has to be drawn; otherwise the height that holds its place. */
function useHeightWhileFar(ref: React.RefObject<HTMLElement>, estimate: number): number | null {
  const canTell = typeof IntersectionObserver !== 'undefined';
  const [height, setHeight] = useState<number | null>(canTell ? estimate : null);

  useEffect(() => {
    if (!canTell || !ref.current) return;

    const look = (entries: IntersectionObserverEntry[]) => {
      const last = entries.at(-1)!;
      setHeight(last.isIntersecting ? null : last.boundingClientRect.height);
    };
    const observer = new IntersectionObserver(look, { root: scrollerOf(ref.current), rootMargin: `${AHEAD_PX}px 0px` });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref, canTell]);

  return height;
}
