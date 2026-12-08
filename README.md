# HRM Proxy

## Runtime
- Node.js 18 or newer
- No external npm dependencies

## Start
Set `PROXY_ACCESS_KEY` to a private key of at least 24 characters, then run:

```bash
node server.js
```

Open the service URL in a browser. The browser will request HTTP Basic Authentication:
- Username: any non-empty value
- Password: the value of `PROXY_ACCESS_KEY`

## Health check
`/healthz` is a public health-check endpoint and does not proxy requests.

## Security
- All proxy and homepage routes require HTTP Basic Authentication.
- The proxy accepts only HTTP and HTTPS destinations.
- DNS answers are validated and the validated IP is pinned to the socket connection to mitigate DNS rebinding.
- Private, loopback, link-local, reserved, multicast and documentation IP ranges are blocked.
- Redirects are handled manually and validated again on the next request.
- Upstream response bodies are limited to 15 MiB.
- Keep `PROXY_ACCESS_KEY` in the hosting provider's secret environment variables; never commit it to Git.
