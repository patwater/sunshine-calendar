import type { CSSProperties } from "react";
import { addDays, atMinute, eventBounds, formatTime, sameDay } from "../../shared/time";
import type { CalendarEvent, CalendarSource } from "../../shared/types";

interface Props {
  anchor: Date;
  gridStart: Date;
  events: CalendarEvent[];
  sources: Map<string, CalendarSource>;
  selected: Set<string>;
  onSelect(ids: string[], additive: boolean): void;
  onOpen(event: CalendarEvent): void;
  onCreate(start: Date, end: Date, allDay: boolean): void;
  onDayClick(day: Date): void;
  onContextMenu(event: CalendarEvent, x: number, y: number): void;
}

const MAX_CHIPS = 4;

export function MonthView({ anchor, gridStart, events, sources, selected, onSelect, onOpen, onCreate, onDayClick, onContextMenu }: Props) {
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const today = new Date();
  const byDay = days.map((day) => {
    const next = addDays(day, 1);
    return events
      .filter((e) => {
        const { start, end } = eventBounds(e);
        return start < next && end > day;
      })
      .sort((a, b) => Number(b.allDay) - Number(a.allDay) || eventBounds(a).start.getTime() - eventBounds(b).start.getTime());
  });
  return (
    <div className="month">
      <div className="month-weekdays">
        {days.slice(0, 7).map((d) => <div key={d.getDay()}>{d.toLocaleDateString(undefined, { weekday: "short" })}</div>)}
      </div>
      <div className="month-grid">
        {days.map((day, i) => {
          const list = byDay[i];
          const outside = day.getMonth() !== anchor.getMonth();
          return (
            <div key={day.getTime()} className={["month-cell", outside ? "outside" : "", sameDay(day, today) ? "today" : ""].join(" ")}
              onDoubleClick={() => onCreate(atMinute(day, 9 * 60), atMinute(day, 10 * 60), false)}>
              <button className="month-date" onClick={() => onDayClick(day)} title="Open this day">{day.getDate()}</button>
              {list.slice(0, MAX_CHIPS).map((event) => (
                <div key={event.id} className={["month-chip", event.allDay ? "all-day" : "", selected.has(event.id) ? "selected" : ""].join(" ")}
                  style={{ "--c": sources.get(event.sourceId)?.color ?? "#888" } as CSSProperties}
                  onClick={(e) => { e.stopPropagation(); onSelect([event.id], e.ctrlKey || e.metaKey); }}
                  onDoubleClick={(e) => { e.stopPropagation(); onOpen(event); }}
                  onContextMenu={(e) => { e.preventDefault(); onContextMenu(event, e.clientX, e.clientY); }}
                  title={event.title}>
                  {!event.allDay && <span className="chip-time">{formatTime(eventBounds(event).start)}</span>}
                  <span className="chip-title">{event.title}</span>
                </div>
              ))}
              {list.length > MAX_CHIPS && (
                <button className="month-more" onClick={() => onDayClick(day)}>+{list.length - MAX_CHIPS} more</button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
