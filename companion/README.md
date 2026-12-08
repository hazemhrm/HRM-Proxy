# HRM Browser Companion

HRM Browser is the device-side companion for HRM Proxy. It is designed to open destination websites from the user's own Windows or Android device, rather than fetching those pages from the Vercel deployment.

## Product goals

- Windows and Android support from the first release.
- Navigate to a user-entered HTTP or HTTPS URL in an embedded browser view.
- Accept navigation requests initiated by HRM Proxy through the registered `hrmbrowser://` deep link.
- Keep destination-site traffic on the user's device network.
- Provide an explicit, user-triggered page-text extraction bridge for HRM AI, subject to the destination site's terms and browser security boundaries.
- Keep authentication cookies and page credentials inside the device browser. Never send them to HRM Proxy servers.

## Architecture

- **HRM Proxy Web (existing Next.js app):** URL entry, connection status, launch/open action, and AI controls.
- **HRM Browser (companion app):** native Android WebView and Windows WebView2 surface. It owns the destination page and its browser session.
- **Integration:** registered `hrmbrowser://open?url=<encoded-url>` deep link. The companion validates the URL scheme and opens it in its own browser surface.
- **AI bridge:** the companion may extract visible page text only after an explicit user action, then send only the extracted text to the existing HRM AI analysis endpoint. No cookies, authorization headers, local storage, or passwords are included.

## Important implementation boundary

A normal website cannot embed or control an arbitrary native WebView in-place just by calling a local HTTP endpoint. The first milestone opens the companion browser app from HRM Proxy. An in-page live view would require a separate, authenticated screen-streaming/control channel and is a later milestone; it must not be represented as already implemented.

## Security requirements

- Allow only `http:` and `https:` navigation.
- Reject `file:`, `javascript:`, `data:`, custom schemes (except the app's own validated deep link), credentials embedded in URLs, and malformed URLs.
- Do not provide a server-side arbitrary-URL fetch endpoint or open proxy.
- Do not bypass geoblocking, CAPTCHA, authentication, paywalls, CSP, or X-Frame-Options.
- Do not expose a debugging/CDP port to the public network.
- Keep site cookies and credentials local to the companion browser.
- Require explicit user action before extracting page text for AI.
- Restrict deep-link payload size and validate every incoming URL.

## Suggested implementation stack

- Flutter application shell for shared Windows/Android product logic.
- Android: Android WebView through a maintained Flutter platform plugin.
- Windows: WebView2 through a maintained Windows Flutter plugin.
- Native platform handlers register `hrmbrowser://` deep links.
- A small typed message contract will be shared between the web app and companion app.

## Milestones

1. **Companion foundation:** Flutter app shell, Android/Windows build targets, URL validation, and deep-link handling.
2. **Browser surface:** embedded WebView on Android and WebView2 on Windows, with navigation controls and per-device session storage.
3. **HRM Proxy handoff:** connection/launch state in the Next.js UI and safe deep-link generation.
4. **HRM AI bridge:** explicit page-text extraction and transfer without credentials or cookies.
5. **Optional in-page view:** evaluate an authenticated, encrypted, local-only stream if the user still requires the remote page to appear inside the HRM Proxy webpage.

## Current status

This document records the approved architecture only. The companion application, platform builds, deep-link handlers, and live in-page streaming are not implemented yet.
