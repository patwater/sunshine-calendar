import path from "node:path";
import { BrowserWindow, app, dialog, ipcMain, nativeTheme, net, safeStorage, shell, type IpcMainInvokeEvent } from "electron";
import { BANK_CHANGED, INVOKE_METHODS } from "../shared/ipc";
import { PALETTE } from "./providers/provider";
import type { BankCategory, BankTask, Connections, EventDraft, Settings, SunshineApi } from "../shared/types";
import { BankStore, defaultBankFolder } from "./bankStore";
import { Calendars } from "./calendars";
import { GraphProvider, type Fetch } from "./providers/graph";
import { IcsProvider } from "./providers/ics";
import { LocalProvider } from "./providers/local";
import { MicrosoftAuth, type SecretBox } from "./providers/microsoftAuth";
import { OutlookDesktopProvider, runPowerShell } from "./providers/outlookDesktop";
import type { CalendarProvider } from "./providers/provider";
import { fetchWeather, geocode, locateWithWindows } from "./services";
import { SettingsStore } from "./settings";

if (process.env.SUNSHINE_USER_DATA) app.setPath("userData", process.env.SUNSHINE_USER_DATA);
app.setAppUserModelId("xyz.pioneeringspirit.sunshinecalendar");

if (!app.requestSingleInstanceLock()) app.quit();

let window: BrowserWindow | null = null;
const TOOLBAR_HEIGHT = 46;

// Electron's network stack honors Windows proxy settings, which matters on corporate networks.
const fetcher: Fetch = (url, init) => net.fetch(url, init as RequestInit);

const localTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

function overlayColors() {
  const dark = nativeTheme.shouldUseDarkColors;
  return { color: dark ? "#1f1f22" : "#f7f5f0", symbolColor: dark ? "#e8e6e1" : "#3b3a36", height: TOOLBAR_HEIGHT };
}

function createWindow() {
  window = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 760,
    minHeight: 520,
    title: "Sunshine Calendar",
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#1f1f22" : "#f7f5f0",
    titleBarStyle: "hidden",
    titleBarOverlay: overlayColors(),
    icon: path.join(__dirname, "../renderer/icon.png"),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });
  window.once("ready-to-show", () => window?.show());
  // Never navigate the app window away; open web links in the default browser.
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.webContents.setWindowOpenHandler(({ url }) => {
    void openExternal(url);
    return { action: "deny" };
  });
  if (process.env.VITE_DEV_SERVER_URL) void window.loadURL(process.env.VITE_DEV_SERVER_URL);
  else void window.loadFile(path.join(__dirname, "../renderer/index.html"));
  window.on("closed", () => (window = null));
}

async function openExternal(url: string) {
  if (/^(https?|mailto):/i.test(url)) await shell.openExternal(url);
}

app.on("second-instance", () => {
  if (window) {
    if (window.isMinimized()) window.restore();
    window.focus();
  }
});

app.whenReady().then(() => {
  const userData = app.getPath("userData");
  const settings = new SettingsStore(path.join(userData, "settings.json"));
  nativeTheme.themeSource = settings.get().theme;
  nativeTheme.on("updated", () => window?.setTitleBarOverlay?.(overlayColors()));

  const box: SecretBox = safeStorage.isEncryptionAvailable()
    ? { encrypt: (s) => safeStorage.encryptString(s), decrypt: (b) => safeStorage.decryptString(b) }
    : { encrypt: (s) => Buffer.from(s, "utf8"), decrypt: (b) => b.toString("utf8") };

  const auth = new MicrosoftAuth(
    path.join(userData, "microsoft-token-cache.bin"),
    box,
    async (url) => { await shell.openExternal(url); },
    () => ({ clientId: settings.get().microsoftClientId, tenant: settings.get().microsoftTenant }),
  );
  const local = new LocalProvider(path.join(userData, "local-calendar.json"));
  const graph = new GraphProvider(auth, fetcher, localTimeZone);
  const desktop = new OutlookDesktopProvider(runPowerShell);
  const ics = new IcsProvider(() => settings.get().icsFeeds, fetcher);
  const calendars = new Calendars(() => {
    const s = settings.get();
    const list: CalendarProvider[] = [local];
    if (auth.configured) list.push(graph);
    if (s.outlookDesktopEnabled && process.platform === "win32") list.push(desktop);
    if (s.icsFeeds.length > 0) list.push(ics);
    return list;
  }, () => settings.get().hiddenSources);

  let bankFolder = settings.get().bankFolder;
  if (!bankFolder) {
    bankFolder = defaultBankFolder().folder;
    settings.update({ bankFolder });
  }
  const bank = new BankStore(bankFolder, (snapshot) => window?.webContents.send(BANK_CHANGED, snapshot));
  setInterval(() => bank.refresh(), 3000);

  const connections = async (): Promise<Connections> => {
    const s = settings.get();
    let accounts: Connections["microsoftAccounts"] = [];
    try {
      accounts = await auth.accounts();
    } catch {
      accounts = [];
    }
    return {
      microsoftConfigured: auth.configured,
      microsoftAccounts: accounts,
      outlookDesktopEnabled: s.outlookDesktopEnabled,
      outlookDesktopAvailable: process.platform === "win32",
      icsFeeds: s.icsFeeds,
    };
  };

  const handlers: Omit<SunshineApi, "platform" | "onBankChanged" | "setZoom"> = {
    getSettings: async () => settings.get(),
    updateSettings: async (patch: Partial<Settings>) => {
      const next = settings.update(patch);
      if (patch.theme) nativeTheme.themeSource = next.theme;
      return next;
    },
    listSources: () => calendars.listSources(),
    listEvents: (start: string, end: string) => calendars.listEvents(new Date(start), new Date(end)),
    createEvent: (draft: EventDraft) => calendars.create(draft),
    updateEvent: (id: string, draft: EventDraft) => calendars.update(id, draft),
    deleteEvent: (id: string) => calendars.delete(id),

    getConnections: connections,
    connectMicrosoft: async () => {
      await auth.signIn();
      window?.focus();
      return connections();
    },
    disconnectMicrosoft: async (id: string) => {
      await auth.signOut(id);
      return connections();
    },
    setOutlookDesktop: async (enabled: boolean) => {
      settings.update({ outlookDesktopEnabled: enabled });
      return connections();
    },
    addIcsFeed: async (name: string, url: string) => {
      const trimmed = url.trim();
      if (!/^(https?|webcals?):\/\//i.test(trimmed)) throw new Error("Enter an https:// or webcal:// link to an .ics calendar.");
      const feeds = settings.get().icsFeeds;
      const feed = { id: crypto.randomUUID(), name: name.trim() || "Subscribed calendar", url: trimmed, color: PALETTE[(feeds.length + 3) % PALETTE.length] };
      settings.update({ icsFeeds: [...feeds, feed] });
      ics.invalidate();
      return connections();
    },
    removeIcsFeed: async (id: string) => {
      settings.update({ icsFeeds: settings.get().icsFeeds.filter((f) => f.id !== id) });
      return connections();
    },

    bankSnapshot: async () => bank.refresh(),
    bankSaveTask: async (task: BankTask, expected?: string) => bank.saveTask(task, expected),
    bankRemoveTask: async (id: string) => bank.removeTask(id),
    bankReorderTask: async (id: string, before: string | null, category: string | null) => bank.reorderTask(id, before, category),
    bankMarkScheduled: async (id: string, start: string, eventID: string | null) => bank.markScheduled(id, start, eventID),
    bankRestoreTask: async (task: BankTask) => bank.restoreTask(task),
    bankSaveCategory: async (c: BankCategory, expected?: string) => bank.saveCategory(c, expected),
    bankRemoveCategory: async (id: string) => bank.removeCategory(id),
    bankReorderCategory: async (id: string, before: string | null) => bank.reorderCategory(id, before),
    bankChooseFolder: async () => {
      const options: Electron.OpenDialogOptions = {
        title: "Choose an Event Bank folder",
        message: "Choose a private folder, ideally in Google Drive or OneDrive. Use the same folder on your other computers.",
        defaultPath: bank.currentFolder ?? defaultBankFolder().folder,
        properties: ["openDirectory", "createDirectory", "promptToCreate"],
        buttonLabel: "Use This Folder",
      };
      const result = window ? await dialog.showOpenDialog(window, options) : await dialog.showOpenDialog(options);
      if (!result.canceled && result.filePaths[0]) {
        bank.configure(result.filePaths[0]);
        settings.update({ bankFolder: result.filePaths[0] });
      }
      return bank.snapshot();
    },
    bankShowFolder: async () => {
      if (bank.currentFolder) await shell.openPath(bank.currentFolder);
    },

    weather: (latitude: number, longitude: number) => fetchWeather(fetcher, latitude, longitude, localTimeZone()),
    geocode: (query: string) => geocode(fetcher, query),
    locateWithWindows: () => locateWithWindows(runPowerShell),
    openExternal: (url: string) => openExternal(url),
  };

  const trusted = (event: IpcMainInvokeEvent) => {
    const url = event.senderFrame?.url ?? "";
    return url.startsWith("file://") || (!!process.env.VITE_DEV_SERVER_URL && url.startsWith(process.env.VITE_DEV_SERVER_URL));
  };
  for (const method of INVOKE_METHODS) {
    ipcMain.handle(method, (event, ...args: unknown[]) => {
      if (!trusted(event)) throw new Error("Untrusted sender.");
      return (handlers[method] as (...a: unknown[]) => unknown)(...args);
    });
  }

  createWindow();
});

app.on("window-all-closed", () => app.quit());
