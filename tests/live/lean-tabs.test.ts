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
    const share = (id: number, enabled: boolean) =>
      h.uiEvaluate(
        `new Promise((resolve,reject)=>{
    const port=chrome.runtime.connect({name:'ui-sidepanel'});
    port.onMessage.addListener(m=>{
      if(m.type==='toggle.error') reject(new Error(m.error));
      if(m.type==='state.sync' && m.state.currentTab?.tabId===${id} &&
          m.state.currentTab.enabled===${enabled} && m.state.currentTab.accessScope==='tab'){
        port.disconnect();
        resolve(true);
      }
    });
    port.postMessage({type:'state.request',scopeTabId:${id}});
    port.postMessage({type:'scope.set_enabled',tabId:${id},scope:'tab',enabled:${enabled}});
  })`,
        10000
      );
    await share(first, true);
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
    await share(second, true);
    assert.deepEqual(
      (await Promise.all([read(a, first), read(b, second)])).map((r) => r.ok),
      [true, true]
    );
    assert.equal((await read(b, third)).error?.code, 'ACCESS_DENIED');
    await share(first, false);
    assert.equal((await read(a, first)).error?.code, 'ACCESS_DENIED');
    assert.equal((await read(b, second)).ok, true);
  }
);
