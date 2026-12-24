# Game design documents

One page per game: why it exists, its pillars, the core loop, a map of its features and the decisions behind them. They describe the games as built; update them in the same change as the code.

- [Pulse](pulse.md): rhythm
- [Charge](charge.md): chain-reaction puzzle
- [Skyline Rush](racer.md): endless racer
- [Fuse](fuse.md): bomb-arena battle
- [Glowguard](guard.md): tower defence

Shared across all five:
- arcade level and XP, daily challenges and rewards (`src/shared/profile.js`, `daily.js`, `rewards.js`);
- online play (`server/`);
- first-time tips (`src/shared/coach.js`);
- the art bible (`../art/ART.md`).
