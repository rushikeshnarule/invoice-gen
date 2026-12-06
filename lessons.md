# Engineering Lessons Learned & Anti-Patterns — Invoice Gen

This document records technical defects, debugging insights, architectural lessons, and permanent solutions discovered during development, cross-platform builds, and real hardware testing.

---

## 1. Mobile & Android (Capacitor)

### Lesson 1.1: The Localhost URL Share Trap vs. Native FileProvider
- **Defect:** Tapping "Share" on Android opened WhatsApp or share sheet with a useless `http://localhost/...` link or raw text instead of attaching the actual PDF invoice.
- **Root Cause:** In Capacitor Android, the web application runs inside a local WebView served from `http://localhost`. While Web Share API on desktop browsers can share web URLs, sharing `localhost` to third-party recipients (e.g., WhatsApp, Gmail, Drive) results in broken, unopenable links.
- **Permanent Solution:**
  1. Generate authentic binary documents (PDF via `pdfGeneratorService.ts`, Excel via `exportToExcel.ts`).
  2. Write binary base64 directly to `Directory.Cache` (and persist to `Directory.Documents`).
  3. Map `Directory.Cache` in `android/app/src/main/res/xml/file_paths.xml` as `<cache-path name="my_cache_images" path="." />`.
  4. Obtain the content URI via `Filesystem.getUri()`.
  5. Pass `files: [cacheUriResult.uri]` to `@capacitor/share` without any `url` parameter.
  6. Android's native `Intent.ACTION_CHOOSER` launches attaching the real binary `.pdf` / `.xlsx` file with the official file icon.

### Lesson 1.2: Hardware Back Button Handling on Android
- **Defect:** Pressing the Android hardware back button closed or minimized the entire app when a modal (Share Modal, Client Modal, Settings Modal) was open.
- **Root Cause:** Android OS default activity back event terminates the current activity if unhandled by web history.
- **Permanent Solution:**
  - Implemented `useNativeBackButton` hook utilizing `@capacitor/app` `backButton` listener with priority queues. Modals register with high priority (200+), intercept the back event, close the modal, and prevent app exit.

---

## 2. Responsive UI & Layout Engineering

### Lesson 2.1: Horizontal Tab Collisions in Segmented Controls
- **Defect:** In the Invoice Editor on OnePlus 8T (1080×2400), the form tabs collided into a single unreadable mashed string: `Items (1)Buyer & DatesLogo & StampPay & TermsStyle & Theme`.
- **Root Cause:** The `SegmentedControl` component had `w-full` with 5 fixed child elements inside an `inline-flex` without horizontal overflow scrolling. In viewports below 480px, the 5 tabs exceeded available screen width and collapsed into each other.
- **Permanent Solution:**
  - Wrapped `SegmentedControl` in `overflow-x-auto [scrollbar-width:none]`.
  - Added `flex min-w-max w-full` to the control and `shrink-0 px-2.5 whitespace-nowrap` to each tab item.
  - Tabs now retain proper spacing and scroll smoothly on all mobile screens.

### Lesson 2.2: Line-Wrapping and Badge Crushing on Narrow Viewports
- **Defect:** Invoice number in Share Modal wrapped into three separate lines (`INV-`, `2026-`, `101`) while `🟡 Due: ₹1,000.00` badge crashed horizontally against the Grand Total.
- **Root Cause:** Unconstrained flex container with `min-w-0` on left and fixed text on right without `whitespace-nowrap`.
- **Permanent Solution:**
  - Added `whitespace-nowrap font-mono` to the invoice number.
  - Converted the snapshot card from a rigid single-row flex into a responsive `flex flex-col sm:flex-row`.
  - Shifted Grand Total to a dedicated row on mobile devices to prevent horizontal collision.

### Lesson 2.3: Overzealous Text Truncation in Mobile Action Buttons
- **Defect:** System Share Sheet button subtitle clipped to `"Share PDF file directly through Andr..."`.
- **Root Cause:** Applying CSS `truncate` (which enforces `overflow: hidden; text-overflow: ellipsis; white-space: nowrap`) to descriptive button subtitles.
- **Permanent Solution:**
  - Replaced `truncate` with `leading-tight mt-0.5` allowing natural multi-line text wrapping.

### Lesson 2.4: Empty State Interpolation Prepositions
- **Defect:** Share Modal subtitle displayed `"Send or copy invoice INV-2026-101 for"` when client name was empty.
- **Root Cause:** Naive string template `` `... for ${invoice.client.name}` `` without checking for undefined or empty string.
- **Permanent Solution:**
  - Added guard: `invoice.client?.name?.trim() ? `Send or copy invoice ${num} for ${name}` : `Send or copy invoice ${num}``.

---

## 3. Financial Calculation & State Integrity

### Lesson 3.1: Statutory Clamp on Invoice Balances
- **Defect:** An invoice with a total of ₹47,643 and payments of ₹47,643 + ₹5,000 computed a balance due of `-5000` instead of `+0`.
- **Root Cause:** Removal of `Math.max(0, ...)` clamp in `buildRenderData.ts` broke statutory accounting tests.
- **Permanent Solution:**
  - Invoices must always clamp balance due: `balanceDue = Math.max(0, round2(grandTotalRounded - amountPaid))`.
  - If status is `'paid'`, `balanceDue` is strictly `0`.

---

## 5. Security & Static Application Security Testing (SAST)

### Lesson 5.1: Legacy `xlsx` Supply Chain Vulnerabilities (CWE-1321 / CWE-400)
- **Defect:** `npm audit` flagged two high-severity CVEs (`GHSA-4r6h-8v6p-xvw6` and `GHSA-5pgg-2g8v-p4x9`) inside legacy SheetJS `xlsx` and `xlsx-js-style`.
- **Root Cause:** Legacy `xlsx` contains unpatched prototype pollution and regular expression denial of service (ReDoS). Although the application had previously migrated its production exporter to modern `exceljs`, the legacy package remained in `package.json` for an integration test.
- **Permanent Solution:**
  1. Migrated `src/test/monthly-consolidation-and-excel-export.test.tsx` to read base64 buffers directly via `ExcelJS.Workbook.xlsx.load(buffer)`.
  2. Pruned `xlsx` and `xlsx-js-style` completely from `package.json` and `package-lock.json`.
  3. All high-severity dependency vulnerabilities resolved to 0.

### Lesson 5.2: Insecure IPC Binary Execution in Desktop Auto-Updater (CWE-78 / CWE-426)
- **Defect:** `desktop:install-update` IPC handler accepted an arbitrary `filePath` argument and spawned it via `cmd.exe /c` or direct child process without path containment or origin validation.
- **Root Cause:** If renderer code or an embedded asset was compromised, arbitrary binaries could be passed over IPC and executed with host user privileges.
- **Permanent Solution:**
  1. Maintained an in-memory `validDownloadedUpdates = new Set()` in `electron/main.cjs`.
  2. Enforced strict path containment: `path.resolve(filePath).startsWith(path.resolve(app.getPath('temp')))`.
  3. Verified that `filePath` was downloaded and validated in the current session by `desktop:download-update`.
  4. Whitelisted permitted file extensions: strictly `.asar`, `.exe`, `.pkg`, `.dmg`.

### Lesson 5.3: SSRF & Host Validation in Updater Downloads (CWE-918)
- **Defect:** `desktop:download-update` accepted arbitrary download URLs without verifying protocol or domain.
- **Root Cause:** Missing host and protocol whitelist allowed potential internal network scanning (SSRF).
- **Permanent Solution:**
  1. Implemented `isTrustedDownloadUrl(url)` requiring strict `https:` and whitelisting official release hosts: `github.com`, `api.github.com`, `*.githubusercontent.com`, and official AWS release asset buckets.
  2. Enforced URL validation across HTTP redirects in `downloadFileWithRedirects`.

### Lesson 5.4: Prototype Pollution in System Storage Deserialization (CWE-1321)
- **Defect:** `JSON.parse(body)` in `/api/system-storage` and `/api/system-storage/license` merged incoming objects with existing storage without filtering prototype keys.
- **Root Cause:** Object spread `{ ...existing, ...parsed }` can pollute object prototypes if malicious keys (`__proto__`, `constructor`, `prototype`) are supplied.
- **Permanent Solution:**
  - Implemented `safeJsonParse()` with a recursive reviver function that discards `__proto__`, `constructor`, and `prototype` keys during JSON deserialization.

### Lesson 5.5: CSS Injection & Remote Stylesheet Leakage
- **Defect:** `sanitizeTemplateCss` only stripped `</style>` and `<script>`, but did not sanitize `@import` rules or `javascript:` pseudo-protocols inside `url()`.
- **Root Cause:** Malicious remote CSS templates could trigger external network requests via `@import` or attempt script execution in older browser engines.
- **Permanent Solution:**
  1. Updated `sanitizeTemplateCss` to strip `@import` rules and neutralize `url(javascript:...)` / `expression()`.
  2. Added `sanitizeSafeUrl()` to enforce safe protocols (`http:`, `https:`, `mailto:`, `tel:`) on all user-supplied links.

### Lesson 5.6: Reverse Tabnabbing via `window.open` (Window Opener Leaks)
- **Defect:** `window.open(url, '_blank')` in print and preview actions did not specify `'noopener,noreferrer'`.
- **Root Cause:** The opened window maintains a reference to `window.opener`, allowing the target page to navigate the origin tab or access properties.
- **Permanent Solution:**
  - Updated all `window.open(..., '_blank', 'noopener,noreferrer')` calls across `InvoiceEditor`, `ThemePicker`, `ClientsView`, and `InvoicesView`.

### Lesson 5.7: Asynchronous State Deferral in Vitest/JSDOM Test Harnesses
- **Defect:** Consolidated Monthly Modal test timed out or asserted `expect(createdResult).not.toBeNull()` failure when generating an invoice.
- **Root Cause:** Wrapping synchronous state initializers in `requestAnimationFrame` inside React modals causes the state update to be deferred until after immediate DOM simulated click events in virtual JSDOM environments, leaving client selection empty.
- **Permanent Solution:**
  - Retain direct, synchronous state initialization for default selections (`selectedClientName`, `selectedInvoiceIds`) while reserving animation frames strictly for visual animations and DOM scroll measurements.

### Lesson 5.8: Cross-Platform Version Synchronization & SemVer Precedence
- **Defect:** Upgrading from legacy 4-digit version strings (e.g., `1.4.2.1`) requires higher SemVer versioning (`1.5.0`) so desktop in-app hot-updaters and Android package managers trigger without rejection.
- **Root Cause:** Android package managers enforce strictly incrementing integer `versionCode` (e.g., `versionCode 3`), while GitHub Releases and desktop SemVer comparators evaluate `1.5.0 > 1.4.2.1`.
- **Permanent Solution:**
  - Increment Android `versionCode` atomically with each release.
  - Standardize major/minor/patch SemVer progression across `package.json`, `android/app/build.gradle`, `updateService.ts`, and release manifests.

### Lesson 5.9: In-App Desktop Update Asset Prioritization (.asar vs Setup Installer Exe)
- **Defect:** Updating from an installed Electron desktop app downloaded and launched `Invoice-Gen-Setup-1.5.0.exe` instead of `Invoice-Gen-Update-1.5.0.asar`, displaying the setup installer wizard.
- **Root Cause:** Legacy `getRecommendedAsset` prioritized `.exe` installers when platform was `"windows"`, and `detectPlatform()` relied solely on `navigator.userAgent` which could misclassify desktop environments or fall back to `.exe` when both were present.
- **Permanent Solution:**
  1. Updated `detectPlatform()` to check the native desktop bridge (`window.invoiceDesktop.platform`) first.
  2. Enforced strict `.asar` bundle resolution in `getRecommendedAsset()`, `UpdateModal.tsx`, and `settings-updates-tab.tsx` whenever `isDesktopEnvironment()` is true.
  3. Guaranteed that clicking "Update Now" on Windows and macOS workstations always pulls `Invoice-Gen-Update-*.asar` for seamless in-place hot reloads without installer wizards.

---

## 6. Cross-Platform OTA Updating

### Lesson 6.1: Desktop File Locks & Process Contention ("App is already running in background")
- **Defect:** On Windows and macOS, when initiating an in-app update or running the installer, setup failed with *"the app is already running in background, setup won't work"*, or file replacement failed due to file locks on `app.asar`.
- **Root Cause:**
  1. Missing single-instance enforcement in Electron: multiple background instances could run simultaneously.
  2. Spawning NSIS setup or running `.asar` replacement while parent Electron process and its child processes (renderer, GPU, utility) were still actively holding file handles.
  3. NSIS setup lacked custom termination hooks to kill running instances prior to file extraction.
- **Permanent Solution:**
  1. In `electron/main.cjs`, enforced `app.requestSingleInstanceLock()` and `second-instance` focus restoration.
  2. Created `build/installer.nsh` with `!macro customInit` and `!macro customUnInit` running `cmd.exe /c taskkill /f /t /im "Invoice Gen.exe"` before installer initialization.
  3. Replaced direct installer spawning in `electron/main.cjs` with detached helper scripts (`.cmd` on Windows, `.sh` on macOS) that forcefully terminate the parent process tree (`taskkill /f /pid %PARENT_PID%` and `taskkill /f /im "%EXE_NAME%"`) before copying `.asar` files or executing setup with `/S`.

### Lesson 6.2: Android In-App OTA Updates (Zero Browser, Zero File Hunting)
- **Defect:** On Android, tapping "Update Now" kicked the user out of the application into an external browser or Android DownloadManager, leaving the user to manually search their notifications or downloads folder to tap the APK.
- **Root Cause:**
  1. Missing `<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />` in `AndroidManifest.xml`.
  2. Update service fell back to `window.open(url, "_system")` instead of downloading inside the app.
  3. Lack of a native streaming engine with real-time progress callbacks and `PackageInstaller` launch bridge.
- **Permanent Solution:**
  1. Added `REQUEST_INSTALL_PACKAGES` permission to `android/app/src/main/AndroidManifest.xml`.
  2. Implemented `downloadAndInstallUpdate()` in `MainActivity.java` with background thread streaming, multi-hop redirect traversal (for GitHub CDN redirects), and real-time JS progress dispatch (`window.__onAndroidUpdateProgress`).
  3. Saved the update APK into `context.getCacheDir()` (mapped in `file_paths.xml`) and launched `Intent.ACTION_VIEW` with `FileProvider.getUriForFile()` and `FLAG_GRANT_READ_URI_PERMISSION`.
  4. Added `onResume()` permission detection in `MainActivity.java` so if the user grants "Install unknown apps", the installer prompt appears immediately upon returning to the app.
  5. Connected `downloadUpdate()` and `installUpdate()` in `updateService.ts` to `window.invoiceAndroid`, providing the exact same progress bar and seamless in-app experience on Android as on desktop.

### Lesson 6.3: Electron ASAR Virtual-FS Interception (`"Invalid package ...asar"`) During In-App OTA Updates
- **Defect:** Downloading `Invoice-Gen-Update-*.asar` from within the Electron desktop app threw `Invalid package C:\Users\<user>\AppData\Local\Temp\Invoice-Gen-Update-*.asar` immediately when creating the write stream.
- **Root Cause:** Electron monkey-patches Node's `fs` module so that paths ending in `.asar` are interpreted as read-only virtual ASAR archives (`fs.createWriteStream`, `fs.existsSync`, `fs.unlinkSync`). Writing a fresh `.asar` update file via patched `fs` fails before any bytes are written. In addition, prior releases still running unpatched `electron/main.cjs` pick `.asar` first if attached to a GitHub Release, hitting the same error unless the upgrade release omits `.asar` and delivers silent `.exe` / `.dmg` / `.apk` installers.
- **Permanent Solution:**
  1. In `electron/main.cjs`, imported `original-fs` (`const originalFs = require('original-fs')`), staged update downloads to `${destPath}.part` via `originalFs.createWriteStream`, verified the Chromium Pickle ASAR header (`validateAsarPackage`), and replaced `fs.existsSync`/`unlinkSync` in update handlers with `originalFs`.
  2. Added `getFallbackInstallerAsset()` and `runInAppUpdate()` in `src/services/updateService.ts` (shared across `UpdateModal.tsx` and `settings-updates-tab.tsx`) so install errors are surfaced and failed `.asar` updates automatically fall back to the native platform installer.
  3. Shipped `v1.5.1.2` as a silent-installer transition release (no `.asar` attached on `v1.5.1.2`) so `v1.5.1.1` installs upgrade seamlessly via `Invoice-Gen-Setup-1.5.1.2.exe /S` (and `.dmg`/`.apk`), unlocking `.asar` hot-updates for `v1.5.1.3+`.

---

## 7. Product Catalog & Editor Ergonomics

### Lesson 7.1: Placeholder Replacement vs. Append When Loading Catalog Products
- **Context:** Newly created invoices initialize with a single blank `₹0` placeholder row (`"Goods Supply"` / `"Consulting & Professional Services"` / `"Retail Item"`). Appending a selected catalog product unconditionally would leave an unused `₹0` dummy row at line 1, while checking only `rate === 0` would wrongly overwrite a real zero-rated catalog item on the second selection.
- **Permanent Solution:**
  - Tagged catalog-loaded `LineItem` entries with optional `productId`.
  - `isDefaultPlaceholderItem()` in `src/utils/productCatalog.ts` matches only `!item.productId && Number(item.rate) === 0` with default placeholder descriptions, replacing row 1 cleanly on first selection and appending cleanly on all subsequent selections.

### Lesson 7.2: Backup Restoration With Empty Invoice Ledgers
- **Defect:** `importOfflineBackup()` rejected valid JSON backups whenever `cleanInvoices.length === 0`, preventing restoration of backups containing only saved `products` or `clients`.
- **Permanent Solution:**
  - Allowed restoration when a backup has valid `invoices`, `products`, or `clients`.

### Lesson 7.3: HSN/SAC Column & Dynamic UPI QR Code Toggle Stability and Responsive Table/Footer Layout
- **Defect:** Toggling `showHsnSacColumn` or `showUpiQr` ON ↔ OFF could drop rapid back-to-back state updates under React 19 `<StrictMode>`, shift the Authorized Signatory block to the left when QR was hidden in remote themes, wrap `Qty` / `Total` headers onto two lines (`1.00 / Nos`), misalign `.taxSummaryTable` headers in `Bold`/`Corporate`, expand the editor left pane (`lg:flex-initial`), clip the `/design` `Switch ▾` dropdown, and render `"Only Only"` or dangling address commas in Contractor/built-in templates.
- **Root Cause:**
  1. `ThemeContext` called `saveToStorage` and un-debounced `syncToSystemMemory` inside React state updaters (`setUserOptionsByTheme`), while `resolveOptions` did not filter `undefined`/`null` overrides so controlled `SwitchCard` states could become uncontrolled.
  2. `DynamicRemoteTheme.tsx` used fixed mismatched column `%` widths without `whiteSpace: 'nowrap'`, omitted `marginLeft: 'auto'` on the signatory block beside `justifyContent: 'space-between'`, left `HSN/SAC` visible in Contractor `contractor-tax-schedule` when `showHsn` was false, and appended `" Only"` to strings from `amountInWords()`.
  3. `bold/styles.module.css` and `corporate/styles.module.css` styled `.taxTable th/td` without `.taxSummaryTable th/td`, and built-in table themes lacked `white-space: nowrap` on `.numCol`/`.centerCol`.
- **Permanent Solution:**
  1. Moved persistence/sync out of state updaters into debounced `useEffect` in `ThemeContext.tsx`, coerced boolean flags cleanly in `resolveOptions()` (`src/themes/index.ts`) and `SwitchCard` bindings (`InvoiceEditor.tsx`, `ThemeOptionsPanel.tsx`), and guarded `QRCodeView` sizes.
  2. Fixed `.remote-table` responsive column sizing, added `marginLeft: 'auto'` on signatory, added `ensureOnlySuffix()` + `formatAddressLine()` in `themeHelpers.ts`, synced `contractor-tax-schedule` HSN visibility with `showHsnSacColumn`, added `.taxSummaryTable` styles to `bold`/`corporate`, and added `white-space: nowrap` on `.numCol`/`.centerCol` across all 7 A4/A5 built-in themes.
  3. Fixed `InvoiceEditor.tsx` (`lg:flex-none`, `min-w-0` on preview pane) and `ThemePicker.tsx` portal `Switch ▾` dropdown auto-closing cleanly.

### Lesson 7.4: Cross-Platform OTA Process Lock, Read-Only Bundle Fallback & Duplicate APK Installer Fixes
- **Defect:**
  1. **Windows:** In-app silent `/S` and interactive NSIS updates still hit *"Invoice Gen cannot be closed"* / *"already running in background"* errors when Electron's embedded HTTP server held keep-alive sockets open or NSIS's built-in `CHECK_APP_RUNNING` ran before `customInit`.
  2. **macOS:** In-place `.asar` replacement failed silently on read-only `/Applications` bundles or quarantine-tagged downloads, and architecture selection was not explicitly routed between `arm64` and `x64` installers.
  3. **Android:** Tapping update could fire duplicate `installApk` launches or write corrupt partial APKs without concurrency/integrity checks.
- **Root Cause:**
  1. Electron `app.quit()` waited on active HTTP keep-alive sockets (`server.closeAllConnections()` missing) and retained the single-instance lock during handoff, while NSIS's default `CHECK_APP_RUNNING` aborted before `customInit` could terminate child processes.
  2. macOS `.asar` patching lacked writeability preflight and `xattr` quarantine cleanup, and lacked an automated `.dmg` mount + `ditto` fallback when `/Applications` requires elevation or bundle replacement.
  3. `MainActivity.java` lacked a download concurrency lock, atomic `.part` staging, ZIP/APK magic-header verification, and a guard against duplicate `installApk` calls across download completion and `onResume()`.
- **Permanent Solution:**
  1. **Windows:** Overrode NSIS `customCheckAppRunning` in `build/installer.nsh` to cleanly kill process trees (`taskkill /f /t`) and wait via `tasklist` loops; in `electron/main.cjs`, called `server.closeAllConnections()` and `app.releaseSingleInstanceLock()` prior to launching the detached updater script.
  2. **macOS:** Added `process.arch` detection (`arm64`/`x64`), `.asar` write-access preflight + quarantine removal, safe `pkill -x` shutdown, and automatic `.dmg` mount/`ditto` installation & relaunch fallback, paired with synced `.pkg`/`.dmg`/`.zip`/`.asar` CI artifacts in `.github/workflows/build-mac.yml`.
  3. **Android:** Bumped to `versionCode 8` / `versionName "1.5.2"`, enforced single-launch `installApk` gating, added a download concurrency lock, staged downloads to `.part`, and verified ZIP/APK integrity prior to `PackageInstaller` launch.

### Lesson 7.5: Eliminating Fresh-Setup Resets & AppData Loss Across Updates ("APK-Like Upgrade Flow")
- **Defect:** Applying an in-app desktop update could leave users back at the initial `SetupScreen` wizard (forcing re-onboarding) or trigger NSIS full-installer behavior when `.asar` patching fell back or local storage moved across ports/AppData cleanup.
- **Root Cause:**
  1. `InvoiceContext` gated startup `loadSystemMemory()` behind `if (!hasCompletedSetup) return;`, so any wipe of `%APPDATA%\Invoice Gen` (`deleteAppDataOnUninstall: true`), NSIS upgrade/reinstall, or loopback port change (`48721` -> `48722`) hid existing `Documents/Invoice Gen Data/database.json` and rendered `<SetupScreen />` (whose completion could overwrite the disk DB with a clean ledger).
  2. `ThemeContext` never hydrated `themeSettings` or `clientDefaults` from disk memory when `localStorage` was empty.
  3. `electron-builder` computed embedded ASAR integrity metadata by default (`asarIntegrity`), while Windows `.asar` swaps lacked UAC elevation fallback for `Program Files` installs and Portable builds attempted `.asar` swaps into ephemeral `%TEMP%` directories instead of updating the portable executable.
- **Permanent Solution:**
  1. Added synchronous `desktop:get-system-memory-sync` IPC (`electron/main.cjs` + `electron/preload.cjs`) and unconditional `loadSystemMemory()` hydration in `InvoiceContext.tsx` and `ThemeContext.tsx` (with a StrictMode-safe `appliedSyncHydration` guard preventing stale Render #1 closures from overwriting `database.json`).
  2. Disabled `deleteAppDataOnUninstall` (`false`) and `asarIntegrity` (`"disableAsarIntegrity": true`) in `package.json`, added preferred-port `TIME_WAIT` retries on `48721`, added Windows elevated single-file `.asar` copy fallback (`[char]34` PowerShell quoting for spaces), added macOS ad-hoc bundle re-signing after `.asar` swap, and routed Windows Portable mode (`desktop:is-portable-sync`) directly to portable `.exe` updates.

### Lesson 7.6: Windows `DETACHED_PROCESS` CMD Flash Loops & `findstr` Pipe Hangs
- **Defect:** Triggering an in-app `.asar` update on Windows caused rapid CMD windows to flash open and close endlessly, left `findstr.exe /B /I /C:"\"Invoice Gen.exe\""` + `conhost.exe` hung indefinitely in the background, failed to swap `app.asar`, and allowed duplicate `Invoice Gen` windows to spawn.
- **Root Cause:**
  1. Node's `spawn('cmd.exe', ['/c', bat], { detached: true, stdio: 'ignore', windowsHide: true })` creates a `DETACHED_PROCESS` without a console; every console subprocess (`taskkill`, `tasklist`, `findstr`, `ping`) inside the batch file spawns a new visible `conhost.exe` window per loop iteration, and the piped `findstr` with `\"` quoting deadlocked under `conhost` with `0` bytes read.
  2. Calling `app.releaseSingleInstanceLock()` inside `shutdownForUpdate()` before `app.exit(0)` allowed a second `Invoice Gen` instance to acquire the lock while the old instance/updater was still shutting down, while rapid clicks could invoke `runInAppUpdate` concurrently.
- **Permanent Solution:**
  1. Launched the Windows updater through GUI-subsystem `wscript.exe //B //Nologo` (`WScript.Shell.Run ..., 0, False`) executing a UTF-8 BOM PowerShell script that terminates/waits for matching processes purely via `Get-CimInstance Win32_Process` / `Stop-Process`, copies `app.asar` via `.NET` `[System.IO.File]::Copy` (with single-command UAC fallback if access denied), cleans up all temp files, and launches one `--updated` instance (`-WindowStyle Normal`).
  2. Removed `app.releaseSingleInstanceLock()` from `shutdownForUpdate()`, guarded `createWindow()` and `desktop:install-update` against re-entrancy, deduplicated `runInAppUpdate()` in `updateService.ts`, and replaced `cmd/findstr` polling in `build/installer.nsh` with native PowerShell.
  3. Excluded `!node_modules/**/*` in `package.json` `"build.files"` (since Electron `main.cjs` uses built-ins only and Vite bundles web deps into `dist/`) and removed legacy `app.asar.unpacked` via long-path `\\?\` `rd /s /q` inside `customCheckAppRunning` before `uninstallOldVersion`, eliminating Windows `MAX_PATH` (260-char) NSIS Exit Code `2` upgrade failures on `@capacitor/*/android` intermediates.

### Lesson 7.7: Commercial End-Customer AV Hygiene (`ELECTRON_RUN_AS_NODE=1` vs `.vbs`/PowerShell Scripts)
- **Context:** Dropping `.vbs` + hidden `powershell.exe -ExecutionPolicy Bypass` scripts into `%TEMP%` avoids console flashes, but commercial consumer antivirus suites (Defender, QuickHeal, Kaspersky, Bitdefender) often treat temp VBScript->PowerShell droppers suspiciously, and Windows 11 is deprecating VBScript.
- **Permanent Solution:** Run standard Windows `.asar` swaps directly through `Invoice Gen.exe` with `ELECTRON_RUN_AS_NODE=1` (since `@electron/fuses` `RunAsNode = 1` is enabled and Node mode does not lock `resources/app.asar`). `SUBSYSTEM:WINDOWS` guarantees zero console allocation without `wscript.exe` or PowerShell on standard per-user installs, reserving UAC elevation strictly for `EACCES`/`EPERM` (`Program Files`), and cleaning stale updater artifacts automatically on `--updated` startup.
