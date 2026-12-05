# Pi Web 0.20.0 side-chat compatibility for Pi-function 4.0.1

**This is an optional, separate host patch, not an official Pi Web build or an npm install hook.** Updating `pi-function` alone preserves `/function` input, but does not change an unpatched Pi Web side chat's tool allow-list.

The host patch retains `suggest_scenario` and `assemble_scenario` only when both were present in the parent's loadout at the fork point. It keeps the existing limit on other side-chat tools; it does not add writing, extra extension tools, MCP or Code mode. Chat-only sessions still get no tools. Confirmation and approved changes belong to the side chat, not its parent. If the fork point had no loadout with both controls, use the main chat or create a new side chat after the parent records a turn with the controls available.

## Source builds

In the Pi Web checkout, run `git apply --check /path/to/function-side.patch` before `git apply /path/to/function-side.patch`. Then test and build that checkout using Pi Web's own procedure. If the check fails, port the change to that revision rather than forcing the hunks. The patch and accompanying test change are provided under `LICENSE.pi-web`.

## Published Pi Web 0.20.0 package on Windows

For an isolated preview, run the helper from PowerShell with Node.js. If Pi Web is not in the default global npm location, pass its installed package directory as the first argument:

```powershell
$preview = node .\stage-function-side-v020.mjs
```

The helper checks the host version and exact affected code, and prints a new temporary application directory. It does not replace any installed files, start or restart a server, or copy user settings or sessions. Other packages and builds are not supported by the helper. Use a separate agent directory to preview against a test configuration, not alongside a live server sharing the same session files. With `PI_CODING_AGENT_DIR` already pointing to that isolated configuration and Pi-function 4.0.1 available there, run this from the preview directory on an unused loopback port:

```powershell
Set-Location $preview
node .\node_modules\next\dist\bin\next start -H 127.0.0.1 -p 30142
```

Verify with a new test chat: submit a first `/function "request"`, then create a side chat and submit another. The right-side confirmation can be cancelled without changes, or approved for that session alone. Reload the page to verify the first command remains in the transcript and its first line appears in the sidebar.
