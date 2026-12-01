import fs from "node:fs";
import path from "node:path";
import type { Settings } from "../shared/types";

export const DEFAULT_SETTINGS: Settings = {
  viewMode: "timeline",
  viewDays: 7,
  weekStartsOn: 0,
  hiddenSources: [],
  daylightEnabled: true,
  twilight: "astronomical",
  weatherEnabled: false,
  textScale: 1,
  theme: "system",
  sidebarVisible: true,
  bankVisible: true,
  bankWidth: 260,
  collapsedCategories: [],
  microsoftClientId: "",
  microsoftTenant: "common",
  outlookDesktopEnabled: false,
  icsFeeds: [],
};

/** Small JSON settings file in the app's user-data folder, written atomically. */
export class SettingsStore {
  private value: Settings;
  constructor(private readonly file: string) {
    this.value = { ...DEFAULT_SETTINGS };
    try {
      const raw = JSON.parse(fs.readFileSync(file, "utf8"));
      this.value = { ...DEFAULT_SETTINGS, ...raw };
    } catch {
      // First launch or unreadable file: keep defaults.
    }
  }
  get(): Settings {
    return structuredClone(this.value);
  }
  update(patch: Partial<Settings>): Settings {
    this.value = sanitize({ ...this.value, ...patch });
    writeAtomic(this.file, JSON.stringify(this.value, null, 2));
    return this.get();
  }
}

function sanitize(s: Settings): Settings {
  return {
    ...s,
    viewDays: Math.min(7, Math.max(1, Math.round(s.viewDays) || 7)),
    textScale: Math.min(1.6, Math.max(0.8, Math.round((s.textScale || 1) * 10) / 10)),
    bankWidth: Math.min(520, Math.max(200, s.bankWidth || 260)),
    weekStartsOn: s.weekStartsOn === 1 ? 1 : 0,
    microsoftClientId: (s.microsoftClientId || "").trim(),
    microsoftTenant: (s.microsoftTenant || "common").trim() || "common",
  };
}

export function writeAtomic(file: string, contents: string | Buffer): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, contents);
  fs.renameSync(temp, file);
}
