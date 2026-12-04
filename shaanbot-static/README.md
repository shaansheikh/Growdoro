# Growdoro as a Shaanbot client

An opt-in single-user static edition of Growdoro for `/garden/`. This is a fresh
garden, not a migration or change to the original Next.js Growdoro deployment.
It uses Growdoro's original tile dimensions, world projection, draw order,
sprite fitting and layered mature plant artwork. Its lifecycle is limited to
claiming packs from the shared timer, holding inventory, and placing/removing
blocks. The original hosted app's sign-in, billing, public gardens and account
features are intentionally not part of this private edition.

## Build and serve

Use Node 22.18+ (or a later LTS) to load the original TypeScript block definitions
directly. No Node dependencies, runtime server, InstantDB or outside URL are
needed for the built edition.

From the Growdoro checkout that contains the `shaanbot-static` source directory:

```bash
node shaanbot-static/scripts/build.mjs . /absolute/path/to/growdoro-dist
```

The build reads the existing Growdoro block definitions and copies the ten
original mature PNG sprites from that checkout into the local output directory.
Keep the generated sprites in local or private deployment artifacts, not in the
Shaanbot source repo. Configure Shaanbot to serve that directory at `/garden/`
with a trailing slash, and open that address over HTTPS or localhost. Enter
the Shaanbot Pomodoro owner token in **Connection settings**. The token stays in
the current browser tab's session storage and API responses are never cached by
the service worker. This app does not let users change the timer or garden while
disconnected.

## Browser smoke test

The local fixture runs the actual built client and mocks Shaanbot's API:

```bash
PLAYWRIGHT_MODULE=/absolute/path/to/playwright-core/index.mjs \
CHROMIUM_BINARY=/absolute/path/to/chromium \
node shaanbot-static/tests/browser.mjs /absolute/path/to/growdoro-dist
```

It exercises same-origin authentication, a remote pause, local resume, opening
a pack, the original sprites rendered on the canvas, placement and removal,
refreshing a stale command without retry, and the service worker.
