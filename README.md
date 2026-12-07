# Client feature flags you can change without a restart

Each client (a customer, a tenant) has its own feature flags: what they're entitled to. This demo shows the practice
we recommend for them:

1. **Read once, after sign-in.** The first request for a client reads all of its flags from the source and caches
   them as one snapshot: `flags:{clientId} → { version, flags, fetchedAt }`. Every later request draws from that
   snapshot, so pages stay fast and one request never mixes old and new values.
2. **Flush on change.** When an admin changes a flag, the source is written first, then that client's snapshot is
   deleted. The next request reads the new value. A five-minute TTL is only there in case a flush gets lost.
3. **Tell open screens.** The flush is published, and the client's open page hears it over SSE and redraws. No
   reload and no polling.
4. **Record what was on.** Every request's span carries `client.id`, `flags.version`, `flags.fetched_at`,
   `flags.cache` (hit or miss) and snapshot age. The screen records one canonical `feature_flag.evaluation` log per
   decision, including cached decisions and off values. Snapshot reads alone emit no decision events. So "what did
   Acme have at 14:02?" is answered by a trace, not by guessing.

![The admin page turns off fx-transfers for acme, and acme's open screen redraws without a reload](docs/live-flip.gif)

## Why not put the flags in the token?

It's tempting: the JWT is already on every request. But a token can't be changed once it's issued, so a revoked
entitlement lasts until the token expires. Here the token says **who** you are (`src/auth/token.ts`), and the flags
live in a cache that can be flushed. It's the same idea as a token denylist: keep what has to change quickly out of
the thing you can't change.

## Run it

```sh
pnpm install
pnpm devtools      # terminal 1: traces on http://127.0.0.1:4318
pnpm dev           # terminal 2: http://localhost:3000
```

Sign in as `acme` in one window and as `admin` in another (or a private window). Untick **bulk-payments** for acme
on the admin page, and acme's screen drops the feature as soon as the change lands.

![acme's client screen: two features on, one not on the plan, the snapshot version, and the changes made while the page was open](docs/client.png)

Or with curl:

```sh
ACME=$(pnpm -s run token acme); ADMIN=$(pnpm -s run token admin)
curl -H "authorization: Bearer $ACME" localhost:3000/api/flags          # miss: reads the source
curl -H "authorization: Bearer $ACME" localhost:3000/api/flags          # hit: same fetchedAt
curl -N -H "authorization: Bearer $ACME" localhost:3000/api/flags/stream &
curl -X POST -H "authorization: Bearer $ADMIN" -H 'content-type: application/json' \
  -d '{"clientId":"acme","key":"bulk-payments","on":false}' localhost:3000/api/admin/flags
# the stream prints: event: flags / data: bulk-payments off
curl -H "authorization: Bearer $ACME" localhost:3000/api/flags          # v2, bulk-payments false
```

Open http://127.0.0.1:4318 to see each request's trace and its `feature_flag.evaluation` logs:

![The GET /app trace in autotel-devtools: flags.screen, flags.snapshot and flags.load spans, with three feature_flag.evaluation logs](docs/trace.png)

## Ports and adapters

The core (`src/entitlements/`) is Effect and imports no web framework. It depends on three ports, and
`src/server/runtime.server.ts` is the one place that picks their adapters:

| Port | What it does | Adapters |
|---|---|---|
| `FlagSource` | Where the truth lives | `localSource`: an admin store this app owns (default, writable). `openFeatureSource`: any OpenFeature provider. `postHogSource`: PostHog, one evaluation for every flag; a flag PostHog does not evaluate fails the read |
| `FlagCache` | Holds snapshots | A [Keyv](https://keyv.org). It already wraps many stores, so the port is just a Keyv: in memory by default, `new Keyv(new KeyvRedis(url))` for Redis |
| `FlagChanges` | Says a client's flags changed | `memoryChanges`: in-process (Effect `PubSub`) |

`FLAG_SOURCE=openfeature pnpm dev` uses OpenFeature with its in-memory provider. `FLAG_SOURCE=posthog` needs
`POSTHOG_KEY` and targets the PostHog group `client`. Neither can be written from here: change the flag where it
lives and `POST /api/admin/flush {"clientId": "..."}` with an admin token, from a PostHog webhook for example.

OpenFeature evaluates one flag at a time, so every source reads the flags listed in `FLAGS`
(`src/entitlements/catalog.ts`). A snapshot always has every flag, so a missing key can't quietly read as "off".

### More than one instance

Swap the cache to Redis and the snapshots are shared, so a flush on one instance clears them for all. The SSE
notification and the race guard below still use `memoryChanges`, which only reaches its own process. Put Redis
pub/sub behind `FlagChanges` for those: the core already listens to that port for flushes from elsewhere.

## Three easy-to-miss parts

The first two are in `src/entitlements/entitlements.ts`, each with a test in `entitlements.test.ts`. The third is in
`src/routes/api/flags.stream.ts`, and the live browser test covers it:

- **A flush during a read.** A request misses and starts reading the old value. An admin flips the flag and flushes.
  The read then finishes. If it caches what it read, the old value is back for up to the TTL. Snapshots are cached
  under the client's current epoch, and every flush moves the epoch on. A write that started before the flush lands
  under the old key, which no later read looks up, so a stale entry is never served, on any instance.
  Remove the check and the test fails.
- **Many misses at once.** After a flush, every request for that client misses together. They share one read
  (`Effect.cached`) instead of each hitting the source.
- **A change before the screen is listening.** The SSE route subscribes first and only then sends `ready`, and the
  page refetches on `ready` (and on every reconnect). A change made between the page loading and the stream opening
  is picked up by that refetch, and anything after `ready` arrives as an event. The browser tests found this one:
  sending `ready` before subscribing lost about one flush in eighty. The same refetch catches up a screen that
  reconnects after losing its connection:

  ![acme's screen loses its connection, the admin turns FX transfers off, and when the connection comes back the screen refetches and shows the change without a reload](docs/reconnect.gif)

The admin page draws this lifecycle with [autovisualizer](https://github.com/jagreehal/autovisualizer): pick a client
to see its cache state, or step through the race. `pnpm analyze` runs
[effect-analyzer](https://github.com/jagreehal/effect-analyzer) over the core.

![The admin page: each client's flags and cache state, and the cache lifecycle drawn as a state diagram](docs/admin.png)

## Layout

```
src/entitlements/          the core: catalog, ports, Entitlements service, adapters/
src/auth/token.ts          signed session token: who you are, never your flags
src/server/                runtime (adapter choice), session, input parsing, server functions
src/routes/                TanStack Start pages (/, /app, /admin) and API routes (api/)
src/components/ui/          shadcn/ui components (Base UI, Nova style), added with the shadcn CLI
e2e/                       Playwright: auth setup, live update, API, accessibility
```

## Tests

- `pnpm test`: the core (Vitest), including the race and shared-read tests, and the session token.
- `pnpm test:e2e`: Playwright, against `pnpm dev`. Built from the
  [playwright-cookbook](https://github.com/jagreehal/playwright-cookbook) patterns. A setup project signs in once per
  role and saves the cookie (storage state). The live test opens acme's screen and the admin page in two contexts,
  waits for the screen's done signal (`data-live="connected"`), flips a flag, and asserts the event, the redrawn card,
  a new snapshot version, and that the page never reloaded. API tests cover the cache, flushing, auth and input
  checks, and axe scans every page. A page or console error on a test's `page` fails that test. The live tests open
  their own browser contexts, which this check does not watch.

The server keeps flags in memory and every test shares it, so the specs that change flags run one at a time (the
`stateful` project) and put things back when they finish. `pnpm test:e2e --repeat-each=20` passes.

`pnpm test`, `pnpm test:e2e`, `pnpm lint` (oxfmt and oxlint with [auto-anti-slop](https://github.com/jagreehal/auto-anti-slop)
and [@shadcn/lint](https://github.com/shadcn-ui/lint), which keeps the pages on the components' variants and the
theme in `src/styles.css`), `pnpm typecheck`.

## Good to know

- Sign-in has no password: pick a client or admin. The demo is about what happens after sign-in.
- autovisualizer loads from jsDelivr, pinned to 0.10.0.
- After a flush, the admin page's cache column updates when you press Refresh.
