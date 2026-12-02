import { useState, type CSSProperties } from "react";
import { addDays, sameDay, startOfMonth, startOfWeek } from "../../shared/time";
import type { CalendarSource, SourceProblem } from "../../shared/types";

interface Props {
  anchor: Date;
  visibleStart: Date;
  visibleEnd: Date;
  weekStartsOn: 0 | 1;
  sources: CalendarSource[];
  hidden: Set<string>;
  problems: SourceProblem[];
  loading: boolean;
  onJump(day: Date): void;
  onToggle(sourceId: string, visible: boolean): void;
  onConnect(): void;
}

function MiniMonth({ anchor, visibleStart, visibleEnd, weekStartsOn, onJump }: Pick<Props, "anchor" | "visibleStart" | "visibleEnd" | "weekStartsOn" | "onJump">) {
  const [month, setMonth] = useState(() => startOfMonth(anchor));
  const [lastAnchor, setLastAnchor] = useState(anchor);
  if (!sameDay(lastAnchor, anchor)) {
    setLastAnchor(anchor);
    setMonth(startOfMonth(anchor));
  }
  const start = startOfWeek(month, weekStartsOn);
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const today = new Date();
  return (
    <div className="mini-month">
      <div className="mini-head">
        <span>{month.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</span>
        <span>
          <button className="icon-button small" aria-label="Previous month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>‹</button>
          <button className="icon-button small" aria-label="Next month" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>›</button>
        </span>
      </div>
      <div className="mini-grid">
        {days.slice(0, 7).map((d) => <span key={`h${d.getDay()}`} className="mini-weekday">{d.toLocaleDateString(undefined, { weekday: "narrow" })}</span>)}
        {days.map((d) => {
          const inRange = d >= visibleStart && d < visibleEnd;
          const classes = ["mini-day", d.getMonth() !== month.getMonth() ? "outside" : "", sameDay(d, today) ? "today" : "", inRange ? "in-range" : ""].join(" ");
          return <button key={d.getTime()} className={classes} onClick={() => onJump(d)}>{d.getDate()}</button>;
        })}
      </div>
    </div>
  );
}

export function Sidebar(props: Props) {
  const groups = new Map<string, CalendarSource[]>();
  for (const s of props.sources) {
    if (s.title.startsWith("- ")) continue; // Archived calendars, as in the Mac app.
    groups.set(s.account, [...(groups.get(s.account) ?? []), s]);
  }
  return (
    <aside className="sidebar">
      <MiniMonth {...props} />
      <div className="calendar-list">
        {[...groups].map(([account, list]) => (
          <section key={account}>
            <h3 title={account}>{account}</h3>
            {list.map((s) => (
              <label key={s.id} className="calendar-item" title={s.writable ? s.title : `${s.title}\nRead-only: ${s.readOnlyReason ?? ""}`}>
                <input type="checkbox" checked={!props.hidden.has(s.id)} onChange={(e) => props.onToggle(s.id, e.target.checked)} style={{ "--c": s.color } as CSSProperties} />
                <span className="calendar-name">{s.title}</span>
                {!s.writable && <span className="lock" aria-label="Read-only">🔒</span>}
              </label>
            ))}
          </section>
        ))}
      </div>
      {props.problems.length > 0 && (
        <div className="problems">
          {props.problems.map((p, i) => (
            <div key={i} className="problem"><strong>{p.connection}</strong><span>{p.message}</span></div>
          ))}
        </div>
      )}
      <div className="sidebar-footer">
        <button className="connect-button" onClick={props.onConnect}>
          <span className="outlook-mark" aria-hidden>O</span> Connect Outlook &amp; calendars…
        </button>
        {props.loading && <div className="loading">Syncing…</div>}
      </div>
    </aside>
  );
}
