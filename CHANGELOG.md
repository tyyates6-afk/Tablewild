# TableWild changelog

The early releases below are reconstructed from Git history. The versioning baseline was **v1.1.11 Beta** at `3f9fd70`. Published test and fix checkpoints count as patch releases. Substantial feature milestones advance the minor version and reset the patch to zero, as with the completed dice set in v1.2.0. The current version lives in `package.json`.

## v1.4.0 Beta — local development

- Play War with two players, synchronized ready and reveal controls, private shuffled piles, and an illustrated rulebook.
- Play thirteen rounds of Chicken Foot with private racks, four opening branches, three toes on later doubles, and a zoomable board and score ledger.
- Play Purrgatory with two to five players. Draw from a private deck, respond to Rifts, and revive ghosts with secret reinsertion.
- Play Carpetball with seven-ball opening racks, equal-throw replies, shared shot replays, and optional winner-stays spectator lines. A tie in the seven-ball tiebreak pauses before the provisional extension.
- Play Eight-Ball Pool with called shots, solids and stripes, ball in hand, and break options and fouls based on WPA rules.
- Play Air Hockey to seven with simultaneous mallet controls, server-validated goals, connection status, and a pause if either player disconnects.
- Play Hex Settlement with a generated island, snake-order founding draft, shared production dice, private supplies and plans, and confirmed player trades.
- Play family Hand and Foot with up to 20 seats, player-scaled deals of at least seven decks, private hands and feet, team melds and books, stack-estimation bonuses, and optional negative cumulative scores.
- Send messages in Tabletop room chat. Run isolated two-client games against the opt-in local room server.

## v1.3.0 Beta — previous development milestone

- Choose a quick-roll quantity up to 100. Each click creates a separate roll, and dice from one click share a result.
- Render dice directly on the overhead WebGL overlay, with scattered landings and a smooth transition from pending previews to confirmed faces. Tabletop rolls use the originating Wildling’s color.
- Draft territories and place starting troops before playing Classic or Quick Conquest. Separate reinforcement, attack, occupation and fortification. Both sides choose their dice, and every seat sees the same faces, casualties and captures.
- Show when a local build includes changes to the checked-out commit.

## v1.2.0 Beta

- Completed the engraved 3D dice set with d6, d8, d10, d12, d20, and matching tens and ones dice for percentile rolls. Each die lands in its authoritative result pose under the overhead camera and supports player colors and procedural fallback.

## v1.1.14 Beta

- Launch dice on the next animation frame while the authoritative result is pending. Warm the custom d4 renderer and reuse geometry, materials, and the existing flight when the result arrives.

## v1.1.13 Beta

- Animate independent rolls together, with visual rebounds and tumbling when dice collide. Each roll keeps its own chat result and clears independently.

## v1.1.12 Beta

- Show the version and frontend build in the main menu, RPG mode, and Tabletop Mode. Live RPG and Tabletop services report their own revision when available.
- Give the 12 throw paths separate landing zones across the viewport and route them away from the middle. Keep the custom d4's flat overhead pose and shared roll results.

## v1.1.1–v1.1.11 Beta — December 21–22, 2026

| Version | Commit | Checkpoint |
| --- | --- | --- |
| 1.1.11 | `3f9fd70` | Extended dice throws across the viewport with varied screen-edge rebounds. |
| 1.1.10 | `7163976` | Matched the d4 camera to the overhead map. |
| 1.1.9 | `902a879` | Set the d4 on a flat face and added a contact shadow. |
| 1.1.8 | `d54b436` | Switched to the finished tip-reading d4 with matching engravings. |
| 1.1.7 | `5e01fae` | Added the first engraved custom 3D d4. |
| 1.1.6 | `5e0046f` | Added shared board dice, illustrated rulebooks, card fans, and Conquest and Market play changes. |
| 1.1.5 | `52ef1c7` | Renamed the Crazy Eights option to Color Clash. |
| 1.1.4 | `06c974f` | Expanded the game lineup and redesigned game boards and table layouts. |
| 1.1.3 | `e4b3605` | Added games and customizable Wildling avatars. |
| 1.1.2 | `7bc2d64` | Added Blackjack, LIER, and Market Dominance. |
| 1.1.1 | `493de92` | Added Prism Relay and Texas Hold’em. |

## v1.1.0 — December 21, 2026

- Introduced multiplayer Tabletop Mode with private rooms and shared games in `08661ab`.

## v1.0.x — December 2–20, 2026

- Added live multiplayer and player invitations, synced scenes and map tools, initiative, token HP, and shared handouts.
- Added character sheet PDF and Universal VTT imports, portable campaign packages, account-linked rooms, mobile tools, and animated player-colored dice.
- Expanded GM tools, session planning, chat, and backup and recovery workflows. Added Discord account linking and campaign voice links.

## v1.0.0 — December 2, 2026

- First working browser-based virtual tabletop in `f2bd633`.
