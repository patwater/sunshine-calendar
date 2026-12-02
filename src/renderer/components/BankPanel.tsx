import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { UNCATEGORIZED_ID, durationLabel } from "../../shared/bank";
import type { BankCategory, BankSnapshot, BankTask, CalendarSource } from "../../shared/types";
import { PX_PER_MINUTE, type BankHitTest, type BankTarget, type Slot, type SlotPreview, type TimelineHitTest } from "../dragTypes";

export interface MenuItem {
  label: string;
  action?: () => void;
  danger?: boolean;
  disabled?: boolean;
  separator?: boolean;
}

interface Props {
  snapshot: BankSnapshot;
  width: number;
  collapsed: Set<string>;
  hover: BankTarget | null;
  resolveSource(task: BankTask): CalendarSource | undefined;
  timelineHitTest: () => TimelineHitTest | null;
  registerHitTest(fn: BankHitTest): void;
  onTimelinePreview(preview: SlotPreview | null): void;
  onResize(width: number): void;
  onToggleCategory(id: string): void;
  onNewTask(categoryId: string): void;
  onEdit(task: BankTask): void;
  onReorder(task: BankTask, target: BankTarget): void;
  onSchedule(task: BankTask, slot: Slot): void;
  onMenu(items: MenuItem[], x: number, y: number): void;
  onNewCategory(): void;
  onRenameCategory(category: BankCategory): void;
  onRemoveCategory(category: BankCategory): void;
  onMoveCategory(category: BankCategory, direction: -1 | 1): void;
  onRemoveTask(task: BankTask): void;
  onChooseFolder(): void;
  onShowFolder(): void;
}

interface Drag {
  task: BankTask;
  x: number;
  y: number;
  grabMinutes: number;
  started: boolean;
  slot: Slot | null;
  target: BankTarget | null;
}

const cardHeight = (minutes: number) => Math.min(360, Math.max(28, minutes * PX_PER_MINUTE - 2));

export function BankPanel(props: Props) {
  const { snapshot } = props;
  const list = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [dragView, setDragView] = useState<{ task: BankTask; x: number; y: number; target: BankTarget | null; overTimeline: boolean } | null>(null);
  const total = snapshot.tasks.reduce((sum, t) => sum + t.minutes, 0);

  const hitTest: BankHitTest = useCallback((clientX, clientY) => {
    const el = list.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null;
    const sections = [...el.querySelectorAll<HTMLElement>("[data-category]")];
    if (sections.length === 0) return { categoryId: UNCATEGORIZED_ID, before: null };
    const section = sections.find((s) => clientY <= s.getBoundingClientRect().bottom + 4) ?? sections[sections.length - 1];
    const categoryId = section.dataset.category!;
    const cards = [...section.querySelectorAll<HTMLElement>("[data-task]")];
    const before = cards.find((c) => {
      const r = c.getBoundingClientRect();
      return clientY < r.top + r.height / 2;
    });
    return { categoryId, before: before?.dataset.task ?? null };
  }, []);

  useEffect(() => props.registerHitTest(hitTest), [hitTest, props.registerHitTest]);

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      if (!d.started && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
      d.started = true;
      const timeline = props.timelineHitTest();
      const slot = timeline?.(e.clientX, e.clientY) ?? null;
      if (slot) {
        // Snap the card's top edge to 5 minutes (Shift: 1 minute), as in the Mac app.
        const step = e.shiftKey ? 1 : 5;
        const minute = Math.max(0, Math.min(1440 - Math.min(d.task.minutes, 1440), Math.round((slot.minute - d.grabMinutes) / step) * step));
        d.slot = { dayIndex: slot.dayIndex, minute };
        d.target = null;
        const color = props.resolveSource(d.task)?.color ?? "#888";
        props.onTimelinePreview({ ...d.slot, minutes: d.task.minutes, color, title: d.task.title });
      } else {
        d.slot = null;
        d.target = hitTest(e.clientX, e.clientY);
        props.onTimelinePreview(null);
      }
      setDragView({ task: d.task, x: e.clientX, y: e.clientY, target: d.target, overTimeline: !!slot });
    };
    const up = () => {
      const d = drag.current;
      drag.current = null;
      setDragView(null);
      props.onTimelinePreview(null);
      if (!d || !d.started) return;
      if (d.slot) props.onSchedule(d.task, d.slot);
      else if (d.target && d.target.before !== d.task.id) props.onReorder(d.task, d.target);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && drag.current) {
        e.stopPropagation();
        drag.current = null;
        setDragView(null);
        props.onTimelinePreview(null);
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
  }, [hitTest, props]);

  const beginDrag = (e: ReactPointerEvent<HTMLDivElement>, task: BankTask) => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const grabMinutes = Math.min(task.minutes, (e.clientY - rect.top) / PX_PER_MINUTE);
    drag.current = { task, x: e.clientX, y: e.clientY, grabMinutes, started: false, slot: null, target: null };
  };

  const beginResize = (e: ReactPointerEvent) => {
    e.preventDefault();
    const startX = e.clientX, startWidth = props.width;
    const move = (m: PointerEvent) => props.onResize(Math.round(startWidth + (startX - m.clientX)));
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const marker = dragView?.target ?? props.hover;
  const bankMenu = (x: number, y: number) => props.onMenu([
    { label: "New Task", action: () => props.onNewTask(UNCATEGORIZED_ID), disabled: !snapshot.folder },
    { label: "New Category…", action: props.onNewCategory, disabled: !snapshot.folder },
    { label: "", separator: true },
    { label: "Choose Bank Folder…", action: props.onChooseFolder },
    { label: "Show Folder in Explorer", action: props.onShowFolder, disabled: !snapshot.folder },
  ], x, y);

  return (
    <aside className="bank" style={{ width: props.width }}>
      <div className="bank-resizer" onPointerDown={beginResize} title="Drag to resize" />
      <div className="bank-header">
        <div>
          <h2>Event Bank</h2>
          <div className="bank-meta">{snapshot.tasks.length} task{snapshot.tasks.length === 1 ? "" : "s"} · {durationLabel(total || 0)}</div>
        </div>
        <div className="bank-actions">
          <button className="text-button primary" onClick={() => props.onNewTask(UNCATEGORIZED_ID)} disabled={!snapshot.folder}>＋ New Task</button>
          <button className="icon-button" aria-label="Event Bank options" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); bankMenu(r.left, r.bottom + 4); }}>…</button>
        </div>
      </div>
      <div className="bank-list" ref={list} onContextMenu={(e) => { e.preventDefault(); bankMenu(e.clientX, e.clientY); }}>
        {snapshot.categories.map((category, index) => {
          const tasks = snapshot.tasks.filter((t) => (t.categoryID && snapshot.categories.some((c) => c.id === t.categoryID) ? t.categoryID : UNCATEGORIZED_ID) === category.id);
          const isCollapsed = props.collapsed.has(category.id);
          const minutes = tasks.reduce((s, t) => s + t.minutes, 0);
          const onlyUncategorized = snapshot.categories.length === 1;
          return (
            <section key={category.id} data-category={category.id} className={marker?.categoryId === category.id && marker.before === null ? "bank-section drop-end" : "bank-section"}>
              {!onlyUncategorized && (
                <button className="section-title" onClick={() => props.onToggleCategory(category.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const special = category.id === UNCATEGORIZED_ID;
                    props.onMenu([
                      { label: "New Task in Category", action: () => props.onNewTask(category.id) },
                      { label: "Rename…", action: () => props.onRenameCategory(category), disabled: special },
                      { label: "Move Up", action: () => props.onMoveCategory(category, -1), disabled: index === 0 },
                      { label: "Move Down", action: () => props.onMoveCategory(category, 1), disabled: index === snapshot.categories.length - 1 },
                      { label: "", separator: true },
                      { label: "Remove Category (keep tasks)", action: () => props.onRemoveCategory(category), danger: true, disabled: special },
                    ], e.clientX, e.clientY);
                  }}>
                  <span className="chevron">{isCollapsed ? "▸" : "▾"}</span>
                  <span>{category.title}</span>
                  <span className="section-meta">{tasks.length ? durationLabel(minutes) : ""}</span>
                </button>
              )}
              {!isCollapsed && tasks.map((task) => {
                const source = props.resolveSource(task);
                return (
                  <div key={task.id} data-task={task.id}
                    className={["bank-card", marker?.before === task.id ? "drop-before" : "", dragView?.task.id === task.id ? "dragging" : "", !source ? "unmatched" : ""].join(" ")}
                    style={{ "--c": source?.color ?? "#999", height: cardHeight(task.minutes) } as CSSProperties}
                    onPointerDown={(e) => beginDrag(e, task)}
                    onDoubleClick={() => props.onEdit(task)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      props.onMenu([
                        { label: "Edit…", action: () => props.onEdit(task) },
                        ...snapshot.categories.filter((c) => c.id !== category.id).map((c) => ({ label: `Move to ${c.title}`, action: () => props.onReorder(task, { categoryId: c.id, before: null }) })),
                        { label: "", separator: true },
                        { label: "Remove from Bank", action: () => props.onRemoveTask(task), danger: true },
                      ], e.clientX, e.clientY);
                    }}
                    title={`${task.title}\n${durationLabel(task.minutes)} · ${source ? source.title : `${task.calendarTitle} (choose a calendar before scheduling)`}${task.notes ? `\n\n${task.notes}` : ""}`}>
                    <span className="bank-title">{task.title}</span>
                    <span className="bank-duration">{durationLabel(task.minutes)}</span>
                  </div>
                );
              })}
            </section>
          );
        })}
        {snapshot.tasks.length === 0 && (
          <div className="bank-empty">
            {snapshot.folder ? "Unscheduled tasks live here. Drag events in to unschedule them, or drag a task onto the calendar to schedule it." : "Choose a folder to start your Event Bank."}
          </div>
        )}
      </div>
      <div className="bank-footer" title={snapshot.folder}>
        <span>{snapshot.status}</span>
        {snapshot.problem && <span className="bank-problem">{snapshot.problem}</span>}
      </div>
      {dragView && !dragView.overTimeline && (
        <div className="drag-float" style={{ left: dragView.x + 12, top: dragView.y + 8 }}>{dragView.task.title} · {durationLabel(dragView.task.minutes)}</div>
      )}
    </aside>
  );
}
