# User stories

Who Game Train is for and what they need from it, with where the app stands
on each. The design (`design.md`) says how; this says for whom and why. Keep
the status columns current as work lands.

Status: **Done**, **Partly** (what's missing is noted), **Not yet**.

## Tinkerer

_I want to explore the engine on my own to discover its capabilities._

| Story                                                                                                             | Status  | Notes                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------- |
| Create and test a programme                                                                                       | Done    | Programme editor with rehearsal. Needs a signed-in, allow-listed host account (see "Try it without an account").       |
| Implement my specific game mode                                                                                   | Partly  | Rules cover a lot. Missing: round templates and a schedule, a layout editor for player screens, more widgets.          |
| Revise and edit the programmes I create                                                                           | Done    |                                                                                                                        |
| Have multiple game programmes                                                                                     | Done    | Up to 100 per host.                                                                                                    |
| Share the game modes I've created with friends and the public                                                     | Partly  | Download and import a file. Missing: share links and a public gallery (which needs terms of use and moderation).       |
| Read documentation to see how things work                                                                         | Not yet | Needs a user guide and a rules reference, generated from the editor's catalog so it can't drift.                       |
| Snapshots or save points, and a robust undo/redo while I'm working                                                | Partly  | Game undo (no redo); rules are edited as a draft. Missing: programme revisions (save points), undo/redo for all edits. |
| Attach documentation for hosts and players, and a custom configuration interface so hosts can tweak things easily | Not yet | Programme guides (host and player) and programme settings: typed options shown to the host as a simple form.           |
| Add mock players to help me test, and view and control their screens                                              | Done    | Pretend players in the programme editor's rehearsal, with phones you can tap. Missing: pretend players in a live room. |
| Have a programme create and control mock players (bots that play a part, or fill a team)                          | Not yet | Rules that add pretend players and act for them (buzz, answer, pick).                                                  |

## Host

_I want to host and play games with my friends._

| Story                                                                                                         | Status  | Notes                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Easily start a game mode of my choosing                                                                       | Partly  | Start from one of my programmes. Missing: built-in programmes.                                                                            |
| Have the final say in the current game state                                                                  | Done    | Host-authoritative, editable data and tags, undo. Could add "pause rules".                                                                |
| Communicate with players in real life and through the app when the game needs secrets                         | Done    | Messages to chosen players or tags ("you are the imposter"), and secret tags. Chat isn't needed; rules and custom widgets could build it. |
| Take part in the game sometimes, especially games that run themselves, without losing the ability to override | Not yet | The host as a player on a second device, with the host screen hiding secrets until asked ("blind host").                                  |
| Fast, efficient interactions so I can focus on the game                                                       | Partly  | Rule buttons, scenes. Missing: keyboard shortcuts, a host screen that leads with what's happening now.                                    |

## Player

_I want to take part in this group activity even though I've never seen this app before._

| Story                                                                                                                                      | Status  | Notes                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ------- | --------------------------------------------------------------------------------------------- |
| Get clear instructions on what to do                                                                                                       | Partly  | Whatever the host shows. Missing: the programme's player guide on joining, and "how to play". |
| Not have to tinker with the app more than necessary to play                                                                                | Done    | Scan, name, play.                                                                             |
| Personalise how I appear (name, image), and as team captain my team's name, colours and image, where the host or programme allows          | Partly  | Name and emoji avatar. Missing: captains customising their team.                              |
| Review the game's statistics at the end: scores, interesting answers, things that were hidden from me ("who was the imposter in round 2?") | Not yet | Needs a game history (events) and an end-of-game recap that reveals secrets.                  |

## Joe Schmo

_I want to play or host a game, but I don't want to get caught up in the details._

| Story                                                                                        | Status  | Notes                                                                                        |
| -------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------- |
| Host a well-known game type (quiz night, Price is Right, Jeopardy-style) without building it | Not yet | Built-in programmes with descriptions, started in a couple of taps.                          |
| The app "just works" the way I'd expect                                                      | Partly  | Ongoing. Test with people who haven't seen it.                                               |
| Not too many options; good defaults                                                          | Partly  | Advanced panels are collapsed. Programme settings would give each game a small, simple form. |
| Use an AI to help make complex changes to a programme                                        | Not yet | Bring-your-own-key assistant (design: "AI-assisted authoring").                              |
| Vibe-code programmes from scratch when nothing does what I want                              | Not yet | Same assistant, starting from a description.                                                 |

## Integrated LLM assistant

_I want to help users achieve their goals by acting on their behalf._

| Story                                                                                    | Status  | Notes                                                                                                                  |
| ---------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------- |
| Documentation about the app to reference when answering questions or fulfilling requests | Not yet | The same generated reference as the user guide, in a form for tools.                                                   |
| An easy API that doesn't muddy my context                                                | Not yet | `ProgrammeEdit` commands as tools; read the programme as summaries and look up details on demand, not as one big JSON. |
| Keep track of the user's requests so I don't forget earlier ones                         | Not yet | Notes attached to a programme: what was asked, what's done.                                                            |
| Descriptions of pre-made programmes, to suggest one or start from it                     | Not yet | Comes with built-in programmes.                                                                                        |
| Snapshots of the programme to revert changes that went wrong                             | Not yet | Programme revisions, shared with the tinkerer's save points.                                                           |

## Key owner

_I have an Anthropic API key I'm happy for my friends to use, but it mustn't be public._

| Story                                                                                                          | Status  | Notes                                                                                                                           |
| -------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Let particular users use my key for the assistant, and revoke that whenever I like, without handing it to them | Not yet | A shared key held on the server (design: "Connecting to Claude"), never sent to anyone's browser. Grants per user, with limits. |

## Themes and proposed order

Several stories need the same thing, so the work groups into themes. Order
is by how many stories each unblocks and how much later work depends on it.

1. **Try it without an account.** A playground where anyone can make and
   rehearse programmes in their browser, with no sign-in or allow-list.
   Serves the tinkerer and Joe Schmo, and makes the app easy to test.
2. **Built-in programmes.** Quiz night, a Jeopardy-style category board,
   and closest-without-going-over (Price is Right style), each with a
   description and guides. Needs round templates and a schedule (the rest
   of milestone 4) and a number-answer widget.
3. **Programme guides and settings.** Host and player guides (shown to
   players on joining), and typed settings ("points to win: 10") shown to
   the host as a form when starting a game; rules read them as game data.
4. **Safe to experiment.** Programme revisions (save points, restore) and
   undo/redo for every edit, by making all edits `ProgrammeEdit` commands.
   The assistant needs the same.
5. **Game night polish.** End-of-game recap with reveals (from a game
   history), captains customising their team, the host playing too,
   keyboard shortcuts, pretend players in live rooms, and bots controlled
   by programmes.
6. **Sharing.** Share links (a read-only copy anyone with the link can
   import), then a public gallery, which needs the terms-of-use page and
   moderation.
7. **AI assistant.** Generated reference docs, `ProgrammeEdit` tools,
   per-programme request notes, built-in programmes as starting points,
   revisions to roll back. Keys: bring your own, or a key owner's shared
   key used through the server, for users they've granted it to.
