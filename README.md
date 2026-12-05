<div align="center">
  <img src="assets/banner.gif?v=20261123" alt="Pi-function" width="100%">
  <h1>Pi-function</h1>
  <p><strong>Choose the plugins, skills and tools your request actually needs.</strong></p>
  <p>
    <a href="https://github.com/ppTeyven/pi-function/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/ppTeyven/pi-function?style=flat-square&color=F1BE58"></a>
    <a href="https://www.npmjs.com/package/pi-function"><img alt="npm" src="https://img.shields.io/npm/v/pi-function?style=flat-square&color=CB3837"></a>
    <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/github/license/ppTeyven/pi-function?style=flat-square&color=4D9ABF"></a>
    <img alt="Pi extension" src="https://img.shields.io/badge/pi-extension-F09082?style=flat-square">
    <img alt="Node >= 20" src="https://img.shields.io/badge/node-20%2B-339933?style=flat-square&logo=node.js&logoColor=white">
  </p>
  <p><a href="#install">Install</a> · <a href="#usage">Usage</a> · <a href="#workflows">Workflows</a> · <a href="README.zh-CN.md">简体中文</a></p>
</div>

Pi-function is a Pi extension: describe the deliverable and it proposes a session loadout. The current Pi model makes the choices from project evidence and actual available capabilities. You get a confirmation showing exactly what will be kept, enabled or paused. **No scenario to pick, no catalog to page through, and no work executes during assembly.**

## Install

```sh
pi install npm:pi-function
```

For local development, use `pi install ./path/to/pi-function`, or copy `function-menu.js` and the adjacent `resources/` directory into `~/.pi/agent/extensions/`. The resources provide slash-menu completion. Use one install method, not both. For an already-open session, run `/reload` when idle.

Requires Node 20+ and a Pi host with extension input, tool activation and skill discovery support. The extension has no additional runtime dependency or telemetry and uses your current Pi model, not a separate provider.

## Usage

```text
/function "Build the product site and write a launch announcement."
/function resume
```

| Command | What it does |
|---|---|
| `/function "request"` | Propose an exact plugin, skill and tool list for the current goal. |
| `/function resume` | Review the whole project's progress, blockers and next steps, then propose a loadout. |
| `/function` | Open utilities: resume, workflow, profile, scan, status, stats and off. |
| `/function workflow` | Pick execution workflows independently of a project request. |
| `/function debug+research` | Preview a combination of known workflow IDs and confirm before applying. |
| `/function status` | Show the active combination, tools and skills, and inactive optional tools. |
| `/function profile` / `/function scan` | Inspect capability roles or refresh the installed inventory. |
| `/function stats` / `/function stats reset` | View usage or explicitly clear the counters. |
| `/function off` | Return to the host's default tools and remove session skill restrictions. |

`/pi-function` is an alias. In Pi Web, attach screenshots to **the same message** as the request, or send bare `/function` with an image. Attachments need a vision-capable model; rejected images are not recorded or sent to the model. A path in a terminal is not an attachment. Reattach images if you resubmit after cancelling.

A submitted project command appears as a normal user message, with the exact text saved in history. The evidence card is a separate preview. If it starts an unnamed conversation, the sidebar shows the user's message rather than `(no messages)`. Cancelling keeps the message in the chat and leaves the loadout and composer unchanged.

**Pi Web side chats:** Pi Web 0.20.0 excludes extension tools from side chats by default. Use the optional [host compatibility patch](https://github.com/ppTeyven/pi-function/tree/main/compat/pi-web-0.20.0) for side-chat assembly, or use the main chat. The npm update does not patch Pi Web.

### How a request is assembled

1. Both entry points get the same bounded evidence: project documents such as `HANDOFF.md`, `DECISIONS.md` or a roadmap, Git state, and recent messages or summaries from the current Pi workspace. Free text adds the current request and any attached images.
2. **Find Skills comes first.** With an available finder (`find-skills`, `find-skill-skillhub`, or `skill-finder`), the model identifies the capabilities needed to meet the acceptance criteria and searches public directories with several keywords per capability. It receives a per-capability receipt before it can check installed IDs or submit a plan. Candidates, no matches, failures and unchecked sources have different meanings; offline mode and missing finders are not proof that nothing is missing.
3. **Coverage before trimming.** For each searched capability, the confirmation shows the installed resources that cover it, which candidates could help, and what is still missing. The host rejects missing rows, invented candidates, and local coverage claims that cite resources left out of the loadout. Keep required skills, plugins and tools; remove only irrelevant or redundant ones. Approval applies the exact list to this session; decline leaves it unchanged. Without a model, assembly tools or a confirmation UI, it shows evidence only.
4. An **applied** receipt means approval is finished. Discovery does not install or run any candidate, and confirmation does not start another search.

**General-purpose capabilities are distinct from task-specific choices.** Each project request asks the model which currently enabled skills and plugins should remain available across different tasks. The confirmation lists them with reasons. There is no fixed allow-list. Retention does not activate inactive capabilities, override exclusions or host restrictions, or replace task-specific coverage.

A confirmed loadout changes optional tool activation and the session's skill list; it does not uninstall extensions, alter global configuration, or execute the task. Core tools and the assembly entry points remain available. Unselected skills are omitted from the model's skill directory and paused for `/skill:` until the next loadout or `/function off`. This is not file access control. A hosted Pi model receives the request, accepted images and evidence excerpts. Public registry searches receive only the model's short capability keywords, not attached files, images or the original request.

### Upgrading from preset commands

The old `/function assemble` and `/function scenario …` selectors are gone. Use `/function "request"` to assemble resources. Old preset IDs are not shortcut commands, and old preset-only records are not reconstructed on reload. Previously confirmed exact model lists and independent workflows can still restore. Use `/function off` to clear an existing selection.

## Workflows

Workflows describe **how** to execute. If you choose one manually, Pi-function resolves its bundle from local capability roles. A workflow included in a model proposal does not automatically add tools or skills to the explicit list.

| ID | Use |
|---|---|
| `direct` | Deliver directly with a self-check. |
| `outline` | Confirm the outline or smallest prototype before expanding. |
| `research` | Collect and cross-check evidence before drawing conclusions. |
| `debug` | Isolate a failure, apply a narrow fix, verify the regression. |
| `parallel` | Split independent work when parallel execution is wanted. |
| `review-gate` | Review, address material gaps and re-verify. |
| `phased` | Specify, plan and verify in stages. |
| `process-design` | Define inputs, outputs, responsibilities and acceptance for a repeatable process. |
| `offline` | Use local resources and report what would require network access. |

`/function profile` explains the roles used by workflow bundles. It does not choose resources for a demand. An unclassified but registered resource is still selectable. For advanced overrides, `/function assign <resource-id> none` removes a resource from future proposals and bundles; `auto` removes that override. `infra` excludes it only from automatic workflow bundles. None of these commands uninstalls anything.

## Development

```sh
npm test
npm run test:sdk
```

The SDK test uses the installed Pi host with an offline model fixture. See [CONTRIBUTING.md](CONTRIBUTING.md) and the [release validation plan](https://github.com/ppTeyven/pi-function/blob/main/TEST-PLAN.md) for the real-model loadout checks.

## License

[MIT](LICENSE)
