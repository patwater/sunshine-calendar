// Types shared by the Electron main process, the preload bridge and the renderer.

export type ProviderKind = "local" | "graph" | "outlook-desktop" | "ics";

export interface CalendarSource {
  /** Globally unique: `${kind}|${account key}|${provider calendar id}`. */
  id: string;
  kind: ProviderKind;
  title: string;
  /** Human-readable account label, e.g. "you@contoso.com" or "On this PC". */
  account: string;
  /** CSS hex color. */
  color: string;
  writable: boolean;
  readOnlyReason?: string;
}

export type ResponseStatus = "none" | "organizer" | "unanswered" | "accepted" | "maybe" | "declined";
export type ShowAs = "free" | "tentative" | "busy" | "oof" | "workingElsewhere" | "unknown";

export interface CalendarEvent {
  id: string;
  sourceId: string;
  title: string;
  /**
   * Timed events: ISO-8601 instants (UTC). All-day events: local dates `YYYY-MM-DD`,
   * with an exclusive end date, as in iCalendar.
   */
  start: string;
  end: string;
  allDay: boolean;
  location?: string;
  notes?: string;
  url?: string;
  writable: boolean;
  recurring: boolean;
  hasGuests: boolean;
  response?: ResponseStatus;
  showAs?: ShowAs;
  /** Link that opens the event in its own service, e.g. Outlook on the web. */
  webLink?: string;
}

export interface EventDraft {
  sourceId: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location?: string;
  notes?: string;
  url?: string;
}

export interface SourceProblem {
  /** Which connection failed, e.g. "Outlook (desktop)" or a feed name. */
  connection: string;
  message: string;
}

export interface IcsFeed {
  id: string;
  name: string;
  url: string;
  color: string;
}

export interface Place {
  name: string;
  latitude: number;
  longitude: number;
}

export type TwilightMode = "civil" | "astronomical";
export type ViewMode = "timeline" | "month";

export interface Settings {
  viewMode: ViewMode;
  viewDays: number;
  weekStartsOn: 0 | 1;
  hiddenSources: string[];
  defaultSourceId?: string;
  daylightEnabled: boolean;
  twilight: TwilightMode;
  location?: Place;
  weatherEnabled: boolean;
  textScale: number;
  theme: "system" | "light" | "dark";
  sidebarVisible: boolean;
  bankVisible: boolean;
  bankWidth: number;
  collapsedCategories: string[];
  /** Application (client) ID from a Microsoft Entra app registration. */
  microsoftClientId: string;
  /** "common", "organizations", "consumers", or a tenant ID/domain. */
  microsoftTenant: string;
  outlookDesktopEnabled: boolean;
  icsFeeds: IcsFeed[];
  bankFolder?: string;
}

export interface MicrosoftAccount {
  homeAccountId: string;
  username: string;
  name?: string;
}

export interface Connections {
  microsoftConfigured: boolean;
  microsoftAccounts: MicrosoftAccount[];
  outlookDesktopEnabled: boolean;
  outlookDesktopAvailable: boolean;
  icsFeeds: IcsFeed[];
}

export type BankTaskState = "pending" | "scheduled" | "removed";

/**
 * An unscheduled task in the Event Bank. On disk this uses the same JSON
 * record format as the macOS app (see shared/bankCodec.ts), so one synced
 * folder can serve both computers.
 */
export interface BankTask {
  schemaVersion: 1;
  id: string;
  title: string;
  minutes: number;
  calendarID: string;
  calendarTitle: string;
  account: string;
  notes: string;
  url?: string;
  position?: number;
  categoryID?: string;
  createdAt: string;
  updatedAt: string;
  revision: string;
  version: number;
  state: BankTaskState;
  scheduledStart?: string;
  scheduledEventID?: string;
}

export interface BankCategory {
  id: string;
  title: string;
  position: number;
  revision: string;
  version: number;
  updatedAt: string;
  deleted: boolean;
}

export interface BankSnapshot {
  folder?: string;
  status: string;
  problem?: string;
  /** Pending tasks in display order. */
  tasks: BankTask[];
  /** Live categories in display order, Uncategorized last. */
  categories: BankCategory[];
}

export interface WeatherHour {
  time: string;
  temperature: number;
  precipitation: number;
  precipitationProbability: number;
  cloudCover: number;
  windSpeed: number;
  code: number;
  isDay: boolean;
}

export interface WeatherDay {
  date: string;
  high: number;
  low: number;
  code: number;
  precipitationProbability: number;
}

export interface WeatherForecast {
  fetchedAt: string;
  hours: WeatherHour[];
  days: WeatherDay[];
}

export interface SunshineApi {
  platform: string;
  getSettings(): Promise<Settings>;
  updateSettings(patch: Partial<Settings>): Promise<Settings>;

  listSources(): Promise<{ sources: CalendarSource[]; problems: SourceProblem[] }>;
  listEvents(start: string, end: string): Promise<{ events: CalendarEvent[]; problems: SourceProblem[] }>;
  createEvent(draft: EventDraft): Promise<CalendarEvent>;
  updateEvent(id: string, draft: EventDraft): Promise<CalendarEvent>;
  deleteEvent(id: string): Promise<void>;

  getConnections(): Promise<Connections>;
  connectMicrosoft(): Promise<Connections>;
  disconnectMicrosoft(homeAccountId: string): Promise<Connections>;
  setOutlookDesktop(enabled: boolean): Promise<Connections>;
  addIcsFeed(name: string, url: string): Promise<Connections>;
  removeIcsFeed(id: string): Promise<Connections>;

  bankSnapshot(): Promise<BankSnapshot>;
  bankSaveTask(task: BankTask, expectedRevision?: string): Promise<BankSnapshot>;
  bankRemoveTask(id: string): Promise<BankSnapshot>;
  bankReorderTask(id: string, before: string | null, categoryID: string | null): Promise<BankSnapshot>;
  bankMarkScheduled(id: string, start: string, eventID: string | null): Promise<BankSnapshot>;
  /** Writes `task` as a new revision, used by undo/redo. Returns the stored task. */
  bankRestoreTask(task: BankTask): Promise<BankTask>;
  bankSaveCategory(category: BankCategory, expectedRevision?: string): Promise<BankSnapshot>;
  bankRemoveCategory(id: string): Promise<BankSnapshot>;
  bankReorderCategory(id: string, before: string | null): Promise<BankSnapshot>;
  bankChooseFolder(): Promise<BankSnapshot>;
  bankShowFolder(): Promise<void>;
  onBankChanged(listener: (snapshot: BankSnapshot) => void): () => void;

  weather(latitude: number, longitude: number): Promise<WeatherForecast>;
  geocode(query: string): Promise<Place[]>;
  locateWithWindows(): Promise<Place | null>;
  openExternal(url: string): Promise<void>;
  /** Page zoom used for the text-size controls (Ctrl+plus/minus). */
  setZoom(factor: number): void;
}
