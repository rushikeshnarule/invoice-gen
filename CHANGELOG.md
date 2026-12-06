# Changelog

All notable changes to **Invoice Gen** are documented in this file.

---

## [1.5.5] - 2026-12-06

### 🛡️ Pure GUI-Native Windows ASAR Updater (Zero Scripts, Zero AV Triggers)
* **Pure `ELECTRON_RUN_AS_NODE=1` `.asar` Hot-Swap (`electron/main.cjs`)**: Eliminated `.cmd`, `.vbs`, `wscript.exe`, and `powershell.exe` entirely from normal Windows `.asar` updates. Instead, `Invoice Gen.exe` (a signed/trusted `SUBSYSTEM:WINDOWS` GUI executable) executes a short-lived Node worker (`ELECTRON_RUN_AS_NODE=1`) that polls `app.getAppMetrics()` PIDs cleanly in C++ without any console subsystem, verifies exclusive write access via `original-fs`, atomically swaps `app.asar.updating` -> `app.asar`, deletes temp artifacts cleanly, and relaunches `Invoice Gen.exe --updated` (with UAC fallback triggered only on `EACCES`/`EPERM`).
* **Post-Update Temp Cleanup & Synced `v1.5.5` Across All Platforms**: Added startup `cleanupStaleTempUpdaters()` cleanup for `--updated` launches and synced Android (`versionCode 11`, `versionName "1.5.5"`), macOS DMGs/ZIPs, and Windows NSIS/Portable installers.

---

## [1.5.4] - 2026-12-06

### ⚡ Zero-Flash Windows In-App Updater & Single-Window Reliability
* **Eliminated Flashing CMD Windows & `findstr` Pipe Deadlocks (`electron/main.cjs`, `build/installer.nsh`)**: Replaced detached `cmd.exe` batch scripts (`taskkill`, `tasklist | findstr`, `ping` loops) with a hidden `wscript.exe` (`WScript.Shell.Run ..., 0, False`) + native PowerShell (`Get-CimInstance`/`Stop-Process` and `[System.IO.File]::Copy`) updater. Eliminates both the rapid CMD open/close loop under `DETACHED_PROCESS` and the hung `findstr /B /I /C:"\"Invoice Gen.exe\""` console deadlock that stalled `.asar` replacement.
* **Eliminated Duplicate Windows & Concurrent Updater Launches (`electron/main.cjs`, `updateService.ts`)**: Removed the premature `app.releaseSingleInstanceLock()` race from `shutdownForUpdate()`, guarded `createWindow()` against duplicate `BrowserWindow` instances, added an in-process `installInProgress` lock (`desktop:install-update`), and deduplicated concurrent `runInAppUpdate()` triggers in the renderer.
* **NSIS & Cross-Platform `v1.5.4` Sync**: Excluded unused `node_modules` build/Android trees from Electron packaging (`!node_modules/**/*`, eliminating `app.asar.unpacked` 260-char `MAX_PATH` upgrade aborts), cleaned legacy `app.asar.unpacked` in `build/installer.nsh` before `uninstallOldVersion`, replaced `tasklist | findstr` polling with PowerShell cleanup via `nsExec`, synced Android metadata (`versionCode 10`, `versionName "1.5.4"`), and cleaned up stuck legacy updater processes on local Windows installation.

---

## [1.5.3] - 2026-12-05

### 🛡️ Seamless APK-Style In-Place Updates (Zero Re-Setup, 100% Data Preserved)
* **Unconditional Synchronous Desktop Memory Hydration (`electron/main.cjs`, `electron/preload.cjs`, `InvoiceContext.tsx`, `ThemeContext.tsx`)**: Added synchronous Electron IPC (`desktop:get-system-memory-sync`) and unconditional `loadSystemMemory()` recovery on startup so updates, NSIS installs, loopback port changes (`48721`), or cleared Chromium storage NEVER dump returning users back onto `SetupScreen` and NEVER overwrite `Documents/Invoice Gen Data/database.json` with blank startup state.
* **Complete Theme & Sequence Preservation**: `ThemeContext` now persists and restores `currentThemeId`, per-theme `optionsByTheme`, saved `presets`, `clientDefaults`, and invoice sequence counters across upgrades, and syncs live whenever system memory hydrates.
* **True In-Place `.asar` Hot-Swaps & Portable Detection**: Set `disableAsarIntegrity: true` in `package.json` so `.asar` hot-swaps never break embedded ASAR integrity checks on Windows or macOS, added elevated single-file copy fallback for UAC-protected `Program Files` installs (without launching a Setup wizard), re-signs ad-hoc macOS bundles after `.asar` replacement, and routes Portable Windows builds directly to portable `.exe` upgrades (`desktop:is-portable-sync`).
* **NSIS Upgrade Data Protection**: Disabled `deleteAppDataOnUninstall` in `package.json`, added `/KEEP_APP_DATA` & `--updated` flags to updater launches, and retries preferred port `48721` briefly across update restarts to preserve Chromium web storage origins.
* **Android Sync (`versionCode 9` / `versionName "1.5.3"`)**: Synced Android package metadata and OTA updater agent string with the same package ID and signing identity so APK updates upgrade seamlessly in-place with zero data loss.

---

## [1.5.2] - 2026-12-05

### 🎨 Theme Layout, HSN/SAC Column & Dynamic UPI QR Code Stability
* **HSN/SAC & UPI QR Toggle Stability**: Moved `ThemeContext` persistence and system memory sync out of React state updaters into debounced effects and normalized boolean option overrides across `InvoiceEditor`, `ThemePicker`, `DynamicRemoteTheme`, and all 18 themes so rapid toggling never drops updates.
* **Table, Footer & Signatory Alignment**: Fixed column widths and `nowrap` rules across built-in and remote themes (`DynamicRemoteTheme`, `Bold`, `Corporate`, `Modern`, `Construction Contractor`), aligned `.taxSummaryTable` styling in `Bold` and `Corporate`, anchored the Authorized Signatory block to the right when UPI QR is hidden, synced Contractor tax schedule HSN visibility, and prevented duplicate `"Only Only"` suffixes or dangling address commas.

### 🔄 Cross-Platform In-App OTA Updater Hardening ("Already Running in Background" Fix)
* **Windows**: Implemented full process tree termination (`taskkill /f /t`), `tasklist` exit wait loops, `app.releaseSingleInstanceLock()`, `server.closeAllConnections()`, and a custom NSIS `customCheckAppRunning` macro in `build/installer.nsh`, eliminating background-process file lock errors during both silent `/S` and interactive updates.
* **macOS**: Added `process.arch` detection (`arm64` / `x64`), `.asar` write-access preflight checks with quarantine attribute removal, safe `pkill -x` shutdown, automatic `.dmg` mount/`ditto` install and relaunch fallback for read-only app bundles, plus synced `.asar` / `.dmg` / `.zip` / `.pkg` CI builds.
* **Android**: Bumped Android build metadata to `versionCode 8` / `versionName "1.5.2"`, enforced a single-launch APK installer flow (fixing duplicate `installApk` invocations), added download concurrency locking, `.part` atomic staging, and ZIP/APK integrity verification before launching `PackageInstaller`.

---

## [1.5.1.2] - 2026-11-27

### ✨ Invoice Editor Top Bar Refinement & Maintenance Release
* **Streamlined Workstation Top Bar (`InvoiceEditor.tsx`)**: Compacted the editor header bar for zero horizontal scroll on desktop viewports while retaining quick access to navigation, invoice number, status, template selector, `Customize`, `Save Draft`, `Save PDF`, and the `More` actions menu.
* **Calculation Summary Region Switcher**: Added quick `🇮🇳 IN` / `🇺🇸 US` switching inside the `More` menu and placed the full `🇮🇳 India (GST)` / `🇺🇸 US (Sales Tax)` segmented control inside the Calculation Summary Strip.
* **Version Bump (`1.5.1.2`)**: Updated `package.json`, Capacitor Android metadata (`versionCode 6`, `versionName "1.5.1.2"`), Android OTA `User-Agent`, update service fallback, and documentation.
* **Electron `.asar` Updater Fix (`original-fs`) & Silent Installer Fallback**: Fixed `"Invalid package ...asar"` in `electron/main.cjs` by writing `.asar` downloads to `.part` via `original-fs` + validating ASAR headers before restart, added automatic native-installer fallback in `updateService.ts`, and shipped `v1.5.1.2` with full native installers so existing `v1.5.1.1` desktop installs auto-upgrade cleanly via silent `/S` setup.

---

## [1.5.1.1] - 2026-11-27

### 📦 Product & Service Catalog + One-Click Invoice Loading
* **Left Menu Bar & Mobile Navigation**: Added **Products** (`/products`) directly below **Clients** in the desktop sidebar, mobile bottom navigation bar (responsive 5-item layout), and `Ctrl+K` Command Palette (`G P`).
* **Products & Service Catalog View (`ProductsView.tsx`)**: Full offline CRUD management for reusable products and services (name, details/specs, category, HSN/SAC or SKU, unit, default quantity, unit rate, default discount %, and GST/Sales Tax rate), search & category filtering, summary KPI cards, and one-click **New Bill** creation.
* **Invoice Editor `"Select the Product"` Dropdown**: Added a `"Select the Product"` selector directly in the Invoice Editor Line Items bar that auto-loads all product details and recalculates totals immediately (replacing an untouched blank placeholder row on new invoices or appending additional line items), plus one-click saving of any invoice line item into the Product Catalog.
* **Dual-Layer Persistence & Backup**: Synchronizes `products` across `localStorage` (`offline-software-products-v1`), `Documents/Invoice Gen Data/database.json` via `systemStorage`, and offline JSON backups.

---

## [1.5.1] - 2026-11-24

### 🔄 Universal In-App OTA Update System (Windows, macOS & Android)
* **Zero Browser, Zero File Hunting**: Completed full in-app OTA update system across Windows, macOS, and Android. Every platform follows the exact same seamless flow: detect update → download in-app with real-time percentage, byte count, and speed progress bar → install → relaunch on the new version.
* **Eliminated Windows/macOS "App Already Running" Lock Errors**:
  - Enforced Electron `app.requestSingleInstanceLock()` and `second-instance` window focus restoration.
  - Implemented detached updater helper scripts (`.cmd` on Windows, `.sh` on macOS) that force-terminate the parent process tree (`taskkill /f /pid %PARENT_PID%` and `taskkill /f /t /im "Invoice Gen.exe"`) prior to overwriting `.asar` files or executing silent setup `/S`.
  - Added `build/installer.nsh` with `customInit` and `customUnInit` macros to kill running `Invoice Gen.exe` instances before NSIS setup proceeds.
* **Android 100% In-App OTA Engine**:
  - Added `<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />` in `AndroidManifest.xml`.
  - Implemented native background streaming in `MainActivity.java` with automatic multi-hop HTTP/HTTPS redirect traversal (supporting GitHub Releases CDN redirects) and real-time JS progress dispatch (`window.__onAndroidUpdateProgress`).
  - Saved APKs to `context.getCacheDir()` and launched native `PackageInstaller` via `Intent.ACTION_VIEW` with `FileProvider.getUriForFile()` and `FLAG_GRANT_READ_URI_PERMISSION`.
  - Added `onResume()` permission listener to automatically launch the installer prompt once the user returns from granting unknown sources permission.
  - Eliminated all external browser redirects and `<a target="_system">` links.
* **Automated Test Coverage**: Expanded Vitest suite to **196 passed tests across 17 test files (100% pass rate)** including native Android OTA bridge simulation.

---

## [1.5.0] - 2026-11-23

### 🔢 Invoice Numbering Sequence
* **Strict Sequential Starting Sequence (`INV-001`)**: Sequential generator now starts strictly with `INV-001` (followed by `INV-002`, `INV-003`, etc.) across all new installations, setups, and sample datasets, adhering to statutory commercial standards.

### ⚡ Seamless In-App Hot Updates (Zero Setup Wizard)
* **Direct `.asar` Binary Hot-Swap**: Solved the issue where clicking "Update" re-downloaded the setup wizard and forced users to run installation setup again.
* **Automatic In-Place Reload**: Both Windows and macOS updates now download the compact application package (`Invoice-Gen-Update-1.5.0.asar`, ~31 MB) and seamlessly hot-swap the internal core runtime in the background, relaunching the app directly into the updated version without displaying setup wizards or touching persistent Documents data.
* **Fallback Silent Mode**: Added `/S` silent switch to Windows `.exe` installers and background `/bin/bash` / `open` wrappers on macOS to ensure automated silent transitions.

### 🛡️ Static Application Security Testing (SAST) & Supply-Chain Hardening
* **Supply-Chain Remediation (CWE-1321 & CWE-400)**: Pruned legacy SheetJS `xlsx` and `xlsx-js-style` packages containing unpatched prototype pollution and ReDoS vulnerabilities. Fully transitioned test harnesses to modern `ExcelJS 4.4.0`. Achieved **0 high / critical vulnerabilities** in `npm audit`.
* **Insecure IPC Execution Guard (CWE-78 & CWE-426)**: Added in-memory updater verification tokens (`validDownloadedUpdates`) and strict temporary directory containment checks (`app.getPath('temp')`) in `desktop:install-update` to prevent arbitrary binary execution via IPC.
* **SSRF Prevention (CWE-918)**: Implemented `isTrustedDownloadUrl()` enforcing HTTPS and strict domain allowlists across all updater downloads and HTTP redirect chains.
* **Prototype Pollution Immunity (CWE-1321)**: Replaced raw `JSON.parse` with `safeJsonParse()` revivers across all system storage endpoints (`/api/system-storage`), stripping `__proto__`, `constructor`, and `prototype` keys during deserialization.
* **CSS & URI Injection Protection (CWE-79 & CWE-20)**: Enhanced `sanitizeTemplateCss` to strip `@import` external stylesheet leakage and `url(javascript:...)` execution. Added `sanitizeSafeUrl()` to validate all user-supplied links.
* **Reverse Tabnabbing Prevention**: Enforced `noopener,noreferrer` on all `window.open(..., '_blank')` calls across Invoice Editor, Theme Picker, Clients View, and Invoices View.

### 📱 Mobile UI Refinements & Android Physical Device Verification
* **Physical Hardware Validation**: Tested extensively on a physical OnePlus 8T (`KB2001`, Android 14) connected via USB tethering/debugging.
* **Fixed Tab Collision in Invoice Editor**: Resolved crushed tab headers (`Items (1)Buyer & DatesLogo & Stamp...`) by adding horizontal smooth scrolling (`overflow-x-auto [scrollbar-width:none] min-w-max`) to `SegmentedControl`.
* **Fixed Invoice Number & Badge Collisions**: Added `whitespace-nowrap font-mono` to invoice numbers and converted the mobile snapshot card to a responsive layout, preventing line-wrapping and badge overlap.
* **Android Native File Sharing**: Mapped `Directory.Cache` in `file_paths.xml` as `<cache-path name="my_cache_images" path="." />`. Shares real binary `.pdf` and `.xlsx` files via native `Intent.ACTION_CHOOSER`, completely eliminating broken `http://localhost/...` links.
* **Root Crash Isolation**: Wrapped application roots in an `ErrorBoundary` component with offline state preservation and safe session restart options.

### 🧪 Test Coverage & Quality
* Expanded automated Vitest suite to **194 passed tests across 17 test files (100% pass rate)**.
* Verified 0 TypeScript compilation errors (`npx tsc -b`) and 0 linter errors (`oxlint`).

---

## [1.4.2] - 2026-11-15

### 🚀 Resilient Auto-Update Architecture & Dynamic Version Resolution
* **Eliminated Hardcoded Version Numbers**: Dynamic runtime resolution via Electron native IPC (`window.invoiceDesktop.appVersion`) with Vite build-time `__APP_VERSION__` injection.
* **Native Desktop IPC Update Bridge**: Routed GitHub API update checks through Node.js secure `https` module (`desktop:check-updates`), resolving `TypeError: Failed to fetch` caused by Chromium CSP/CORS limitations.
* **Content Security Policy Expansion**: Explicitly whitelisted GitHub API and artifact hosting domains in both `index.html` and the loopback Express server.
* **Dynamic Direct Downloads**: Settings Software Updates tab dynamically reflects release assets without static version fallbacks.
* **Instant Mount Sync**: Automatically queries update health upon opening the Updates tab.

---

## [1.4.1] - 2026-11-15

### 🚀 In-App Seamless Auto-Updater Engine
* **Native In-App Downloader**: Download update packages directly within the desktop interface.
* **Real-time Download Telemetry**: Live progress bar showing percentage, transferred megabytes, and transfer speeds (MB/s).
* **Automatic Installation**: Automatically launches the installer and restarts upon download completion.
* **Settings & Command Palette Access**: Dedicated Updates tab in Settings and instant keyboard shortcut (`Ctrl+K` -> `U`).

---

## [1.4.0] - 2026-11-15

### 🚀 Major Additions: Cross-Platform Native Installers & Mobile Overhaul

#### 🍏 macOS Native PKG Wizard Installer
* **One-Click Native Setup Wizard**: Replaced messy manual drag-and-drop `.dmg` disk image mounting with a standard Apple `.pkg` installer package.
* **Apple Silicon M-Series Native**: Built with dedicated `arm64` architecture target for MacBook Air / Pro M1, M2, M3, and M4, plus universal `x64` Intel fallback.
* **Direct `/Applications` Destination**: Automatically installs `Invoice Gen.app` straight into `/Applications/` without requiring users to copy or drag icons.
* **Automated Cloud CI/CD**: Added `.github/workflows/build-mac.yml` running on genuine `macos-latest` runners to generate authentic Apple package archives with icon bundling and code-signing readiness.

---

#### 📱 Native Android APK Application
* **Capacitor 7 Integration**: Native Android mobile wrapper preserving 100% of all React features, business logic, calculations, and PDF generation.
* **Offline-First Data Storage**: All invoices, clients, and company preferences persist directly on mobile storage (`localStorage` / IndexedDB).
* **Multi-Density Adaptive Icons**: Generated sharp launcher icons across all screen densities (`mdpi`, `hdpi`, `xhdpi`, `xxhdpi`, `xxxhdpi`).
* **Automated Cloud APK Compiler**: Added `.github/workflows/build-android.yml` powered by Java 21, Gradle 8.14, and Android SDK tooling to output installable debug and release `.apk` binaries.

---

#### 📱 Mobile Responsiveness & Touch Ergonomics Overhaul
* **Native Mobile Bottom Navigation**:
  * On mobile viewports (`<md`), the desktop 260px floating sidebar is seamlessly replaced by a sleek, thumb-friendly bottom navigation bar.
  * Real-time badges for active invoices and template counts.
  * Native touch active indicators with haptic-feel transitions.
* **Adaptive Invoice Editor (Mobile vs Desktop)**:
  * Replaced the hardcoded desktop two-column split (`520px` form + preview) with an intelligent mobile segmented toggle:
    * `✍️ Edit Invoice`: Full-screen touch-optimized form with enlarged touch targets.
    * `👁️ Live Preview`: Auto-scaled, edge-to-edge invoice document preview.
  * Retained full side-by-side workstation ergonomics on desktop screens (`lg:`).
* **Responsive Invoice Ledger & Rows**:
  * Transformed desktop invoice rows into adaptive mobile cards.
  * Clean layout separating client name, invoice number, status chips, amount due, and quick-action toolbars.
* **Touch & Safe-Area Optimization**:
  * Updated `index.html` viewport with `viewport-fit=cover` and `user-scalable=no`.
  * Added CSS safe-area insets (`safe-area-bottom`, `safe-area-top`) for notched mobile displays.
  * Added `no-scrollbar` smooth horizontal scrolling for toolbars and buttons.
  * Prevented iOS/Android WebView auto-zoom by enforcing standardized input font sizes.

---

## [1.3.3] - 2026-11-12
* Added US Sales Tax and State-specific Tax presets.
* Introduced US Edition portable and installer bundles.
* High-density invoice preview zooming and layout enhancements.

---

## [1.3.0] - 2026-11-05
* Added live template customization and offline template syncing.
* Fixed print and PDF export separation.
* Implemented persistent system storage surviving reinstalls.
