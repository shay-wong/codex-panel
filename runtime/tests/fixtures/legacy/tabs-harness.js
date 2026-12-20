function harness(patched) {
  assert.ok(patched);
  assert.match(patched, /c as panelThreadTabs2/);
  let focusedComposer=null;const composerFocuses=[],subscriptions=[];
  const hostAtom = {}, layoutAtom = {}, activeAtom = {}, scopes = new Map(), layouts = [], opens = [], focuses = [], navigations = [];
  function getScope(id, host = "local") {
    const key = `${host}:${id}`;
    if (!scopes.has(key)) {
      const tabs = new Map(), state = {mode:"full",active:null,focusPane:"main"};
      scopes.set(key, { node: {}, tabs, state, value: { routeKind: "local-thread", conversationId: id, pathname: `/local/${id}`, search: "?project=test" },
        get: (atom, tabId) => atom === hostAtom ? host : atom === layoutAtom ? state : atom === activeAtom ? tabs.get(state.active) : tabs.get(tabId) });
    }
    return scopes.get(key);
  }
  const root = { active: getScope("first"), get: () => ({ pathname: "/local/first", search: "" }) };
  const context = {
    React:{startTransition:callback=>callback(),useSyncExternalStore:(subscribe,snapshot)=>{subscriptions.push(subscribe);return snapshot();}},
    panelThreadTabs9(id){
      composerFocuses.push(id);
      // 真实现场：主页面用恢复后的 client ID，内容标签注册 local:<会话 ID>。
      const mounted=[`client-new:${root.active.value.conversationId}`,...[...root.active.tabs.values()].map(tab=>`local:${tab.props.conversationId}`)];
      if(mounted.includes(id))focusedComposer=id;
    },
    panelThreadTabs10:()=>focusedComposer,
    panelThreadTabs11:()=>()=>{},
    panelThreadTabs12:(_scope,id)=>`client-new:${id}`,
    panelThreadTabs13:id=>`local:${id}`,
    console, requestAnimationFrame: callback=>setImmediate(callback), panelThreadTabs6: hostAtom, panelThreadTabs8: layoutAtom,
    panelThreadTabs7: (_root,path) => {
      navigations.push({path});
      const apply=()=>{ root.active=getScope(path.split("?")[0].split("/").at(-1)); };
      apply();
    },
    navigate(_root, id, host = "local") { navigations.push({id,host}); root.active=getScope(id,host); return true; },
    panelThreadTabs5(scope, view) {
      focuses.push({scope,view});
      // 原生只在激活不同标签时切换分栏，重复激活已有标签保持焦点区域。
      if(view.kind==="chat")scope.state.focusPane="main";
      else if(scope.state.active!==view.tab.tabId){scope.state.active=view.tab.tabId;scope.state.focusPane="right-panel";}
    },
    location: {}, parse: () => ({ routeKind: "local-thread" }), document: { documentElement: { lang: "zh-CN" } },
    panelThreadTabs0() {}, panelThreadTabs3() {},
    panelThreadTabs1(scope, target, title, options) {
      opens.push({ target, options });
      const id = `orbit-activity:${target.hostId}:${target.threadId}`;
      scope.tabs.set(id, { tabId: id, props: { conversationId: target.threadId, hostId:target.hostId, shouldResume: false } });
    },
    panelThreadTabs2: { tabById$: {}, activeTab$: activeAtom,
      updateTab(scope, id, patch) { scope.tabs.set(id, { ...scope.tabs.get(id), ...patch }); },
      closeTab(scope,id) { scope.tabs.delete(id); } },
    panelThreadTabs4(scope, view, options) { scope.state.mode=options.mode; scope.state.active=view.tab?.tabId??null; scope.state.focusPane=view.kind==="chat"?"main":"right-panel"; layouts.push({scope,view,options:JSON.parse(JSON.stringify(options))}); },
  };
  const api = vm.runInNewContext(patched.replace(/^import[^;]+;/, "") + ";({menu,sidebar,panelThreadIsActive})", context);
  const target = { hostId: "local", conversationId: "second", threadSummary: { title: "Second" } };
  return {...api,root,target,getScope,layouts,opens,focuses,navigations,composerFocuses,subscriptions,currentComposer:()=>focusedComposer};
}
