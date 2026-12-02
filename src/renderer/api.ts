import type { SunshineApi } from "../shared/types";

declare global {
  interface Window {
    sunshine?: SunshineApi;
  }
}

if (!window.sunshine) throw new Error("Sunshine Calendar must run inside its desktop app.");

/** Electron prefixes errors from the main process; keep only the human-readable message. */
export function errorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/^Error invoking remote method '[^']+': (Error: )?/, "");
}

export const api: SunshineApi = window.sunshine;
