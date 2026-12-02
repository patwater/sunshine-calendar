import { contextBridge, ipcRenderer, webFrame } from "electron";
import { BANK_CHANGED, INVOKE_METHODS } from "../shared/ipc";
import type { BankSnapshot } from "../shared/types";

const api: Record<string, unknown> = {
  platform: process.platform,
  setZoom(factor: number) {
    webFrame.setZoomFactor(Math.min(1.6, Math.max(0.8, factor)));
  },
  onBankChanged(listener: (snapshot: BankSnapshot) => void) {
    const handler = (_: unknown, snapshot: BankSnapshot) => listener(snapshot);
    ipcRenderer.on(BANK_CHANGED, handler);
    return () => ipcRenderer.removeListener(BANK_CHANGED, handler);
  },
};
for (const method of INVOKE_METHODS) api[method] = (...args: unknown[]) => ipcRenderer.invoke(method, ...args);

contextBridge.exposeInMainWorld("sunshine", api);
