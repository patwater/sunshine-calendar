import type { Settings } from "../../shared/types";

interface Props {
  title: string;
  settings: Settings;
  undoLabel?: string;
  redoLabel?: string;
  onToggleSidebar(): void;
  onToggleBank(): void;
  onPrev(): void;
  onNext(): void;
  onToday(): void;
  onView(value: string): void;
  onToggleDaylight(): void;
  onToggleWeather(): void;
  onRefresh(): void;
  onUndo(): void;
  onRedo(): void;
  onSettings(): void;
  onNewEvent(): void;
}

export const VIEW_OPTIONS = [
  ["1", "Day"], ["2", "2 Days"], ["3", "3 Days"], ["4", "4 Days"], ["5", "Work week"], ["6", "6 Days"], ["7", "Week"], ["month", "Month"],
] as const;

export function Toolbar(p: Props) {
  const view = p.settings.viewMode === "month" ? "month" : String(p.settings.viewDays);
  return (
    <header className="toolbar">
      <button className="icon-button" onClick={p.onToggleSidebar} title="Show or hide the sidebar (Ctrl+Shift+S)" aria-label="Toggle sidebar">☰</button>
      <h1 className="toolbar-title">{p.title}</h1>
      <div className="toolbar-group">
        <button className="icon-button" onClick={p.onPrev} title="Previous (Ctrl+←)" aria-label="Previous">‹</button>
        <button className="text-button" onClick={p.onToday} title="Go to today (Ctrl+T)">Today</button>
        <button className="icon-button" onClick={p.onNext} title="Next (Ctrl+→)" aria-label="Next">›</button>
      </div>
      <select className="view-select" value={view} onChange={(e) => p.onView(e.target.value)} title="View (press 1–7 or M)">
        {VIEW_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <div className="toolbar-group">
        <button className="icon-button" onClick={p.onNewEvent} title="New event (Ctrl+N)" aria-label="New event">＋</button>
        <button className={p.settings.daylightEnabled ? "icon-button active" : "icon-button"} onClick={p.onToggleDaylight} title="Shade nighttime hours by sunrise and sunset" aria-label="Daylight">☀</button>
        <button className={p.settings.weatherEnabled ? "icon-button active" : "icon-button"} onClick={p.onToggleWeather} title="Show the weather forecast" aria-label="Weather">☁</button>
        <button className="icon-button" onClick={p.onUndo} disabled={!p.undoLabel} title={p.undoLabel ? `Undo ${p.undoLabel} (Ctrl+Z)` : "Nothing to undo"} aria-label="Undo">↶</button>
        <button className="icon-button" onClick={p.onRedo} disabled={!p.redoLabel} title={p.redoLabel ? `Redo ${p.redoLabel} (Ctrl+Y)` : "Nothing to redo"} aria-label="Redo">↷</button>
        <button className="icon-button" onClick={p.onRefresh} title="Refresh (Ctrl+R)" aria-label="Refresh">⟳</button>
        <button className="icon-button" onClick={p.onSettings} title="Settings (Ctrl+,)" aria-label="Settings">⚙</button>
        <button className={p.settings.bankVisible ? "icon-button active" : "icon-button"} onClick={p.onToggleBank} title="Show or hide the Event Bank (Ctrl+Shift+B)" aria-label="Event Bank">▤</button>
      </div>
      <div className="titlebar-spacer" />
    </header>
  );
}
