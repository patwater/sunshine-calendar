import type { SunshineApi } from "./types";

type InvokeMethods = Exclude<keyof SunshineApi, "platform" | "onBankChanged" | "setZoom">;

/** Methods exposed from the main process over `ipcRenderer.invoke`, one channel each. */
export const INVOKE_METHODS = [
  "getSettings", "updateSettings",
  "listSources", "listEvents", "createEvent", "updateEvent", "deleteEvent",
  "getConnections", "connectMicrosoft", "disconnectMicrosoft", "setOutlookDesktop", "addIcsFeed", "removeIcsFeed",
  "bankSnapshot", "bankSaveTask", "bankRemoveTask", "bankReorderTask", "bankMarkScheduled", "bankRestoreTask",
  "bankSaveCategory", "bankRemoveCategory", "bankReorderCategory", "bankChooseFolder", "bankShowFolder",
  "weather", "geocode", "locateWithWindows", "openExternal",
] as const satisfies readonly InvokeMethods[];

// Compile-time check that every API method is listed.
type Missing = Exclude<InvokeMethods, (typeof INVOKE_METHODS)[number]>;
export const _allListed: Missing extends never ? true : Missing = true;

export const BANK_CHANGED = "bank:changed";
