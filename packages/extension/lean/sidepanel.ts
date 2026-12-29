import { normalizeAccessSettings, type AccessSettings } from '../src/access-settings.js';
import { getAccessRequestDetail } from '../src/sidepanel-helpers.js';
import {
  connectSidepanelPort,
  readRequestedTabId,
  type UiSnapshot,
} from '../src/sidepanel-runtime.js';

const el = (id: string) => document.getElementById(id)!;
const button = (id: string) => el(id) as HTMLButtonElement;
const toggle = button('bridge-toggle');
const whole = button('window');
const settings = button('settings');
const main = document.querySelector('main')!;
let snapshot: UiSnapshot | undefined;
let port: chrome.runtime.Port;
let connected = false;
let pending: ReturnType<typeof setTimeout> | undefined;

function notice(id: string, message = '') {
  el(id).textContent = message;
  el(id).hidden = !message;
}

function showSettings(open: boolean) {
  main.hidden = open;
  el('options').hidden = !open;
  settings.setAttribute('aria-expanded', String(open));
  if (!open) settings.focus();
}
settings.onclick = () => showSettings(!main.hidden);
button('done').onclick = () => showSettings(false);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && main.hidden) showSettings(false);
});

const labels: Record<keyof AccessSettings, string> = {
  allowCreatingTabs: 'Open new tabs',
  maxAiTabs: 'Max open tabs',
  closeAiTabsWhenDone: 'Close agent tabs when done',
  allowClosingUserTabs: 'Close tabs I opened',
  allowSwitchingActiveTabs: 'Switch active tabs',
  allowOffDomainNavigation: 'Navigate to other domains',
  allowResponseBodyReads: 'Read response bodies',
  allowIndexedDBReads: 'Read IndexedDB records',
};
const controls = new Map<keyof AccessSettings, HTMLInputElement>();
for (const key of Object.keys(labels) as (keyof AccessSettings)[]) {
  const label = document.createElement('label');
  const input = document.createElement('input');
  input.type = key === 'maxAiTabs' ? 'number' : 'checkbox';
  input.min = '1';
  input.onchange = () => {
    const value = key === 'maxAiTabs' ? input.valueAsNumber : input.checked;
    const current = normalizeAccessSettings(snapshot?.accessSettings);
    if (typeof value === 'number' && (!Number.isSafeInteger(value) || value < 1)) {
      input.value = String(current.maxAiTabs);
      return;
    }
    port.postMessage({ type: 'access.settings.update', settings: { ...current, [key]: value } });
  };
  controls.set(key, input);
  if (key === 'maxAiTabs') label.append(labels[key], input);
  else label.append(input, labels[key]);
  el('permissions').append(label);
}

function updateButtons() {
  const tab = snapshot?.currentTab;
  toggle.disabled = !!pending || !tab || (!tab.enabled && (tab.restricted || !connected));
  whole.disabled =
    !!pending || !tab || !connected || tab.restricted || (tab.enabled && !tab.accessScope);
}
function finish() {
  clearTimeout(pending);
  pending = undefined;
  updateButtons();
}
function share(tabId: number, enabled: boolean, tabOnly: boolean) {
  if (pending) return;
  notice('error');
  pending = setTimeout(() => {
    finish();
    notice('error', 'No reply from BBX. Check access before retrying.');
  }, 10000);
  updateButtons();
  port.postMessage({
    type: 'scope.set_enabled',
    tabId,
    enabled,
    ...(tabOnly ? { scope: 'tab' } : {}),
  });
}
toggle.onclick = () => {
  const tab = snapshot?.currentTab;
  if (tab) share(tab.tabId, !tab.enabled, !tab.enabled || tab.accessScope === 'tab');
};
whole.onclick = () => {
  const tab = snapshot?.currentTab;
  if (tab) share(tab.tabId, true, false);
  showSettings(false);
};
button('stop-all').onclick = () => {
  if (snapshot?.currentTab) share(snapshot.currentTab.tabId, false, false);
};
button('stop-others').onclick = () => port.postMessage({ type: 'windows.disable_others' });
button('retry').onclick = () => port.postMessage({ type: 'native.retry' });
button('clear').onclick = () =>
  port.postMessage({
    type: 'activity.clear',
    tabId: snapshot?.currentTab?.tabId,
    throughId: snapshot?.actionLog[0]?.id,
  });

function site(url: string, title: string) {
  try {
    return new URL(url).hostname || title || 'Current tab';
  } catch {
    return 'Current tab';
  }
}
let sharedKey = '';
function renderShared(state: UiSnapshot) {
  const ids = (state.sharedTabIds ?? []).filter((id) => id !== state.currentTab?.tabId);
  el('others').hidden = !ids.length;
  const key = ids.join(',');
  if (key === sharedKey) return;
  sharedKey = key;
  el('shared').replaceChildren(
    ...ids.map((id) => {
      const row = document.createElement('div');
      row.className = 'row';
      const name = document.createElement('span');
      name.textContent = 'Tab ' + id;
      const stop = document.createElement('button');
      stop.textContent = 'Stop';
      stop.onclick = () => share(id, false, true);
      void chrome.tabs
        .get(id)
        .then((tab) => {
          if (tab.windowId !== state.currentTab?.windowId) return;
          name.textContent = tab.title || site(tab.url ?? '', 'Tab ' + id);
          name.title = site(tab.url ?? '', 'Tab ' + id);
          stop.setAttribute('aria-label', 'Stop sharing ' + name.textContent);
        })
        .catch(() => row.remove());
      row.append(name, stop);
      return row;
    })
  );
}

function renderActivity(state: UiSnapshot) {
  const log = el('log');
  const entries = state.actionLog.filter((item) => item.method !== 'health.ping').slice(0, 12);
  el('clear').hidden = !entries.length;
  const expanded = log.querySelector('details[open]')?.id;
  log.replaceChildren(
    ...entries.map((entry) => {
      const details = document.createElement('details');
      details.id = 'entry-' + entry.id;
      details.open = details.id === expanded;
      details.classList.toggle('failed', !entry.ok);
      const summary = document.createElement('summary');
      const method = document.createElement('span');
      method.textContent = entry.method;
      const time = document.createElement('time');
      time.textContent = new Date(entry.at).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      });
      summary.append(method, time);
      const info = document.createElement('p');
      info.textContent = (entry.ok ? 'Completed' : 'Failed') + ' · ' + entry.summary;
      details.append(summary, info);
      return details;
    })
  );
  if (!entries.length) log.textContent = 'No actions on this tab yet.';
}
function status(live: boolean, error?: string) {
  connected = live;
  el('connection').dataset.live = String(live);
  el('connection').textContent = live ? 'Connected' : 'Offline';
  el('retry').hidden = live;
  if (!live) notice('error', error || 'Start the BBX native host to connect.');
  else if (!pending) notice('error');
  updateButtons();
}
function render(state: UiSnapshot) {
  snapshot = state;
  status(state.nativeConnected, state.nativeError);
  finish();
  const tab = state.currentTab;
  const replacesWindow = state.otherEnabledWindows?.some((w) => w.extensionId === 'local');
  toggle.dataset.tabId = String(tab?.tabId ?? '');
  const windowShared = tab?.enabled && !tab.accessScope;
  const derived = tab?.enabled && tab.accessScope && !state.sharedTabIds?.includes(tab.tabId);
  el('site').textContent = tab ? site(tab.url, tab.title) : 'No tab selected';
  el('site').title = tab?.title ?? '';
  const description = !tab
    ? 'Open a web page to share it.'
    : windowShared
      ? 'Agents can access every supported tab in this window.'
      : derived
        ? 'This tab inherits access. Stopping ends sharing for this window.'
        : tab.enabled
          ? 'Shared with connected agents.'
          : tab.restricted
            ? 'Chrome blocks access to this page.'
            : 'Agents can also use tabs opened from here and tabs they create.';
  el('description').textContent =
    (tab?.accessRequested ? getAccessRequestDetail(tab.accessRequestContext) + ' ' : '') +
    description +
    (replacesWindow ? ' Sharing here stops sharing in your other window.' : '');
  toggle.textContent = windowShared
    ? 'Stop sharing window'
    : derived
      ? 'Stop sharing all tabs'
      : tab?.enabled
        ? 'Stop sharing this tab'
        : 'Share this tab';
  toggle.dataset.share = String(!tab?.enabled);
  notice(
    'proxy',
    state.daemonProxy?.enabled ? 'Remote proxy active · ' + (state.daemonProxy.endpoint ?? '') : ''
  );
  el('other-windows').hidden = !state.otherEnabledWindows?.length;
  el('version').textContent =
    'BBX ' +
    chrome.runtime.getManifest().version +
    ' · Host ' +
    (state.nativeHostVersion ?? 'offline');
  const values = normalizeAccessSettings(state.accessSettings);
  for (const [key, input] of controls) {
    if (key === 'maxAiTabs') {
      input.parentElement!.hidden = !values.allowCreatingTabs;
      if (document.activeElement !== input) input.value = String(values[key]);
    } else input.checked = values[key];
  }
  renderShared(state);
  renderActivity(state);
}
async function connect() {
  const win = await chrome.windows.getCurrent();
  port = connectSidepanelPort({
    scopeTabId: readRequestedTabId(location.search),
    scopeWindowId: win.id,
    connect: (info) => chrome.runtime.connect(info),
    onMessage: (message) => {
      if (message.type === 'state.sync') render(message.state);
      if (message.type === 'native.status') status(message.connected, message.error);
      if (
        message.type === 'toggle.error' ||
        (message.type === 'windows.action.result' && !message.ok)
      ) {
        finish();
        notice('error', message.error || 'Access change failed.');
      }
    },
    scheduleReconnect: (fn, delay) => {
      status(false);
      setTimeout(fn, delay);
    },
    onReconnect: () => void connect(),
  }) as chrome.runtime.Port;
}
void connect();
