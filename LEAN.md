# BBX Lean

Run `make build-lean` after installing the normal build dependencies. The native
executable and unpacked extension land in `dist/lean/bbx` and `dist/lean/ext`.
The regular build still includes the upstream tools.

## Sharing two tabs

The panel follows the system theme by default. Choose Light or Dark in Settings
to override it for this profile. Animations follow the system reduced-motion
preference. Geist Latin is bundled locally from `@fontsource-variable/geist`
6.0.1 with the SIL Open Font License in `assets/Geist-OFL.txt`.

1. In one Chrome window, open BBX on the first tab. Choose **Share this tab**.
   The settings button also offers **Share entire window**.
2. Switch to the second tab and choose **Share this tab**. The first tab
   stays shared. A new grant in another window replaces this window's grants.
3. Give each client its own tab ID. Use `bbx --remote gsev call --tab <id> page.get_state`
   to check the destination. Use explicit IDs on every call when sharing a CLI session.
4. Choose **Stop sharing this tab** or **Stop** beside another shared tab.
   **Stop all** ends sharing across this window.

Clients share the allowed set. A working tab determines routing and provides
no isolation between clients. Tabs opened from a shared tab and tabs created
by agents can also be accessible. Revoking or closing one explicit grant
expires all derived permissions because BBX does not record their parent.
In-flight calls may need a retry. The other explicit tabs stay shared.

## Scope

Lean always enables all seven agent settings within the shared scope, even
when an earlier build saved disabled switches. Agents can open, switch and
close shared tabs, navigate across domains, and read response bodies and
IndexedDB records. Agent-created tabs close when done. The maximum number of
open agent tabs defaults to 10 and remains adjustable.

Lean omits the text tokenizer, recording and replay export, article extraction,
source map resolution, device emulation, HTTP MCP server and legacy panel assets.
Use standard input/output for MCP and the existing remote proxy for CLI connections.
Ordinary page text, network inspection, console logs and screenshots remain available.
Lean also disables agent installers, native updates and forwarding, HAR export
and WebMCP. Update by rebuilding the fork.

The Windows x64 bundle contains an unsigned build. Keep the unpacked extension
and executable in a stable location. In a separate test environment, load
`ext` via Chrome's **Load unpacked** and register its extension ID using
`bbx.exe install --browser chrome <extension-id>`. This changes native host
registration. The fork uses the upstream host name and can replace the existing
registration. Use a separate OS account or VM to avoid disturbing a live bridge.

## Isolated Chrome test

On Linux, point `BBX_CHAIN_CHROME` at a Chrome for Testing binary and run
the following from the repository root after building Lean.

```sh
BBX_NATIVE_EXECUTABLE="$PWD/dist/lean/bbx" node --import tsx --test tests/live/lean-tabs.test.ts
```

The test uses a disposable profile, local fixture, isolated native host and
two clients. It checks CLI and stdio MCP access, screenshots, network and
console inspection, excluded methods, concurrent reads, private-tab denial and revocation.
