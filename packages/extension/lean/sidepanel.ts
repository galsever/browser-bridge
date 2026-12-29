import { normalizeAccessSettings, isValidTabLimit } from '../src/access-settings.js';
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

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const dark = matchMedia('(prefers-color-scheme: dark)');
const themes = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-mode]'));
function syncTheme() {
  const saved = localStorage.getItem('bbx-theme');
  const mode = saved === 'dark' || saved === 'light' ? saved : 'system';
  document.documentElement.dataset.theme =
    mode === 'system' ? (dark.matches ? 'dark' : 'light') : mode;
  themes.forEach((item, index) => {
    const active = item.dataset.mode === mode;
    item.setAttribute('aria-pressed', String(active));
    if (active) el('theme').style.setProperty('--offset', index * 100 + '%');
  });
}
for (const item of themes)
  item.onclick = () => {
    localStorage.setItem('bbx-theme', item.dataset.mode!);
    syncTheme();
  };
dark.addEventListener('change', syncTheme);
window.addEventListener('storage', syncTheme);
syncTheme();

function move(node: HTMLElement, from: Keyframe, duration = 235) {
  if (reduced.matches) return;
  node
    .getAnimations()
    .filter((animation) => animation.id === 'bbx-enter')
    .forEach((animation) => animation.cancel());
  node.animate([from, { transform: 'none', opacity: 1 }], {
    id: 'bbx-enter',
    duration,
    easing: 'cubic-bezier(.2,.8,.2,1)',
  });
}

function notice(id: string, message = '') {
  el(id).textContent = message;
  el(id).hidden = !message;
}

function showSettings(open: boolean) {
  main.hidden = open;
  el('options').hidden = !open;
  settings.setAttribute('aria-expanded', String(open));
  move(open ? el('options') : main, { opacity: 0, transform: `translateX(${open ? 17 : -17}px)` });
  (open ? button('done') : settings).focus({ preventScroll: true });
}
settings.onclick = () => showSettings(!main.hidden);
button('done').onclick = () => showSettings(false);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && main.hidden) showSettings(false);
});

const limit = el('limit') as HTMLInputElement;
limit.onchange = () => {
  const maxAiTabs = limit.valueAsNumber;
  if (!isValidTabLimit(maxAiTabs)) {
    limit.value = String(normalizeAccessSettings(snapshot?.accessSettings).maxAiTabs);
    return;
  }
  port.postMessage({
    type: 'access.settings.update',
    settings: normalizeAccessSettings({ maxAiTabs }),
  });
};

function updateButtons() {
  const tab = snapshot?.currentTab;
  toggle.disabled = !!pending || !tab || (!tab.enabled && (tab.restricted || !connected));
  toggle.setAttribute('aria-busy', String(!!pending));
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
  const key = ids.join(',');
  if (key === sharedKey) return;
  const old = sharedKey.split(',');
  const before = el('activity').offsetTop;
  el('others').hidden = !ids.length;
  if (ids.length && !sharedKey) move(el('others'), { opacity: 0, transform: 'translateY(-7px)' });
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
      if (!old.includes(String(id))) move(row, { opacity: 0, transform: 'translateY(-5px)' });
      return row;
    })
  );
  const dy = before - el('activity').offsetTop;
  if (dy && !main.hidden)
    move(el('activity'), { opacity: 0, transform: `translateY(${Math.max(-18, dy)}px)` });
}

let logKey = '';
function renderActivity(state: UiSnapshot) {
  const log = el('log');
  const entries = state.actionLog.filter((item) => item.method !== 'health.ping').slice(0, 12);
  el('clear').hidden = !entries.length;
  const key = JSON.stringify(entries.map((e) => [e.id, e.ok, e.summary, e.at]));
  if (key === logKey) return;
  logKey = key;
  const existing = new Map(Array.from(log.querySelectorAll('details'), (node) => [node.id, node]));
  if (!existing.size) log.replaceChildren();
  const first = log.firstElementChild;
  const top = first?.getBoundingClientRect().top;
  entries.forEach((entry, index) => {
    const id = 'entry-' + entry.id;
    const found = existing.get(id);
    if (found) {
      existing.delete(id);
      found.classList.toggle('failed', !entry.ok);
      found.querySelector('p')!.textContent =
        (entry.ok ? 'Completed' : 'Failed') + ' · ' + entry.summary;
      if (log.children[index] !== found) log.insertBefore(found, log.children[index] ?? null);
      return;
    }
    const details = document.createElement('details');
    details.id = id;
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
    details.ontoggle = () => {
      if (details.open) move(info, { opacity: 0, transform: 'translateY(-4px)' }, 170);
    };
    log.insertBefore(details, log.children[index] ?? null);
    if (index === 0) move(details, { opacity: 0, transform: 'translateY(-7px)' });
  });
  existing.forEach((node) => node.remove());
  if (first instanceof HTMLElement && first.isConnected && top !== undefined) {
    const dy = top - first.getBoundingClientRect().top;
    if (dy)
      for (const child of log.children)
        if (child instanceof HTMLElement && child !== log.firstElementChild)
          move(child, { transform: `translateY(${dy}px)` });
  }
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
  const previous = snapshot?.currentTab;
  snapshot = state;
  status(state.nativeConnected, state.nativeError);
  finish();
  const tab = state.currentTab;
  el('current').dataset.shared = String(!!tab?.enabled);
  if (tab && previous?.tabId !== tab.tabId)
    move(el('identity'), { opacity: 0, transform: 'translateY(6px)' });
  else if (previous?.enabled !== tab?.enabled)
    move(el('description'), { opacity: 0, transform: 'translateY(3px)' });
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
          ? 'Agents have full access to this tab and tabs opened from here.'
          : tab.restricted
            ? 'Chrome blocks access to this page.'
            : 'Full access to this tab, tabs opened from it and tabs agents create.';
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
  if (document.activeElement !== limit)
    limit.value = String(normalizeAccessSettings(state.accessSettings).maxAiTabs);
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
