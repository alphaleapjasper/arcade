# CLAUDE.md

This repo (github.com/alphaleapjasper/arcade, renamed from `idea`) holds two unrelated things:

- `arcade/`: the Arcade, five 3D browser games served from GitHub Pages. Most work happens here. Read `arcade/CLAUDE.md` first.
- Everything else (`briefs/`, `market/`, `pains/`, `ideas/`, `product/`, `routine/`, `game/`): early-learning market research and game prototypes. `game/charge/` is the Godot iPhone build of Charge.

`arcade/` reads from `game/`: Charge's rules (`game/cores/src/charge-core.js`), levels (`game/charge/data/levels.json`) and assets (`game/charge/art|audio|fonts|models`). Changing those files changes both the Godot build and the web build.

Before calling a change to the Arcade done, use the `verify` skill (`.claude/skills/verify/SKILL.md`).

The default branch is `claude/early-learning-market-research-ua8m8y`. A push there that touches `arcade/` or Charge's assets deploys the site through `.github/workflows/pages.yml` to https://alphaleapjasper.github.io/arcade/. Other branches only build.
