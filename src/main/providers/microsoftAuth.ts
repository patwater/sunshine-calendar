// Sign-in for Outlook.com and Microsoft 365 via MSAL (OAuth 2.0 authorization
// code flow with PKCE). The browser opens Microsoft's own sign-in page and
// redirects back to a temporary http://localhost listener, so Sunshine never
// sees your password. Tokens are cached in a file encrypted with Windows DPAPI
// through Electron's safeStorage.

import fs from "node:fs";
import { PublicClientApplication, type AccountInfo, type ICachePlugin, type TokenCacheContext } from "@azure/msal-node";
import type { MicrosoftAccount } from "../../shared/types";
import { writeAtomic } from "../settings";

export const GRAPH_SCOPES = ["User.Read", "Calendars.ReadWrite"];

export interface SecretBox {
  encrypt(plain: string): Buffer;
  decrypt(data: Buffer): string;
}

function cachePlugin(file: string, box: SecretBox): ICachePlugin {
  return {
    async beforeCacheAccess(context: TokenCacheContext) {
      try {
        context.tokenCache.deserialize(box.decrypt(fs.readFileSync(file)));
      } catch {
        // No cache yet, or it was encrypted for another Windows user.
      }
    },
    async afterCacheAccess(context: TokenCacheContext) {
      if (context.cacheHasChanged) writeAtomic(file, box.encrypt(context.tokenCache.serialize()));
    },
  };
}

const SUCCESS_PAGE = `<!doctype html><meta charset="utf-8"><title>Sunshine Calendar</title>
<body style="font:16px system-ui;margin:15vh auto;max-width:28em;text-align:center;color:#333">
<div style="font-size:48px">☀️</div><h1 style="font-weight:600">You're signed in</h1>
<p>You can close this tab and return to Sunshine Calendar.</p></body>`;
const ERROR_PAGE = `<!doctype html><meta charset="utf-8"><title>Sunshine Calendar</title>
<body style="font:16px system-ui;margin:15vh auto;max-width:28em;text-align:center;color:#333">
<h1 style="font-weight:600">Sign-in didn't finish</h1><p>Return to Sunshine Calendar to try again.</p></body>`;

export class MicrosoftAuth {
  private app?: PublicClientApplication;
  private configKey = "";

  constructor(
    private readonly cacheFile: string,
    private readonly box: SecretBox,
    private readonly openBrowser: (url: string) => Promise<void>,
    private readonly config: () => { clientId: string; tenant: string },
  ) {}

  get configured(): boolean {
    return this.config().clientId.length > 0;
  }

  private client(): PublicClientApplication {
    const { clientId, tenant } = this.config();
    if (!clientId) throw new Error("Add your Microsoft application (client) ID in Settings → Outlook first.");
    const key = `${clientId}|${tenant}`;
    if (!this.app || key !== this.configKey) {
      this.app = new PublicClientApplication({
        auth: { clientId, authority: `https://login.microsoftonline.com/${encodeURIComponent(tenant || "common")}` },
        cache: { cachePlugin: cachePlugin(this.cacheFile, this.box) },
      });
      this.configKey = key;
    }
    return this.app;
  }

  async accounts(): Promise<MicrosoftAccount[]> {
    if (!this.configured) return [];
    const accounts = await this.client().getTokenCache().getAllAccounts();
    return accounts.map((a) => ({ homeAccountId: a.homeAccountId, username: a.username, name: a.name }));
  }

  async signIn(): Promise<MicrosoftAccount> {
    const result = await this.client().acquireTokenInteractive({
      scopes: GRAPH_SCOPES,
      prompt: "select_account",
      openBrowser: this.openBrowser,
      successTemplate: SUCCESS_PAGE,
      errorTemplate: ERROR_PAGE,
    });
    const a = result.account!;
    return { homeAccountId: a.homeAccountId, username: a.username, name: a.name };
  }

  async signOut(homeAccountId: string): Promise<void> {
    const cache = this.client().getTokenCache();
    const account = await cache.getAccountByHomeId(homeAccountId);
    if (account) await cache.removeAccount(account);
  }

  async token(homeAccountId: string): Promise<string> {
    const cache = this.client().getTokenCache();
    const account: AccountInfo | null = await cache.getAccountByHomeId(homeAccountId);
    if (!account) throw new Error("This Microsoft account was signed out. Connect it again in Settings → Outlook.");
    try {
      const result = await this.client().acquireTokenSilent({ account, scopes: GRAPH_SCOPES });
      return result.accessToken;
    } catch {
      throw new Error(`Sign in to ${account.username} again (Settings → Outlook) to keep syncing.`);
    }
  }
}
