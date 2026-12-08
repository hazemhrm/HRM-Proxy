# HRM Proxy — Render

## Runtime
Node.js 18 or newer.

## Start
```bash
node server.js
```

## Render settings
- Runtime: Node
- Build command: leave empty
- Start command: `node server.js`
- Health check path: `/`

The server listens on `process.env.PORT` and requires no external npm packages.

## Security note
The supplied proxy currently has no user authentication or access control. Do not expose it publicly until access controls and abuse protections have been added.
