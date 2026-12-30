const assert = require('node:assert/strict');
const vm = require('node:vm');
const { selectorSource, actionSource, selection, shuffledAction } = JSON.parse(process.argv[1]);

function execute(source, modules, enabled) {
  const exports = {};
  const load = id => modules[id] ?? {};
  load.d = (target, getters, values = {}) => {
    for (const [name, get] of Object.entries(getters)) Object.defineProperty(target, name, { get });
    Object.assign(target, values);
  };
  vm.runInNewContext(`(${source})`, {
    __codexPanelNewChatProjectV1__: { getSnapshot: () => enabled.value ? 'projectless' : 'system' },
  })({}, exports, load);
  return exports;
}

function selector(enabled, source = selectorSource) {
  return execute(source, {
    tl5a: { EL: 'workspaceKind', hD: 'executionTarget' },
    ndjw: { Gm: 'assignments' }, V3rO: { ic: 'conversationId' },
    d6Ff: { OC: value => value }, QGyr: { T8: 'threadProject' },
  }, enabled).Z;
}

// ordinary and recent new-chat targets stop inheriting projects only while enabled
{
  const enabled = { value: false }, select = selector(enabled);
  const current = { projectId: 'existing-project', projectKind: 'local' };
  const values = { conversationId: 'existing-thread', threadProject: current, workspaceKind: 'project' };
  const get = field => values[field];
  const options = { canStartProjectlessChat: true, currentThreadKey: 'existing-thread', localProjectActionsEnabled: true };
  assert.equal(select(get, options).group, current);
  enabled.value = true;
  const result = select(get, options);
  assert.equal(result.kind, 'projectless');
  assert.equal(result.assignment, null);
  enabled.value = false;
  assert.equal(select(get, options).group, current);
  // 显式 projectless 的原生入口不受开关关闭影响。
  assert.equal(select(get, { ...options, projectless: true }).kind, 'projectless');
  assert.deepEqual(current, { projectId: 'existing-project', projectKind: 'local' });
}

function actionHarness(enabled, source = actionSource) {
  const current = { projectId: 'existing-project', projectKind: 'local' };
  const originalThread = Object.freeze({ id: 'existing-thread', cwd: '/original/project' });
  const values = new Map([
    ['selected', current], ['draftId', 'new-draft'], ['existingDraft', null],
    ['productMode', 'chat'], ['mapsEnabled', false], ['workGate', null],
  ]);
  const navigation = [], assignments = [], workspaceSelections = [], resets = [];
  const router = { pathname: '/', prepareNavigation(path, options) {
    return () => navigation.push({ path, options });
  } };
  values.set('router', router);
  const scope = { get: key => values.get(key), set() { throw Error('不能直接修改已有会话状态'); } };
  const modules = {
    E8Sp: { gM: 'router' }, ItIk: { L: 'mapsEnabled' }, CSxw: { $t: () => false },
    oArc: { kk: () => ({ location: { pathname: '/', state: { focusComposerNonce: 7 } } }) },
    yWTM: { w9: () => 'home-draft', Dl: () => 'preview-draft' },
    V3rO: { RH: 'draftId', Pt: 'existingDraft', dW: () => resets.push('draft') },
    ndjw: { Gt: 'selected', L6: (_scope, project) => values.set('selected', project) },
    gBBC: { av: project => project, yN: (_scope, project) => { values.set('selected', project); assignments.push(project); } },
    nluz: { Qt: (_scope, project) => workspaceSelections.push(project), A3: () => workspaceSelections.push(null) },
    ad0f: { n: path => path === '/' },
    aOdE: { d: () => resets.push('navigation') }, knz1: { _l: () => {} },
    AGHv: { dismissStaticEnterpriseOnboarding() {} }, uwwd: { dr() {} },
    gPv1: { Ix: 'list' }, pasN: { l: 'productMode' }, OMIV: { M9: 'workGate' },
  };
  const action = execute(source, modules, enabled).startNewConversation;
  return { run: options => action(scope, options), current, originalThread, navigation, assignments, workspaceSelections };
}

// native new-chat action clears only an omitted project and preserves explicit project entries
{
  const enabled = { value: false };
  const ordinary = actionHarness(enabled);
  ordinary.run();
  assert.equal(ordinary.assignments.length, 0);
  assert.equal(ordinary.workspaceSelections.at(-1), ordinary.current);
  enabled.value = true;
  const globalNew = actionHarness(enabled);
  const options = { prefillPrompt: 'keep this draft text', replace: true, selectChat: false };
  globalNew.run(options);
  assert.equal(globalNew.assignments.at(-1), null);
  assert.equal(globalNew.workspaceSelections.at(-1), null);
  assert.equal(globalNew.navigation.at(-1).options.state.prefillPrompt, options.prefillPrompt);
  assert.equal(globalNew.navigation.at(-1).options.replace, true);
  assert.equal(Object.hasOwn(options, 'activeProject'), false);
  assert.deepEqual(globalNew.originalThread, { id: 'existing-thread', cwd: '/original/project' });
  for (const projectKind of ['local', 'remote']) {
    const inProject = actionHarness(enabled);
    const project = { projectId: `${projectKind}-project`, projectKind };
    inProject.run({ activeProject: project, prefillPrompt: 'project draft' });
    assert.equal(inProject.assignments.at(-1), project);
    assert.equal(inProject.workspaceSelections.at(-1), project);
    assert.deepEqual(project, { projectId: `${projectKind}-project`, projectKind });
  }
}

// projectless selection and new-chat actions follow fields instead of their order
{
  const enabled = { value: true };
  const selected = selector(enabled, selection)(() => null, { canStartProjectlessChat: true });
  assert.equal(selected.kind, 'projectless');
  assert.equal(selected.assignment, null);
  const harness = actionHarness(enabled, shuffledAction);
  harness.run({ prefillPrompt: 'retained' });
  assert.equal(harness.assignments.at(-1), null);
  assert.equal(harness.navigation.at(-1).options.state.prefillPrompt, 'retained');
}
