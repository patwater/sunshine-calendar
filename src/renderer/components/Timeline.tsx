import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { daylightGradient, elevationProfile, sunTransitions, type SunCoordinate } from "../../shared/daylight";
import { layoutAllDay, layoutDay } from "../../shared/layout";
import { DAY, addDays, atMinute, eventBounds, formatHourLabel, formatTime, minuteOfDay, sameDay, snapMinutes, startOfDay, toDateKey } from "../../shared/time";
import type { CalendarEvent, CalendarSource, TwilightMode, WeatherForecast } from "../../shared/types";
import { HOUR_PX, PX_PER_MINUTE, type BankHitTest, type BankTarget, type EventChange, type Slot, type SlotPreview, type TimelineHitTest } from "../dragTypes";
import { shortTemperature, temperature, weatherEmoji, weatherLabel } from "../weatherCodes";

interface Props {
  days: Date[];
  events: CalendarEvent[];
  sources: Map<string, CalendarSource>;
  selected: Set<string>;
  daylight: { enabled: boolean; twilight: TwilightMode; coordinate?: SunCoordinate; place?: string };
  weather?: WeatherForecast;
  dark: boolean;
  externalPreview: SlotPreview | null;
  bankHitTest: BankHitTest;
  registerHitTest(fn: TimelineHitTest): void;
  onBankHover(target: BankTarget | null): void;
  onSelect(ids: string[], additive: boolean): void;
  onOpen(event: CalendarEvent): void;
  onCreate(start: Date, end: Date, allDay: boolean): void;
  onMove(changes: EventChange[]): void;
  onDropToBank(events: CalendarEvent[], target: BankTarget): void;
  onContextMenu(event: CalendarEvent, x: number, y: number): void;
  onDayClick(day: Date): void;
  notify(message: string): void;
}

type Interaction =
  | { type: "move"; x: number; y: number; origin: Slot; ids: string[]; started: boolean; deltaMin: number; deltaDays: number; bank: BankTarget | null }
  | { type: "resize"; event: CalendarEvent; edge: "start" | "end"; y: number; started: boolean; deltaMin: number }
  | { type: "create"; dayIndex: number; from: number; to: number; started: boolean; y: number };

interface Segment {
  event: CalendarEvent;
  dayIndex: number;
  start: number;
  end: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
}

const snapStep = (e: { shiftKey: boolean; altKey: boolean }) => (e.shiftKey ? 1 : e.altKey ? 5 : 15);

function segmentsFor(event: CalendarEvent, days: Date[], startOverride?: Date, endOverride?: Date): Segment[] {
  const bounds = eventBounds(event);
  const start = startOverride ?? bounds.start, end = endOverride ?? bounds.end;
  const result: Segment[] = [];
  days.forEach((day, dayIndex) => {
    const dayStart = day, dayEnd = addDays(day, 1);
    if (end <= dayStart || start >= dayEnd) return;
    const s = start > dayStart ? minuteOfDay(start) : 0;
    const f = end < dayEnd ? minuteOfDay(end) : 1440;
    result.push({ event, dayIndex, start: s, end: Math.max(f, s), continuesBefore: start < dayStart, continuesAfter: end > dayEnd });
  });
  return result;
}

export function Timeline(props: Props) {
  const { days, events, sources, selected, daylight, weather, dark } = props;
  const scroller = useRef<HTMLDivElement>(null);
  const columns = useRef<HTMLDivElement>(null);
  const interaction = useRef<Interaction | null>(null);
  const [preview, setPreview] = useState<Interaction | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // Start scrolled to the morning, or just before the current hour when today is visible.
  useLayoutEffect(() => {
    if (!scroller.current) return;
    const today = days.some((d) => sameDay(d, new Date()));
    const hour = today ? Math.max(0, new Date().getHours() - 2) : 7;
    scroller.current.scrollTop = Math.min(hour, 7) * HOUR_PX;
    // Only on first mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hitTest: TimelineHitTest = useCallback((clientX, clientY) => {
    const el = columns.current, sc = scroller.current;
    if (!el || !sc) return null;
    const rect = el.getBoundingClientRect(), view = sc.getBoundingClientRect();
    if (clientX < rect.left || clientX > rect.right || clientY < view.top || clientY > view.bottom) return null;
    const dayIndex = Math.min(days.length - 1, Math.max(0, Math.floor(((clientX - rect.left) / rect.width) * days.length)));
    const minute = Math.min(1440, Math.max(0, (clientY - rect.top) / PX_PER_MINUTE));
    return { dayIndex, minute };
  }, [days.length]);

  useEffect(() => props.registerHitTest(hitTest), [hitTest, props.registerHitTest]);

  const timed = useMemo(() => events.filter((e) => !e.allDay), [events]);
  const allDay = useMemo(() => events.filter((e) => e.allDay), [events]);

  const segmentsByDay = useMemo(() => {
    const byDay: Segment[][] = days.map(() => []);
    for (const event of timed) for (const segment of segmentsFor(event, days)) byDay[segment.dayIndex].push(segment);
    return byDay;
  }, [timed, days]);

  const layouts = useMemo(() => segmentsByDay.map((segments) => {
    const boxes = layoutDay(segments.map((s) => ({ id: s.event.id, start: s.start, end: s.end })));
    return new Map(boxes.map((b) => [b.id, b]));
  }), [segmentsByDay]);

  const profiles = useMemo(() => {
    if (!daylight.enabled || !daylight.coordinate) return null;
    const c = daylight.coordinate;
    return days.map((day) => elevationProfile(day, c, 10));
  }, [days, daylight.enabled, daylight.coordinate]);

  const transitions = useMemo(() => {
    if (!daylight.enabled || !daylight.coordinate) return [];
    const today = days.find((d) => sameDay(d, now)) ?? days[0];
    return sunTransitions(today, daylight.coordinate);
  }, [days, daylight.enabled, daylight.coordinate, now]);

  const hoursByDay = useMemo(() => {
    const map = new Map<string, WeatherForecast["hours"]>();
    for (const hour of weather?.hours ?? []) {
      const key = hour.time.slice(0, 10);
      map.set(key, [...(map.get(key) ?? []), hour]);
    }
    return map;
  }, [weather]);
  const dailyWeather = useMemo(() => new Map((weather?.days ?? []).map((d) => [d.date, d])), [weather]);

  // ----- Pointer interactions ---------------------------------------------------------------

  const finish = useCallback((commit: boolean, e?: PointerEvent) => {
    const current = interaction.current;
    interaction.current = null;
    setPreview(null);
    props.onBankHover(null);
    if (!commit || !current || !current.started) return;
    if (current.type === "move") {
      const moving = timed.filter((ev) => current.ids.includes(ev.id));
      if (current.bank) {
        props.onDropToBank(moving, current.bank);
        return;
      }
      if (current.deltaMin === 0 && current.deltaDays === 0) return;
      props.onMove(moving.map((event) => {
        const { start, end } = eventBounds(event);
        return { event, start: addDays(new Date(start.getTime() + current.deltaMin * 60_000), current.deltaDays), end: addDays(new Date(end.getTime() + current.deltaMin * 60_000), current.deltaDays) };
      }));
    } else if (current.type === "resize") {
      if (current.deltaMin === 0) return;
      const { start, end } = eventBounds(current.event);
      const nextStart = current.edge === "start" ? new Date(start.getTime() + current.deltaMin * 60_000) : start;
      const nextEnd = current.edge === "end" ? new Date(end.getTime() + current.deltaMin * 60_000) : end;
      if (nextEnd.getTime() - nextStart.getTime() < 60_000) return;
      props.onMove([{ event: current.event, start: nextStart, end: nextEnd }]);
    } else if (current.type === "create") {
      const from = Math.min(current.from, current.to), to = Math.max(current.from, current.to);
      if (to - from < 5) return;
      const day = days[current.dayIndex];
      props.onCreate(atMinute(day, from), atMinute(day, to), false);
    }
    void e;
  }, [days, timed, props]);

  const autoScroll = (clientY: number) => {
    const sc = scroller.current;
    if (!sc) return;
    const rect = sc.getBoundingClientRect();
    if (clientY < rect.top + 28) sc.scrollTop -= 12;
    else if (clientY > rect.bottom - 28) sc.scrollTop += 12;
  };

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const current = interaction.current;
      if (!current) return;
      const step = snapStep(e);
      if (current.type === "move") {
        if (!current.started && Math.hypot(e.clientX - current.x, e.clientY - current.y) < 4) return;
        current.started = true;
        autoScroll(e.clientY);
        const bank = props.bankHitTest(e.clientX, e.clientY);
        current.bank = bank;
        props.onBankHover(bank);
        const slot = hitTest(e.clientX, e.clientY);
        if (slot) {
          current.deltaDays = slot.dayIndex - current.origin.dayIndex;
          current.deltaMin = snapMinutes(slot.minute - current.origin.minute, step);
        }
      } else if (current.type === "resize") {
        if (!current.started && Math.abs(e.clientY - current.y) < 3) return;
        current.started = true;
        autoScroll(e.clientY);
        current.deltaMin = snapMinutes((e.clientY - current.y) / PX_PER_MINUTE, step);
      } else {
        if (!current.started && Math.abs(e.clientY - current.y) < 4) return;
        current.started = true;
        autoScroll(e.clientY);
        const slot = hitTest(e.clientX, e.clientY);
        if (slot) current.to = Math.max(0, Math.min(1440, snapMinutes(slot.minute, step)));
      }
      setPreview({ ...current });
    };
    const up = (e: PointerEvent) => finish(true, e);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && interaction.current) {
        e.stopPropagation();
        finish(false);
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", key, true);
    };
  }, [finish, hitTest, props]);

  const beginMove = (e: ReactPointerEvent, event: CalendarEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const additive = e.ctrlKey || e.metaKey;
    let ids: string[];
    if (additive) {
      props.onSelect([event.id], true);
      return;
    }
    if (selected.has(event.id)) ids = [...selected];
    else {
      ids = [event.id];
      props.onSelect(ids, false);
    }
    const group = timed.filter((ev) => ids.includes(ev.id));
    const readOnly = group.find((ev) => !ev.writable);
    const origin = hitTest(e.clientX, e.clientY);
    if (!origin) return;
    if (readOnly) {
      // Allow selection, but warn only if the user actually drags.
      interaction.current = null;
      const startX = e.clientX, startY = e.clientY;
      const warn = (m: PointerEvent) => {
        if (Math.hypot(m.clientX - startX, m.clientY - startY) > 6) {
          props.notify(`“${readOnly.title}” is read-only, so this group can't be moved.`);
          window.removeEventListener("pointermove", warn);
        }
      };
      window.addEventListener("pointermove", warn);
      window.addEventListener("pointerup", () => window.removeEventListener("pointermove", warn), { once: true });
      return;
    }
    interaction.current = { type: "move", x: e.clientX, y: e.clientY, origin, ids: group.map((g) => g.id), started: false, deltaMin: 0, deltaDays: 0, bank: null };
  };

  const beginResize = (e: ReactPointerEvent, event: CalendarEvent, edge: "start" | "end") => {
    if (e.button !== 0 || !event.writable) return;
    e.stopPropagation();
    props.onSelect([event.id], false);
    interaction.current = { type: "resize", event, edge, y: e.clientY, started: false, deltaMin: 0 };
  };

  const beginCreate = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    const slot = hitTest(e.clientX, e.clientY);
    if (!slot) return;
    if (!(e.ctrlKey || e.metaKey)) props.onSelect([], false);
    const from = Math.floor(slot.minute / 15) * 15;
    interaction.current = { type: "create", dayIndex: slot.dayIndex, from, to: from, started: false, y: e.clientY };
  };

  const createAtPointer = (e: React.MouseEvent) => {
    const slot = hitTest(e.clientX, e.clientY);
    if (!slot) return;
    const from = Math.floor(slot.minute / 30) * 30;
    const day = days[slot.dayIndex];
    props.onCreate(atMinute(day, from), atMinute(day, from + 60), false);
  };

  // ----- Rendering ---------------------------------------------------------------------------

  const colorOf = (event: CalendarEvent) => sources.get(event.sourceId)?.color ?? "#888";
  const moving = preview?.type === "move" && !preview.bank ? new Set(preview.ids) : null;

  const renderCard = (segment: Segment, box: { left: number; width: number } | undefined, ghost: { start: number; end: number } | null, key: string) => {
    const { event } = segment;
    const start = ghost?.start ?? segment.start, end = ghost?.end ?? segment.end;
    const top = start * PX_PER_MINUTE;
    const height = Math.max(18, (end - start) * PX_PER_MINUTE - 2);
    const compact = height < 34;
    const left = box ? box.left * 100 : 0, width = box ? box.width * 100 : 100;
    const { start: s, end: f } = eventBounds(event);
    const classes = ["event", selected.has(event.id) && !ghost ? "selected" : "", ghost ? "ghost" : "", moving?.has(event.id) && !ghost ? "lifted" : "",
      event.response === "unanswered" ? "unanswered" : "", event.response === "declined" ? "declined" : "", event.showAs === "free" ? "free" : "", !event.writable ? "readonly" : ""].filter(Boolean).join(" ");
    const style: CSSProperties & Record<string, string | number> = {
      "--c": colorOf(event), top, height, left: `calc(${left}% + 2px)`, width: `calc(${width}% - 5px)`,
    };
    const prefix = event.response === "maybe" ? "Maybe · " : event.response === "declined" ? "Declined · " : "";
    return (
      <div key={key} className={classes} style={style}
        onPointerDown={ghost ? undefined : (e) => beginMove(e, event)}
        onDoubleClick={ghost ? undefined : (e) => { e.stopPropagation(); props.onOpen(event); }}
        onContextMenu={ghost ? undefined : (e) => { e.preventDefault(); props.onSelect([event.id], selected.has(event.id)); props.onContextMenu(event, e.clientX, e.clientY); }}
        title={`${prefix}${event.title}\n${formatTime(s)} – ${formatTime(f)}${event.location ? `\n${event.location}` : ""}${!event.writable ? "\nRead-only" : ""}`}>
        {event.writable && !ghost && !segment.continuesBefore && <div className="resize top" onPointerDown={(e) => beginResize(e, event, "start")} />}
        <div className={compact ? "event-text compact" : "event-text"}>
          <span className="event-title">{prefix}{event.title}</span>
          <span className="event-time">{compact ? ` ${formatTime(ghost ? atMinute(days[segment.dayIndex], start) : s)}` : `${formatTime(ghost ? atMinute(days[segment.dayIndex], start) : s)} – ${formatTime(ghost ? atMinute(days[segment.dayIndex], end) : f)}`}</span>
          {!compact && event.location && <span className="event-location">{event.location}</span>}
        </div>
        {event.writable && !ghost && !segment.continuesAfter && <div className="resize bottom" onPointerDown={(e) => beginResize(e, event, "end")} />}
      </div>
    );
  };

  const ghostSegments = (dayIndex: number): Segment[] => {
    if (!preview || !preview.started) return [];
    if (preview.type === "move" && !preview.bank && (preview.deltaMin !== 0 || preview.deltaDays !== 0)) {
      return timed.filter((e) => preview.ids.includes(e.id)).flatMap((event) => {
        const { start, end } = eventBounds(event);
        const s = addDays(new Date(start.getTime() + preview.deltaMin * 60_000), preview.deltaDays);
        const f = addDays(new Date(end.getTime() + preview.deltaMin * 60_000), preview.deltaDays);
        return segmentsFor(event, days, s, f).filter((seg) => seg.dayIndex === dayIndex);
      });
    }
    if (preview.type === "resize") {
      const { start, end } = eventBounds(preview.event);
      const s = preview.edge === "start" ? new Date(start.getTime() + preview.deltaMin * 60_000) : start;
      const f = preview.edge === "end" ? new Date(end.getTime() + preview.deltaMin * 60_000) : end;
      if (f <= s) return [];
      return segmentsFor(preview.event, days, s, f).filter((seg) => seg.dayIndex === dayIndex);
    }
    return [];
  };

  // All-day bars
  const firstDay = days[0], lastDay = days[days.length - 1];
  const allDayItems = allDay.map((event) => {
    const { start, end } = eventBounds(event);
    const first = Math.max(0, Math.round((startOfDay(start).getTime() - firstDay.getTime()) / DAY));
    const last = Math.min(days.length - 1, Math.round((startOfDay(new Date(end.getTime() - 1)).getTime() - firstDay.getTime()) / DAY));
    return { event, first, last };
  }).filter((i) => i.last >= 0 && i.first <= days.length - 1 && eventBounds(i.event).start <= addDays(lastDay, 1));
  const rows = layoutAllDay(allDayItems.map((i) => ({ id: i.event.id, first: i.first, last: i.last })));
  const rowCount = Math.max(1, ...[...rows.values()].map((r) => r + 1));

  const nightRgb = dark ? "0,0,0" : "89,99,125";
  const nightAlpha = dark ? 0.35 : 0.13;
  const gridTemplate = { gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` };

  return (
    <div className="timeline">
      <div className="day-headers">
        <div className="gutter-head">{daylight.enabled && daylight.place ? <span title={`Daylight for ${daylight.place}`}>☀</span> : null}</div>
        <div className="day-header-columns" style={gridTemplate}>
          {days.map((day) => {
            const today = sameDay(day, now);
            const w = dailyWeather.get(toDateKey(day));
            return (
              <div key={day.getTime()} className={today ? "day-header today" : "day-header"}>
                <button className="day-name" onClick={() => props.onDayClick(day)} title="Open this day">
                  <span className="weekday">{day.toLocaleDateString(undefined, { weekday: "short" })}</span>
                  <span className="date-number">{day.getDate()}</span>
                </button>
                {w && (
                  <span className="day-weather" title={`${weatherLabel(w.code)} · High ${temperature(w.high)} · Low ${temperature(w.low)} · ${w.precipitationProbability}% chance of precipitation`}>
                    {weatherEmoji(w.code)} {shortTemperature(w.high)}<span className="low">/{shortTemperature(w.low)}</span>
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="allday-row">
        <div className="gutter-head allday-label">all-day</div>
        <div className="allday-columns" style={{ ...gridTemplate, height: rowCount * 22 + 6 }}
          onDoubleClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const index = Math.floor(((e.clientX - rect.left) / rect.width) * days.length);
            props.onCreate(days[index], addDays(days[index], 1), true);
          }}>
          {days.map((d) => <div key={d.getTime()} className="allday-cell" />)}
          {allDayItems.map(({ event, first, last }) => (
            <div key={event.id} className={selected.has(event.id) ? "allday-event selected" : "allday-event"}
              style={{ "--c": colorOf(event), left: `calc(${(first / days.length) * 100}% + 2px)`, width: `calc(${((last - first + 1) / days.length) * 100}% - 5px)`, top: (rows.get(event.id) ?? 0) * 22 + 3 } as CSSProperties}
              onPointerDown={(e) => { e.stopPropagation(); props.onSelect([event.id], e.ctrlKey || e.metaKey); }}
              onDoubleClick={(e) => { e.stopPropagation(); props.onOpen(event); }}
              onContextMenu={(e) => { e.preventDefault(); props.onContextMenu(event, e.clientX, e.clientY); }}
              title={event.title}>
              {event.title}
            </div>
          ))}
        </div>
      </div>

      <div className="scroller" ref={scroller}>
        <div className="grid" style={{ height: 24 * HOUR_PX }}>
          <div className="gutter">
            {Array.from({ length: 23 }, (_, i) => i + 1).map((h) => (
              <div key={h} className="hour-label" style={{ top: h * HOUR_PX }}>{formatHourLabel(h)}</div>
            ))}
            {transitions.map((t) => {
              const at = atMinute(now, t.minute);
              return (
                <div key={t.minute} className={t.sunrise ? "sun-marker sunrise" : "sun-marker sunset"} style={{ top: t.minute * PX_PER_MINUTE }}
                  title={`${t.sunrise ? "Sunrise" : "Sunset"} ${formatTime(at)}${daylight.place ? ` · ${daylight.place}` : ""}`}>
                  {t.sunrise ? "☀︎" : "☾"}
                </div>
              );
            })}
          </div>
          <div className="columns" ref={columns} style={gridTemplate} onPointerDown={beginCreate} onDoubleClick={createAtPointer}>
            {days.map((day, dayIndex) => {
              const profile = profiles?.[dayIndex];
              const background = profile ? daylightGradient(profile, daylight.twilight, nightRgb, nightAlpha) : undefined;
              const today = sameDay(day, now);
              const rain = (hoursByDay.get(toDateKey(day)) ?? []).filter((h) => h.precipitation > 0.05 && h.precipitationProbability >= 30);
              const createPreview = preview?.type === "create" && preview.started && preview.dayIndex === dayIndex ? preview : null;
              const external = props.externalPreview?.dayIndex === dayIndex ? props.externalPreview : null;
              return (
                <div key={day.getTime()} className={today ? "column today" : "column"}>
                  {background && <div className="daylight" style={{ backgroundImage: background }} />}
                  {rain.map((h) => {
                    const hour = new Date(h.time).getHours();
                    return <div key={h.time} className="rain-band" style={{ top: hour * HOUR_PX, height: HOUR_PX, opacity: Math.min(1, 0.25 + h.precipitationProbability / 140) }} title={`${Math.round(h.precipitationProbability)}% chance · ${h.precipitation.toFixed(1)} mm`} />;
                  })}
                  {segmentsByDay[dayIndex].map((segment) => renderCard(segment, layouts[dayIndex].get(segment.event.id), null, segment.event.id))}
                  {ghostSegments(dayIndex).map((segment) => renderCard(segment, { left: 0, width: 1 }, { start: segment.start, end: segment.end }, `ghost-${segment.event.id}`))}
                  {createPreview && (
                    <div className="create-preview" style={{ top: Math.min(createPreview.from, createPreview.to) * PX_PER_MINUTE, height: Math.abs(createPreview.to - createPreview.from) * PX_PER_MINUTE }}>
                      {formatTime(atMinute(day, Math.min(createPreview.from, createPreview.to)))} – {formatTime(atMinute(day, Math.max(createPreview.from, createPreview.to)))}
                    </div>
                  )}
                  {external && (
                    <div className="drop-preview" style={{ "--c": external.color, top: external.minute * PX_PER_MINUTE, height: Math.max(18, external.minutes * PX_PER_MINUTE - 2) } as CSSProperties}>
                      <span className="event-title">{external.title}</span>
                      <span className="event-time">{formatTime(atMinute(day, external.minute))}</span>
                    </div>
                  )}
                  {today && (
                    <div className="now-line" style={{ top: minuteOfDay(now) * PX_PER_MINUTE }}>
                      <span className="now-dot" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
