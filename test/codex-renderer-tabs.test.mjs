import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../runtime/src/injector/assets/tabs_runtime.js', import.meta.url), 'utf8');
const createRspackThreadTabsRuntime = vm.runInThisContext(`(${source})`);

function harness(t, unified = false) {
  const savedDocument = globalThis.document, savedRuntime = globalThis.__codexPanelRspack__;
  globalThis.document = { documentElement: { lang: 'zh-CN' } };
  t.after(() => { globalThis.document = savedDocument; globalThis.__codexPanelRspack__ = savedRuntime; delete globalThis.__codexPanelThreadTabsReady__; });
  const scopes = new Map(), callbacks = new Set(), actions = [], location = Symbol(), blocked = Symbol(), layoutState = Symbol(), threadId = Symbol(), fullWidth = Symbol();
  let focusId = null;
  const tabs = { tabById$: Symbol(), activeTab$: Symbol() };
  function scope(id) {
    if (!scopes.has(id)) scopes.set(id, { node: {}, value: { conversationId: id, hostId: 'local', pathname: `/local/${id}`, routeKind: 'local-thread' }, tabs: new Map(), selected: null, layout: { mode: 'full' },
      get(atom, tabId) { if (atom === blocked) return false; if (atom === tabs.tabById$) return this.tabs.get(tabId); if (atom === tabs.activeTab$) return this.tabs.get(this.selected); if (atom === layoutState) return this.layout; if (atom === fullWidth) return this.fullWidth; },
    });
    return scopes.get(id);
  }
  const root = { location: { pathname: '/local/first', search: '' }, get(atom, value) { if (atom === location) return this.location; if (atom === threadId) return value; } };
  const native = {
    location, blockedScope: blocked, layoutState, threadId, chatGptId: Symbol(),
    ...(unified ? { fullWidth } : {}),
    parseRoute: value => ({ ...value, routeKind: 'local-thread', conversationId: value.pathname.split('/').at(-1) }),
    threadScope: (_root, id) => scope(id), routeId: route => route.conversationId, routeKey: route => route.pathname, routeScope: value => value,
    mainId: (_scope, id) => `client:${id}`, localId: id => `local:${id}`,
    tabs,
    open(owner, target, title, options) { const tabId = `orbit-activity:${target.hostId}:${target.threadId}`; owner.tabs.set(tabId, { tabId, props: { conversationId: target.threadId, hostId: target.hostId } }); owner.selected = tabId; actions.push(['open', target.threadId, title, options]); },
    layout(owner, view, value) { owner.fullWidth = value.mode === 'full'; owner.layout = unified ? { mode: 'split', contentSide: 'right' } : value; if (view !== 'chat') owner.selected = view.tabId; actions.push(['layout', owner.value.conversationId, view, value]); },
    focus(owner, view) { actions.push(['focus', owner.value.conversationId, view]); },
    focusComposer(id) { focusId = id; for (const callback of callbacks) callback(); },
    currentFocus: () => focusId,
    subscribeFocus(callback) { callbacks.add(callback); return () => callbacks.delete(callback); },
    navigate(_root, pathname) { root.location = { pathname, search: '' }; },
    navigateThread(_root, id) { root.location = { pathname: `/local/${id}`, search: '' }; },
  };
  tabs.closeTab = (owner, id) => { owner.tabs.delete(id); if (owner.selected === id) owner.selected = null; };
  const runtime = createRspackThreadTabsRuntime();
  runtime.configure(Object.fromEntries(Object.keys(native).map(key => [key, ['native', key]])));
  globalThis.__codexPanelRspack__ = { loadModule: async () => native };
  const target = id => ({ conversationId: id, hostId: 'local', threadSummary: { title: id } });
  return { runtime, root, target, scope, actions, focus: () => focusId };
}

test('a full-width tab offers split view when native layout mode remains split', async t => {
  const h = harness(t, true), child = h.target('second');
  await (await h.runtime.menu(h.root, child, 'sidebar')).find(item => item.id === 'panel-thread-tab').onSelect();
  assert.equal(h.scope('first').layout.mode, 'split');
  assert.equal(h.scope('first').fullWidth, true);
  let menu = await h.runtime.menu(h.root, child, 'sidebar');
  assert.deepEqual(menu.map(item => item.id), ['panel-thread-split', 'panel-thread-restore']);
  await menu.find(item => item.id === 'panel-thread-split').onSelect();
  assert.equal(h.scope('first').fullWidth, false);
  menu = await h.runtime.menu(h.root, child, 'sidebar');
  assert.deepEqual(menu.map(item => item.id), ['panel-thread-tab', 'panel-thread-restore']);
  assert.equal(h.scope('first').tabs.size, 1);
});

test('opens once, switches presentation, moves focus and keeps only the focused row active', async t => {
  const h = harness(t), main = h.target('first'), child = h.target('second');
  let menu = await h.runtime.menu(h.root, child, 'sidebar');
  assert.deepEqual(menu.map(item => item.id), ['panel-thread-tab', 'panel-thread-split']);
  await menu.find(item => item.id === 'panel-thread-split').onSelect();
  assert.equal(h.scope('first').tabs.size, 1);
  assert.deepEqual(h.scope('first').layout, { mode: 'split', contentSide: 'right' });
  assert.equal(h.focus(), 'local:second');
  assert.equal(h.runtime.isActive(h.root, main, true, h.focus()), false);
  assert.equal(h.runtime.isActive(h.root, child, false, h.focus()), true);
  menu = await h.runtime.menu(h.root, child, 'sidebar');
  assert.deepEqual(menu.map(item => item.id), ['panel-thread-tab', 'panel-thread-restore']);
  await menu.find(item => item.id === 'panel-thread-tab').onSelect();
  assert.equal(h.scope('first').tabs.size, 1);
  assert.equal(h.actions.filter(action => action[0] === 'open').length, 1);
  assert.equal(h.scope('first').layout.mode, 'full');
  assert.deepEqual((await h.runtime.menu(h.root, main, 'sidebar')).map(item => item.id), ['panel-thread-restore']);
  assert.equal(h.runtime.focusExisting(h.root, main), true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.focus(), 'client:first');
  assert.equal(h.runtime.isActive(h.root, main, true, h.focus()), true);
  assert.equal(h.runtime.isActive(h.root, child, false, h.focus()), false);
  assert.equal(h.runtime.focusExisting(h.root, child), true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.focus(), 'local:second');
  assert.equal(h.runtime.isActive(h.root, main, true, h.focus()), false);
});

test('restores a child as its own page and clears the original group menu state', async t => {
  const h = harness(t), main = h.target('first'), child = h.target('second');
  await (await h.runtime.menu(h.root, child, 'sidebar')).find(item => item.id === 'panel-thread-split').onSelect();
  await (await h.runtime.menu(h.root, child, 'sidebar')).find(item => item.id === 'panel-thread-restore').onSelect();
  assert.equal(h.root.location.pathname, '/local/second');
  assert.equal(h.scope('first').tabs.size, 0);
  assert.equal(h.scope('second').layout.mode, 'full');
  assert.equal(h.focus(), 'client:second');
  h.root.location.pathname = '/local/first';
  assert.deepEqual(await h.runtime.menu(h.root, main, 'sidebar'), []);
  assert.deepEqual(await h.runtime.menu(h.root, child, 'header'), []);
});

test('reports readiness only after both adapted native factories execute', t => {
  const { runtime } = harness(t);
  runtime.mark('sidebar');
  assert.equal(globalThis.__codexPanelThreadTabsReady__, false);
  runtime.mark('menu');
  assert.equal(globalThis.__codexPanelThreadTabsReady__, true);
});
