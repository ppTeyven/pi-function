# Contributing

Thanks for looking. This file covers the things that are easy to get wrong.

## Local development

Pi loads `function-menu.js` from `~/.pi/agent/extensions/` (or through `pi install <path>`).
Pick **one** mode:

| Mode | Setup | Apply changes |
|---|---|---|
| Local file (recommended while developing) | copy or symlink `function-menu.js` into `~/.pi/agent/extensions/`; copy `resources/` alongside it for slash-menu completion | `/reload` |
| Package install | `pi install ./path/to/pi-function` | `pi update --extensions` |

**Do not do both at once.** Two copies can conflict on tool registrations and
both react to session events.

## Tests

```bash
npm test          # unit tests and mock-host behavior
npm run test:sdk  # bounded, offline integration using the real local Pi SDK
```

Layout:

- `tests/enable-*.test.mjs` — behaviour tests driven by a mock `pi` (`tests/lib/mock-pi.mjs`)
- `tests/banner.test.mjs` — asset geometry
- `tests/sdk/project-flow.test.mjs` — real SDK settlement, direct proposal, approval, read-only gap lookup and image history. Only model/HTTPS responses are fixtures. Set `PI_FUNCTION_TEST_SDK` to an installed SDK `dist/index.js` if it isn't available beside pi-web. The test never downloads an SDK or uses your credentials.

The mock is deliberate. A tool's `sourceInfo` differs between built-in tools
(`builtin:<name>`), npm packages (`npm:<pkg>` + a `node_modules` path), local
extensions (`local:<file>`) and SDK tools (`<sdk:name>`). **Never assume one
shape** — that mistake once made `/function off` drop `bash` on pi-web.

Rules the suite enforces (do not weaken these):

| Rule | Test |
|---|---|
| `EXT_VERSION` equals `package.json` version | `enable-*` |
| `/function off` keeps `read/bash/edit/write` even when they are not `builtin:` | `enable-21` |
| Preset selectors, shortcuts and restoration are retired; independent workflows remain | `enable-04`, `enable-16`, `enable-26` |
| Model proposals never auto-expand and restore only previously confirmed IDs | `enable-08`, `enable-14` |
| No tool name reaches `setActiveTools` unless it is registered | `enable-28` (properties) |

## Versioning

Both places, always together:

```text
package.json      "version": "4.0.0"
function-menu.js  const EXT_VERSION = "4.0.0";
```

`/function status` prints `EXT_VERSION`; npm and the gallery read `package.json`.

## Release checklist

1. Bump both versions (above).
2. Put the matching `## 4.0.0` heading in `CHANGELOG.md` so Pi can show the version notice.
3. Run `npm test` and `npm run test:sdk`. Capture the 33 frozen cases against the exact release code and current model with `npm run capture:release -- --out <results.json>`. `--limit`, `--resume`, and `--range A01:A11` allow bounded, non-overlapping captures. Score with `npm run verify:release -- --results <results.json>` (repeat `--results` for distinct batches). The verifier checks hashes, capability coverage, and the real direct-proposal protocol. See the [release validation plan](https://github.com/ppTeyven/pi-function/blob/main/TEST-PLAN.md). Reuse no older model results and do not rerun accepted samples to pick better answers.
4. Commit, tag, push:
   ```bash
   git commit -m "release: 4.0.0"
   git tag -a v4.0.0 -m "Pi-function 4.0.0"
   git push --atomic origin main v4.0.0
   ```
5. Publish the checked tarball, not a second pack from the working tree. Verify the version, `latest`, and integrity returned by the official registry. If publication was accepted but is still propagating, wait and read back; do not submit twice.
6. GitHub release:
   ```bash
   gh release create v4.0.0 --verify-tag --latest --notes-file notes.md
   ```

### Diagnose a missing proposal

If a case times out before saving a result, resume its checkpoint with `--case-timeout-seconds 240`. This only changes how long the collector waits. Use `npm run capture:release -- --diagnose --case <id> --out <diagnostic.json>` for an independent investigation. To run separate development examples, pass `--diagnose --diagnostic-inputs <file>` with a small array of synthetic `{ "id": "D01", "text": "…" }` rows. Keep private project data out of these inputs. The collector records tool outcomes and, on a failed or diagnostic case, bounded visible text—never raw prompts or reasoning. The release verifier rejects all diagnostics. Do not commit captures.

## npm credentials

Publishing requires 2FA. Either:

- one-off: `npm publish --otp=<6 digits>`
- recurring: a **granular access token** with *Bypass 2FA*, permissions
  `Read and write`, scoped to the `pi-function` package only, installed with
  ```bash
  npm config set //registry.npmjs.org/:_authToken=npm_...
  ```

Never commit `.npmrc`, tokens, or logs containing them.

## Gallery listing

`pi.dev/packages` lists npm packages that carry the `pi-package` keyword (see
`docs/packages.md` in the Pi docs). Optional `pi.image` / `pi.video` fields add
previews. There is nothing to submit — the catalog scans npm on its own
schedule, so a fresh release can take hours to days to appear.

## Design constraints

- Single extension file, no added runtime dependency or telemetry. Model analysis uses the current Pi model; don't add a provider.
- **Treat `suggest_scenario` and `assemble_scenario` as infrastructure.**
  `/function off` keeps both available unless explicitly excluded in Pi settings;
  project commands do not change the active set to start model analysis.
- The model derives exact resources directly from the requirement and project evidence; workflow is optional. The first request includes bounded evidence and a capability summary. `suggest_scenario` optionally verifies a keyword or exact resource ID; `assemble_scenario` validates the submitted IDs, previews the diff and only applies an approved proposal. No scene ID, mandatory catalog reads, local ranking or default bundle on this path.
- Project evidence and proposals bind to an active `before_agent_start` turn using host-only custom-message metadata, never a model-supplied ID. `agent_settled` retires the binding. Standalone model assembly in an ordinary turn must explicitly submit `standalone: true` and omit project progress, so an expired project proposal cannot fall back to standalone confirmation.
- Report model-unavailable states, gaps, declined proposals, and host readback mismatches explicitly. Independent workflows remain supported; there is no manual scene preset path.
