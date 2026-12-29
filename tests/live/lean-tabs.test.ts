import assert from 'node:assert/strict';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { isolatedBridgeEnv, nativeExecutable, runCli } from '../_helpers/runCli.ts';
import { ChaosHarness } from './chaos-harness.ts';
import { object } from '../_helpers/chromePipe.ts';

test(
  'lean Chrome keeps two shared tabs usable and excludes the private tab',
  { timeout: 60000 },
  async (t) => {
    const chromePath = process.env.BBX_CHAIN_CHROME;
    assert(chromePath);
    const h = new ChaosHarness({
      portable: true,
      headless: true,
      extensionDirectory: 'dist/lean/ext',
    });
    t.after(() => h.close());
    await h.start(chromePath);
    const first = h.tabId;
    const waitForPanel = (condition: string) =>
      h.uiEvaluate(
        `new Promise(resolve=>{
          const toggle=document.querySelector('#bridge-toggle');
          const check=()=>{if(${condition}){ observer.disconnect();resolve(true); }};
          const observer=new MutationObserver(check);
          observer.observe(document.body,{attributes:true,childList:true,subtree:true});
          check();
        })`,
        10000
      );
    const click = (selector: string) =>
      h.uiEvaluate(`document.querySelector('${selector}').click()`);
    await waitForPanel(
      `toggle.dataset.tabId==='${first}' && toggle.textContent==='Stop sharing window'`
    );
    await click('#bridge-toggle');
    await waitForPanel("toggle.textContent==='Share this tab' && !toggle.disabled");
    await click('#settings');
    assert.equal(await h.uiEvaluate("document.querySelector('#options').hidden"), false);
    assert.equal(
      await h.uiEvaluate("document.fonts.load('650 26px Geist').then(fonts=>fonts.length)"),
      1
    );
    for (const mode of ['light', 'dark', 'system']) {
      await click(`[data-mode="${mode}"]`);
      assert.equal(
        await h.uiEvaluate("document.querySelector('#theme [aria-pressed=true]').dataset.mode"),
        mode
      );
      if (mode !== 'system')
        assert.equal(await h.uiEvaluate('document.documentElement.dataset.theme'), mode);
    }
    const permissions =
      await h.uiEvaluate(`(await import('../src/access-settings.js')).normalizeAccessSettings({
      allowCreatingTabs:false, allowClosingUserTabs:false, allowSwitchingActiveTabs:false,
      allowOffDomainNavigation:false, allowResponseBodyReads:false, allowIndexedDBReads:false,
      closeAiTabsWhenDone:false, maxAiTabs:6
    })`);
    assert.deepEqual(permissions, {
      allowCreatingTabs: true,
      allowClosingUserTabs: true,
      allowSwitchingActiveTabs: true,
      allowOffDomainNavigation: true,
      allowResponseBodyReads: true,
      allowIndexedDBReads: true,
      closeAiTabsWhenDone: true,
      maxAiTabs: 6,
    });
    await click('#done');
    await click('#bridge-toggle');
    await waitForPanel("toggle.textContent==='Stop sharing this tab'");
    assert.equal(await h.uiEvaluate("document.querySelector('#current').dataset.shared"), 'true');
    const env = { ...isolatedBridgeEnv(process.env), HOME: h.root, BROWSER_BRIDGE_HOME: h.home };
    const help = await runCli({ args: ['--help'], env });
    assert.equal(help.status, 0);
    assert.doesNotMatch(help.stdout, /http-status|\breplay\b|\brecord\b|--resolve/);
    const cli = await runCli({ args: ['call', '--tab', String(first), 'page.get_state'], env });
    assert.equal(cli.status, 0, cli.stderr);
    const mcp = new Client({ name: 'bbx-lean-test', version: '1.0.0' });
    await mcp.connect(
      new StdioClientTransport({
        command: nativeExecutable,
        args: ['mcp', 'serve'],
        env: Object.fromEntries(
          Object.entries(env).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string'
          )
        ),
        stderr: 'pipe',
      })
    );
    try {
      const state = await mcp.callTool({
        name: 'browser_call',
        arguments: { method: 'page.get_state', tabId: first },
      });
      const structured = object(state.structuredContent);
      assert.equal(structured.ok, true, JSON.stringify(state.content));
      assert.equal(structured.tokenEstimate, undefined);
    } finally {
      await mcp.close();
    }
    const open = async () =>
      Number(
        await h.uiEvaluate(
          `(await chrome.tabs.create({url:(await chrome.tabs.get(${first})).url,active:false})).id`
        )
      );
    const second = await open();
    const third = await open();
    const a = await h.connect();
    const b = await h.connect();
    for (const method of ['page.get_console', 'page.get_network', 'page.get_text'] as const) {
      const response = await a.request({ method, params: {}, tab_id: first }, 5000);
      assert.equal(response.ok, true, JSON.stringify(response.error));
    }
    const shot = await a.request(
      {
        method: 'screenshot.capture_region',
        params: { x: 0, y: 0, width: 40, height: 40, scale: 1, format: 'png', delivery: 'inline' },
        tab_id: first,
      },
      10000
    );
    assert.equal(shot.ok, true, JSON.stringify(shot.error));
    for (const method of ['session.start', 'emulation.status', 'page.extract_content'] as const) {
      const response = await a.request({ method, params: {}, tab_id: first }, 5000);
      assert.equal(response.error?.code, 'INVALID_REQUEST', method);
    }
    const maps = await a.request(
      { method: 'page.get_console', params: { resolveSources: true }, tab_id: first },
      5000
    );
    assert.equal(maps.error?.code, 'INVALID_REQUEST');
    const read = (client: typeof a, id: number) =>
      client.request({ method: 'page.get_state', params: {}, tab_id: id }, 5000);
    assert.equal((await read(a, first)).ok, true);
    await h.uiEvaluate(`chrome.tabs.update(${second},{active:true})`);
    await waitForPanel(
      `toggle.dataset.tabId==='${second}' && toggle.textContent==='Share this tab' && !toggle.disabled`
    );
    await click('#bridge-toggle');
    await waitForPanel(
      "toggle.textContent==='Stop sharing this tab' && document.querySelector('#shared button')"
    );
    assert.deepEqual(
      (await Promise.all([read(a, first), read(b, second)])).map((r) => r.ok),
      [true, true]
    );
    assert.equal((await read(b, third)).error?.code, 'ACCESS_DENIED');
    await click('#shared button');
    await waitForPanel("document.querySelector('#others').hidden");
    assert.equal((await read(a, first)).error?.code, 'ACCESS_DENIED');
    assert.equal((await read(b, second)).ok, true);
    await click('#bridge-toggle');
    await waitForPanel("toggle.textContent==='Share this tab'");
    assert.equal((await read(b, second)).ok, false);
  }
);
