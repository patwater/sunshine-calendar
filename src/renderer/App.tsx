import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { UNCATEGORIZED_ID, newUUID, positionBetween, taskRank } from "../shared/bank";
import { fallbackCoordinate } from "../shared/daylight";
import { addDays, atMinute, eventBounds, startOfDay, startOfMonth, startOfWeek } from "../shared/time";
import type { BankCategory, BankSnapshot, BankTask, CalendarEvent, CalendarSource, EventDraft, Settings, SourceProblem, WeatherForecast } from "../shared/types";
import { api, errorMessage } from "./api";
import { BankEditor } from "./components/BankEditor";
import { BankPanel, type MenuItem } from "./components/BankPanel";
import { ConfirmDialog, ContextMenu, PromptDialog, type ConfirmOptions } from "./components/Dialogs";
import { EventEditor } from "./components/EventEditor";
import { MonthView } from "./components/MonthView";
import { SettingsDialog } from "./components/SettingsDialog";
import { Sidebar } from "./components/Sidebar";
import { Timeline } from "./components/Timeline";
import { Toolbar } from "./components/Toolbar";
import type { BankHitTest, BankTarget, EventChange, Slot, SlotPreview, TimelineHitTest } from "./dragTypes";
import { UndoStack } from "./undo";

export function App() {
  const [settings, setSettings] = useState<Settings | null>(null);
  useEffect(() => {
    void api.getSettings().then(setSettings);
  }, []);
  if (!settings) return <div className="splash">☀</div>;
  return <CalendarApp initial={settings} />;
}

const toDraft = (e: CalendarEvent): EventDraft => ({
  sourceId: e.sourceId, title: e.title, start: e.start, end: e.end, allDay: e.allDay, location: e.location, notes: e.notes, url: e.url,
});

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function useDarkMode(theme: Settings["theme"]) {
  const query = useMemo(() => window.matchMedia("(prefers-color-scheme: dark)"), []);
  const [systemDark, setSystemDark] = useState(query.matches);
  useEffect(() => {
    const listener = () => setSystemDark(query.matches);
    query.addEventListener("change", listener);
    return () => query.removeEventListener("change", listener);
  }, [query]);
  const dark = theme === "dark" || (theme === "system" && systemDark);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);
  return dark;
}

function CalendarApp({ initial }: { initial: Settings }) {
  const [settings, setSettings] = useState(initial);
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()));
  const [sources, setSources] = useState<CalendarSource[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [problems, setProblems] = useState<{ sources: SourceProblem[]; events: SourceProblem[] }>({ sources: [], events: [] });
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bank, setBank] = useState<BankSnapshot>({ status: "Loading…", tasks: [], categories: [] });
  const [weather, setWeather] = useState<WeatherForecast | undefined>();
  const [editor, setEditor] = useState<{ event?: CalendarEvent; draft: EventDraft } | null>(null);
  const [bankEditor, setBankEditor] = useState<{ task: BankTask; isNew: boolean } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmState, setConfirmState] = useState<{ options: ConfirmOptions; resolve(ok: boolean): void } | null>(null);
  const [promptState, setPromptState] = useState<{ title: string; label: string; initial: string; confirmLabel: string; resolve(v: string | null): void } | null>(null);
  const [menu, setMenu] = useState<{ items: MenuItem[]; x: number; y: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [externalPreview, setExternalPreview] = useState<SlotPreview | null>(null);
  const [bankHover, setBankHover] = useState<BankTarget | null>(null);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const undo = useRef(new UndoStack(rerender)).current;
  const timelineHit = useRef<TimelineHitTest | null>(null);
  const bankHit = useRef<BankHitTest | null>(null);
  const eventRequest = useRef(0);
  const dark = useDarkMode(settings.theme);
  const registerTimelineHit = useCallback((fn: TimelineHitTest) => { timelineHit.current = fn; }, []);
  const registerBankHit = useCallback((fn: BankHitTest) => { bankHit.current = fn; }, []);

  const hidden = useMemo(() => new Set(settings.hiddenSources), [settings.hiddenSources]);
  const sourceMap = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources]);

  // ----- Visible range ----------------------------------------------------------------------

  const { rangeStart, rangeEnd, days } = useMemo(() => {
    if (settings.viewMode === "month") {
      const start = startOfWeek(startOfMonth(anchor), settings.weekStartsOn);
      return { rangeStart: start, rangeEnd: addDays(start, 42), days: [] as Date[] };
    }
    const n = settings.viewDays;
    const start = n === 7 ? startOfWeek(anchor, settings.weekStartsOn) : n === 5 ? startOfWeek(anchor, 1) : startOfDay(anchor);
    const list = Array.from({ length: n }, (_, i) => addDays(start, i));
    return { rangeStart: start, rangeEnd: addDays(start, n), days: list };
  }, [anchor, settings.viewMode, settings.viewDays, settings.weekStartsOn]);

  const title = useMemo(() => {
    if (settings.viewMode === "month") return anchor.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    const last = addDays(rangeEnd, -1);
    if (rangeStart.getMonth() === last.getMonth()) return rangeStart.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    const sameYear = rangeStart.getFullYear() === last.getFullYear();
    return `${rangeStart.toLocaleDateString(undefined, { month: "short", ...(sameYear ? {} : { year: "numeric" }) })} – ${last.toLocaleDateString(undefined, { month: "short", year: "numeric" })}`;
  }, [anchor, rangeStart, rangeEnd, settings.viewMode]);

  // ----- Data -------------------------------------------------------------------------------

  const notify = useCallback((message: string) => setToast(message), []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  const loadSources = useCallback(async () => {
    try {
      const result = await api.listSources();
      setSources(result.sources);
      setProblems((p) => ({ ...p, sources: result.problems }));
    } catch (e) {
      notify(errorMessage(e));
    }
  }, [notify]);

  const loadEvents = useCallback(async () => {
    const request = ++eventRequest.current;
    setLoading(true);
    try {
      const result = await api.listEvents(addDays(rangeStart, -1).toISOString(), addDays(rangeEnd, 1).toISOString());
      if (request !== eventRequest.current) return;
      setEvents(result.events);
      setProblems((p) => ({ ...p, events: result.problems }));
    } catch (e) {
      if (request === eventRequest.current) notify(errorMessage(e));
    } finally {
      if (request === eventRequest.current) setLoading(false);
    }
  }, [rangeStart, rangeEnd, notify]);

  useEffect(() => {
    void loadSources().then(loadEvents);
    // Sources load once; later refreshes are explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    void loadEvents();
  }, [loadEvents, settings.hiddenSources]);

  useEffect(() => {
    const interval = setInterval(() => void loadEvents(), 3 * 60_000);
    const focus = () => void loadEvents();
    window.addEventListener("focus", focus);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", focus);
    };
  }, [loadEvents]);

  useEffect(() => {
    void api.bankSnapshot().then(setBank);
    return api.onBankChanged(setBank);
  }, []);

  const coordinate = useMemo(() => {
    if (settings.location) return settings.location;
    return fallbackCoordinate(Intl.DateTimeFormat().resolvedOptions().timeZone);
  }, [settings.location]);

  useEffect(() => {
    if (!settings.weatherEnabled || !coordinate) {
      setWeather(undefined);
      return;
    }
    const load = () => api.weather(coordinate.latitude, coordinate.longitude).then(setWeather).catch((e) => notify(`Weather unavailable: ${errorMessage(e)}`));
    void load();
    const timer = setInterval(load, 30 * 60_000);
    return () => clearInterval(timer);
  }, [settings.weatherEnabled, coordinate, notify]);

  useEffect(() => api.setZoom(settings.textScale), [settings.textScale]);

  // Persist the bank width once resizing pauses.
  useEffect(() => {
    const timer = setTimeout(() => void api.updateSettings({ bankWidth: settings.bankWidth }), 400);
    return () => clearTimeout(timer);
  }, [settings.bankWidth]);

  const updateSettings = useCallback(async (patch: Partial<Settings>) => {
    setSettings((s) => ({ ...s, ...patch }));
    setSettings(await api.updateSettings(patch));
  }, []);

  const refreshAll = useCallback(async () => {
    await loadSources();
    await loadEvents();
    setBank(await api.bankSnapshot());
  }, [loadSources, loadEvents]);

  const visibleEvents = useMemo(() => events.filter((e) => !hidden.has(e.sourceId) && sourceMap.has(e.sourceId)), [events, hidden, sourceMap]);

  // ----- Helpers ----------------------------------------------------------------------------

  const ask = (options: ConfirmOptions) => new Promise<boolean>((resolve) => setConfirmState({ options, resolve }));
  const prompt = (title: string, label: string, initialValue: string, confirmLabel: string) =>
    new Promise<string | null>((resolve) => setPromptState({ title, label, initial: initialValue, confirmLabel, resolve }));

  const writableSources = useMemo(() => sources.filter((s) => s.writable && !hidden.has(s.id) && !s.title.startsWith("- ")), [sources, hidden]);
  const defaultSource = writableSources.find((s) => s.id === settings.defaultSourceId) ?? writableSources.find((s) => s.kind === "graph") ?? writableSources[0] ?? sources.find((s) => s.writable);

  const resolveSource = useCallback((task: BankTask): CalendarSource | undefined => {
    const writable = sources.filter((s) => s.writable);
    const exact = writable.find((s) => s.id === task.calendarID);
    if (exact) return exact;
    // Tasks created on another computer: match the calendar by name and account when unambiguous.
    const byAccount = writable.filter((s) => s.title === task.calendarTitle && s.account === task.account);
    if (byAccount.length === 1) return byAccount[0];
    const byTitle = writable.filter((s) => s.title === task.calendarTitle);
    return byTitle.length === 1 ? byTitle[0] : undefined;
  }, [sources]);

  const select = useCallback((ids: string[], additive: boolean) => {
    setSelected((current) => {
      if (!additive) return new Set(ids);
      const next = new Set(current);
      for (const id of ids) {
        if (next.has(id)) next.delete(id);
        else next.add(id);
      }
      return next;
    });
    // Selecting an editable event makes its calendar the default for new items, as in the Mac app.
    if (ids.length === 1) {
      const event = events.find((e) => e.id === ids[0]);
      if (event?.writable && event.sourceId !== settings.defaultSourceId) void updateSettings({ defaultSourceId: event.sourceId });
    }
  }, [events, settings.defaultSourceId, updateSettings]);

  const guard = async (action: () => Promise<void>) => {
    try {
      await action();
    } catch (e) {
      notify(errorMessage(e));
    } finally {
      void loadEvents();
    }
  };

  const confirmSensitive = async (list: CalendarEvent[], verb: string) => {
    const guests = list.filter((e) => e.hasGuests).length, recurring = list.filter((e) => e.recurring).length;
    if (guests === 0 && recurring === 0) return true;
    const parts = [];
    if (recurring) parts.push(`${plural(recurring, "event")} ${recurring === 1 ? "repeats" : "repeat"}; only the selected occurrence${recurring === 1 ? "" : "s"} will change.`);
    if (guests) parts.push(`${plural(guests, "event")} ${guests === 1 ? "has" : "have"} guests, who may be notified.`);
    return ask({ title: `${verb}?`, message: parts.join(" "), confirmLabel: verb });
  };

  // ----- Calendar operations ----------------------------------------------------------------

  const openNew = (start: Date, end: Date, allDay: boolean) => {
    if (!defaultSource) {
      notify("Connect a calendar you can edit first.");
      return;
    }
    const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const draft: EventDraft = allDay
      ? { sourceId: defaultSource.id, title: "", allDay, start: key(start), end: key(end) }
      : { sourceId: defaultSource.id, title: "", allDay, start: start.toISOString(), end: end.toISOString() };
    setEditor({ draft });
  };

  const saveEvent = async (original: CalendarEvent | undefined, draft: EventDraft): Promise<string | null> => {
    try {
      if (original) {
        const updated = await api.updateEvent(original.id, draft);
        const handle = { id: updated.id };
        const before = toDraft(original);
        undo.push({
          label: "Edit Event",
          undo: async () => { handle.id = (await api.updateEvent(handle.id, before)).id; },
          redo: async () => { handle.id = (await api.updateEvent(handle.id, draft)).id; },
        });
      } else {
        const created = await api.createEvent(draft);
        const handle = { id: created.id };
        undo.push({
          label: "New Event",
          undo: async () => { await api.deleteEvent(handle.id); },
          redo: async () => { handle.id = (await api.createEvent(draft)).id; },
        });
      }
      setEditor(null);
      void loadEvents();
      return null;
    } catch (e) {
      return errorMessage(e);
    }
  };

  const moveEvents = async (changes: EventChange[]) => {
    if (!(await confirmSensitive(changes.map((c) => c.event), changes.length > 1 ? "Move events" : "Move event"))) return;
    const moved = new Map(changes.map((c) => [c.event.id, c]));
    // Optimistic update so the card lands immediately.
    setEvents((list) => list.map((e) => {
      const c = moved.get(e.id);
      return c ? { ...e, start: c.start.toISOString(), end: c.end.toISOString() } : e;
    }));
    await guard(async () => {
      const handles = await Promise.all(changes.map(async (c) => {
        const after: EventDraft = { ...toDraft(c.event), start: c.start.toISOString(), end: c.end.toISOString() };
        const updated = await api.updateEvent(c.event.id, after);
        return { id: updated.id, before: toDraft(c.event), after };
      }));
      setSelected(new Set(handles.map((h) => h.id)));
      undo.push({
        label: changes.length > 1 ? "Move Events" : "Move Event",
        undo: async () => { for (const h of handles) h.id = (await api.updateEvent(h.id, h.before)).id; },
        redo: async () => { for (const h of handles) h.id = (await api.updateEvent(h.id, h.after)).id; },
      });
    });
  };

  const deleteEvents = async (list: CalendarEvent[]) => {
    const writable = list.filter((e) => e.writable);
    if (writable.length === 0) {
      if (list.length) notify("Those events are read-only.");
      return;
    }
    const connected = writable.some((e) => sourceMap.get(e.sourceId)?.kind !== "local");
    if (connected || writable.some((e) => e.hasGuests || e.recurring)) {
      const guests = writable.some((e) => e.hasGuests);
      const ok = await ask({
        title: writable.length > 1 ? `Delete ${writable.length} events?` : `Delete “${writable[0].title}”?`,
        message: `This removes ${writable.length > 1 ? "them" : "it"} from the connected calendar.${guests ? " Guests may be sent a cancellation." : ""}${writable.some((e) => e.recurring) ? " Only the selected occurrences of repeating events are deleted." : ""}`,
        confirmLabel: "Delete",
        danger: true,
      });
      if (!ok) return;
    }
    await guard(async () => {
      await Promise.all(writable.map((e) => api.deleteEvent(e.id)));
      const handles = writable.map((e) => ({ id: e.id, draft: toDraft(e) }));
      setSelected(new Set());
      undo.push({
        label: writable.length > 1 ? "Delete Events" : "Delete Event",
        undo: async () => { for (const h of handles) h.id = (await api.createEvent(h.draft)).id; },
        redo: async () => { for (const h of handles) await api.deleteEvent(h.id); },
      });
    });
  };

  // ----- Event Bank operations --------------------------------------------------------------

  const newTaskRecord = (fields: Partial<BankTask> & { title: string; minutes: number }, source?: CalendarSource): BankTask => {
    const now = new Date().toISOString();
    const s = source ?? defaultSource;
    return {
      schemaVersion: 1, id: newUUID(), notes: "", calendarID: s?.id ?? "", calendarTitle: s?.title ?? "", account: s?.account ?? "",
      createdAt: now, updatedAt: now, revision: newUUID(), version: 0, state: "pending", ...fields,
    };
  };

  const categoryOf = (task: BankTask) => (task.categoryID && bank.categories.some((c) => c.id === task.categoryID) ? task.categoryID : UNCATEGORIZED_ID);

  const insertionPositions = (target: BankTarget, count: number, excluding: Set<string> = new Set()): number[] => {
    const inCategory = bank.tasks.filter((t) => categoryOf(t) === target.categoryId && !excluding.has(t.id));
    const index = target.before ? Math.max(0, inCategory.findIndex((t) => t.id === target.before)) : inCategory.length;
    const lower = index > 0 ? taskRank(inCategory[index - 1]) : undefined;
    const upper = index < inCategory.length ? taskRank(inCategory[index]) : undefined;
    if (lower !== undefined && upper !== undefined) return Array.from({ length: count }, (_, i) => lower + ((upper - lower) * (i + 1)) / (count + 1));
    const base = positionBetween(lower, upper, 0);
    return Array.from({ length: count }, (_, i) => (upper !== undefined && lower === undefined ? base - (count - 1 - i) : base + i));
  };

  const pushBankUndo = (label: string, before: BankTask | null, after: BankTask) => {
    const handle = { task: after };
    undo.push({
      label,
      undo: async () => { handle.task = await api.bankRestoreTask(before ? { ...before, id: handle.task.id } : { ...handle.task, state: "removed" }); },
      redo: async () => { handle.task = await api.bankRestoreTask({ ...after, id: handle.task.id }); },
    });
  };

  const saveBankTask = async (task: BankTask, isNew: boolean): Promise<string | null> => {
    try {
      const original = isNew ? undefined : bank.tasks.find((t) => t.id === task.id);
      let toSave = task;
      if (isNew || (original && categoryOf(original) !== categoryOf(task))) {
        const position = insertionPositions({ categoryId: categoryOf(task), before: null }, 1, new Set([task.id]))[0];
        toSave = { ...task, position };
      }
      const snapshot = await api.bankSaveTask(toSave, original?.revision);
      setBank(snapshot);
      const stored = snapshot.tasks.find((t) => t.id === toSave.id);
      if (stored) pushBankUndo(isNew ? "Add Bank Task" : "Edit Bank Task", original ?? null, stored);
      setBankEditor(null);
      return null;
    } catch (e) {
      return errorMessage(e);
    }
  };

  const removeBankTask = async (task: BankTask) => {
    try {
      setBank(await api.bankRemoveTask(task.id));
      pushBankUndo("Delete Bank Task", task, { ...task, state: "removed" });
      setBankEditor(null);
    } catch (e) {
      notify(errorMessage(e));
    }
  };

  const reorderBankTask = async (task: BankTask, target: BankTarget) => {
    try {
      const snapshot = await api.bankReorderTask(task.id, target.before, target.categoryId);
      setBank(snapshot);
      const stored = snapshot.tasks.find((t) => t.id === task.id);
      if (stored && stored.revision !== task.revision) pushBankUndo("Reorder Bank Task", task, stored);
    } catch (e) {
      notify(errorMessage(e));
    }
  };

  const scheduleTask = async (task: BankTask, slot: Slot) => {
    const source = resolveSource(task);
    if (!source) {
      notify(`Choose a calendar for “${task.title}” before scheduling it.`);
      setBankEditor({ task, isNew: false });
      return;
    }
    const day = settings.viewMode === "month" ? anchor : days[slot.dayIndex];
    const start = atMinute(day, slot.minute);
    const draft: EventDraft = { sourceId: source.id, title: task.title, start: start.toISOString(), end: new Date(start.getTime() + task.minutes * 60_000).toISOString(), allDay: false, notes: task.notes || undefined, url: task.url };
    await guard(async () => {
      const created = await api.createEvent(draft);
      // The task leaves the bank only after the calendar event is saved.
      setBank(await api.bankMarkScheduled(task.id, start.toISOString(), created.id));
      const handles = { event: created.id, task };
      setSelected(new Set([created.id]));
      undo.push({
        label: "Schedule Bank Task",
        undo: async () => {
          await api.deleteEvent(handles.event);
          handles.task = await api.bankRestoreTask({ ...handles.task, state: "pending" });
        },
        redo: async () => {
          handles.event = (await api.createEvent(draft)).id;
          await api.bankMarkScheduled(handles.task.id, start.toISOString(), handles.event);
        },
      });
    });
  };

  const eventsToBank = async (list: CalendarEvent[], target: BankTarget) => {
    const movable = list.filter((e) => e.writable && !e.allDay);
    if (movable.length === 0) {
      notify("Only editable timed events can move to the Event Bank.");
      return;
    }
    if (!bank.folder) {
      notify("Choose an Event Bank folder first.");
      return;
    }
    if (!(await confirmSensitive(movable, "Move to Event Bank"))) return;
    await guard(async () => {
      const positions = insertionPositions(target, movable.length);
      const records: Array<{ task: BankTask; draft: EventDraft; eventId: string }> = [];
      for (const [i, e] of movable.entries()) {
        const source = sourceMap.get(e.sourceId);
        const { start, end } = eventBounds(e);
        const task = newTaskRecord({
          title: e.title, minutes: Math.max(1, Math.min(10080, Math.round((end.getTime() - start.getTime()) / 60_000))),
          notes: e.notes ?? "", url: e.url, position: positions[i], categoryID: target.categoryId === UNCATEGORIZED_ID ? undefined : target.categoryId,
        }, source);
        // Save the bank record before removing the calendar event.
        const snapshot = await api.bankSaveTask(task);
        await api.deleteEvent(e.id);
        setBank(snapshot);
        records.push({ task: snapshot.tasks.find((t) => t.id === task.id) ?? task, draft: toDraft(e), eventId: e.id });
      }
      setSelected(new Set());
      undo.push({
        label: movable.length > 1 ? "Move Events to Bank" : "Move Event to Bank",
        undo: async () => {
          for (const r of records) {
            r.eventId = (await api.createEvent(r.draft)).id;
            r.task = await api.bankRestoreTask({ ...r.task, state: "removed" });
          }
        },
        redo: async () => {
          for (const r of records) {
            r.task = await api.bankRestoreTask({ ...r.task, state: "pending" });
            await api.deleteEvent(r.eventId);
          }
        },
      });
    });
  };

  const newCategory = async () => {
    const name = await prompt("New category", "Name", "", "Create");
    if (!name) return;
    const top = bank.categories.filter((c) => c.id !== UNCATEGORIZED_ID).at(-1);
    const uncategorized = bank.categories.find((c) => c.id === UNCATEGORIZED_ID);
    const position = positionBetween(top?.position, uncategorized && top && uncategorized.position > top.position ? uncategorized.position : undefined, (uncategorized?.position ?? 0) - 1);
    const category: BankCategory = { id: newUUID(), title: name, position, revision: newUUID(), version: 0, updatedAt: new Date().toISOString(), deleted: false };
    try {
      setBank(await api.bankSaveCategory(category));
    } catch (e) {
      notify(errorMessage(e));
    }
  };

  const bankCall = async (fn: () => Promise<BankSnapshot>) => {
    try {
      setBank(await fn());
    } catch (e) {
      notify(errorMessage(e));
    }
  };

  // ----- Keyboard ---------------------------------------------------------------------------

  const navigate = useCallback((direction: -1 | 1) => {
    if (settings.viewMode === "month") setAnchor((a) => new Date(a.getFullYear(), a.getMonth() + direction, 1));
    else setAnchor((a) => addDays(a, direction * (settings.viewDays === 5 ? 7 : settings.viewDays)));
  }, [settings.viewMode, settings.viewDays]);

  const setView = useCallback((value: string) => {
    if (value === "month") void updateSettings({ viewMode: "month" });
    else void updateSettings({ viewMode: "timeline", viewDays: Number(value) });
  }, [updateSettings]);

  const modalOpen = !!(editor || bankEditor || settingsOpen || confirmState || promptState);
  const keyState = useRef({ selected, events: visibleEvents, modalOpen, deleteEvents, navigate, setView, refreshAll, openNew });
  keyState.current = { selected, events: visibleEvents, modalOpen, deleteEvents, navigate, setView, refreshAll, openNew };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = keyState.current;
      const target = e.target as HTMLElement;
      const typing = target.closest("input, textarea, select, [contenteditable=true]") !== null;
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && (e.key === "=" || e.key === "+")) { e.preventDefault(); void updateSettings({ textScale: settings.textScale + 0.1 }); return; }
      if (ctrl && e.key === "-") { e.preventDefault(); void updateSettings({ textScale: settings.textScale - 0.1 }); return; }
      if (ctrl && e.key === "0") { e.preventDefault(); void updateSettings({ textScale: 1 }); return; }
      if (k.modalOpen) return;
      if (ctrl && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); void (e.shiftKey ? undo.redo() : undo.undo()).finally(() => void loadEvents()); return; }
      if (ctrl && e.key.toLowerCase() === "y" && !typing) { e.preventDefault(); void undo.redo().finally(() => void loadEvents()); return; }
      if (ctrl && e.key.toLowerCase() === "r") { e.preventDefault(); void k.refreshAll(); return; }
      if (ctrl && e.key.toLowerCase() === "t") { e.preventDefault(); setAnchor(startOfDay(new Date())); return; }
      if (ctrl && e.key === ",") { e.preventDefault(); setSettingsOpen(true); return; }
      if (ctrl && e.shiftKey && e.key.toLowerCase() === "s") { e.preventDefault(); void updateSettings({ sidebarVisible: !settings.sidebarVisible }); return; }
      if (ctrl && e.shiftKey && e.key.toLowerCase() === "b") { e.preventDefault(); void updateSettings({ bankVisible: !settings.bankVisible }); return; }
      if (ctrl && e.key.toLowerCase() === "n") {
        e.preventDefault();
        const start = new Date();
        start.setMinutes(Math.ceil(start.getMinutes() / 30) * 30, 0, 0);
        k.openNew(start, new Date(start.getTime() + 3_600_000), false);
        return;
      }
      if (ctrl && e.key === "ArrowLeft") { e.preventDefault(); k.navigate(-1); return; }
      if (ctrl && e.key === "ArrowRight") { e.preventDefault(); k.navigate(1); return; }
      if (typing || ctrl || e.altKey) return;
      if (e.key >= "1" && e.key <= "7") { k.setView(e.key); return; }
      if (e.key.toLowerCase() === "m") { k.setView("month"); return; }
      if (e.key === "Escape") { setSelected(new Set()); return; }
      if (e.key === "Delete" || e.key === "Backspace") {
        const list = k.events.filter((ev) => k.selected.has(ev.id));
        if (list.length) { e.preventDefault(); void k.deleteEvents(list); }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [settings.textScale, settings.sidebarVisible, settings.bankVisible, updateSettings, undo, loadEvents]);

  // ----- Rendering --------------------------------------------------------------------------

  const eventMenu = (event: CalendarEvent, x: number, y: number) => {
    const group = selected.has(event.id) ? visibleEvents.filter((e) => selected.has(e.id)) : [event];
    const writable = group.filter((e) => e.writable);
    setMenu({
      x, y, items: [
        { label: event.writable ? "Edit…" : "Details…", action: () => setEditor({ event, draft: toDraft(event) }) },
        ...(event.webLink ? [{ label: "Open in Outlook", action: () => void api.openExternal(event.webLink!) }] : []),
        { label: group.length > 1 ? `Move ${group.length} Events to Event Bank` : "Move to Event Bank", disabled: writable.filter((e) => !e.allDay).length === 0 || !bank.folder,
          action: () => void eventsToBank(group, { categoryId: UNCATEGORIZED_ID, before: null }) },
        { label: "", separator: true },
        { label: group.length > 1 ? `Delete ${group.length} Events` : "Delete", danger: true, disabled: writable.length === 0, action: () => void deleteEvents(group) },
      ],
    });
  };

  const problemList = [...problems.sources, ...problems.events].filter((p, i, all) => all.findIndex((q) => q.connection === p.connection && q.message === p.message) === i);

  return (
    <div className={`app${settings.sidebarVisible ? "" : " no-sidebar"}`} onPointerDown={(e) => {
      if (e.target === e.currentTarget) setSelected(new Set());
    }}>
      <Toolbar
        title={title}
        settings={settings}
        undoLabel={undo.undoLabel}
        redoLabel={undo.redoLabel}
        onToggleSidebar={() => void updateSettings({ sidebarVisible: !settings.sidebarVisible })}
        onToggleBank={() => void updateSettings({ bankVisible: !settings.bankVisible })}
        onPrev={() => navigate(-1)}
        onNext={() => navigate(1)}
        onToday={() => setAnchor(startOfDay(new Date()))}
        onView={setView}
        onToggleDaylight={() => void updateSettings({ daylightEnabled: !settings.daylightEnabled })}
        onToggleWeather={() => void updateSettings({ weatherEnabled: !settings.weatherEnabled })}
        onRefresh={() => void refreshAll()}
        onUndo={() => void undo.undo().finally(() => void loadEvents())}
        onRedo={() => void undo.redo().finally(() => void loadEvents())}
        onSettings={() => setSettingsOpen(true)}
        onNewEvent={() => {
          const start = atMinute(settings.viewMode === "month" ? anchor : days[0] ?? anchor, 9 * 60);
          openNew(start, new Date(start.getTime() + 3_600_000), false);
        }}
      />
      <div className="body">
        {settings.sidebarVisible && (
          <Sidebar
            anchor={anchor}
            visibleStart={rangeStart}
            visibleEnd={rangeEnd}
            weekStartsOn={settings.weekStartsOn}
            sources={sources}
            hidden={hidden}
            problems={problemList}
            loading={loading}
            onJump={(day) => setAnchor(startOfDay(day))}
            onToggle={(id, visible) => void updateSettings({ hiddenSources: visible ? settings.hiddenSources.filter((h) => h !== id) : [...settings.hiddenSources, id] })}
            onConnect={() => setSettingsOpen(true)}
          />
        )}
        <main className="main">
          {settings.viewMode === "month" ? (
            <MonthView anchor={anchor} gridStart={rangeStart} events={visibleEvents} sources={sourceMap} selected={selected}
              onSelect={select} onOpen={(event) => setEditor({ event, draft: toDraft(event) })} onCreate={openNew}
              onDayClick={(day) => { setAnchor(day); setView("1"); }} onContextMenu={eventMenu} />
          ) : (
            <Timeline
              days={days}
              events={visibleEvents}
              sources={sourceMap}
              selected={selected}
              dark={dark}
              daylight={{ enabled: settings.daylightEnabled, twilight: settings.twilight, coordinate, place: coordinate?.name }}
              weather={settings.weatherEnabled ? weather : undefined}
              externalPreview={externalPreview}
              bankHitTest={(x, y) => (settings.bankVisible ? bankHit.current?.(x, y) ?? null : null)}
              registerHitTest={registerTimelineHit}
              onBankHover={setBankHover}
              onSelect={select}
              onOpen={(event) => setEditor({ event, draft: toDraft(event) })}
              onCreate={openNew}
              onMove={(changes) => void moveEvents(changes)}
              onDropToBank={(list, target) => void eventsToBank(list, target)}
              onContextMenu={eventMenu}
              onDayClick={(day) => { setAnchor(day); setView("1"); }}
              notify={notify}
            />
          )}
        </main>
        {settings.bankVisible && (
          <BankPanel
            snapshot={bank}
            width={settings.bankWidth}
            collapsed={new Set(settings.collapsedCategories)}
            hover={bankHover}
            resolveSource={resolveSource}
            timelineHitTest={() => (settings.viewMode === "timeline" ? timelineHit.current : null)}
            registerHitTest={registerBankHit}
            onTimelinePreview={setExternalPreview}
            onResize={(width) => setSettings((s) => ({ ...s, bankWidth: Math.min(520, Math.max(200, width)) }))}
            onToggleCategory={(id) => void updateSettings({ collapsedCategories: settings.collapsedCategories.includes(id) ? settings.collapsedCategories.filter((c) => c !== id) : [...settings.collapsedCategories, id] })}
            onNewTask={(categoryId) => setBankEditor({ task: newTaskRecord({ title: "", minutes: 30, categoryID: categoryId === UNCATEGORIZED_ID ? undefined : categoryId }), isNew: true })}
            onEdit={(task) => setBankEditor({ task, isNew: false })}
            onReorder={(task, target) => void reorderBankTask(task, target)}
            onSchedule={(task, slot) => void scheduleTask(task, slot)}
            onMenu={(items, x, y) => setMenu({ items, x, y })}
            onNewCategory={() => void newCategory()}
            onRenameCategory={async (category) => {
              const name = await prompt("Rename category", "Name", category.title, "Rename");
              if (name) await bankCall(() => api.bankSaveCategory({ ...category, title: name }, category.revision));
            }}
            onRemoveCategory={async (category) => {
              const ok = await ask({ title: `Remove “${category.title}”?`, message: "Its tasks move to Uncategorized.", confirmLabel: "Remove", danger: true });
              if (ok) await bankCall(() => api.bankRemoveCategory(category.id));
            }}
            onMoveCategory={(category, direction) => {
              const index = bank.categories.findIndex((c) => c.id === category.id);
              const before = direction < 0 ? bank.categories[index - 1]?.id : bank.categories[index + 2]?.id ?? null;
              void bankCall(() => api.bankReorderCategory(category.id, before ?? null));
            }}
            onRemoveTask={(task) => void removeBankTask(task)}
            onChooseFolder={() => void bankCall(() => api.bankChooseFolder())}
            onShowFolder={() => void api.bankShowFolder()}
          />
        )}
      </div>

      {editor && (
        <EventEditor
          event={editor.event}
          draft={editor.draft}
          sources={sources}
          onSave={(draft) => saveEvent(editor.event, draft)}
          onDelete={editor.event?.writable ? () => { const e = editor.event!; setEditor(null); void deleteEvents([e]); } : undefined}
          onSendToBank={editor.event?.writable && !editor.event.allDay && bank.folder ? () => { const e = editor.event!; setEditor(null); void eventsToBank([e], { categoryId: UNCATEGORIZED_ID, before: null }); } : undefined}
          onOpenLink={(url) => void api.openExternal(url)}
          onClose={() => setEditor(null)}
        />
      )}
      {bankEditor && (
        <BankEditor
          task={bankEditor.task}
          isNew={bankEditor.isNew}
          sources={sources}
          categories={bank.categories}
          onSave={(task) => saveBankTask(task, bankEditor.isNew)}
          onRemove={bankEditor.isNew ? undefined : () => void removeBankTask(bankEditor.task)}
          onClose={() => setBankEditor(null)}
        />
      )}
      {settingsOpen && (
        <SettingsDialog settings={settings} onUpdate={updateSettings} onConnectionsChanged={() => void loadSources().then(loadEvents)} onClose={() => setSettingsOpen(false)} />
      )}
      {confirmState && <ConfirmDialog options={confirmState.options} onResult={(ok) => { confirmState.resolve(ok); setConfirmState(null); }} />}
      {promptState && <PromptDialog {...promptState} onResult={(v) => { promptState.resolve(v); setPromptState(null); }} />}
      {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}
      {toast && <div className="toast" role="status" onClick={() => setToast(null)}>{toast}</div>}
    </div>
  );
}
