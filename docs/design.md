# game-train — design

A build-your-own game show system in the spirit of _Game Changer_, played on
phones. One person hosts; players join by scanning a QR code; the host's
device drives what every phone shows. Works in the same room, over a Discord
call, or with a Twitch audience.

This document records the decisions the code is built on. When a decision
changes, update this file in the same PR.
Who it's for and what they need, with the status of each, is in
`user-stories.md`.

## Goals

- **Playable with no setup beyond phones.** A shared TV screen is optional;
  only game formats that genuinely need one may require it.
- **Remote-first networking.** Players may be in different houses on different
  networks. Spectators may be a Twitch audience.
- **Improvisation first, automation second.** The host can always take manual
  control: push any widget to anyone, change scores, skip, undo. Presets
  automate the common formats on top of the same primitives, and the "happy
  path" through a preset needs only a few host taps.
- **Many independent rooms.** Any number of games can run at once.
- **Static hosting.** The app is a static site on GitHub Pages (HTTPS, which
  Screen Wake Lock needs). Supabase provides auth, realtime and storage. No
  server we run ourselves.
- **Safe to leave public.** The site is publicly reachable, but hosting is
  invite-only and nothing anyone can do with the public client lets them use
  our Supabase project as general-purpose storage. See _Access and
  moderation_.
- **AI-assisted authoring.** An in-app assistant can build and edit
  programmes and custom screens. See _AI-assisted authoring_.

## Non-goals (for now)

- Password accounts. Players are anonymous (one identity per device); hosts
  sign in with Discord or an emailed link (Twitch later).
- Arbitrary code in the engine or with app privileges. Programmes are data.
  User- or AI-written _rendering_ code may run later, but only inside a
  sandbox; see _AI-assisted authoring_.
- Open sign-up for hosting, for now. See _Access and moderation_.

## Concepts

| Term               | Meaning                                                                                                                                                   |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Profile**        | A person's display name and optional avatar. Stored locally and mirrored to Supabase under their anonymous user id.                                       |
| **Party**          | A persistent group of people playing together over an evening (the Discord call, the lounge room). Survives across games.                                 |
| **Room**           | One running game within a party. Has a join code, a host, and a programme.                                                                                |
| **Host**           | The device currently running the engine for a room. Holds the _host lease_.                                                                               |
| **Device role**    | What a connected device is in a room: `host`, `player`, `screen`, `audience`, `moderator`. Fixed by how it joined.                                        |
| **Tag**            | A name on a player or on another tag (`traitor`, `captain`, `team::red`). Tags on a tag apply to everyone holding it. Teams and game roles are both tags. |
| **Team**           | A tag scoped `team::<name>`. Not a separate mechanism.                                                                                                    |
| **Game data**      | A key–value store in game state, namespaced by player, tag or the game itself. Scores are entries in it.                                                  |
| **Info widget**    | A display (scoreboard, team list) driven by a query over players, tags and game data, evaluated per viewing device.                                       |
| **Programme**      | The full script of a game: its tag definitions, round templates and schedule. Pure data (JSON).                                                           |
| **Segment type**   | Code implementing one round format: `manual`, `buzzer-quiz`, `category-board`, `noise-boys`, `prompt-and-vote`, … Takes parameters.                       |
| **Round template** | A segment type with parameters filled in, plus the tags the round needs, how they're assigned, and the info widgets it shows.                             |
| **Schedule**       | The programme's ordered list of rounds, each a round template, optionally with parameter overrides.                                                       |
| **Widget**         | A UI primitive a phone can render: text, buzzer, text input, choice, vote, colour/pattern flash, secret card, timer.                                      |
| **View**           | What one device should be showing right now: a tree of widgets, computed by the engine per device.                                                        |

Parties are built with host handover (milestone 5); until then a room stands
alone. Parties make "someone else hosts the next game" cheap: the new host creates a
room in the same party and everyone's phone follows them there. Programmes are
shareable data (link or file), so the new host can run any game.

## Architecture

```
  ┌──────────────────────── host device ────────────────────────┐
  │  Host UI (control panel)                                     │
  │      │ host commands                                         │
  │      ▼                                                       │
  │  Engine (pure TS)  ── state + event log ──► Supabase (snapshot)
  │      │ per-device views                                      │
  │      ▼                                                       │
  │  Transport ─────────────────────────────────────────────────┼──► Supabase Realtime
  └──────────────────────────────────────────────────────────────┘          │
                                                                            ▼
                         player phones / screen / audience  (thin renderers)
```

### Host-authoritative engine

- The host device runs the engine and is the single source of truth.
  Other devices render the view they're sent and send back inputs
  (`buzz`, `submit`, `vote`, …). They never compute game logic.
- **Per-device views.** The engine computes a view for each device. Secret
  information is only ever sent to the device that should see it. This is
  essential for _Game Changer_-style hidden rules and roles.
- The engine is **pure TypeScript with no DOM, network or time access**.
  Segment types are reducers: `(state, action, ctx) → { state, wakeAt? }`,
  where `wakeAt` asks the host to dispatch a `tick` later. Time comes in
  through `ctx`; randomness will come from a seeded generator whose seed is
  part of game state. Everything is deterministic and unit-testable.
- **Undo.** Each host action records what it changed (an undo stack of the
  previous scores or prompt), so undo reverts host actions without discarding
  players' input. A full replayable event log is not built; add one if replay
  for debugging or handover needs it.
- **Host lease** (planned, milestone 5). The authoritative state snapshot is
  persisted to Supabase. If the host tab reloads, it resumes from the
  snapshot. Hosting can be handed to another device by transferring the
  lease; that device loads the snapshot and carries on. This is the same
  mechanism as crash recovery. Until then, game state is saved in the host
  browser's local storage.

### Networking: Supabase Realtime

Chosen over PeerJS/WebRTC from the start because it works in more situations:

- It's WebSockets over HTTPS to Supabase, so it works on any network that can
  load a web page. WebRTC needs NAT traversal and fails on some mobile and
  corporate networks without a TURN server we'd have to run or pay for.
- Remote play and Twitch audiences mean many devices on many networks.
  A WebRTC star centred on the host's phone doesn't scale to an audience.
- We get anonymous auth (a stable user id per device) and Postgres in the same
  service, which the host lease and parties need anyway.

Costs and limits to design around (Supabase Free plan at time of writing; see
the [Realtime limits docs](https://supabase.com/docs/guides/realtime/limits)):

| Limit                    | Free   | Pro      |
| ------------------------ | ------ | -------- |
| Simultaneous connections | 200    | 500      |
| Messages per second      | 100    | 500      |
| Channels per connection  | 100    | 100      |
| Max broadcast payload    | 256 KB | 3,000 KB |

Consequences: views are sent as diffs or small snapshots, not re-sent wholesale
on every tick; timers run locally on each device from a deadline timestamp
rather than ticking over the network; audience inputs (votes) are batched or
sampled for large audiences.

#### Channel layout and trust

Channels are **private** (Realtime Authorization). RLS policies on
`realtime.messages` decide who can receive (`select`) and send (`insert`) on
each topic; see the
[authorization docs](https://supabase.com/docs/guides/realtime/authorization).

| Topic                | Host    | Player _u_               | Screen / audience    |
| -------------------- | ------- | ------------------------ | -------------------- |
| `room:{id}:public`   | send    | receive                  | receive              |
| `room:{id}:to:{u}`   | send    | receive (only _u_)       | —                    |
| `room:{id}:from:{u}` | receive | send (only _u_)          | —                    |
| `room:{id}:audience` | receive | —                        | send (audience only) |
| `room:{id}:members`  | receive | receive (any membership) | —                    |

Realtime checks **read** permission when a client joins any channel, so the
sender on a one-way topic (the host on `to:{u}`, player _u_ on `from:{u}`) can
also read it. That exposes nothing: the only messages there are its own.

A broadcast payload doesn't carry an authenticated sender, so **sender identity
comes from the topic**, enforced by RLS: only player _u_ can send on
`from:{u}`. Nobody can impersonate the host or another player.

Per-player topics cost the host two channels per player against the
100-channels-per-connection limit, so rooms are capped at 40 members (pending
and approved). That's plenty for a game. If it ever isn't, the alternative is
players inserting input rows into a table (RLS: `user_id = auth.uid()`) with a
trigger broadcasting them to the host.

Only broadcast is allowed on these topics. Presence payloads are
client-controlled, so the host tracks who's connected from their own
messages instead.

#### Transport interface

The engine and UI talk to a `Transport` interface, not to Supabase directly.
Implementations:

- `SupabaseTransport`: production.
- `MemoryNetwork`: in-process, for tests and for running several devices in
  one browser during development. Can take a device offline.

Every inbound message is validated with a Zod schema at the transport
boundary. Messages from other devices are untrusted input.

On top of a link, the **session** layer implements the connection protocol:
a device sends `hello` on every (re)connect and the host re-sends room state
and that device's current view; devices ping every 5 s, which doubles as the
heartbeat (a member silent for 15 s is shown as disconnected) and as clock
calibration samples; views carry a per-device sequence number so stale ones
are ignored.

### Access and moderation

The site is public, so access control lives in the database (Postgres
Row-Level Security, "RLS") rather than in the app. The Supabase anon key in the
client only identifies the project; with RLS on, a request can do only what a
policy explicitly allows.

**Identity**

- **Players** sign in anonymously: the device gets a stable user id with no
  sign-up. A player can do nothing until a host admits them to a room.
- **Hosts** sign in with Discord (Supabase OAuth; Twitch later) or an emailed
  sign-in link. Creating rooms requires a non-anonymous user who is on the **host allow-list**
  (`allowed_hosts`, managed in the Supabase dashboard). Hosting is invite-only
  until there's a reason to open it.
- Anonymous sign-ins are to be protected by CAPTCHA (Cloudflare Turnstile) to
  stop bots creating users in bulk. Not yet enabled: it needs a Turnstile site
  key; until then Supabase's per-IP limit on anonymous sign-ins applies.

**Authorization**

- Every room-scoped table has a `room_id`; policies check membership in
  `room_members` (`status = 'approved'`). Joining goes through the
  `request_join(code)` function, which inserts a pending membership; the host
  approves it, or the room is set to auto-approve. Rooms can't be listed or
  looked up by anyone but their host and members.
- Membership changes (join requests, approvals, kicks) reach the host and
  players through Postgres Changes, which applies the same select policies.
- Realtime topic policies use the same membership rows (see _Channel layout
  and trust_).
- Tables are not exposed to the API by default: each migration explicitly
  grants what clients need, and RLS is enabled on every table.

**Abuse limits.** Because persistence is reachable from a public client:

- Every user-writable column has a size limit (check constraints). A host can
  have at most 5 unfinished rooms; a room at most 40 members.
- No file uploads until a feature needs them; avatars start as generated
  images or emoji, not uploads.
- Data is short-lived. An hourly `pg_cron` job deletes rooms idle for 24
  hours (with their memberships and, later, snapshots) and anonymous users
  older than 30 days who aren't in a room.
  Saved programmes belong to hosts and are the only long-lived data.

**Moderation.** Groups are self-moderating, with the host as moderator of
their room:

- Kick or ban a player (built); rename them, and hide or clear their
  submitted text (planned). A kick changes the membership row; Realtime evaluates policies when a
  channel is joined, so the host also stops sending to the player and tells
  their device to leave, and any rejoin is refused. A banned player can't ask
  to join again, even by leaving first.
- Public-facing inputs (audience votes, free text shown on a screen) are off by
  default and must be enabled per room.

**Legal.** Before the app is used by anyone beyond friends, it needs a short
terms-of-use and privacy page: what's stored (device id, display name, game
data), how long it's kept, that content is user-generated and moderated by
hosts, and how to get data removed. This needs checking against whatever
applies (for example, Australia's Privacy Act) at that point; nothing here is
legal advice.

### Buzzers and timing

Phones' system clocks are usually NTP-synced, but accuracy isn't guaranteed
(automatic time can be off, and drift varies), and arrival order over the
internet is skewed by each player's latency. So:

1. **Clock offset calibration.** On join (and periodically), each device pings
   the host several times. Each sample estimates the offset as the host's
   timestamp minus the midpoint of the ping's send and receive times. Keep the
   sample with the lowest round-trip time, whose error is bounded by half that
   RTT. Timestamps use
   `performance.timeOrigin + performance.now()` so a system clock adjustment
   mid-game doesn't cause jumps.
2. **Press timestamps in host time.** A buzz carries the device's estimate of
   host time at the moment of the press.
3. **Judging window.** The host waits a short window (configurable, default
   300 ms) after the first buzz arrives, then awards the earliest timestamp
   received. A fair press that travelled further still wins.
4. **Trust setting.** Client timestamps can be faked. Per game:
   `trusted` (friends: use timestamps) or `untrusted` (public/Twitch: arrival
   order only). Implemented in the engine; not yet exposed in the host UI.
5. **Close calls.** Each buzz carries the device's error bound (half its best
   calibration round trip). The host sees every press's delta behind the
   winner, marked "too close to call" when within the two devices' combined
   error.

### Programmes

- A programme is JSON validated by a Zod schema, versioned (`schemaVersion`)
  with migrations, so saved and shared programmes keep working.
- It declares tag definitions and round templates, then a schedule of rounds built
  from them (see _Tags, game data and the schedule_).
- Built via **presets** and **wizards**: a wizard is a form that produces
  segment config for a segment type. The host can also edit programmes
  directly.
- **Every edit is one step back.** Editors and the AI assistant all produce
  the next version of the programme; the editor compares versions to name the
  step ("rule Wrong answer") and to show what a proposed change touches. See
  _Undo and versions_.
- The `manual` segment type is the improvisation toolkit: the host pushes any
  widget to any set of devices and scores freely. Every automated segment type
  also allows manual override.
- Programmes can be exported as a file and shared via link (stored in
  Supabase).

**Built so far.** A programme (schema version 1) holds what doesn't depend
on who turns up: tags and their definitions, tags on tags, starting data
for the game and for tags, private keys, the players' layout, the host's
admin widgets, and the rules. Hosts keep them in a `programmes` table that
only their owner can read or change (allow-listed hosts only, at most 100
each, body at most 256 KB), and can download them as a file or import one.
The app validates a programme with its schema every time it reads one.

Programmes are prepared without players: the programme editor uses the same
panels as a live game, and **rehearsing** runs the game on the host's device
with pretend players whose phones are shown and can be tapped, so rules,
buzzers and prompts can be tried alone. Changes to rules and tags made while
rehearsing go into the programme; everything else in a rehearsal is thrown
away. A game can be started from a programme, a live game's setup can be
saved as one, and a programme can be loaded into a live game (keeping its
players, their tags and scores; not undoable). Round templates and the
schedule will be added to the programme as they're built.

A live room can have pretend players too, alongside real ones. They exist
only on the host's device: they're in the engine's roster, so rules, teams
and scoreboards include them, but they aren't room members and nothing is
sent for them.

#### Undo and versions

Three layers, from seconds to weeks:

- **Undo and redo** while editing (`engine/programme/history.ts`). The editor
  holds whole versions of the programme; unchanged parts are shared, so 200
  steps are cheap. Typing in one field is one step until a pause. Nothing
  needs to say how to reverse itself, so a new panel is undoable as soon as it
  exists. Rules in a programme don't run while it's edited (`reduceSetup`), so
  rule edits go straight in; only a live game or a rehearsal needs the draft
  and "Apply".
- **Unsaved changes** are kept on the device as they're made and picked up
  when the programme is next opened, as an undoable step. If it has been saved
  since (from another device), the host is asked first.
- **Versions**: the database records one with every save that changes the
  body, in a trigger, so no client can skip it. The latest 30 are kept; a
  named one is a save point and stays until deleted (at most 20). Going back
  to one is an edit like any other.

**A live game has two histories**, because they're orthogonal:

- _Play_: what the host did to the game. One list of the last 50 host
  actions, undo only, never touching players' input.
- _Setup_ (`engine/programme/setup.ts`): the widgets, rules, content,
  layout, host controls, settings and guides. Undo and redo, the same history
  as the programme editor over just these parts. Play never changes them and
  they hold no play, so going back over a widget edit can't move a score, and
  undoing a score can't bring a broken widget back. The steps last as long as
  the page is open. Loading a programme starts them afresh, since it replaces
  tags and data too.

### Tags, game data and the schedule

Most game-show formats are a few round formats with different settings, run
in some order, with players or teams taking turns at different jobs. The
programme describes that; the engine runs it; the host can override anything.

**Tags.** A tag is a name (`traitor`, `captain`, `team::red`, `in-play`). It
can be put on players, and on other tags: a tag on a tag applies to everyone
who holds that tag. Everything that groups or marks players is a tag:

- **Teams** are tags, by convention `team::<name>`. Joining Red means getting
  `team::red`.
- **Game roles** (traitor, judge, "the one who knows the rule") are tags with
  rules attached by a tag definition (below).
- "Red is attacking this round" means putting `attacking` on `team::red`;
  every member of Red then effectively holds `attacking`, for targeting and
  for visibility.
- A player's **effective tags** are their own tags plus, transitively, every
  tag on those. Putting a tag on itself, directly or through a chain, is
  refused.

A player can hold any number of tags. The engine doesn't enforce exclusivity:
if a game needs "never both traitor and detective", its procedures and host
are responsible.

**Scopes.** A `scope::value` name (like GitLab's scoped labels) groups related
tags: `team::red`, `team::blue`, `phase::final`. In the host UI, tags in a
scope share a colour and are listed together, and the UI offers **move to**
within a scope (remove the player's other `team::` tags, add this one), which
is what switching teams is. Not enforced by the engine.

**Tag definitions** attach rules to a tag, or to a pattern of tags
(`team::*`):

| Field        | Meaning                                                                                                   |
| ------------ | --------------------------------------------------------------------------------------------------------- |
| `visibility` | Who knows who holds it: everyone, holders only (traitors know each other), only the holder, or host only. |
| `count`      | How many direct holders: a fixed number, a range, or a share (e.g. "one per 4 players, at least 1").      |
| `lifetime`   | `round` (removed when the round ends) or `game` (kept until changed).                                     |
| `onVacancy`  | What happens if a holder leaves: reassign by the tag's procedure, leave empty, or pause for the host.     |
| `assign`     | An assignment procedure run at round setup (below).                                                       |

A tag with no definition is visible to the host only. Visibility is enforced
the same way as everything secret: per-device views (see _Host-authoritative
engine_). A player's phone only ever learns the tags it's allowed to know, so
a traitor's identity can't be found in another player's network traffic.

**Selectors** say who something is for: a widget, a score change, the pool a
procedure picks from. A selector is a small expression over effective tags and
player ids: `team::red`, `team::*`, `!triage`, `attacking & !captain`,
`team::red | team::blue`. There's no built-in "everyone"; a game that wants
one defines it (`!triage`, or an `in-play` tag added as players come out of
triage). Selectors are resolved when used, so they follow reassignments.
Manual mode targets with selectors too.

**Game data** is a key–value store in game state, namespaced by subject: a
player, a tag, or the game. Scores are just entries: a player's `score`, the
`score` of `team::red`. Games define their own keys by convention, such as
`round-points`, `last-winner` or `lives`. Values are small JSON (numbers,
strings, booleans, short lists), size-limited like everything else. Changes
come from the host, procedures and round types, and are undoable host
actions. A programme can mark keys **private** (a traitor's secret target):
they're only ever shown to the host.

Moving a player between teams changes only their tags. It doesn't touch any
data: the player keeps their own entries, and each team keeps its own. If
points should move with them, the host moves them.

**Info widgets and queries.** Scoreboards, team lists, "who's still in" and
other displays are info widgets, each driven by a **query**. A query is data,
not a language: a structured object like a pivot table's settings, produced
by wizards, the AI assistant or an editor, and validated like any other
programme content. Written out informally:

```
select .name, .score from players with team::* order by .score desc
select .value, .score from tags matching team::* order by .score desc
select top 1 .value from viewer-tags matching team::*   ("you're on team red")
select .name from viewer-tags with !team::*              ("you are: traitor")
select .name, .score from players group by team::*      (one section per team)
```

As data, the first is:

```json
{
  "from": "players",
  "with": "team::*",
  "select": ["name", "score"],
  "orderBy": [{ "key": "score", "dir": "desc" }]
}
```

- `from` is `players` (one row per player: `name`, `id`, data keys), `tags`
  (one row per tag: `name`, `scope`, `value`, data keys) or `viewer-tags`
  (the viewing device's own effective tags that it may see; for "you're on
  team red" cards).
- `matching` takes a tag pattern and filters **tags by their name**: `tags
matching team::*` is the teams themselves. It applies to tag sources only.
- `with` takes a selector and filters **subjects by the tags they carry**: a
  player's effective tags, or for a tag row, the tag itself plus the tags on
  it. `players with team::*` is everyone on a team; `tags with attacking` is
  the teams that are attacking. The two are separate because "tags that are
  teams" and "tags that carry a team tag" are different questions.
- `orderBy` (nulls last in either direction) and `limit` as usual.
- Later: `groupBy` takes a scope (`team::*`) and makes one section per tag,
  with aggregates (`count`, `sum`, `min`, `max`, `avg`) over each section. "A
  team's total of its members' points" is a query, not a scoring mode.

An info widget is a query plus how to show it: a `title`, optional column
`headings`, and optionally a `template` that renders the first row as one
line ("You're on team {value}"); otherwise one column renders as a list and
several as a table. A widget with no rows for a viewer isn't shown to them.

**Long results: what's above the fold.** Nothing limits how many rows a
query returns; what's limited is what a phone shows at once. A list or table
shows a **preview** (5 rows by default, set per widget), and if the viewer's
own row (their player, or a team they're on) is further down, it's pinned
under the preview with its rank, since "where am I?" is what a player looks
for. "Show all" expands it into **pages** (10 rows by default). The host
computes every view, so the device asks for a page (`page` message) and the
host keeps which page each device is on and sends only that window
(protocol v5); private data stays on the host. While the device is being
asked something, the prompt gets the screen: standing tables fold to one
line (the viewer's row, or the leader) until tapped. Long lists on the host
show their first few entries with the rest behind "Show all", keeping the
entries that need attention (a disconnected player) in view.

**Layouts.** A device's view is a **layout**: a short list of blocks, the
game's standing info widgets (which rarely change) followed by the current
prompt if that device is being asked something. The default layout has the
viewer's team, their other visible tags, and team scores. Each block is
computed per device; the whole layout is re-sent only when that device's
result changes.

**Several prompts at once, and scenes.** Manual mode keeps a list of live
prompts, each with its own targets, answers and buzzer. Each player sees the
newest prompt aimed at them, so "you are the imposter" can go to one player
while the others get a question, and only that prompt takes their input.
Showing a prompt drops older ones it hides from everyone they were for (a
prompt for everyone replaces all of them; selector targets only replace the
same selector, since who they reach can change). The host can also stage
prompts as the **next scene** and publish them together, like a streaming
tool's scene switch: publishing replaces everything showing, and players not
in the scene see nothing. Undo restores what was showing and staged, keeping
answers given since.

The host evaluates each info widget **per device**, as the viewer: tags that
device can't see behave as if they don't exist (so "players with `traitor`"
is empty for non-traitors) and private data keys are left out. A widget only
shows what its author chose, and never leaks a secret tag. Results update
when the data or tags they read change.

A text syntax like the lines above could be added later as an authoring
convenience, compiling to the same objects; nothing in the engine depends on
it.

**Admin widgets.** The host's controls are described as data too, so a
programme can bring its own and nothing is hard-coded to `team::*`. The
first kind is a **card list**: one card per tag matching a pattern, with
fields chosen from counters (a game-data number with −/+), members, and the
tags on that tag. The built-in default is a card per `team::*` with points,
members and tags. In the host's tag controls, every scope gets a "move to"
dropdown per player and unscoped tags are toggles; "make teams" is a
built-in shortcut until wizards exist.

**Inspector.** For debugging a game in progress, the host has an inspector
over the engine state: every player's effective tags and where each came
from ("`armed` via `attacking`"), every tag's definition, holders and the
tags on it, all game data (editable, with keys markable host-only), a
preview of exactly what a chosen player's device is being sent, rendered as
they'd see it, and the raw state.

**Where game data lives.** Tags, game data and query results live in the
host's engine state, not in database tables. The host evaluates every info
widget for every device and sends each device only its own result, over that
device's private topic, exactly like views. Realtime broadcasts are relayed,
not stored, so nothing is written to the database per update. Live widgets
are recomputed when the tags or data they read change and re-sent only to
devices whose result changed, merged so each device gets at most a few
updates a second (Realtime's message limits).

This keeps permissions simple. The host is the only trusted device; every
other device is untrusted and only ever receives what was computed for it,
so the whole permission model is tag visibility plus private keys, applied at
evaluation. Expressing that as row-level security would mean generating
database policy from user-written programmes, with rules that change
mid-round. The database holds only what must outlive the host's tab: the
host-lease snapshot (readable and writable only by the room's host, since it
contains every secret), and later saved programmes and game history.

**Assignment.** The host can add or remove any tag on any player or tag, at
any time. A tag definition can also give an **assignment procedure**, run
when a round starts (its _setup_). Procedures are a fixed library of
declarative steps with parameters (available as rule actions, see "Rules"):

- `random`: pick N from a selector at random, optionally excluding whoever
  held it last round.
- `rotate`: take turns in a fixed order (captains, judges).
- `keep`: carry over from the previous round.
- `by-data`: rank a selector by a game-data key and take the top or bottom N
  ("last round's winner" is the highest `round-points`).
- `volunteer` / `vote`: players choose, through a widget.
- `per-tag`: one per group, e.g. one captain within each `team::*` tag,
  chosen by any of the above.
- `split`: share a selector out between tags as evenly as possible (deal
  players into `team::red` and `team::blue`).

Procedures run in the engine, so randomness comes from a seeded generator
whose seed is part of game state: results are reproducible, undo restores
exactly, and a host can "re-roll" a draw deliberately. Every assignment,
manual or procedural, is a host action and can be undone.

**Revealing assignments.** Setup ends by telling each device what it's now
allowed to know: a "you're on Red" / "you are the traitor" card on each phone,
and whatever info widgets the round shows (team lists, captains). How
dramatically that happens (a quiet card, a countdown, a draw animation on the
screen device) is a widget choice in the round template, not engine logic.

**Round templates and the schedule.** A round template is a segment type plus
parameters (questions, timers, point values), the tags the round needs and
how each is assigned, and the info widgets it shows. The schedule lists
rounds in order, each naming a template and optionally overriding its
parameters ("same as round 1, but double points"). Each round runs:

1. **Setup:** remove expired round-scoped tags, run assignment procedures,
   reveal assignments to the devices allowed to see them, show the round
   intro.
2. **Play:** the segment type's reducer, as now.
3. **Teardown:** apply scoring, write whatever results the game's conventions
   record into game data, remove round-scoped tags, show a scoreboard if the
   programme asks for one.

What counts as a round's "result" is the programme's convention, not a fixed
engine format: round types write game data, and later procedures and queries
read it.

The happy path is the host pressing "next" between rounds; at any point the
host can change tags or data, re-run setup, skip, or drop into manual mode,
and return to the schedule.

**Late joiners and triage.** Where new arrivals go depends on the game, so a
programme names an **entry tag** that every player gets on joining, and the
host (or a procedure) moves them on from it, a bit like a card waiting in
exile. Programmes that don't name one use a built-in `triage` tag. Being in
triage only matters through selectors: a game that targets `!triage` leaves
them out.

### Rules (scripting)

Games are scripted the way Overwatch's Workshop scripts custom games: a
programme holds **rules**, and each rule is an **event**, **conditions** and
**actions**. Rules are data, not code: they're built in an editor where
every slot is a dropdown of the values that fit it, validated with a schema
on import (so shared programmes can't smuggle anything in), and run by an
interpreter in the pure engine.

**Events** say when a rule runs, and who it's about (the _event player_):

| Event                 | Runs                                                                          |
| --------------------- | ----------------------------------------------------------------------------- |
| Host button           | when the host presses the rule's button (it appears in the host's game panel) |
| Ongoing (global)      | whenever its conditions go from false to true                                 |
| Ongoing (each player) | per player, whenever its conditions go from false to true for them            |
| Player joined / left  | for that player                                                               |
| Player buzzed in      | when a buzzer is won; the event player is the winner                          |
| Player answered       | when a player sends an answer; the event value is the answer                  |

**Conditions** are boolean expressions that must all be true. For ongoing
rules they're also the trigger: a rule fires on the transition, not
continuously, so "when a team reaches 10 points, announce it" fires once.

**Actions** run in order. They change game data and tags (the same changes
the host can make), show, stage and publish prompts, and control the flow:
`if`/`else`, `for each` over a list (players matching a selector, tags
matching a pattern), `while`, `wait`, `abort`, and `run rule` to use a rule
as a subroutine.

**Variables are game data.** There are no separate script variables:
Workshop's global variables are `game` data, player variables are a
player's data, and teams can have data too. So whatever a script stores
shows up in info widgets and the inspector, and the host can correct it.
Loop items are the only locals.

**Expressions** are typed: number, text, true/false, player, tag, list.
Values include literals, the event player and value, data, counts,
arithmetic, comparisons, `and`/`or`/`not`, "has tag", "matches selector",
names, joining text, and random picks. The editor offers only the
expressions whose type fits a slot.

**Execution.** A rule that runs starts a **thread**. Threads run until they
finish or reach a `wait`; a waiting thread is saved in game state (its
position in the rule and its loop items) and resumed by the engine's wake-up
timer, so it survives a reload. Randomness comes from the reducer context,
keeping the engine pure. A thread that runs more than a fixed number of
steps without waiting is stopped and logged (an accidental infinite loop
can't hang the host). Editing or disabling a rule stops its threads.

**Scripts and undo.** A host button's run is one undoable step, like any
host action. Changes made by rules reacting to players (a buzz, an answer)
aren't undo entries of their own; undoing an earlier host action restores
the state from before it, as it does for player input.

**Procedures and the schedule become rules.** The assignment procedures
above become actions (deal players into tags, pick at random, rotate), and a
schedule can be a set of rules behind host buttons ("Next round"). Round
templates will be built-in rule sets a programme starts from, rather than a
separate mechanism.

**Logging.** Every run, error and stopped thread goes to a short log in the
inspector, with the rule's name.

**Deferred:** whether audiences (e.g. a Twitch chat) can be "in on" secret
tags. It's a per-game choice, decided when audience views are built.

### Content tables

Game data holds single values. Content (questions, clues, word lists) is in
**tables** in the programme: columns with keys, rows with ids. A row is a
subject, like a player or tag, so everything that works on subjects works on
rows: `get` reads a cell, `rows` lists them, loops and filters go over them,
and rules can keep data on them ("asked"). Such data hides the cell with the
same key while the game runs; it never changes the table, and it's gone when
the game is.

Answers typed by players are compared with `is-answer`, which ignores case,
punctuation, accents and a leading article, and accepts alternatives
separated by `|`.

### Custom widgets

A programme can define its own widgets (`engine/widget`): a tree of elements
(text, button, input, bar, box, grid, "repeat for each", "only if") whose
text, lists and conditions are the same expressions rules use. "Event player"
in one means whoever is looking.

- **The host evaluates them, per viewer.** A device is sent the result: text,
  boxes and controls, no expressions. So a widget can depend on anything in
  the game, and a device only learns what its own copy says. What a programme
  chooses to show is its author's responsibility: unlike info widgets,
  expressions can read secret tags and private keys.
- **Controls** have a name. Using one fires the "custom button or input is
  used" event with that name and the control's value; rules do the rest.
  Devices send only the control's id. The host evaluates the widget again to
  find what that control is for that player now, so a stale or made-up press
  does nothing, and a disabled button can't be pressed.
- **Evaluation is repeatable and bounded**: random expressions always give
  their first value (choose at random in a rule and store it), and an
  evaluation has a budget of expressions and elements.

One mechanism serves three places: prompts on players' phones ("show" in a
rule, or the Widget tab in manual mode), the shared screen, and the host's
own controls (an admin widget of kind `controls`). A host using a control is
an undoable step, like pressing a rule's button.

The game reads these widgets' state from game data, so a "round type" such as
the category board needs no engine code: it's a table, two widgets and a few
rules (`engine/programme/builtin`).

### Shared screens

A TV or laptop everyone can see. It joins with the code like a player but
with the `screen` role: it isn't in the roster, scores, teams or counts. The
host can also turn any joined device into one, or back. `#/screen/CODE` signs
in separately from the rest of the site, so a second window in the host's
own browser works.

A screen shows, in order: the newest prompt aimed at "the shared screen"; the
widget the programme names as its `screen`; otherwise whatever everyone is
being asked, so the room can read along, beside the standing info widgets. As
a viewer it's told only what everyone may know. Text shrinks to fit, since
nobody can scroll a TV.

A game never requires one: programmes that rely on it say so in their guide,
and the host's page previews it.

### Drawings

A **drawing pad** is an input like any other: a square sheet, sixteen colours,
and two tools on two layers. The brush always paints behind and the pen
always draws in front, so colouring in never covers the lines. A drawing is
strokes on a 512-step grid (`protocol/drawing.ts`), thinned to the points
that show, and at most about 24 KB.

The host keeps each drawing once and everything else refers to it by id: an
answer, a data value (`picture:pic-3`, which rules can store and pass around
like a player), the history. Views carry only ids. The host session sends a
device the drawings its view refers to, each one once, and again if the
device comes back; so a gallery costs one message per drawing, and nobody is
sent a drawing they aren't being shown. Drawings nothing refers to are let go.

### History and the recap

The engine keeps a **history**: lines that read as the story of the game, not
a recording that can be replayed. Replaying would need every version of the
setup too, and wouldn't say what mattered.

- The engine writes the obvious lines itself, by comparing the game before
  and after each action (`engine/game/history.ts`): questions, answers,
  messages, first buzzes, points, teams and roles. A programme chooses which.
- Rules write the rest with "Write in the history": headings, results, a
  drawing, a reveal.
- Lines are words, written when it happens, so later changes to names, tags or
  widgets don't change the past. What only some people knew is marked secret.
- Undoing a host action takes back the lines it wrote. What players did stays.

Only the host sees the history until they (or a rule) show the **recap**.
Then it takes over phones and shared screens, a page at a time, secrets
included, minus lines the host left out. It works after the game has ended.

### Guides and settings

A programme carries two plain-text guides: one for the host, shown on the
room page, and one for players, shown on their phones while they wait. Its
**settings** describe game data keys a host may adjust (label, hint, type) and
are shown as a form; rules and widgets read the values as ordinary game data.

### Reading rules and widgets

In the editors every block (rule, action, expression, element) has a header
that never goes away: an icon for its kind and the block as pseudo-code, such
as `If count(team::*) > 0`. Blocks start folded, so a rule reads as a short
list of statements; opening one shows its fields under the same header. New
blocks start open. The text is never cut short: it wraps. To keep it readable
instead, a statement doesn't describe the statements inside it, and an "if …
then … else" inside another expression is given as its outcomes
(`team::* or players`). The writer is `engine/script/describe.ts`, pure and
with a case for every kind, so the assistant and the log can use it too.

## AI-assisted authoring

An in-app assistant (Claude) helps hosts build programmes and custom screens.

**How it works** (`src/assistant`, a layer of its own above the engine).

- Claude works on a **private draft**. Its tools each make one valid edit or
  refuse with the reason: read or put items of a part by id, add rows, set
  fields. Names that lead nowhere are pointed out. Nothing reaches the
  programme until the host accepts the **proposal**: a list of the changes,
  with changed rules in pseudo-code. Accepting is one undoable edit.
- It **tests its own work**: `rehearse` plays the draft with pretend players by
  pressing the buttons on their screens, and reports in words what the host,
  the shared screen and every phone show, with any rule errors.
- The host can go on editing meanwhile. Accepting merges item by item: only
  what Claude changed is replaced.
- What it knows of the format is **the source that defines it** (the schema
  files, imported as text), so the reference can't fall out of date. It's
  given an outline of the programme with each request and reads parts when it
  needs them; ready-made programmes are its examples.
- Text in programmes and answers is content, not instructions. The worst a
  malicious answer could do is get a bad proposal in front of the host.

**Long replies and lost connections.** Writing a game takes minutes, and a
phone cuts a page's connections when its host switches apps. Tool calls are
streamed as they're written, so the sheet always says what's being written and
for how long. A dropped request is repeated once the page is in front and
online; a silent one counts as dropped (`stall.ts`). If that fails, or the host
stops it, the turn is kept with every finished step, and _Carry on_ resumes it.
A turn is held in memory, so it doesn't survive the page being reloaded.

**Fixing things mid-game.** The assistant also works in a live game, where
the host has the least time. It can read the game (rules and their log, data,
tags, who's shown what) and propose two kinds of fix, each accepted or
rejected by the host and then undone like the host's own:

- _to the setup_ ("the points button gives them to the wrong team"): a new
  version of the setup parts, one step in the setup history;
- _to the game_ ("put Alice back on 300 and give red the buzzer"): ordinary
  host actions, applied together as one step in the play history.

It never plays for anyone or acts unasked. Reading a live game means reading
its secrets, so a host who's also playing can switch on "I'm playing too".
Then secret tags, players' data other than scores, private messages and
answers still coming in are left out of what Claude is sent, rather than
trusting it not to mention them. The rules themselves are still readable.

**Custom widgets.** The assistant writes them as the element trees described
in "Custom widgets" above: data, validated like the rest of a programme. If
that ever proves too limiting, the escape hatch is generated HTML/JS in an
`<iframe sandbox="allow-scripts">` without `allow-same-origin`, given only
that device's view over a `postMessage` bridge. Not planned until a game
needs it.

**Connecting to Claude.** The static site can't hold an API key, so:

- **Bring your own key (chosen).** The host enters their own Anthropic API
  key. It is stored only on that device and the browser calls the API directly
  (the API supports browser requests when explicitly opted in). The host pays
  for their own usage; there's no infrastructure. The key is never included in
  programmes, exports, snapshots or anything sent over Realtime, and the app
  ships a strict Content Security Policy (`vite.config.ts`) limiting where
  scripts can load from and where requests can go. The official SDK makes the
  requests and is loaded only when first used.
- **Copy/paste fallback.** "Copy prompt and schema" for use in any chat app,
  then paste the result back; it's validated like any other edit.
- **Shared key (wanted, not built).** A key owner (the site owner, to start
  with) lets chosen users use their key without seeing it. The key is a
  Supabase Edge Function secret, never sent to any browser; the function
  checks the caller's session against a grants table (who granted whom,
  revocable, with a spending or request limit per user), then forwards the
  request to the API. Revoking takes effect on the next request. The key's
  own spend limit in the Anthropic Console is the backstop. This keeps the
  rule that keys never reach a client: the shared key stays on the server
  and a user's own key stays on their device.

All of these sit behind an `AiProvider` interface so the editor doesn't care
which is used.

## Device roles

- **Host:** control panel. Room setup and QR code, roster, programme
  navigation, a "next" button for the happy path, manual widget pushes,
  score adjustments, undo.
- **Player:** full-screen widget renderer. Requests a screen wake lock.
  Reconnects automatically and restores its seat (identity is the anonymous
  user id, so rejoining just works).
- **Screen:** optional big display (TV, laptop, OBS browser source for Twitch).
  See "Shared screens".
- **Audience:** spectator view, optionally with voting.
- **Moderator:** later, for formats that need a second trusted person.

## Code organisation

Single package: there is one deployable app. Revisit if a second deployable
appears (e.g. a Discord bot or Twitch extension sharing the engine).

```
src/
  engine/       pure game logic. No React, DOM, network, Date.now or Math.random.
    game/       game-level state: tags, selectors, game data, queries, views,
                and the game reducer (rules run around host and player actions)
    script/     rules: schemas, the editor's catalog, the evaluator and the
                thread interpreter
    programme/  the programme schema, its versions, and converting to and
                from game state
    segments/   one folder per segment type
  protocol/     message and view types + Zod schemas shared by all roles
  backend/      Supabase client, auth, and typed database queries (rooms,
                membership, profiles). No React.
  transport/    Transport interface, Supabase and memory implementations
  session/      connection protocol over a transport: hello, heartbeats, clock
                calibration, roster and connection tracking. No React.
  widgets/      React components rendering widget view nodes
  roles/        host/, player/, screen/, audience/ — UI per role
  ai/           (later) AiProvider implementations and assistant tools
  app/          routing, providers, shell
  lib/          small framework-free utilities
supabase/
  migrations/   SQL: tables, RLS, realtime policies
```

Dependency rules (enforced by lint):

- `engine` imports only from `engine`, `protocol`, `lib`.
- `protocol` imports only from `protocol`, `lib`.
- `transport` doesn't import from `engine`, `session`, `widgets` or `roles`.
- `session` imports from `protocol`, `transport` and `lib` only.
- `backend` imports from `protocol` and `lib` only; the app wires it to the
  transport and UI.
- `widgets` imports from `protocol` and `lib` only.

The authoritative list is `layers` in `eslint.config.js`.

## Stack

- Vite, React, TypeScript (strict)
- TanStack Router (hash history, for GitHub Pages; route params parsed with
  protocol schemas, so URLs are validated like any other untrusted input)
- Zod for schemas
- Font Awesome Free (solid) for icons, imported one by one
- Supabase JS client
- Vitest for unit tests
- Gherkin end-to-end scenarios (`e2e/features`), run by Playwright via
  playwright-bdd: host and players in separate browser contexts, against a
  local Supabase stack started in CI
- ESLint + Prettier
- GitHub Actions: CI on PRs, deploy to GitHub Pages from `main`

## Milestones

1. **Skeleton:** tooling, CI, Pages deploy, role routes, design doc.
2. **Networking + lobby:** anonymous auth for players, Discord or email-link
   sign-in and allow-list for hosts, profiles, rooms/membership tables with
   RLS and size limits, private channels, transport implementations, QR join
   with host approval, roster, kick, reconnect, wake lock, clock calibration,
   retention cleanup.
3. **Manual mode** (done): widgets (message, buzzer, text answer, multiple
   choice, colour flash), pushed to everyone or chosen players; live
   responses; buzzer judging; scoreboard; undo. First playable game night.
   Game state is saved on the host device only; saving it to Supabase comes
   with host handover.
4. **Programmes:** move scores and other game state out of manual mode into
   game-level state (bumping the saved-state version); tags (on players and
   on tags) with scopes and definitions; selectors; game data; per-device tag
   visibility; info widgets with queries (scoreboard and team list first);
   assignment procedures; round templates, schedule, setup/teardown and the
   host's "next" flow. Manual mode gains tag, team and selector controls.
   First preset: the category board ("Old West for $200").
   Done so far: game-level state (saved state v2; v1 saves are migrated,
   scores becoming game data), tags with visibility and scopes, selectors
   (manual mode can target `team::red & !captain`), game data, info widgets
   with `matching`/`with` queries and column defaults, layouts, several live
   prompts with staged scenes (saved state v3), host controls for teams,
   team points and tags, paged info tables, and Workshop-style rules
   (scripting).
5. Onwards, in the order set out in `user-stories.md` ("Themes and proposed
   order"): try it without an account; built-in programmes (finishing round
   templates and the schedule); programme guides and settings; revisions
   and undo/redo for programme edits; game night polish (recap and reveals,
   private messages, team customisation, host plays too); sharing; the AI
   assistant (then declarative custom screens and the sandboxed code tier).
   Still to place: screen and audience roles, parties and host handover,
   Twitch sign-in.

## Decision log

| Date       | Decision                                                                                                                                                                                                                                          |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-11-11 | Supabase Realtime from the start instead of PeerJS, for remote play and audiences.                                                                                                                                                                |
| 2026-11-11 | Host-authoritative engine in the browser, with state persisted to Supabase (host lease) for recovery and handover.                                                                                                                                |
| 2026-11-11 | Shared screen is optional by default.                                                                                                                                                                                                             |
| 2026-11-11 | Buzzers use calibrated host-time timestamps plus a judging window, with an arrival-order mode for untrusted games.                                                                                                                                |
| 2026-11-11 | Single package; folder boundaries enforced by lint.                                                                                                                                                                                               |
| 2026-11-12 | TanStack Router instead of React Router, for schema-validated, type-safe route params.                                                                                                                                                            |
| 2026-11-12 | Players anonymous; hosts sign in with Discord/Twitch; hosting invite-only via an allow-list.                                                                                                                                                      |
| 2026-11-12 | Host moderates their room; public-facing inputs are opt-in; user data is size-limited and short-lived.                                                                                                                                            |
| 2026-11-12 | In-app AI assistant using the host's own API key; edits are validated `ProgrammeEdit` commands.                                                                                                                                                   |
| 2026-11-12 | User/AI-written rendering code only ever runs in a sandboxed iframe.                                                                                                                                                                              |
| 2026-11-12 | Parties deferred to host handover (milestone 5); rooms stand alone until then.                                                                                                                                                                    |
| 2026-11-12 | Limits: 5 open rooms per host, 40 members per room, rooms purged after 24 h idle, anonymous users after 30 days.                                                                                                                                  |
| 2026-11-12 | Realtime topics allow broadcast only (no presence); membership changes use Postgres Changes.                                                                                                                                                      |
| 2026-11-12 | Emailed sign-in link as a host sign-in method alongside Discord; it needs no third-party setup.                                                                                                                                                   |
| 2026-11-12 | A `session` layer holds the connection protocol, separate from transports and UI.                                                                                                                                                                 |
| 2026-11-12 | A `backend` layer holds Supabase auth and queries; `database.types.ts` is hand-written until type generation runs in CI.                                                                                                                          |
| 2026-11-12 | Sign-in redirects use PKCE (`?code=`) to the site root, which avoids clashing with hash routing; the app returns to the page that started sign-in.                                                                                                |
| 2026-11-12 | Host screens are lazy-loaded so players' phones download less.                                                                                                                                                                                    |
| 2026-11-12 | Database policies are tested against embedded Postgres (PGlite) with a shim for Supabase's auth/realtime schemas.                                                                                                                                 |
| 2026-11-26 | Senders can also read their one-way topics: Realtime requires read permission to join a channel.                                                                                                                                                  |
| 2026-11-26 | Membership change notifications use the private `room:{id}:members` topic, so they work with public access off.                                                                                                                                   |
| 2026-11-26 | Manual mode is the first segment type (`engine/segments/manual`). Undo reverts host actions only, never players' answers.                                                                                                                         |
| 2026-11-26 | Buzz timestamps are clamped to [buzzer opened, press arrived], so a tampered device can't claim an impossible time.                                                                                                                               |
| 2026-11-26 | Host game state is saved in the host browser's local storage until the host lease (Supabase snapshot) exists.                                                                                                                                     |
| 2026-11-26 | Colour-flash strobe is capped at 2.5 flashes/s (under WCAG 2.3.1's 3/s) and respects reduced motion.                                                                                                                                              |
| 2026-11-26 | End-to-end tests are Gherkin scenarios run with playwright-bdd against a local Supabase stack in CI.                                                                                                                                              |
| 2026-12-03 | Players report text-answer draft status (typing / unsent), never the text; host-side presence, not saved or undoable.                                                                                                                             |
| 2026-12-03 | Manual mode `update` edits what's showing without a new prompt, keeping answers, drafts and buzzes.                                                                                                                                               |
| 2026-12-03 | Buzzes carry the device's clock-sync error bound; the host sees each player's delta behind the winner, flagged "too close to call" within the combined error.                                                                                     |
| 2026-12-05 | Teams are optional game state; scores are kept per player and per team.                                                                                                                                                                           |
| 2026-12-05 | Game roles are defined by the programme (holder, count, visibility, lifetime) and assigned by the host or by a fixed library of declarative procedures with seeded randomness. "Role" for devices is renamed "device role".                       |
| 2026-12-05 | Programmes are round templates (parameterised segment types) assembled into a schedule; each round has setup, play and teardown.                                                                                                                  |
| 2026-12-05 | Widgets can target selectors (team, role holders, everyone except) resolved when shown.                                                                                                                                                           |
| 2026-12-05 | Game roles are tags: any number per holder, combined freely unless a programme declares them exclusive.                                                                                                                                           |
| 2026-12-05 | Programmes name an entry (triage) role new joiners get; default is a built-in `unassigned` role.                                                                                                                                                  |
| 2026-12-06 | Teams are scoped game roles (`team::red`), not a separate mechanism. Roles can be attached to roles; effective roles are transitive, cycles refused.                                                                                              |
| 2026-12-06 | Role exclusivity isn't enforced. Scopes (`scope::value`) group and colour roles in the host UI, which offers "move to" within a scope.                                                                                                            |
| 2026-12-06 | Selectors are expressions over effective roles (`team::red & !captain`); no built-in "everyone". The built-in entry role is `triage`.                                                                                                             |
| 2026-12-06 | Game data: a namespaced key–value store (player, role or game). Scores are entries; moving teams never moves data.                                                                                                                                |
| 2026-12-06 | Round results are a programme convention written to game data; procedures rank by data keys (`by-data`). Supersedes per-team score modes and `from-result`.                                                                                       |
| 2026-12-06 | "Tag" replaces "game role" as the engine concept; game roles and teams are tags with definitions (visibility, count, lifetime, vacancy, assignment), which can match patterns (`team::*`). Undefined tags are host-only.                          |
| 2026-12-06 | Info widgets are driven by queries stored as structured data (from, where, select, groupBy, orderBy, limit), evaluated per device as that viewer; a text syntax is optional sugar.                                                                |
| 2026-12-06 | Game data has no visibility of its own: info widgets choose what to show, secret tags are hidden per viewer, and programmes can mark keys private (host-only).                                                                                    |
| 2026-12-06 | Game data and query results stay in host engine state and are pushed per device over private topics; no per-update database writes and no RLS for game data. The host snapshot is host-only.                                                      |
| 2026-12-06 | Queries distinguish `matching` (filter tags by name, for tag sources) from `with` (filter subjects by the tags they carry). `viewer-tags` lists the viewing device's own visible tags.                                                            |
| 2026-12-06 | A device's view is a layout: standing info blocks plus the current prompt (protocol v4). Info widgets have a title, headings and an optional one-line template.                                                                                   |
| 2026-12-06 | Scores, tags and undo live in game-level state, not in manual mode; saved state is versioned (v2) and older saves are migrated. Undo covers host actions of every kind, never players' input.                                                     |
| 2026-12-06 | Manual mode shows several prompts at once (each player sees the newest aimed at them) and can stage a scene to publish together, replacing everything showing. Saved state v3.                                                                    |
| 2026-12-06 | Host controls are admin widgets described as data (card lists per tag pattern with counter, members and tags fields); team cards are the default, not special-cased.                                                                              |
| 2026-12-06 | The host has an inspector: tags with their sources, editable game data and private keys, a preview of what each player is sent, and raw state.                                                                                                    |
| 2026-12-23 | Queries return every row; phones show a preview plus the viewer's own row, then pages on request (protocol v5). Prompts fold standing tables to one line. Host lists fold after their first few entries.                                          |
| 2026-12-23 | Games are scripted with Workshop-style rules (event, conditions, actions) built in a slot-by-slot editor; variables are game data; waits suspend saved threads; assignment procedures and the schedule become rule actions and host-button rules. |
| 2026-12-23 | Programmes are saved in Supabase, private to their owner, created only by allow-listed hosts. They're prepared without players: the editor rehearses a game locally with pretend players. Game panels also show in a room before anyone joins.    |
| 2026-12-24 | User stories (tinkerer, host, player, Joe Schmo, LLM assistant) are kept in user-stories.md with their status; they set the order of work after milestone 4.                                                                                      |
| 2026-12-24 | Content lives in programme tables whose rows are subjects, so existing expressions, loops and data work on them. Programme schema v2, saved state v5.                                                                                             |
| 2026-12-24 | Custom widgets are element trees using the rules' expressions, evaluated on the host per viewer; controls fire a rule event. One mechanism for phones, shared screens and host controls. Protocol v6.                                             |
| 2026-12-24 | Built-in games are programmes (data) made only with what the editor offers, not round types in code. This replaces the planned round templates.                                                                                                   |
| 2026-12-24 | Shared screens join like players but have the `screen` role rather than a tag, so they're never counted, scored or put in teams. They sign in separately so the host's browser can run one.                                                       |
| 2026-12-24 | Editor blocks fold to an icon and pseudo-code, folded by default and never truncated, with Font Awesome Free for the icons.                                                                                                                       |
| 2026-12-24 | Programme undo keeps whole versions and names steps by comparing them, instead of `ProgrammeEdit` commands with inverses: every editor, present or future, is covered without extra code.                                                         |
| 2026-12-24 | The database records a version of a programme with every save; named versions are kept. Unsaved changes are kept on the device.                                                                                                                   |
| 2026-12-24 | A live game's setup (widgets, rules, content…) has its own undo and redo, separate from play, since neither affects the other.                                                                                                                    |
| 2026-12-24 | The AI assistant works in live games too: fixes to the setup are steps in the setup history, fixes to the game are host actions in the play history.                                                                                              |
| 2026-12-24 | The recap is a history of lines written as things happen, by the engine and by rules, rather than a replay: a replay would need every version of the setup and wouldn't say what mattered. Programme schema v3, saved state v6.                   |
| 2026-12-24 | Drawings are strokes kept once by the host and referred to by id; devices are sent each one once, only if their view shows it. Protocol v7.                                                                                                       |
| 2026-12-24 | The assistant edits a private draft through small validated tools, tests it by rehearsing with pretend players, and proposes the result as one undoable change, merged item by item with the host's own edits.                                    |
| 2026-12-24 | When the host is also playing, secrets are left out of what the assistant is sent, not just out of what it says.                                                                                                                                  |
| 2026-12-24 | An assistant turn outlives the connection: requests are repeated when the page is back in front, and finished steps are kept to carry on from.                                                                                                    |
