# HRM Proxy™

BROWSE SMARTER. UNDERSTAND MORE. — POWERED BY HRM™

Next.js app for embedded browsing and on-demand AI analysis of pasted page text.

## Run

- Node.js 20.9+
- `npm install`
- Copy `.env.example` to `.env.local` and set `GEMINI_API_KEY`
- `npm run dev`

## Access code

`HRM-` + exactly 16 digits; digit 1, digit 8 and digit 16 must be zero. This is only a client-side format check, not authentication or access security.

## Compatibility

Websites are displayed in a regular iframe. Sites that block framing will not load; HRM Proxy does not bypass those restrictions. Browser same-origin policy prevents reading most external iframe contents, so paste page text into the AI panel when direct reading is unavailable.

## Deploy

Import into Vercel as Next.js and configure server-side `GEMINI_API_KEY` (and optionally `GEMINI_MODEL`). Never use a `NEXT_PUBLIC_` prefix for the API key.