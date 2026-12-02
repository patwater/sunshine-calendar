// Read-only access to calendars in classic Outlook for Windows (Outlook 2016,
// 2019, 2021, 2024 and Microsoft 365 desktop) through Outlook's COM object
// model, driven by Windows PowerShell. This is the Windows counterpart of the
// Mac app's EventKit approach: it uses accounts already configured in Outlook,
// including work Exchange accounts, and needs no app registration.
//
// The new Outlook for Windows does not expose COM; use the Microsoft account
// connection for it instead.
//
// The script avoids properties guarded by Outlook's object-model security
// (Body, Organizer, recipients), so Outlook should not show "a program is
// trying to access…" prompts.

import { spawn } from "node:child_process";
import type { CalendarEvent, CalendarSource, ShowAs } from "../../shared/types";
import { eventId, parseId, PALETTE, sourceId, type CalendarProvider } from "./provider";

export const OUTLOOK_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
  $outlook = New-Object -ComObject Outlook.Application
} catch {
  Write-Output ('{"error":"no-outlook","message":' + (ConvertTo-Json ([string]$_.Exception.Message)) + '}')
  exit 0
}
$ns = $outlook.GetNamespace('MAPI')
$mode = $env:SUNSHINE_MODE
$out = New-Object System.Collections.ArrayList

function Add-Calendars($folder, $storeName, $path) {
  [void]$out.Add([pscustomobject]@{ entryId = $folder.EntryID; storeId = $folder.StoreID; name = $folder.Name; path = $path; store = $storeName })
  foreach ($child in $folder.Folders) {
    if ($child.DefaultItemType -eq 1) { Add-Calendars $child $storeName ($path + ' / ' + $child.Name) }
  }
}

if ($mode -eq 'sources') {
  foreach ($store in $ns.Stores) {
    try {
      $calendar = $store.GetDefaultFolder(9)
      Add-Calendars $calendar $store.DisplayName $calendar.Name
    } catch { }
  }
} else {
  $style = [Globalization.DateTimeStyles]::RoundtripKind
  $inv = [Globalization.CultureInfo]::InvariantCulture
  $start = [DateTime]::Parse($env:SUNSHINE_START, $inv, $style).ToLocalTime()
  $end = [DateTime]::Parse($env:SUNSHINE_END, $inv, $style).ToLocalTime()
  $ids = $env:SUNSHINE_FOLDERS | ConvertFrom-Json
  foreach ($ref in @($ids)) {
    try {
      $folder = $ns.GetFolderFromID($ref.entryId, $ref.storeId)
      $items = $folder.Items
      $items.Sort('[Start]')
      $items.IncludeRecurrences = $true
      $filter = "[Start] < '" + $end.ToString('g') + "' AND [End] > '" + $start.ToString('g') + "'"
      $found = $items.Restrict($filter)
      $item = $found.GetFirst()
      $count = 0
      while ($item -ne $null -and $count -lt 5000) {
        $count++
        if ($item.Start -ge $end) { break }
        if ($item.AllDayEvent) {
          $s = $item.Start.ToString('yyyy-MM-dd', $inv); $e = $item.End.ToString('yyyy-MM-dd', $inv)
        } else {
          $s = $item.Start.ToUniversalTime().ToString('o'); $e = $item.End.ToUniversalTime().ToString('o')
        }
        [void]$out.Add([pscustomobject]@{
          folder = $ref.key; entryId = $item.EntryID; subject = [string]$item.Subject; start = $s; end = $e
          allDay = [bool]$item.AllDayEvent; location = [string]$item.Location; recurring = [bool]$item.IsRecurring
          busy = [int]$item.BusyStatus; meeting = [int]$item.MeetingStatus; response = [int]$item.ResponseStatus
        })
        $item = $found.GetNext()
      }
    } catch {
      [void]$out.Add([pscustomobject]@{ folder = $ref.key; error = [string]$_.Exception.Message })
    }
  }
}
Write-Output (ConvertTo-Json -InputObject @($out) -Depth 3 -Compress)
`;

export type ScriptRunner = (script: string, env: Record<string, string>) => Promise<string>;

/** Runs a script in Windows PowerShell 5.1, which ships with every supported Windows version. */
export const runPowerShell: ScriptRunner = (script, env) =>
  new Promise((resolve, reject) => {
    const encoded = Buffer.from(script, "utf16le").toString("base64");
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded], {
      env: { ...process.env, ...env },
      windowsHide: true,
    });
    let stdout = "", stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("Outlook took too long to respond. If it is showing a dialog, close it and refresh."));
    }, 90_000);
    child.stdout.on("data", (d) => (stdout += d.toString("utf8")));
    child.stderr.on("data", (d) => (stderr += d.toString("utf8")));
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout);
      else reject(new Error(stderr.trim().split("\n")[0] || `PowerShell exited with code ${code}.`));
    });
  });

interface FolderRow { entryId: string; storeId: string; name: string; path: string; store: string }
interface ItemRow {
  folder: string; entryId?: string; subject?: string; start?: string; end?: string; allDay?: boolean; location?: string;
  recurring?: boolean; busy?: number; meeting?: number; response?: number; error?: string;
}

const BUSY: ShowAs[] = ["free", "tentative", "busy", "oof", "workingElsewhere"];
const RESPONSE = ["none", "organizer", "maybe", "accepted", "declined", "unanswered"] as const;

function parseOutput<T>(stdout: string): T[] {
  const text = stdout.replace(/^﻿/, "").trim();
  const json = JSON.parse(text || "[]");
  if (json && !Array.isArray(json) && json.error === "no-outlook") {
    throw new Error("Classic Outlook for Windows isn't available on this PC. The new Outlook app can't share calendars this way; connect a Microsoft account instead.");
  }
  return Array.isArray(json) ? json : [json];
}

export class OutlookDesktopProvider implements CalendarProvider {
  readonly kind = "outlook-desktop" as const;
  readonly label = "Outlook (desktop)";
  private folders = new Map<string, FolderRow>();

  constructor(private readonly run: ScriptRunner = runPowerShell) {}

  async sources(): Promise<CalendarSource[]> {
    const rows = parseOutput<FolderRow>(await this.run(OUTLOOK_SCRIPT, { SUNSHINE_MODE: "sources" }));
    this.folders.clear();
    return rows.map((row, index) => {
      const id = sourceId("outlook-desktop", row.store, row.entryId);
      this.folders.set(id, row);
      return {
        id, kind: "outlook-desktop" as const, title: row.path, account: `${row.store} · Outlook desktop`,
        color: PALETTE[(index + 1) % PALETTE.length], writable: false,
        readOnlyReason: "Calendars read from classic Outlook are view-only in Sunshine. Edit them in Outlook, or connect the Microsoft account to edit here.",
      };
    });
  }

  async events(start: Date, end: Date, sources: CalendarSource[]): Promise<CalendarEvent[]> {
    if (sources.length === 0) return [];
    if (this.folders.size === 0) await this.sources();
    const refs = sources.flatMap((s) => {
      const row = this.folders.get(s.id);
      return row ? [{ key: s.id, entryId: row.entryId, storeId: row.storeId }] : [];
    });
    if (refs.length === 0) return [];
    const rows = parseOutput<ItemRow>(await this.run(OUTLOOK_SCRIPT, {
      SUNSHINE_MODE: "events",
      SUNSHINE_START: start.toISOString(),
      SUNSHINE_END: end.toISOString(),
      SUNSHINE_FOLDERS: JSON.stringify(refs),
    }));
    const failures = rows.filter((r) => r.error);
    if (failures.length > 0 && failures.length === rows.length) throw new Error(failures[0].error);
    return rows.filter((r) => !r.error && r.entryId).map((r) => mapOutlookItem(r));
  }
}

export function mapOutlookItem(r: ItemRow): CalendarEvent {
  // Occurrences of a recurring series share the master's EntryID, so the start makes them unique.
  const raw = `${r.entryId}@${r.start}`;
  const meeting = r.meeting === 1 || r.meeting === 3 || r.meeting === 5 || r.meeting === 7;
  return {
    id: eventId(r.folder, raw),
    sourceId: parseId(r.folder).sourceId,
    title: r.subject || "(No title)",
    start: r.start!,
    end: r.end!,
    allDay: !!r.allDay,
    location: r.location || undefined,
    writable: false,
    recurring: !!r.recurring,
    hasGuests: meeting,
    response: RESPONSE[r.response ?? 0] ?? "none",
    showAs: BUSY[r.busy ?? 2] ?? "busy",
  };
}
