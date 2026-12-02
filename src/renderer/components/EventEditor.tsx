import { useState } from "react";
import { addDays, fromDateKey, fromLocalInput, toDateKey, toLocalInput } from "../../shared/time";
import type { CalendarEvent, CalendarSource, EventDraft } from "../../shared/types";
import { Modal } from "./Dialogs";

interface Props {
  event?: CalendarEvent;
  draft: EventDraft;
  sources: CalendarSource[];
  onSave(draft: EventDraft): Promise<string | null>;
  onDelete?(): void;
  onSendToBank?(): void;
  onOpenLink(url: string): void;
  onClose(): void;
}

export function EventEditor({ event, draft: initial, sources, onSave, onDelete, onSendToBank, onOpenLink, onClose }: Props) {
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const source = sources.find((s) => s.id === draft.sourceId);
  const readOnly = event ? !event.writable : false;
  const writable = sources.filter((s) => s.writable && !s.title.startsWith("- "));
  const set = (patch: Partial<EventDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const toggleAllDay = (allDay: boolean) => {
    if (allDay) {
      const start = new Date(draft.start.length > 10 ? draft.start : `${draft.start}T00:00`);
      const end = new Date(draft.end.length > 10 ? draft.end : `${draft.end}T00:00`);
      const last = new Date(end.getTime() - 1);
      set({ allDay, start: toDateKey(start), end: toDateKey(addDays(last < start ? start : last, 1)) });
    } else {
      const day = fromDateKey(draft.start);
      day.setHours(9);
      set({ allDay, start: day.toISOString(), end: new Date(day.getTime() + 3_600_000).toISOString() });
    }
  };

  const save = async () => {
    setSaving(true);
    setError(await onSave({ ...draft, title: draft.title.trim() }));
    setSaving(false);
  };

  const notesChanged = (draft.notes ?? "") !== (initial.notes ?? "");
  const title = readOnly ? "Event details" : event ? "Edit event" : "New event";
  return (
    <Modal title={title} onClose={onClose} wide>
      <form className="editor" onSubmit={(e) => { e.preventDefault(); if (!readOnly) void save(); }}>
        <input className="editor-title" autoFocus={!readOnly} placeholder="Title" value={draft.title} disabled={readOnly} onChange={(e) => set({ title: e.target.value })} />
        <div className="field-row">
          <label className="field">
            <span>Calendar</span>
            <select value={draft.sourceId} disabled={readOnly} onChange={(e) => set({ sourceId: e.target.value })}>
              {(readOnly && source ? [source] : writable).map((s) => <option key={s.id} value={s.id}>{s.title} — {s.account}</option>)}
            </select>
          </label>
          <label className="checkbox">
            <input type="checkbox" checked={draft.allDay} disabled={readOnly} onChange={(e) => toggleAllDay(e.target.checked)} /> All day
          </label>
        </div>
        <div className="field-row">
          {draft.allDay ? (
            <>
              <label className="field"><span>Starts</span>
                <input type="date" value={draft.start.slice(0, 10)} disabled={readOnly} onChange={(e) => e.target.value && set({ start: e.target.value })} />
              </label>
              <label className="field"><span>Ends</span>
                <input type="date" value={toDateKey(addDays(fromDateKey(draft.end), -1))} disabled={readOnly}
                  onChange={(e) => e.target.value && set({ end: toDateKey(addDays(fromDateKey(e.target.value), 1)) })} />
              </label>
            </>
          ) : (
            <>
              <label className="field"><span>Starts</span>
                <input type="datetime-local" value={toLocalInput(new Date(draft.start))} disabled={readOnly}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    const start = fromLocalInput(e.target.value);
                    const duration = new Date(draft.end).getTime() - new Date(draft.start).getTime();
                    set({ start: start.toISOString(), end: new Date(start.getTime() + Math.max(duration, 60_000)).toISOString() });
                  }} />
              </label>
              <label className="field"><span>Ends</span>
                <input type="datetime-local" value={toLocalInput(new Date(draft.end))} disabled={readOnly}
                  onChange={(e) => e.target.value && set({ end: fromLocalInput(e.target.value).toISOString() })} />
              </label>
            </>
          )}
        </div>
        <label className="field"><span>Location</span>
          <input value={draft.location ?? ""} disabled={readOnly} onChange={(e) => set({ location: e.target.value })} />
        </label>
        {source?.kind !== "graph" && (
          <label className="field"><span>Link</span>
            <input value={draft.url ?? ""} disabled={readOnly} placeholder="https://" onChange={(e) => set({ url: e.target.value })} />
          </label>
        )}
        <label className="field"><span>Notes</span>
          <textarea rows={5} value={draft.notes ?? ""} disabled={readOnly} onChange={(e) => set({ notes: e.target.value })} />
        </label>
        {source?.kind === "graph" && notesChanged && <p className="hint">Edited notes are saved to Outlook as plain text, replacing any formatting in the original.</p>}
        {event?.hasGuests && !readOnly && <p className="hint">This event has guests. Saving changes may send them an update.</p>}
        {event?.recurring && !readOnly && <p className="hint">This is one occurrence of a repeating event. Changes apply to this occurrence only.</p>}
        {readOnly && <p className="hint">{source?.readOnlyReason ?? "This calendar is read-only."}</p>}
        {error && <p className="error">{error}</p>}
        <div className="modal-buttons">
          {event?.webLink && <button type="button" className="text-button" onClick={() => onOpenLink(event.webLink!)}>Open in Outlook</button>}
          {event?.url && <button type="button" className="text-button" onClick={() => onOpenLink(event.url!)}>Open link</button>}
          {onSendToBank && <button type="button" className="text-button" onClick={onSendToBank}>Move to Event Bank</button>}
          {onDelete && <button type="button" className="text-button danger" onClick={onDelete}>Delete</button>}
          <span className="spacer" />
          <button type="button" className="text-button" onClick={onClose}>{readOnly ? "Close" : "Cancel"}</button>
          {!readOnly && <button type="submit" className="text-button primary" disabled={saving || !draft.title.trim()}>{saving ? "Saving…" : "Save"}</button>}
        </div>
      </form>
    </Modal>
  );
}
