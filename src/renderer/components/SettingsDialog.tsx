import { useEffect, useState } from "react";
import type { Connections, Place, Settings } from "../../shared/types";
import { api, errorMessage } from "../api";
import { Modal } from "./Dialogs";

type Tab = "outlook" | "daylight" | "general";

interface Props {
  settings: Settings;
  initialTab?: Tab;
  onUpdate(patch: Partial<Settings>): Promise<void>;
  onConnectionsChanged(): void;
  onClose(): void;
}

const REGISTRATION_URL = "https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade";

export function SettingsDialog({ settings, initialTab = "outlook", onUpdate, onConnectionsChanged, onClose }: Props) {
  const [tab, setTab] = useState<Tab>(initialTab);
  return (
    <Modal title="Settings" onClose={onClose} wide>
      <div className="tabs" role="tablist">
        {([["outlook", "Outlook & calendars"], ["daylight", "Daylight & weather"], ["general", "General"]] as const).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "tab active" : "tab"} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      <div className="tab-body">
        {tab === "outlook" && <OutlookTab settings={settings} onUpdate={onUpdate} onChanged={onConnectionsChanged} />}
        {tab === "daylight" && <DaylightTab settings={settings} onUpdate={onUpdate} />}
        {tab === "general" && <GeneralTab settings={settings} onUpdate={onUpdate} />}
      </div>
      <div className="modal-buttons">
        <span className="spacer" />
        <button className="text-button primary" onClick={onClose}>Done</button>
      </div>
    </Modal>
  );
}

function OutlookTab({ settings, onUpdate, onChanged }: { settings: Settings; onUpdate: Props["onUpdate"]; onChanged(): void }) {
  const [connections, setConnections] = useState<Connections | null>(null);
  const [clientId, setClientId] = useState(settings.microsoftClientId);
  const [tenant, setTenant] = useState(settings.microsoftTenant);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedName, setFeedName] = useState("");
  const [feedUrl, setFeedUrl] = useState("");
  const [showHelp, setShowHelp] = useState(!settings.microsoftClientId);

  useEffect(() => {
    void api.getConnections().then(setConnections);
  }, []);

  const run = async (label: string, action: () => Promise<Connections | void>) => {
    setBusy(label);
    setError(null);
    try {
      const result = await action();
      if (result) setConnections(result);
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const saveApp = () => run("save", async () => {
    await onUpdate({ microsoftClientId: clientId.trim(), microsoftTenant: tenant.trim() || "common" });
    return api.getConnections();
  });

  const dirty = clientId.trim() !== settings.microsoftClientId || (tenant.trim() || "common") !== settings.microsoftTenant;

  return (
    <div className="settings-sections">
      <section className="settings-section">
        <h3>Outlook.com or Microsoft 365 <span className="badge">read &amp; write</span></h3>
        <p>Sign in with a Microsoft account to see and edit its calendars, including calendars shared with you. Sunshine talks directly to Microsoft Graph; sign-in happens in your browser, and tokens are stored encrypted on this PC.</p>
        <div className="field-row">
          <label className="field grow"><span>Application (client) ID</span>
            <input value={clientId} placeholder="00000000-0000-0000-0000-000000000000" spellCheck={false} onChange={(e) => setClientId(e.target.value)} />
          </label>
          <label className="field"><span>Accounts</span>
            <select value={["common", "organizations", "consumers"].includes(tenant) ? tenant : "custom"} onChange={(e) => setTenant(e.target.value === "custom" ? "" : e.target.value)}>
              <option value="common">Work, school &amp; personal</option>
              <option value="organizations">Work or school only</option>
              <option value="consumers">Personal (Outlook.com) only</option>
              <option value="custom">One organization…</option>
            </select>
          </label>
        </div>
        {!["common", "organizations", "consumers"].includes(tenant) && (
          <label className="field"><span>Tenant ID or domain</span>
            <input value={tenant} placeholder="contoso.onmicrosoft.com" onChange={(e) => setTenant(e.target.value)} />
          </label>
        )}
        <div className="button-row">
          {dirty && <button className="text-button" onClick={saveApp} disabled={!!busy}>Save app settings</button>}
          <button className="text-button primary" disabled={!!busy || dirty || !settings.microsoftClientId}
            onClick={() => run("connect", () => api.connectMicrosoft())}>
            {busy === "connect" ? "Waiting for browser sign-in…" : "Sign in with Microsoft"}
          </button>
          <button className="link-button" onClick={() => setShowHelp(!showHelp)}>{showHelp ? "Hide setup steps" : "How do I get a client ID?"}</button>
        </div>
        {showHelp && (
          <ol className="help-steps">
            <li>Open <a href="#" onClick={(e) => { e.preventDefault(); void api.openExternal(REGISTRATION_URL); }}>Microsoft Entra → App registrations</a> and choose <b>New registration</b>. Any free Microsoft account works.</li>
            <li>Name it “Sunshine Calendar”. Under <b>Supported account types</b>, pick the option that includes the accounts you'll use (the last option covers both work and personal accounts).</li>
            <li>Under <b>Redirect URI</b>, choose <b>Public client/native (mobile &amp; desktop)</b> and enter <code>http://localhost</code>. Register.</li>
            <li>Copy the <b>Application (client) ID</b> from the Overview page into the box above, then save.</li>
            <li>The app asks for <code>Calendars.ReadWrite</code> and <code>User.Read</code> when you sign in. Some organizations require an administrator to approve new apps; if yours does, use the desktop Outlook or ICS options below in the meantime.</li>
          </ol>
        )}
        {connections?.microsoftAccounts.map((a) => (
          <div key={a.homeAccountId} className="account-row">
            <span className="account-name">{a.name ? `${a.name} · ` : ""}{a.username}</span>
            <button className="text-button" disabled={!!busy} onClick={() => run("disconnect", () => api.disconnectMicrosoft(a.homeAccountId))}>Disconnect</button>
          </div>
        ))}
      </section>

      <section className="settings-section">
        <h3>Classic Outlook on this PC <span className="badge muted">read-only</span></h3>
        <p>Show calendars from the desktop Outlook app (Microsoft 365, 2016–2024), including work Exchange accounts, with no sign-in or app registration. Outlook opens in the background if it isn't running. The new Outlook for Windows doesn't support this; use the Microsoft sign-in above for it.</p>
        <label className="checkbox">
          <input type="checkbox" checked={!!connections?.outlookDesktopEnabled} disabled={!connections?.outlookDesktopAvailable || !!busy}
            onChange={(e) => run("desktop", () => api.setOutlookDesktop(e.target.checked))} />
          {connections && !connections.outlookDesktopAvailable ? "Available on Windows" : "Show calendars from classic Outlook"}
        </label>
      </section>

      <section className="settings-section">
        <h3>Subscribed calendars (ICS) <span className="badge muted">read-only</span></h3>
        <p>Add any published calendar link. To publish one from Outlook on the web: Settings → Calendar → Shared calendars → Publish a calendar, then copy the ICS link.</p>
        {connections?.icsFeeds.map((f) => (
          <div key={f.id} className="account-row">
            <span className="swatch" style={{ background: f.color }} />
            <span className="account-name" title={f.url}>{f.name}</span>
            <button className="text-button" disabled={!!busy} onClick={() => run("remove", () => api.removeIcsFeed(f.id))}>Remove</button>
          </div>
        ))}
        <form className="field-row" onSubmit={(e) => {
          e.preventDefault();
          void run("ics", async () => {
            const result = await api.addIcsFeed(feedName, feedUrl);
            setFeedName("");
            setFeedUrl("");
            return result;
          });
        }}>
          <label className="field"><span>Name</span><input value={feedName} placeholder="Work" onChange={(e) => setFeedName(e.target.value)} /></label>
          <label className="field grow"><span>ICS link</span><input value={feedUrl} placeholder="https://outlook.office365.com/owa/calendar/…/calendar.ics" spellCheck={false} onChange={(e) => setFeedUrl(e.target.value)} /></label>
          <button className="text-button" type="submit" disabled={!feedUrl.trim() || !!busy}>Add</button>
        </form>
      </section>
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function DaylightTab({ settings, onUpdate }: { settings: Settings; onUpdate: Props["onUpdate"] }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const search = async () => {
    setBusy(true);
    setError(null);
    try {
      const found = await api.geocode(query);
      setResults(found);
      if (found.length === 0) setError("No places found.");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const locate = async () => {
    setBusy(true);
    setError(null);
    try {
      const place = await api.locateWithWindows();
      if (place) await onUpdate({ location: place });
      else setError("Windows couldn't determine a location. Search for your city instead.");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="settings-sections">
      <section className="settings-section">
        <h3>Daylight</h3>
        <label className="checkbox"><input type="checkbox" checked={settings.daylightEnabled} onChange={(e) => onUpdate({ daylightEnabled: e.target.checked })} /> Shade nighttime hours</label>
        <label className="field"><span>Twilight gradient</span>
          <select value={settings.twilight} onChange={(e) => onUpdate({ twilight: e.target.value as Settings["twilight"] })}>
            <option value="civil">Civil twilight (fades to full night at −6°)</option>
            <option value="astronomical">Full astronomical twilight (fades to −18°)</option>
          </select>
        </label>
        <p>Shading follows the calculated height of the sun for each day at your location, using NOAA's solar equations. It runs entirely on this PC.</p>
      </section>
      <section className="settings-section">
        <h3>Location</h3>
        <p>Used for daylight and weather. {settings.location ? <>Currently <b>{settings.location.name}</b> ({settings.location.latitude.toFixed(2)}, {settings.location.longitude.toFixed(2)}).</> : "Currently estimated from your time zone."}</p>
        <form className="field-row" onSubmit={(e) => { e.preventDefault(); void search(); }}>
          <label className="field grow"><span>Find a city</span><input value={query} placeholder="Pasadena" onChange={(e) => setQuery(e.target.value)} /></label>
          <button className="text-button" type="submit" disabled={busy || !query.trim()}>Search</button>
          <button className="text-button" type="button" disabled={busy} onClick={locate}>Use Windows location</button>
        </form>
        {results.map((place) => (
          <button key={`${place.latitude},${place.longitude}`} className="result-row" onClick={() => { void onUpdate({ location: place }); setResults([]); }}>{place.name}</button>
        ))}
        {error && <p className="error">{error}</p>}
      </section>
      <section className="settings-section">
        <h3>Weather</h3>
        <label className="checkbox"><input type="checkbox" checked={settings.weatherEnabled} onChange={(e) => onUpdate({ weatherEnabled: e.target.checked })} /> Show the daily forecast and rain bands</label>
        <p>Forecasts come from <a href="#" onClick={(e) => { e.preventDefault(); void api.openExternal("https://open-meteo.com/"); }}>Open-Meteo</a>. Only your location's coordinates are sent; never event details.</p>
      </section>
    </div>
  );
}

function GeneralTab({ settings, onUpdate }: { settings: Settings; onUpdate: Props["onUpdate"] }) {
  return (
    <div className="settings-sections">
      <section className="settings-section">
        <h3>Appearance</h3>
        <label className="field"><span>Theme</span>
          <select value={settings.theme} onChange={(e) => onUpdate({ theme: e.target.value as Settings["theme"] })}>
            <option value="system">Match Windows</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        <label className="field"><span>Text size</span>
          <div className="button-row">
            <button className="text-button" onClick={() => onUpdate({ textScale: settings.textScale - 0.1 })} disabled={settings.textScale <= 0.8}>A−</button>
            <span>{Math.round(settings.textScale * 100)}%</span>
            <button className="text-button" onClick={() => onUpdate({ textScale: settings.textScale + 0.1 })} disabled={settings.textScale >= 1.6}>A+</button>
            <button className="link-button" onClick={() => onUpdate({ textScale: 1 })}>Reset</button>
          </div>
        </label>
      </section>
      <section className="settings-section">
        <h3>Calendar</h3>
        <label className="field"><span>Weeks start on</span>
          <select value={settings.weekStartsOn} onChange={(e) => onUpdate({ weekStartsOn: Number(e.target.value) as 0 | 1 })}>
            <option value={0}>Sunday</option>
            <option value={1}>Monday</option>
          </select>
        </label>
      </section>
      <section className="settings-section">
        <h3>Keyboard shortcuts</h3>
        <table className="shortcuts"><tbody>
          {[
            ["Ctrl+T", "Today"], ["Ctrl+← / Ctrl+→", "Previous / next"], ["1–7, M", "Number of days, or month"], ["Ctrl+N", "New event"],
            ["Double-click", "Edit an event, or create one in empty time"], ["Drag", "Move (15 min) · Alt: 5 min · Shift: 1 min"],
            ["Ctrl+click", "Select several events, then drag them together"], ["Delete", "Delete selected events"],
            ["Ctrl+Z / Ctrl+Y", "Undo / redo"], ["Ctrl+R", "Refresh"], ["Ctrl+plus / minus / 0", "Text size"],
            ["Ctrl+Shift+S / B", "Sidebar / Event Bank"], ["Esc", "Cancel a drag or clear selection"],
          ].map(([k, v]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{v}</td></tr>)}
        </tbody></table>
      </section>
    </div>
  );
}
