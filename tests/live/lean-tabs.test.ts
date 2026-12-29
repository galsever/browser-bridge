import assert from 'node:assert/strict';
import test from 'node:test';
import { ChaosHarness } from './chaos-harness.ts';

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
