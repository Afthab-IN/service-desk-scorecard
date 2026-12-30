# Service Desk Scorecard

A scoreboard for a small IT team's service desk: business-hours SLA, resolution times, first contact resolution, backlog age, what to automate next, and the daily EOD report, ready for leadership.

**Live demo:** https://service-desk-scorecard.vercel.app

![The scoreboard: LED headline figures for the quarter, SLA by priority against the 90% goal, and backlog age](docs/screenshots/scoreboard.png)

Cedarline Health is a fictional outpatient group: 9 clinics across North Carolina, South Carolina, Tennessee and Virginia, a remote revenue-cycle team and 162 staff. Its EHR is the fictional ChartWell EHR. Its IT team is three people, and this is the scorecard they use to show how the desk is doing. The demo holds a full year of synthetic tickets (4,096 of them, 1 January to 30 December 2026). All people, vendors, systems and figures are invented, and nothing here is real patient data.

## The problem

A one or three person IT team in a clinic group answers every kind of request, from a locked EHR login at 07:55 to a new starter's laptop. Leadership asks the same questions every month: are we keeping our promises, how fast do things get fixed, what keeps breaking, and is the desk getting better? The ticket tool has the raw data, but its reports count calendar time (so a Friday evening ticket looks three days late), mix requests with incidents, and say nothing about which repeat problems are worth automating. And the team still writes the end of day update by hand.

## What it does

- **Scoreboard.** Ten headline figures for any month, quarter or year, each compared with the period before and marked better or worse in the right direction: tickets, resolution SLA met, response SLA met, median first response, median and 90th percentile time to resolve, first contact resolution, reopen rate, open backlog and after-hours share. Big figures are drawn as seven-segment LED numerals in SVG.
- **SLA by priority** against a 90% goal, with the target for each priority spelled out. The clocks count clinic hours on the Cedarline calendar and stop while the desk waits on the requester.
- **Backlog age** in calendar-day buckets, with the oldest open tickets, which ones are waiting on the requester and which are past SLA.
- **Trends.** Week by week across the year for volume, SLA met, median time to resolve, open backlog and after-hours share, with numbered annotations (a softphone migration, an EHR upgrade, a 3 hour outage, self-service MFA going live). Annotations can be added and deleted. A data table sits behind each chart.
- **Workload heat map** by weekday and hour (Eastern), with clinic-closed hours hatched, plus after-hours load by month, department demand per person per 30 days, and channel mix.
- **Recurring issues and "automate this".** Tickets with the same category and similar titles are grouped. Each group gets a suggestion (self-service, scripted fix, request workflow, knowledge article or problem record), a knowledge-article flag, and an estimate of the hands-on hours a year it would give back. Items can be planned, marked shipped or dismissed, and exported as CSV.
- **EOD report** in the team's chat format, with a copy button:

  ```
  *EOD: Wed 14 Oct*
  - Support: 9
  - Endpoint items: 6
  - Pushed the updated Wi-Fi profile to clinic tablets
  ```

  Support is the number of tickets that person worked that day (a reply, a note, a request for information or a resolution), solved or not. Endpoint items and the other bullets come from a small work log on the same page, saved in the browser. The tickets behind the Support number are listed underneath.

- **Weekly report**: the day-by-day EODs stacked Monday to Friday under a one-line total.
- **Leadership report** for any week, month or quarter: summary sentences, the ten KPIs with deltas, SLA by priority, categories, critical incidents, backlog, what to automate next and the period's annotations. It prints cleanly or saves as PDF.
- **Tickets** with filters, pagination and CSV export, and a detail page with the event timeline and how each SLA clock ran (where it paused, when the target was passed).
- **Method and data.** Every definition in plain words, the SLA policy, the clinic holidays, CSV import with line-by-line error reporting, a CSV template, CSV and JSON export, and "Reset demo data".
- **Start here.** A first-visit panel explains the scoreboard for someone who has never run a service desk. It can be hidden.

## How it works

```mermaid
flowchart LR
  Seed[Seeded demo year] --> DB[(IndexedDB via Dexie)]
  CSV[CSV import] --> DB
  DB -->|liveQuery| Store[Store]
  Store --> Facts[Per-ticket facts: lifecycle replay, SLA clocks, after hours, FCR]
  Facts --> Metrics[Scorecard, trend, heat map, breakdowns]
  Store --> Clusters[Recurring-issue clustering and suggestions]
  Store --> EOD[EOD and weekly messages]
  Metrics --> UI[Pages and printable report]
  Clusters --> UI
  EOD --> UI
```

All logic lives in `src/domain` as plain TypeScript with no React and no storage. Each ticket is an event log (created, responded, note, waiting, resumed, resolved, reopened). The domain replays that log up to any instant, so the same ticket can be read as it stood at the end of any past week. Nothing derived is stored: figures are recomputed from the tickets when the data changes, and every open tab updates through `liveQuery`.

### The rules

- **Clinic calendar.** Monday to Friday 8:00 to 18:00 and Saturday 8:00 to 12:00, US Eastern, with daylight saving worked out from the US rules (no reliance on the host time zone). Closed Sundays and on six holidays: New Year's Day, Memorial Day, Independence Day, Labor Day, Thanksgiving and Christmas. A holiday on a Sunday also closes the Monday after; one on a Saturday also closes the Friday before.
- **SLA policy.** P1 Critical: respond 15 min, resolve 4 h, on a 24 hour clock (the on-call phone is answered at night). P2 High: 1 h and 8 h. P3 Normal: 4 h and 30 h. P4 Low: 8 h and 50 h, all in clinic hours.
- **Pauses.** The resolution clock stops while a ticket waits on the requester and while it sits resolved before a reopen. The response clock never pauses.
- **Attainment.** A ticket counts in the period its target was decided: when it was resolved, or the moment it passed its target while still open. Open breaches count, and no ticket counts twice.
- **Percentiles** use linear interpolation between closest ranks (Hyndman and Fan type 7, the same as Excel `PERCENTILE.INC` and the NumPy default). The median is the 50th percentile. Times to resolve are clinic hours with pauses removed.
- **First contact resolution** is resolved incidents with one contact, no escalation and no reopen. New starter and leaver requests are left out.
- **Reopen rate** is reopened tickets over tickets first resolved in the period.
- **After hours** is created outside clinic hours, holidays included.
- **Recurring issues.** Titles become keywords: lower case, common phrases joined, synonyms folded ("can't" and "unable to" become one word, as do "jammed" and "jams"), place names, numbers and filler removed, and words seen fewer than three times dropped. Within a category, a ticket joins a group when it shares at least two keywords and 60% of the smaller keyword set with the group's signature. Request categories form one group each.
- **Suggestions**, first match wins: request categories get a request workflow; groups where 60% ended in access granted get a request form; MFA and credential lockouts get self-service; groups where 60% had the same fix get a scripted fix; groups answered with a how-to half the time get a knowledge article; the rest get a problem record. Knowledge-article candidates are how-to groups and groups with one standard fix that takes 20 minutes or less.
- **Hours saved** = tickets a year x average hands-on minutes x the share that kind of fix usually removes (self-service 70%, scripted fix 80%, request workflow 50%, knowledge article 40%, problem record 30%). These are planning estimates.

### The demo year

The seeded year is deterministic and shaped like a real healthcare desk: Monday spikes, month-end billing pressure, onboarding waves in January, June and September, a fall in MFA tickets after self-service reset goes live in August, a cluster of critical tickets on the outage day, and about 14% of tickets arriving after hours. The desk improves over the year: from Q1 to Q4 resolution SLA met goes from 84.9% to 93.0%, first contact resolution from 48.5% to 64.0%, reopens from 7.6% to 4.3%, and the median time to resolve from 2.9 to 1.0 clinic hours.

### Project layout

```
src/domain      pure logic: Eastern time, clinic calendar, SLA clocks, percentiles, metrics, clustering, EOD format, CSV, report text
src/data        Dexie database, repository, the demo catalog and seed generator
src/app         store (IndexedDB subscription, notices) and shared derived data
src/pages       scoreboard, trends, recurring issues, EOD, leadership report, tickets, method and data
src/ui          shell, LED numerals, charts, form kit
e2e             Playwright smoke tests and the screenshot script
```

![Recurring issues ranked by hours a year they would give back](docs/screenshots/recurring-issues.png)

![The weekly EOD message: day-by-day EODs stacked Monday to Friday](docs/screenshots/eod-week.png)

![Workload heat map by weekday and hour, with after-hours load by month](docs/screenshots/workload-heat-map.png)

## Framework mapping

| Practice                                  | Where it shows up                                                                   |
| ----------------------------------------- | ----------------------------------------------------------------------------------- |
| ITIL 4 service level management           | SLA policy per priority, attainment against a goal, breach timing                   |
| ITIL 4 incident and service request split | FCR counts incidents only; new starter and leaver requests become request workflows |
| ITIL 4 problem management                 | Recurring faults without one standard fix are suggested as problem records          |
| Knowledge-centered service (KCS)          | Knowledge-article candidates from repeated how-to answers and short standard fixes  |
| Shift-left                                | Self-service and scripted-fix suggestions, with hours saved                         |

## Run it locally

Requires Node 22 and pnpm.

```bash
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 pnpm install
pnpm dev            # http://localhost:5401
```

Other scripts:

```bash
pnpm build          # typecheck and production build into dist/
pnpm preview        # serve dist/ on port 5401 with the production security headers
pnpm lint           # ESLint, zero warnings allowed
pnpm typecheck      # TypeScript strict mode
pnpm test           # Vitest unit and repository tests
pnpm test:e2e       # Playwright smoke tests against the production build (uses installed Google Chrome)
pnpm screenshots    # regenerate docs/screenshots at 1440x900
```

Things to try:

1. On the scoreboard, switch between Month, Quarter and Year and step back through the year. Watch the desk improve.
2. Open Reports. Copy today's EOD, add an endpoint count and a bullet, then switch to Week.
3. Open Recurring issues and plan the top item. It drops off "Automate next" once it is marked shipped.
4. Open the oldest backlog ticket and read how its SLA clock ran.
5. Open the Leadership report, pick Monthly, and press Print or save as PDF.
6. On Method and data, download the CSV template, edit it and import it.

## Tests

- **Unit and repository tests (Vitest), `src/**/*.test.ts`: 122 tests in 12 files.**
  - `time` (8): Eastern offsets and the 2026 change dates, an agreement check against the platform time zone database every 37 minutes across two years, spring-gap and repeated-hour handling, malformed input.
  - `calendar` (20): holidays with the Sunday and Saturday rules, after-hours classification at the edges (07:59, 08:00, 17:59, 18:00, Saturday noon, Sunday, Thanksgiving), business time across weekends, holidays and daylight-time weekends, and `addBusinessMs` as the exact inverse of `businessMsBetween` for random inputs.
  - `sla` (16): lifecycle replay with pauses and reopens, events after the evaluation time ignored, a P3 met across a weekend only because of the pause, the breach instant, open tickets running or paused, P1 on a 24 hour clock, the exact-target edge, response SLA on an evening ticket, duration formatting.
  - `stats` (9): percentiles against NumPy and Excel values, extremes, monotonicity, non-finite input, rejecting nearest-rank, zero denominators.
  - `metrics` (11): FCR rules, reopen-rate cohort, the SLA decision cohort with open breaches, business-time medians, after-hours and heat-map buckets, backlog ageing with reopens, breakdowns, the weekly trend and consistency with per-ticket facts.
  - `clusters` (13): tokenizing, overlap scoring, paraphrases grouped and different problems kept apart, no cross-category merges, the two-shared-keyword rule, rare tokens ignored, request categories as one group, knowledge-article candidates, the suggestion rules in order, hours saved, ranking and minimum counts.
  - `eod` (7): tickets worked per person per Eastern day, the exact message format, whole-desk totals, quiet and closed days, cleaning free text, the weekly stack under a one-line total.
  - `report` (6), `periods` (4), `csv` (8, including a full demo-year round trip with identical SLA results and formula-injection guarding).
  - `seed` (14): determinism, volume, roster, Monday spikes, month-end billing, onboarding waves, after-hours share, improvement over the year, the MFA drop, the outage, FCR only for incidents, backlog, work logs, and clustering recovering the planted issues (purity 0.9 or better, recall 0.8 or better).
  - `repo` (6): seeding once when two tabs race, persistence, validation, annotations, plans, import and reset.
- **End-to-end (Playwright), `e2e/smoke.spec.ts`: 10 tests** against the production build, served with the same security headers as production: the Start here panel, period switching, the EOD format plus copy, edit and weekly view, planning and exporting recurring issues, annotations syncing across two tabs, ticket filters with export and the SLA detail, the leadership report under print media, CSV import with a bad row then reset, phone width (375 px) on every page with the menu, and a pass through every page asserting the CSP and other headers with no console errors or CSP violations.

## Security notes

- **No data leaves the browser.** No backend, no analytics, no third-party requests, no cookies. Data lives in this browser's IndexedDB; "Reset demo data" or clearing site data removes it.
- **Strict headers** (see `vercel.json`):
  - `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; ... object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'none'`. No inline scripts or styles and no `unsafe-eval`. The build never inlines assets as data URIs.
  - `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`
  - `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`
  - `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`
  - `Permissions-Policy` disabling camera, microphone, geolocation, payment, USB and similar features.
- **CSV import is bounded and validated**: 8 MB and 20,000 rows at most, every field checked, bad rows skipped and reported by line number. Imported text is rendered as text, never as HTML.
- **CSV export guards against formula injection**: cells starting with `=`, `+`, `-`, `@`, tab or carriage return are prefixed so spreadsheet apps treat them as text.
- **Fonts are self-hosted** (Big Shoulders Display, Barlow and Barlow Condensed via Fontsource). No font CDN.
- **Honest limits.** The work log and plans live in one browser. A real deployment would read tickets from the help desk's API on a schedule and keep shared notes on a server behind sign-in.

## Built by

Built by [Syed Afthab](https://afthab-in.github.io/).

MIT licensed. See [LICENSE](LICENSE).
