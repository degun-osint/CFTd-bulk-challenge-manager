# Oscar Zulu Bulk Challenge Manager

A [CTFd](https://github.com/CTFd/CTFd) plugin to manage challenges *en masse*, plus
three scoring/scheduling features that core CTFd doesn't ship: **wrong-answer penalties**,
**early-solver bonuses**, and **timed availability** of challenges.

Built for admins running large CTFs who are tired of editing challenges one by one in the
native UI.

> Tested against **CTFd 3.8.x**. It relies on internal CTFd APIs (`Challenges`, `Awards`,
> `Flags`, `get_all_challenges`, `register_plugin_script`, `clear_standings`) that can change
> between minor versions — check before running it on a different release.

## Features

| | |
|---|---|
| **Bulk Manager** | Filter/search challenges and edit name, category, value, max attempts, state, attribution, flags, penalty/bonus/availability — either one by one (inline) or for many challenges at once. |
| **Dependency Map** | Interactive [Cytoscape](https://js.cytoscape.org/) graph of challenge prerequisites. Drag to create/delete dependencies, detect cycles and orphans, export as PNG. |
| **Penalties** | Deduct points (fixed or % of value) on each wrong submission. |
| **Bonuses** | Reward the first *N* solvers, with an optional per-position decrement. |
| **Availability scheduling** | Auto-reveal a hidden challenge once a chosen date/time has passed. |
| **Player-facing display** | Optionally show bonus/malus info on challenge cards across themes, with native visibility rules respected (CTF time, hidden/locked state, prerequisites). |
| **Category & challenge ordering** | Drag-and-drop ordering persisted to CTFd's `theme_settings`. |

![Bulk Manager](readmeimg/bulk.jpg)
![Dependency Map](readmeimg/map.jpg)

## Installation

```bash
cd CTFd/plugins
git clone https://github.com/<you>/bulk_challenge_manager.git
# restart CTFd — the plugin creates its own tables on first load
```

Then open **`/plugins/bulk-challenge-manager/admin`** (admin account required). The dependency
map is linked from there, or directly at `/plugins/bulk-challenge-manager/map`.

No build step and no external network access required: all front-end libraries
(Cytoscape, Tippy, Popper, Font Awesome) are vendored under `assets/vendor/`.

## How scoring works

Penalties and bonuses are **not** applied by mutating challenge values. The plugin registers
an `after_request` hook on `POST /api/v1/challenges/attempt` and, depending on the result,
inserts a row into CTFd's native **`Awards`** table (negative for a penalty, positive for a
bonus) before calling `clear_standings()`. This means:

- Scores reconcile cleanly with the native scoreboard and award history.
- Removing the plugin leaves the awards in place (delete them manually if you want them gone).
- A penalty is applied on **every** wrong submission — there is no built-in rate limit, so be
  mindful when combining large penalties with unlimited attempts.

## Timezones

All availability datetimes are stored and compared as **UTC**. The admin UI converts to and
from the browser's local timezone, so you always type in your own time and the server clock
(typically UTC in Docker) is irrelevant.

## Data model

The plugin owns four tables:

- `challenge_penalties`, `challenge_bonuses`, `challenge_availability` — keyed by
  `challenge_id` with `ON DELETE CASCADE`.
- `challenge_layout` — stores the saved dependency-map layout.

Schema is managed through CTFd's plugin migration system. On MySQL/MariaDB/Postgres the
Alembic revisions under `migrations/` are applied on load (CTFd tracks the applied revision in
its config); on SQLite, CTFd falls back to `create_all()` from the models. When you change the
schema, add a new revision under `migrations/` **and** keep the SQLAlchemy models in sync.

## Known limitations

- The availability auto-reveal runs in a `before_request` hook, throttled to roughly one DB
  sweep per minute **per worker process** — so unlock timing is accurate to about a minute,
  not to the second. Use the **Check Availability** button to force an immediate sweep.
- Penalties have no rate limiting.
- Debug helpers (`/api/debug-availability` and the "Debug" button) are intended for
  troubleshooting and are admin-only.

## Support the Developer

If you find this plugin useful for your CTF events, consider supporting the developer:

<a href='https://ko-fi.com/D1D11CYJEY' target='_blank'><img height='36' style='border:0px;height:36px;' src='https://storage.ko-fi.com/cdn/kofi1.png?v=3' border='0' alt='Buy Me a Coffee at ko-fi.com' /></a>


## License

Released under the [GNU General Public License v3.0](LICENSE).
