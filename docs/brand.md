# Logo and the family it belongs to

Every plugin of this author carries the same tile with the same signature. Only the symbol and the colour change, so that people recognise where a plugin comes from before they read its name.

| Part | Stays or changes | Rule |
| --- | --- | --- |
| Signature | Stays | The gold line `#E6A623` that runs under the tile and turns into a **b**. Never recolour, move, mirror or redraw it |
| Tile | Shape stays | Rounded square, cut away around the signature. The gap is transparent: no white or dark line in its place |
| Colour of the tile | Changes | One flat colour per plugin, no gradient. At least 3:1 against white and 2:1 against `#212121`, and not gold |
| Symbol | Changes | One white shape that says what the plugin does. No letters: the signature is the only one |

Bieber Forge has the anvil on `#3A72D0`.

## Files

| File | For |
| --- | --- |
| `assets/logo.svg`, `assets/logo.png` | Listings, 48 pixels and larger. The PNG is 512 × 512 with a transparent background |
| `assets/icon.svg` | 32 pixels and smaller. Drawn on a grid of 16 × 16, so that it stays sharp |
| `assets/signature.svg` | The signature alone, for a README, a site or an avatar |
| `assets/template.svg` | The start of the next plugin |

## A logo for another plugin

1. Copy `assets/template.svg` to `assets/logo.svg` of the new plugin. Change the `fill` of `tile` and the path of `symbol`. Leave `signature` as it is.
2. Do the same with `assets/icon.svg`. Draw the symbol again on whole pixels instead of scaling the large one.
3. Look at both on white and on `#212121`, at 128, 32 and 16 pixels.
4. Name them in the manifests. Each tool has its own field:

| Tool | Manifest | Fields |
| --- | --- | --- |
| Claude Code | `.claude-plugin/plugin.json` | `icon` |
| Codex | `.codex-plugin/plugin.json`, under `interface` | `logo`, `composerIcon`, `brandColor`, `brandColorDark` |
| Antigravity | `.antigravity-plugin/plugin.json` | `logo`, without `./` in front |

The licence covers the code. Its section 6 leaves out the names and marks of the author, and the signature is one of them.
