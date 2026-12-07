# Sinister Gauntlet — Prototype 03: The Altar Run

A browser prototype combining the first build's sword, axe and gold bow with the second build's maze, treasure-hauling goblins, goblin and skeleton archers and wall-smashing Goblin King.

**Design question:** Can players understand the treasure race and choose between exploring, intercepting carriers and preparing for the King when combat and enemy intent are readable?

## Play

Open [index.html](index.html) in a desktop browser. The game, styles and Phaser are bundled locally; no installation, build, account or network assets are required.

For HTTP preview and the automated checks, run this from the repository root:

    python -m http.server 8765 --bind 127.0.0.1

Then open:

- Game: http://127.0.0.1:8765/sinister-gauntlet/
- Gameplay checks: http://127.0.0.1:8765/sinister-gauntlet/tests/smoke.html

The repository's existing GitHub Pages workflow publishes this folder when changes are pushed to main. Local editing does not update the public game.

## Controls and goal

- WASD / arrows: move.
- Hold left click: aim toward the cursor and repeat attacks at the weapon's actual recovery rate.
- Hold Space: repeat attacks; moving while holding Space sets your facing direction for keyboard play.
- 1 / 2 / 3 or weapon buttons: sword / axe / gold bow.
- E near the central altar: offer 30 gold after 1:00 to challenge a weaker King.
- P / Escape or Pause: pause and resume. Switching away also pauses the run.
- R / Restart: start over. Sound can be muted.

Break chests for gold. Goblins break chests too, carry one coin at a time, and physically return to the altar. Kill a carrier to recover its coin. Bare enemies drop no gold. Sword and axe are free; every bow shot spends one gold.

The King stays dormant until at least 1:00. An offering summons a weakened King (28 HP); ten goblin deliveries summon an empowered King (52 HP). If neither side completes its goal, the King wakes at 1:50 with 40 HP. Every awakening has a 4.5-second warning. His charge locks onto a direction, breaks interior walls and ends in a recovery window. Defeat him to win; running out of health ends the run.

## Feedback selected for this iteration

| Playtest evidence | Change and reason |
| --- | --- |
| Exact clicks on fast goblins were difficult | Directional melee sweeps and physical arrows replace click-on-sprite damage. Holding attack removes unnecessary repeated clicks. |
| Attacks and cooldowns were hard to recognize | Visible sweeps, hit flashes, damage numbers, short sound cues, a recovery ring and a weapon recovery bar distinguish attacking, hitting and waiting. Weapon switching preserves recovery. |
| Health was easy to miss | Persistent numeric health and a health bar, damage flashes, invulnerability flicker and a low-health color change. Potions restore health. |
| Players could not tell what goblins did | Carriers display “TO ALTAR”; the minimap highlights them; deliveries visibly increase a shared ritual meter. |
| Goblins were too fast | Carriers move at 115 versus the player's 235. Enemies start gradually, and archers telegraph shots through clear sightlines. |
| Boss appeared unexpectedly | A persistent awakening countdown, a large advance warning, a fixed altar spawn and a charge telegraph. The arrival banner clears before the first charge. |
| Exploration and pacing were uneven | No starting allowance or scattered passive gold. Ten chest locations supply four coins each, with a 26-second respawn. The altar's first minute gives room to explore and intercept carriers. |
| Goal screen was overloaded | One treasure goal, one enemy threat, and movement / attack / weapon controls. Contextual altar instructions appear in play. |

The scope stays at three distinct weapons and one boss. Additional weapon systems, levels and progression would obscure the question this prototype tests.

## Iteration and verification

The maze and BFS pathfinding were adapted from the jeff-prototypes branch at commit 5efd805fcd1f367e116c995580eed3627ad438e0. The weapon roles and local Phaser distribution come from main. Previous versions remain in Git history.

Implementation passes:
1. Combine maze navigation, physical coin hauling and the three directional weapons.
2. Add player feedback, readable enemy intent, the offering choice, delayed awakening and a consistent dungeon presentation.
3. Exercise real Phaser physics, repair corner steering, prevent occupied chest respawns and shorten the arrival banner so it cannot cover the first charge.

The browser checks cover movement, every chest's reachability, coin conservation, actual carrier delivery, held attacks, weapon recovery, wall occlusion, projectile hits, altar requirements, both boss strengths, automatic awakening, boss states, wall breaking, UI buttons, pause, death, victory and repeated restart.

Automated session simulations additionally checked unopposed goblin deliveries and a chest-to-offering route using real movement and collisions. These are engineering checks, not a new human playtest or evidence that the balance is final.

For the next three-minute human playtest, record:
- Does the player start moving and attacking without coaching?
- Can they explain where a gold-carrying goblin is going?
- Do they notice taking damage and recovering an attack?
- Do they explore beyond the central chamber?
- Can they anticipate and dodge the King's first charge?
- Was a boss encounter reached, and which awakening condition caused it?

Tune the constants at the top of [game.js](game.js) from those observations.
