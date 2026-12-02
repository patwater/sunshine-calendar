import { useState } from "react";
import { MAX_TASK_MINUTES, UNCATEGORIZED_ID } from "../../shared/bank";
import type { BankCategory, BankTask, CalendarSource } from "../../shared/types";
import { Modal } from "./Dialogs";

const PRESETS = [15, 30, 45, 60, 90, 120, 180, 240];

interface Props {
  task: BankTask;
  isNew: boolean;
  sources: CalendarSource[];
  categories: BankCategory[];
  onSave(task: BankTask): Promise<string | null>;
  onRemove?(): void;
  onClose(): void;
}

export function BankEditor({ task: initial, isNew, sources, categories, onSave, onRemove, onClose }: Props) {
  const [task, setTask] = useState(initial);
  const [custom, setCustom] = useState(!PRESETS.includes(initial.minutes));
  const [error, setError] = useState<string | null>(null);
  const writable = sources.filter((s) => s.writable && !s.title.startsWith("- "));
  const set = (patch: Partial<BankTask>) => setTask((t) => ({ ...t, ...patch }));

  const save = async () => {
    const source = writable.find((s) => s.id === task.calendarID);
    if (!source) {
      setError("Choose an editable calendar.");
      return;
    }
    setError(await onSave({ ...task, calendarTitle: source.title, account: source.account, url: task.url?.trim() || undefined }));
  };

  return (
    <Modal title={isNew ? "New Event Bank task" : "Edit Event Bank task"} onClose={onClose}>
      <form className="editor" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <input className="editor-title" autoFocus placeholder="Task title" value={task.title} onChange={(e) => set({ title: e.target.value })} />
        <div className="field">
          <span>Estimated duration</span>
          <div className="presets">
            {PRESETS.map((m) => (
              <button type="button" key={m} className={!custom && task.minutes === m ? "chip active" : "chip"} onClick={() => { setCustom(false); set({ minutes: m }); }}>
                {m < 60 ? `${m}m` : `${m / 60}h`}
              </button>
            ))}
            <button type="button" className={custom ? "chip active" : "chip"} onClick={() => setCustom(true)}>Custom</button>
          </div>
          {custom && (
            <label className="inline-field">
              <input type="number" min={1} max={MAX_TASK_MINUTES} value={task.minutes} onChange={(e) => set({ minutes: Math.round(Number(e.target.value)) })} /> minutes
            </label>
          )}
        </div>
        <div className="field-row">
          <label className="field"><span>Calendar</span>
            <select value={writable.some((s) => s.id === task.calendarID) ? task.calendarID : ""} onChange={(e) => set({ calendarID: e.target.value })}>
              {!writable.some((s) => s.id === task.calendarID) && <option value="">{task.calendarTitle ? `${task.calendarTitle} (not on this PC)` : "Choose a calendar"}</option>}
              {writable.map((s) => <option key={s.id} value={s.id}>{s.title} — {s.account}</option>)}
            </select>
          </label>
          <label className="field"><span>Category</span>
            <select value={task.categoryID ?? UNCATEGORIZED_ID} onChange={(e) => set({ categoryID: e.target.value === UNCATEGORIZED_ID ? undefined : e.target.value })}>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </label>
        </div>
        <label className="field"><span>Link</span>
          <input value={task.url ?? ""} placeholder="https://" onChange={(e) => set({ url: e.target.value })} />
        </label>
        <label className="field"><span>Notes</span>
          <textarea rows={4} value={task.notes} onChange={(e) => set({ notes: e.target.value })} />
        </label>
        {error && <p className="error">{error}</p>}
        <div className="modal-buttons">
          {onRemove && <button type="button" className="text-button danger" onClick={onRemove}>Remove</button>}
          <span className="spacer" />
          <button type="button" className="text-button" onClick={onClose}>Cancel</button>
          <button type="submit" className="text-button primary" disabled={!task.title.trim() || task.minutes < 1 || task.minutes > MAX_TASK_MINUTES}>Save</button>
        </div>
      </form>
    </Modal>
  );
}
