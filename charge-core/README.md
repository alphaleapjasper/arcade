# Charge: rules and level tools

The master copy of Charge's rules, used by the web game (`src/charge/`) and ported line by line to the Godot iPhone build (`charge-ios/`).

| Path | What it is |
|---|---|
| `src/charge-core.js` | The rules, no drawing; runs in the browser and in Node |
| `tools/bots.js` | Simulated casual player |
| `tools/charge-levels.js` | Designs the 100 levels and sets each move limit; writes `charge-ios/data/levels.json` and `charge-ios/LEVELS.md` |
| `tools/charge-vectors.js` | Writes `charge-ios/tests/vectors.json`, which keeps the Godot port identical |
| `test/` | Rule tests |

```
node --test charge-core/test/*.test.js      # rule tests
node charge-core/tools/charge-levels.js     # re-tune all 100 levels (a few minutes)
node charge-core/tools/charge-vectors.js    # regenerate the cross-check vectors
```
