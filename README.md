# Sunshine Calendar for Windows

Sunshine Calendar is a desktop week calendar for Windows that shades each day by when the sun actually rises and sets, keeps an Event Bank of unscheduled tasks beside your week, and pulls in your Outlook calendars. It is a Windows counterpart to [Devon Zuegel's Sunshine Calendar for macOS](https://github.com/devonzuegel/sunshine-calendar). This version is an independent TypeScript reimplementation of that app's ideas, and it reads and writes the same Event Bank folder format, so the two apps can share one synced bank.

![Week view with daylight shading, Outlook events, and the Event Bank](docs/week.png)

## Install

Download the latest `Sunshine-Calendar-Setup-<version>.exe` from the repository's **Releases** page, or from the **Windows build** workflow's artifacts under the **Actions** tab. The installer runs per user, so it needs no administrator rights. A portable `.exe` is built alongside it if you would rather not install anything.

The builds are not code-signed yet, so Windows SmartScreen will warn that the publisher is unknown. Choose **More info → Run anyway** to continue. Your calendar data and settings live in `%APPDATA%\Sunshine Calendar`.

## Connect Outlook

Open **Settings** (the gear, or Ctrl+comma) and choose **Outlook & calendars**. There are three ways to bring Outlook in, and you can use any combination of them.

**Outlook.com or Microsoft 365 (read and write).** This connects directly to Microsoft Graph, so you can see, create, move, and edit events in any calendar your account can edit, including calendars shared with you. Sign-in happens in your browser on Microsoft's own page, and the resulting tokens are stored on your PC encrypted with Windows DPAPI. This path needs a free one-time app registration, because Microsoft requires every app that talks to Graph to have a client ID:

1. Open [Microsoft Entra → App registrations](https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade) and choose **New registration**.
2. Name it "Sunshine Calendar" and choose the supported account types that cover your accounts. The option for any organizational directory plus personal Microsoft accounts covers both work and Outlook.com.
3. Under **Redirect URI**, choose **Public client/native (mobile & desktop)** and enter `http://localhost`.
4. Copy the **Application (client) ID** into Sunshine's settings, save, and choose **Sign in with Microsoft**.

Sunshine asks for the delegated `Calendars.ReadWrite` and `User.Read` permissions. Some organizations, including many public agencies, require an administrator to approve new apps before employees can sign in. If yours does, the next two options work without that approval.

**Classic Outlook on this PC (read-only).** If you use the desktop Outlook app (Microsoft 365, 2016, 2019, 2021, or 2024), Sunshine can read every calendar Outlook already has, including work Exchange accounts, with no sign-in and no app registration. It talks to Outlook through Outlook's own COM interface via Windows PowerShell, and it avoids the properties that trigger Outlook's "a program is trying to access…" security prompts. The new Outlook for Windows does not offer this interface, so use the Microsoft sign-in for it instead.

**Subscribed calendars (read-only).** Any published `.ics` link works. In Outlook on the web, go to **Settings → Calendar → Shared calendars → Publish a calendar**, choose a calendar, and copy the ICS link into Sunshine. Recurring events, exceptions, and Outlook's Windows time zone names are handled.

Read-only calendars show a lock in the sidebar. Their events can be opened but not dragged, and Sunshine explains why when you try.

## Use

The week grid works like the Mac app. Drag an event to move it in 15-minute steps (hold Alt for 5 minutes or Shift for 1 minute), drag across empty time to create an event of that length, and drag an event's top or bottom edge to resize it. Ctrl+click selects several events so you can drag them together, including across days. Double-click an event to edit it, or double-click empty time to create one. Moving or deleting events that repeat or have guests asks for confirmation first, because guests may be notified; repeating events change one occurrence at a time.

The toolbar's view menu offers Day, 2 to 6 days, a Monday-to-Friday work week, the full week, and Month. Press 1 through 7 for that many days, or M for Month. Ctrl+Z and Ctrl+Y undo and redo calendar and Event Bank changes, and Ctrl+plus and Ctrl+minus adjust the text size. The full list of shortcuts is under **Settings → General**.

### Daylight

Each day column darkens from sunset through twilight using NOAA's solar position equations, calculated locally for your location and date. The gradient reaches full night at −18° (astronomical twilight) by default, or at −6° (civil twilight) if you prefer, and sunrise and sunset are marked in the time column. Set your location under **Settings → Daylight & weather**, either by searching for a city or by using Windows Location Services. Until you do, Sunshine estimates a location from your time zone.

### Weather

Turn on the cloud button to see each day's forecast in the column headers and faint bands behind hours with likely rain. Forecasts come from [Open-Meteo](https://open-meteo.com/), which needs no API key. Only your location's coordinates are sent, never anything about your events. Temperatures show Fahrenheit first for US English and Celsius first elsewhere, with both in the tooltip.

### Event Bank

The right-hand panel holds tasks that are not on the calendar yet, each with an estimated duration. Card heights use the same time scale as the calendar, so a two-hour task looks like a two-hour block. Drag a task onto the week to schedule it; a dashed preview shows exactly where it will land, snapping to 5 minutes. Drag an editable calendar event into the bank to unschedule it, keeping its title, duration, calendar, and notes. A task leaves the bank only after its calendar event is saved, and an event leaves the calendar only after its bank record is saved, so nothing is lost if a connection fails. Right-click the bank to add categories, choose its folder, or open the folder in Explorer.

Each task revision is a separate JSON file, so edits from different computers merge instead of overwriting each other. On first launch, Sunshine looks for Google Drive for desktop's `My Drive` and uses `My Drive\Calendar Studio\Event Bank`, which is the Mac app's default folder. If you use Sunshine on a Mac as well, point both at the same folder and the bank stays in sync. Without Google Drive, the bank starts in `Documents\Sunshine Calendar\Event Bank`, and you can move it to OneDrive or anywhere else from the bank menu. Tasks created on the other computer are matched to your calendars by name; if a calendar cannot be matched, Sunshine asks you to choose one before scheduling.

## Build from source

You need Node.js 22 or later. These commands install dependencies, run the checks, and start the app:

```bash
npm install
```

```bash
npm run typecheck && npm test
```

```bash
npm start
```

To build the Windows installer and portable app, run `npm run dist:win` on Windows. Building the installer from Linux or macOS requires Wine, but `npx electron-builder --win zip` produces a working portable zip on any platform. The **Windows build** GitHub Actions workflow runs the checks and builds both executables on every push; pushing a tag such as `v0.1.0` also publishes them as a GitHub release.

### How it fits together

The app is built with Electron, React, and TypeScript. The main process (`src/main`) owns everything that touches the network or disk: the calendar providers, the Event Bank folder, settings, and weather. The renderer (`src/renderer`) is the interface and runs sandboxed with no Node.js access; it reaches the main process only through the narrow API in `src/main/preload.ts`. Logic that both sides use, such as the daylight math, the bank record format, and the overlap layout, lives in `src/shared` and is covered by the tests in `tests/`.

Each calendar backend implements one small interface in `src/main/providers`. The local calendar stores events in JSON, `graph.ts` talks to Microsoft Graph, `outlookDesktop.ts` drives classic Outlook through PowerShell, and `ics.ts` parses subscriptions with ical.js. A failure in one provider is reported in the sidebar without hiding the others.

## Privacy

Sunshine is a local application without a server of its own. Calendar data moves directly between your PC and the services you connect. Microsoft tokens are encrypted with Windows DPAPI and stored in your user profile, Outlook desktop data is read on demand and never cached to disk, and Event Bank tasks are stored only in the folder you choose. The app contacts Microsoft Graph and Microsoft sign-in when you connect an account, the ICS links you add, and Open-Meteo for weather and place search when those features are on. Please don't commit calendar exports, bank folders, or screenshots of real events to this repository; the screenshots here use fictional data.

## What's not here yet

This first Windows version covers the week and month views, daylight shading, weather, the Event Bank with categories, multi-select drag, undo and redo, and the three Outlook connections. Several features of the Mac app are not ported yet. These include Notion page previews, the Focus timer, comparison time-zone ribbons and the time-zone map, the command palette, the year view, rich-text notes, and recurrence editing. Outlook desktop calendars are read-only, and Outlook bodies edited in Sunshine are saved as plain text. Live sign-in, the classic Outlook bridge, and Windows location have been written against Microsoft's documented interfaces but still need validation on a real Windows PC with real accounts; the automated tests use fake services and fictional data.

## Credits

The design, daylight approach, and Event Bank format come from Devon Zuegel's [Sunshine Calendar](https://github.com/devonzuegel/sunshine-calendar) for macOS and iOS. Solar calculations follow NOAA's [General Solar Position Calculations](https://gml.noaa.gov/grad/solcalc/solareqns.PDF). Weather and geocoding data come from [Open-Meteo](https://open-meteo.com/).
