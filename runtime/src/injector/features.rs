use super::{
    adapters::Catalog,
    source_ast::{edits, unique, Ast, Edit, Id},
};
use crate::ApiError;
use serde_json::{json, Value};
use std::{
    cell::RefCell,
    collections::{BTreeMap, BTreeSet, HashSet},
    sync::Arc,
};

pub struct Context<'a> {
    catalog: &'a Catalog,
    asts: RefCell<BTreeMap<String, Arc<Ast>>>,
    overridden: RefCell<BTreeSet<String>>,
    metadata: RefCell<BTreeMap<String, Value>>,
    pub selected: RefCell<BTreeSet<String>>,
}
pub struct Resolved {
    pub module: String,
    pub ast: Arc<Ast>,
    pub node: Id,
}
impl<'a> Context<'a> {
    pub fn new(catalog: &'a Catalog) -> Self {
        Self {
            catalog,
            asts: RefCell::new(BTreeMap::new()),
            overridden: RefCell::new(BTreeSet::new()),
            metadata: RefCell::new(BTreeMap::new()),
            selected: RefCell::new(BTreeSet::new()),
        }
    }
    pub fn metadata(&self, key: &str) -> Option<Value> {
        self.metadata.borrow().get(key).cloned()
    }
    pub fn remember(&self, key: &str, value: Value) {
        self.metadata.borrow_mut().insert(key.into(), value);
    }
    fn cache(&self, module: &str, ast: Arc<Ast>) {
        let mut cache = self.asts.borrow_mut();
        cache.insert(module.into(), ast);
        // 绑定追踪只需当前依赖；限制常驻 AST，避免大型第三方模块累积占满内存。
        while cache.values().map(|ast| ast.source.len()).sum::<usize>() > 4 * 1024 * 1024
            && cache.len() > 1
        {
            let pinned = self.overridden.borrow();
            // 正在参与本次绑定追踪的树不能逐出，否则递归解析会同时复制同一个大模块。
            let Some(key) = cache
                .iter()
                .find(|(key, ast)| {
                    key.as_str() != module && !pinned.contains(*key) && Arc::strong_count(ast) == 1
                })
                .map(|(key, _)| key.clone())
            else {
                break;
            };
            cache.remove(&key);
        }
    }
    pub fn set_source(&self, module: &str, source: &str) -> Result<(), ApiError> {
        if self
            .asts
            .borrow()
            .get(module)
            .is_some_and(|ast| ast.source == source)
        {
            return Ok(());
        }
        // 默认模块按需解析；遍历九项能力时不为未命中的模块重复创建整棵 AST。
        if self
            .catalog
            .modules
            .get(module)
            .is_some_and(|entry| entry.source == source)
        {
            if self.overridden.borrow_mut().remove(module) {
                self.metadata.borrow_mut().clear();
            }
            self.asts.borrow_mut().remove(module);
            return Ok(());
        }
        self.metadata.borrow_mut().clear();
        self.overridden.borrow_mut().insert(module.into());
        self.cache(module, Arc::new(Ast::parse(source, true)?));
        Ok(())
    }
    pub fn ast(&self, module: &str) -> Result<Arc<Ast>, ApiError> {
        if let Some(ast) = self.asts.borrow().get(module) {
            return Ok(ast.clone());
        }
        let source = &self
            .catalog
            .modules
            .get(module)
            .ok_or_else(|| failure("Native dependency is unavailable"))?
            .source;
        #[cfg(test)]
        if source.len() > 200_000 && std::env::var_os("CODEX_PANEL_AST_TRACE").is_some() {
            eprintln!("large module: {module}; {} bytes", source.len());
        }
        let ast = Arc::new(Ast::parse(source, true)?);
        self.cache(module, ast.clone());
        Ok(ast)
    }
    fn imported(&self, ast: &Ast, id: Id) -> Option<(String, String)> {
        let mut id = ast.unwrap(id);
        if ast.kind(id) == "Identifier" {
            id = ast.value(id);
        }
        if ast.kind(id) != "MemberExpression" {
            return None;
        }
        let namespace = ast.value(ast.child(id, "object")?);
        if ast.kind(namespace) != "CallExpression" {
            return None;
        }
        let args = ast.array(namespace, "arguments");
        let params = ast.array(ast.root, "params");
        if args.len() != 1 || params.len() < 3 || ast.kind(args[0]) != "Literal" {
            return None;
        }
        let callee = ast.value(ast.child(namespace, "callee")?);
        if !ast.same_binding(callee, params[2]) {
            return None;
        }
        Some((ast.name(args[0])?, ast.name(id)?))
    }
    pub fn resolve(&self, module: &str, id: Id) -> Result<Resolved, ApiError> {
        let mut module = module.to_owned();
        let mut ast = self.ast(&module)?;
        let mut node = id;
        let mut seen = HashSet::new();
        loop {
            if let Some((dependency, name)) = self.imported(&ast, node) {
                if !seen.insert(format!("{dependency}:{name}")) {
                    break;
                }
                if self.catalog.modules.contains_key(&dependency) {
                    let target = self.ast(&dependency)?;
                    let exported = target.exports().get(&name).copied();
                    if let Some(value) = exported {
                        module = dependency;
                        ast = target;
                        node = value;
                        continue;
                    }
                }
            }
            let value = ast.value(node);
            if value == node {
                break;
            }
            node = value;
        }
        Ok(Resolved { module, ast, node })
    }
    pub fn export_of(&self, module: &str, id: Id) -> Result<Option<Value>, ApiError> {
        let ast = self.ast(module)?;
        if let Some((dependency, name)) = self.imported(&ast, id) {
            if !self.catalog.modules.contains_key(&dependency) {
                return Ok(None);
            }
            self.selected.borrow_mut().insert(dependency.clone());
            return Ok(Some(json!({"id":dependency,"exportName":name})));
        }
        if let Some(name) = ast.export_name(id) {
            self.selected.borrow_mut().insert(module.into());
            return Ok(Some(json!({"id":module,"exportName":name})));
        }
        let resolved = self.resolve(module, id)?;
        if resolved.module != module {
            return self.export_of(&resolved.module, resolved.node);
        }
        Ok(None)
    }
    pub fn modules_containing(&self, term: &str) -> Vec<String> {
        self.catalog
            .modules
            .iter()
            .filter(|(_, module)| module.source.contains(term))
            .map(|(id, _)| id.clone())
            .collect()
    }
    pub fn importers(&self, module: &str) -> Vec<String> {
        let value = regex::escape(module);
        let pattern =
            regex::Regex::new(&format!(r#"\(\s*(?:"{value}"|'{value}'|{value})\s*\)"#)).unwrap();
        self.catalog
            .modules
            .iter()
            .filter(|(_, entry)| pattern.is_match(&entry.source))
            .map(|(id, _)| id.clone())
            .collect()
    }
}

fn failure(message: &str) -> ApiError {
    ApiError::new(422, "NATIVE_CONTRACT", message)
}
fn declaration(ast: &Ast, id: Id) -> Option<Id> {
    ast.enclosing(id, |node| ast.kind(node) == "VariableDeclarator")
}
fn function(ast: &Ast, id: Id) -> Option<Id> {
    ast.enclosing(id, |node| ast.is_function(node))
}
fn call(ast: &Ast, id: Id) -> bool {
    ast.kind(ast.unwrap(id)) == "CallExpression"
}
fn body_start(ast: &Ast, id: Id) -> Result<usize, ApiError> {
    let body = ast
        .child(id, "body")
        .ok_or_else(|| failure("Native function body is unavailable"))?;
    if ast.kind(body) != "BlockStatement" {
        return Err(failure("Native function body is not a block"));
    }
    Ok(ast
        .array(body, "body")
        .iter()
        .filter(|id| {
            ast.kind(**id) == "ExpressionStatement" && ast.field(**id, "directive").is_string()
        })
        .last()
        .map(|id| ast.end(*id))
        .unwrap_or(ast.start(body) + 1))
}
fn react(ast: &Ast, id: Id) -> Result<String, ApiError> {
    let names = ast
        .all(id, |node| {
            ast.kind(node) == "MemberExpression"
                && matches!(
                    ast.name(node).as_deref(),
                    Some("useState" | "use" | "useSyncExternalStore")
                )
        })
        .into_iter()
        .filter_map(|node| ast.child(node, "object"))
        .map(|node| ast.text(node).to_owned())
        .collect::<BTreeSet<_>>();
    if names.len() != 1 {
        return Err(failure("Native React hooks are unavailable"));
    }
    Ok(names.into_iter().next().unwrap())
}
fn after_declaration(ast: &Ast, id: Id, text: String) -> Result<Edit, ApiError> {
    let parent = ast
        .parent(id)
        .filter(|node| ast.kind(*node) == "VariableDeclaration")
        .ok_or_else(|| failure("Native hook declaration is unsupported"))?;
    let declarations = ast.array(parent, "declarations");
    let index = declarations.iter().position(|node| *node == id).unwrap();
    if let Some(next) = declarations.get(index + 1) {
        Ok(Edit {
            start: ast.end(id),
            end: ast.start(*next),
            text: format!(
                ";{text}{} ",
                ast.field(parent, "kind").as_str().unwrap_or("const")
            ),
        })
    } else {
        Ok(Edit {
            start: ast.end(parent),
            end: ast.end(parent),
            text: format!(
                "{}{text}",
                if ast.text(parent).ends_with(';') {
                    ""
                } else {
                    ";"
                }
            ),
        })
    }
}

fn native_provider(context: &Context) -> Result<[Value; 3], ApiError> {
    if let Some(value) = context.metadata("provider") {
        return Ok([value[0].clone(), value[1].clone(), value[2].clone()]);
    }
    let mut candidates = BTreeMap::<String, [Value; 3]>::new();
    for module in context.modules_containing("model_provider") {
        let ast = context.ast(&module)?;
        for field in ast.all(ast.root, |node| {
            ast.kind(node) == "MemberExpression"
                && ast.name(node).as_deref() == Some("model_provider")
        }) {
            let Some(object) = ast.child(field, "object") else {
                continue;
            };
            let Some(binding) = ast.binding(object) else {
                continue;
            };
            let Some(data) = declaration(&ast, ast.binding_node(binding)) else {
                continue;
            };
            let (Some(pattern), Some(config)) = (ast.child(data, "id"), ast.child(data, "init"))
            else {
                continue;
            };
            if ast.kind(pattern) != "ObjectPattern"
                || ast.property(pattern, "data").is_none()
                || !call(&ast, config)
            {
                continue;
            }
            let config = ast.unwrap(config);
            let config_args = ast.array(config, "arguments");
            if config_args.len() != 2
                || ast
                    .child(config, "callee")
                    .and_then(|node| ast.name(ast.unwrap(node)))
                    .as_deref()
                    != Some("get")
            {
                continue;
            }
            let target = ast.value(config_args[1]);
            if ast.kind(target) != "ObjectExpression" {
                continue;
            }
            let (Some(cwd), Some(host)) = (
                ast.property_value(target, "cwd"),
                ast.property_value(target, "hostId"),
            ) else {
                continue;
            };
            let Some(scope_decl) = ast
                .binding(cwd)
                .and_then(|binding| declaration(&ast, ast.binding_node(binding)))
            else {
                continue;
            };
            let (Some(scope_pattern), Some(scope_call)) =
                (ast.child(scope_decl, "id"), ast.child(scope_decl, "init"))
            else {
                continue;
            };
            if ast.kind(scope_pattern) != "ObjectPattern"
                || ast.property(scope_pattern, "cwd").is_none()
                || ast.property(scope_pattern, "hostId").is_none()
                || !call(&ast, scope_call)
            {
                continue;
            }
            if !ast
                .property_value(scope_pattern, "hostId")
                .is_some_and(|value| ast.same_binding(value, host))
            {
                continue;
            }
            let scope_call = ast.unwrap(scope_call);
            let scope_args = ast.array(scope_call, "arguments");
            if scope_args.len() != 2 {
                continue;
            }
            let Some(scope_callee) = ast.child(scope_call, "callee").map(|node| ast.unwrap(node))
            else {
                continue;
            };
            if ast.name(scope_callee).as_deref() != Some("get") {
                continue;
            }
            let Some(mut chain) = ast.enclosing(field, |node| {
                ast.kind(node) == "LogicalExpression" && ast.field(node, "operator") == "??"
            }) else {
                continue;
            };
            while let Some(parent) = ast.parent(chain).filter(|node| {
                ast.kind(*node) == "LogicalExpression" && ast.field(*node, "operator") == "??"
            }) {
                chain = parent;
            }
            let calls = ast.all(chain, |node| {
                if ast.kind(node) != "CallExpression" {
                    return false;
                }
                let args = ast.array(node, "arguments");
                let Some(callee) = ast.child(node, "callee").map(|node| ast.unwrap(node)) else {
                    return false;
                };
                args.len() == 2
                    && ast.name(callee).as_deref() == Some("get")
                    && ast.same_binding(args[1], scope_args[1])
                    && ast
                        .child(callee, "object")
                        .zip(ast.child(scope_callee, "object"))
                        .is_some_and(|(left, right)| ast.same_binding(left, right))
            });
            if calls.len() != 1 {
                continue;
            }
            let provider = ast.array(calls[0], "arguments")[0];
            let descriptors =
                [scope_args[0], config_args[0], provider].map(|id| context.export_of(&module, id));
            let [Ok(Some(target)), Ok(Some(config)), Ok(Some(provider))] = descriptors else {
                continue;
            };
            let values = [target, config, provider];
            candidates.insert(json!(values).to_string(), values);
        }
    }
    if candidates.len() != 1 {
        return Err(failure("Native custom-provider reader is unavailable"));
    }
    let value = candidates.into_values().next().unwrap();
    context.remember("provider", json!(value));
    Ok(value)
}

fn binding_values(ast: &Ast, id: Id, seen: &mut HashSet<Id>) -> Vec<Id> {
    let id = ast.unwrap(id);
    if !seen.insert(id) {
        return Vec::new();
    }
    if ast.kind(id) != "Identifier" {
        return vec![id];
    }
    let Some(binding) = ast.binding(id) else {
        return vec![id];
    };
    let mut values = ast.binding_init(binding).into_iter().collect::<Vec<_>>();
    for reference in ast.references(binding) {
        if let Some(parent) = ast.parent(*reference).filter(|parent| {
            ast.kind(*parent) == "AssignmentExpression"
                && ast.field(*parent, "operator") == "="
                && ast.child(*parent, "left") == Some(*reference)
        }) {
            if let Some(right) = ast.child(parent, "right") {
                values.push(right);
            }
        }
    }
    values
        .into_iter()
        .flat_map(|id| binding_values(ast, id, seen))
        .collect()
}
fn dependencies(ast: &Ast, roots: Vec<Id>) -> HashSet<Id> {
    let mut visited = HashSet::new();
    let mut bindings = HashSet::new();
    let mut pending = roots;
    while let Some(expression) = pending.pop() {
        if visited.contains(&expression) {
            continue;
        }
        for node in ast.all(expression, |_| true) {
            visited.insert(node);
            let Some(binding) = ast.binding(node) else {
                continue;
            };
            if !bindings.insert(binding) {
                continue;
            }
            if let Some(init) = ast.binding_init(binding) {
                pending.push(init);
            }
            for reference in ast.references(binding) {
                if let Some(parent) = ast.parent(*reference).filter(|parent| {
                    ast.kind(*parent) == "AssignmentExpression"
                        && ast.field(*parent, "operator") == "="
                        && ast.child(*parent, "left") == Some(*reference)
                }) {
                    if let Some(right) = ast.child(parent, "right") {
                        pending.push(right);
                    }
                }
            }
        }
    }
    visited
}

pub fn summary_layout_candidate(source: &str) -> bool {
    source.contains("dockInline") && source.contains("preserveSplitVisibility")
}

pub fn summary_layout(
    source: &str,
    module: &str,
    context: &Context,
) -> Result<Option<String>, ApiError> {
    if !summary_layout_candidate(source) {
        return Ok(None);
    }
    let ast = context.ast(module)?;
    // 原生的标题栏开关与摘要内容各自计算布局。两边都沿用 Codex 的非停靠分支。
    let react = react(&ast, ast.root)?;
    let mut changes = Vec::new();
    for marker in ["preserveSplitVisibility", "contentShiftResetKey"] {
        let pattern = unique(
            ast.all(ast.root, |node| {
                ast.kind(node) == "ObjectPattern"
                    && ast.property(node, marker).is_some()
                    && ast.property(node, "supportsDocking").is_some()
            }),
            "无法识别原生摘要布局",
        )?;
        let docking = ast.property_value(pattern, "supportsDocking").unwrap();
        let declaration = declaration(&ast, pattern).ok_or_else(|| failure("无法识别摘要布局参数"))?;
        changes.push(Edit {
            start: ast.start(docking),
            end: ast.end(docking),
            text: "panelNativeDocking".into(),
        });
        changes.push(after_declaration(&ast, declaration, format!(
            "const panelSummary=globalThis.__codexPanelSummaryLayoutV1__,{}=(0,{react}.useSyncExternalStore)(panelSummary.subscribe,panelSummary.getSnapshot)!==\"floating\"&&panelNativeDocking;",
            ast.text(docking)
        ))?);
    }
    Ok(Some(edits(&ast.source, changes)?))
}

const SIDEBAR_LAYOUT_GATE: &str = "3085093835";

pub fn sidebar_layout_candidate(source: &str) -> bool {
    source.contains(SIDEBAR_LAYOUT_GATE)
        && (source.contains("rail-with-contextual-sidebar")
            || source.contains("sidebar_monothread") && source.contains("unsupported-auth"))
        || sidebar_split_candidate(source)
}

fn sidebar_split_candidate(source: &str) -> bool {
    source.contains("renderBrowserPanels")
        && source.contains("iconsOnly")
        && source.contains("data-app-shell-workspace-row")
        && sidebar_entry_menu_candidate(source)
}

pub fn sidebar_layout(
    source: &str,
    module: &str,
    context: &Context,
) -> Result<Option<String>, ApiError> {
    if !sidebar_layout_candidate(source) || source.contains("panelSidebarLayoutEnabled") {
        return Ok(None);
    }
    if sidebar_split_candidate(source) && !source.contains(SIDEBAR_LAYOUT_GATE) {
        // 旧版仍有完整的原生双栏时，只切换原生布局。
        if context.catalog.modules.values().any(|entry| {
            entry.source.contains(SIDEBAR_LAYOUT_GATE)
                && entry.source.contains("rail-with-contextual-sidebar")
        }) {
            return Ok(None);
        }
        return sidebar_split(context.ast(module)?.as_ref());
    }
    let ast = context.ast(module)?;
    let native_read = unique(
        ast.all(ast.root, |node| {
            ast.kind(node) == "CallExpression"
                && ast
                    .array(node, "arguments")
                    .get(1)
                    .is_some_and(|arg| ast.field(*arg, "value") == SIDEBAR_LAYOUT_GATE)
        }),
        "Native sidebar layout rollout reader is unavailable",
    )?;
    if source.contains("rail-with-contextual-sidebar") {
        return sidebar_layout_selector(&ast, module, context, native_read);
    }
    sidebar_layout_gate(&ast, native_read)
}

fn sidebar_split(ast: &Ast) -> Result<Option<String>, ApiError> {
    let unsupported = || failure("无法识别原生图标栏与会话栏的挂载位置");
    let props = |root, kind: &str, names: &[&str]| {
        unique(
            ast.all(root, |node| {
                ast.kind(node) == kind
                    && names.iter().all(|name| ast.property(node, name).is_some())
            }),
            &format!("未找到唯一的原生侧边栏组件 {}", names[0]),
        )
    };
    let nav = props(
        ast.root,
        "ObjectPattern",
        &["renderBrowserPanels", "destinations"],
    )?;
    let render = function(ast, nav).ok_or_else(unsupported)?;
    let callback = ast.property_value(nav, "renderBrowserPanels").unwrap();
    let history = props(
        render,
        "ObjectExpression",
        &["initialSidebarLoad", "topContent"],
    )?;
    let shortcuts = ast.property_value(history, "topContent").unwrap();
    // 新聊天和个人 Dot 在原生标题下。只把可自定义的快捷方式放到图标栏，
    // 共享 Dot 是该组件的 children，仍需放回会话列表上方。
    let menu = props(
        render,
        "ObjectExpression",
        &["availableDestinations", "customizationActive", "showCustomizeSidebarAction", "children"],
    )?;
    let rail = props(render, "ObjectExpression", &["data-sidebar-navigation-root", "children"])?;
    let rail_children = ast.property_value(rail, "children").ok_or_else(unsupported)?;

    let mount = props(
        ast.root,
        "ObjectExpression",
        &["leftPanelSlot", "leadingSidebarSlot"],
    )?;
    let page = function(ast, mount).ok_or_else(unsupported)?;
    let sidebar_props = props(page, "ObjectExpression", &["contextualNavigation"])?;
    let jsx_type = |props| {
        ast.parent(props)
            .and_then(|node| ast.array(node, "arguments").first().copied())
            .ok_or_else(unsupported)
    };
    // 页脚外层按账号提供用量，内层按版本组合个人资料、用量和伴侣入口。
    let footer = props(ast.root, "ObjectExpression", &["hideUpdate", "profile", "usage"])?;
    let usage = ast
        .enclosing(footer, |node| {
            ast.kind(node) == "ObjectExpression"
                && ast.property(node, "footer").is_some()
                && ast.property(node, "children").is_some()
        })
        .ok_or_else(unsupported)?;
    let profile = props(footer, "ObjectExpression", &["hideUsage"])?;
    let usage_component = jsx_type(usage)?;
    let destination = jsx_type(props(
        render,
        "ObjectExpression",
        &["item", "showCustomizeSidebarAction", "sidebarCustomizationEnabled"],
    )?)?;
    let sidebar = jsx_type(sidebar_props)?;
    let sidebar_fn = ast
        .binding(sidebar)
        .map(|b| ast.binding_declaration(b))
        .ok_or_else(unsupported)?;
    let content = props(sidebar_fn, "ObjectExpression", &["contextualNavigation"])?;
    let component = jsx_type(content)?;
    // 复用原生侧栏按钮对当前路由的区域判断。功能页不一定有独立侧栏。
    let home_check = unique(
        ast.all(ast.root, |node| {
            ast.kind(node) == "BinaryExpression"
                && ast.child(node, "left").is_some_and(|left| ast.field(left, "value") == "home")
                && ast.child(node, "right").is_some_and(|right| {
                    call(ast, right)
                        && matches!(ast.array(right, "arguments").as_slice(), [location] if call(ast, ast.value(*location)))
                })
        }),
        "无法识别原生侧栏的主页判断",
    )?;
    let area = ast.child(home_check, "right")
        .and_then(|check| ast.child(check, "callee"))
        .ok_or_else(unsupported)?;
    // 原生图标和会话导航都从侧边栏 Provider 读取桌面组件。
    let container = unique(
        ast.all(sidebar_fn, |node| {
            ast.kind(node) == "ObjectExpression"
                && ast
                    .property_value(node, "id")
                    .is_some_and(|id| ast.field(id, "value") == "app-shell-sidebar")
        }),
        "无法识别原生导航容器",
    )?;
    let root = declaration(ast, container)
        .and_then(|decl| ast.child(decl, "id"))
        .ok_or_else(unsupported)?;
    let provider = jsx_type(unique(
        ast.all(sidebar_fn, |node| {
            ast.kind(node) == "ObjectExpression"
                && ast
                    .property_value(node, "children")
                    .is_some_and(|child| ast.same_binding(root, child))
        }),
        "无法识别原生导航上下文",
    )?)?;
    let slot_props = ast
        .enclosing(sidebar, |node| {
            ast.kind(node) == "ObjectExpression"
                && ast.property(node, "children").is_some()
                && ast.property(node, "mode").is_none()
        })
        .ok_or_else(unsupported)?;
    let row = props(
        ast.root,
        "ObjectExpression",
        &["data-app-shell-workspace-row"],
    )?;
    let shell = function(ast, row).ok_or_else(unsupported)?;
    let slots = props(
        shell,
        "ObjectPattern",
        &["leftPanelSlot", "leadingSidebarSlot"],
    )?;
    let slot = ast.property_value(slots, "leftPanelSlot").unwrap();
    let leading = ast
        .property_value(slots, "leadingSidebarSlot")
        .ok_or_else(unsupported)?;
    let frame = props(
        shell,
        "ObjectExpression",
        &["navigation", "visibleLeftPanelWidth", "children"],
    )?;
    let frame_content = ast
        .property_value(frame, "children")
        .ok_or_else(unsupported)?;
    let floating_props = props(
        shell,
        "ObjectExpression",
        &["floatingLeftPanelWidth", "leftPanel"],
    )?;
    let assigned = |id| {
        ast.enclosing(id, |node| ast.kind(node) == "AssignmentExpression")
            .and_then(|expr| ast.child(expr, "left"))
            .ok_or_else(unsupported)
    };
    let floating = assigned(floating_props)?;
    let in_array = |root, binding| {
        unique(
            ast.all(root, |node| {
                ast.same_binding(node, binding)
                    && ast
                        .parent(node)
                        .is_some_and(|p| ast.kind(p) == "ArrayExpression")
            }),
            "无法识别原生侧边栏在工作区中的位置",
        )
    };
    let preview = in_array(shell, floating)?;
    // 新版的固定栏与悬浮栏只提供挂载节点，真正的会话栏由同级 portal 渲染。
    let panel_source = ast.property_value(floating_props, "leftPanel")
        .and_then(|node| ast.child(node, "object"));
    let portal = panel_source.and_then(|source| {
        ast.array(ast.parent(preview)?, "elements").into_iter().find(|&node| {
            ast.kind(node) == "MemberExpression" && ast.name(node).as_deref() == Some("portal")
                && ast.child(node, "object").is_some_and(|object| ast.same_binding(object, source))
        })
    });
    let panel_props = props(
        shell,
        "ObjectExpression",
        &["collapsible", "reserveTitlebar", "visibleWidth"],
    )?;
    // 新版把宽度等参数提取为共享对象。固定栏展开该对象，另一分支仅将其作为 panel 传递。
    let panel = if ast.parent(panel_props).is_some_and(|node| ast.kind(node) == "VariableDeclarator") {
        let spread = unique(
            ast.all(shell, |node| {
                ast.kind(node) == "SpreadElement"
                    && ast.child(node, "argument").is_some_and(|arg| ast.value(arg) == panel_props)
            }),
            "无法识别原生固定侧栏的渲染位置",
        )?;
        declaration(ast, spread)
            .and_then(|decl| ast.child(decl, "id"))
            .ok_or_else(unsupported)?
    } else {
        assigned(panel_props)?
    };
    let wrapper = unique(
        ast.all(shell, |node| {
            ast.kind(node) == "ObjectExpression"
                && ast
                    .property_value(node, "children")
                    .is_some_and(|child| ast.same_binding(child, panel))
        }),
        "无法识别原生会话栏动画容器",
    )?;
    let left = in_array(row, assigned(wrapper)?)?;
    // 工作区的可用宽度由原生 leadingSidebarSlot 的宽度信号计算。
    // 同步更新读取及其 React 缓存依赖，保留上下文栏本身的实际宽度。
    let widths = ast.all(shell, |node| {
        ast.kind(node) == "ChainExpression"
            && ast.child(node, "expression").is_some_and(|expr| {
                ast.name(expr).as_deref() == Some("width")
                    && ast
                        .child(expr, "object")
                        .is_some_and(|obj| ast.same_binding(obj, leading))
            })
    });
    if widths.is_empty() {
        return Err(unsupported());
    }
    let insert = ast.start(sidebar_fn);
    let react = react(ast, render)?;
    let replace = |node, text| Edit {
        start: ast.start(node),
        end: ast.end(node),
        text,
    };
    let destinations = ast.text(assigned(menu)?);
    let mut changes = vec![
        Edit { start: insert, end: insert, text: format!(
            "const panelSidebarSplit=globalThis.__codexPanelSidebarLayoutV1__.splitSidebar({react},{},{},{},{},{},{});",
            ast.text(component), ast.text(provider), ast.text(usage_component),
            ast.text(jsx_type(footer)?), ast.text(jsx_type(profile)?), ast.text(area)
        ) },
        Edit { start: ast.start(slot_props) + 1, end: ast.start(slot_props) + 1,
            text: format!("panelSidebarProps:{},", ast.text(sidebar_props)) },
        // 图标栏常驻。会话和功能页导航共用原生可折叠左栏，固定的 leadingSidebarSlot 独立保留。
        replace(slot, "panelOriginalSlot".into()),
        after_declaration(ast, declaration(ast, slots).ok_or_else(unsupported)?, format!(
            "const panelLayout=panelSidebarSplit.useLayout(panelOriginalSlot,{0}),{{inset:panelInset,leftSlot:{1}}}=panelLayout;",
            ast.text(leading), ast.text(slot)
        ))?,
        Edit { start: ast.start(row)+1, end: ast.start(row)+1,
            text: r#"style:{"--codex-panel-rail-width":panelSidebarSplit.width+"px"},"#.into() },
        replace(frame_content, format!("{react}.createElement(panelSidebarSplit.Shell.Provider,{{value:{{...panelLayout,slot:panelOriginalSlot,floating:{},portal:{}}}}},{})",
            ast.text(floating), portal.map_or("null", |node| ast.text(node)), ast.text(frame_content))),
        replace(left, format!("{react}.createElement(panelSidebarSplit.Panels,null,{})",ast.text(left))),
        replace(component, "panelSidebarSplit.Content".into()),
        replace(usage_component, "panelSidebarSplit.InlineFooter".into()),
        replace(rail_children, format!("{react}.createElement(panelSidebarSplit.RailItems,{{Row:{},shortcuts:{destinations}}})", ast.text(destination))),
        replace(shortcuts, format!(
            "{}?panelSidebarSplit.historyTop({},{destinations}):{}",
            ast.text(callback), ast.text(shortcuts), ast.text(shortcuts)
        )),
    ];
    for node in [Some(preview), portal].into_iter().flatten() {
        changes.push(replace(node, format!("{react}.createElement(panelSidebarSplit.OutsideRail,null,{})", ast.text(node))));
    }
    changes.extend(
        widths
            .into_iter()
            .map(|id| replace(id, "panelInset".into())),
    );
    Ok(Some(edits(&ast.source, changes)?))
}

fn sidebar_layout_selector(
    ast: &Ast,
    module: &str,
    context: &Context,
    native_read: Id,
) -> Result<Option<String>, ApiError> {
    let gate = function(ast, native_read)
        .and_then(|callback| ast.parent(callback))
        .and_then(|family| declaration(ast, family))
        .and_then(|binding| ast.child(binding, "id"))
        .ok_or_else(|| failure("Native sidebar layout gate is unavailable"))?;
    // 新版先把侧栏能力和灰度开关合成一个信号，再由布局选择器读取。
    // 从同一条或表达式取出能力读取，避免把后面的工作区模式当成布局权限。
    let combined = ast.all(ast.root, |node| {
        ast.kind(node) == "LogicalExpression"
            && ast.field(node, "operator") == "||"
            && ast.child(node, "right").is_some_and(|right| {
                call(ast, right)
                    && matches!(ast.array(right, "arguments").as_slice(),
                    [input] if ast.same_binding(*input, gate))
            })
    });
    let (selector_gate, combined_read) = match combined.as_slice() {
        [node] => {
            let signal = declaration(ast, *node)
                .and_then(|decl| ast.child(decl, "id"))
                .ok_or_else(|| failure("Native sidebar layout gate is unavailable"))?;
            (signal, ast.child(*node, "left"))
        }
        _ => (gate, None),
    };
    let condition = unique(
        ast.all(ast.root, |node| {
            ast.kind(node) == "IfStatement"
                && ast.child(node, "consequent").is_some_and(|statement| {
                    ast.kind(statement) == "ReturnStatement"
                        && ast
                            .child(statement, "argument")
                            .is_some_and(|value| ast.field(value, "value") == "legacy")
                })
                && ast.child(node, "test").is_some_and(|test| {
                    !ast.all(test, |id| ast.same_binding(id, selector_gate))
                        .is_empty()
                })
        }),
        "Native sidebar layout selector is unavailable",
    )?;
    let selector = function(ast, condition).unwrap();
    let reader = ast
        .array(selector, "params")
        .get(1)
        .copied()
        .ok_or_else(|| failure("Native sidebar layout reader is unavailable"))?;
    let capability_read = if let Some(read) = combined_read {
        read
    } else {
        unique(
            ast.all(selector, |node| {
                ast.kind(node) == "CallExpression"
                    && ast.start(node) < ast.start(condition)
                    && ast
                        .child(node, "callee")
                        .is_some_and(|callee| ast.same_binding(callee, reader))
                    && matches!(ast.array(node, "arguments").as_slice(), [arg]
                    if ast.kind(*arg) == "MemberExpression")
            }),
            "Native sidebar layout capability is unavailable",
        )?
    };
    let capability = ast
        .array(capability_read, "arguments")
        .first()
        .copied()
        .filter(|arg| ast.kind(*arg) == "MemberExpression")
        .ok_or_else(|| failure("Native sidebar layout capability is unavailable"))?;
    let dependency = context.resolve(module, capability)?;
    if dependency.module == module || !sidebar_layout_candidate(&dependency.ast.source) {
        return Err(failure("Native sidebar layout capability is unavailable"));
    }
    let namespace = ast.child(capability, "object").unwrap();
    let reader = ast.child(native_read, "callee").unwrap();
    Ok(Some(edits(
        &ast.source,
        vec![Edit {
            start: ast.start(native_read),
            end: ast.end(native_read),
            text: format!(
                "{}({}.panelSidebarLayoutEnabled$)",
                ast.text(reader),
                ast.text(namespace)
            ),
        }],
    )?))
}

fn sidebar_layout_gate(ast: &Ast, native_read: Id) -> Result<Option<String>, ApiError> {
    let callback = function(ast, native_read)
        .ok_or_else(|| failure("Native sidebar layout capability reader is unavailable"))?;
    let family = ast
        .parent(callback)
        .filter(|node| ast.kind(*node) == "CallExpression")
        .ok_or_else(|| failure("Native sidebar layout capability signal is unavailable"))?;
    let binding = declaration(ast, family)
        .ok_or_else(|| failure("Native sidebar layout capability declaration is unavailable"))?;
    let declaration_start = ast.start(ast.parent(binding).unwrap());
    let scope = ast.array(family, "arguments")[0];
    let constructor = ast.child(family, "callee").unwrap();
    let namespace = ast
        .child(ast.unwrap(constructor), "object")
        .ok_or_else(|| failure("Native sidebar layout signal namespace is unavailable"))?;
    let export_params = ast.array(ast.root, "params");
    let [_, exports, require] = export_params.as_slice() else {
        return Err(failure("Native sidebar layout factory is unavailable"));
    };
    let reader = ast.text(ast.child(native_read, "callee").unwrap());
    let runtime = "globalThis.__codexPanelSidebarLayoutV1__";
    // 布局及访问信号共用同一个偏好，继续由宿主判断访问权限和页面布局。
    let preference = format!(
        "const panelSidebarLayoutPreference=(0,{}.vP)({},{runtime}.getSnapshot,{{\
         getServerSnapshot:()=>\"system\",onMount(set){{set({runtime}.getSnapshot());\
         return {runtime}.subscribe(()=>set({runtime}.getSnapshot()));}}}});\
         const panelSidebarLayoutEnabled=({})({},({{get:{reader}}})=>{{\
         const layout={reader}(panelSidebarLayoutPreference);\
         return layout===\"system\"?{}:layout===\"rail\";}});\
         {}.d({},{{}},{{panelSidebarLayoutEnabled$:panelSidebarLayoutEnabled}});",
        ast.text(namespace),
        ast.text(scope),
        ast.text(constructor),
        ast.text(scope),
        ast.text(native_read),
        ast.text(*require),
        ast.text(*exports),
    );
    Ok(Some(edits(
        &ast.source,
        vec![
            Edit {
                start: declaration_start,
                end: declaration_start,
                text: preference,
            },
            Edit {
                start: ast.start(native_read),
                end: ast.end(native_read),
                text: format!("{reader}(panelSidebarLayoutEnabled)"),
            },
        ],
    )?))
}

pub fn sidebar_entry_candidate(source: &str) -> bool {
    sidebar_entry_menu_candidate(source) || sidebar_entry_destinations_candidate(source)
}

fn sidebar_entry_menu_candidate(source: &str) -> bool {
    source.contains("data-sidebar-navigation-root")
        && source.contains("sidebarElectron.customizationNavigation")
}

pub(super) fn sidebar_entry_destinations_candidate(source: &str) -> bool {
    source.contains("data-sidebar-primary-navigation")
        && source.contains("sidebarCustomization.customizeSidebar")
        && source.contains("availableDestinations")
}

pub fn sidebar_entry(
    source: &str,
    module: &str,
    context: &Context,
) -> Result<Option<String>, ApiError> {
    if !sidebar_entry_candidate(source) || source.contains("__codexPanelSidebarEntryV1__") {
        return Ok(None);
    }
    let ast = context.ast(module)?;
    if sidebar_entry_menu_candidate(source) {
        return sidebar_entry_menu(&ast, context);
    }
    let props = unique(
        ast.all(ast.root, |node| {
            ast.kind(node) == "ObjectPattern"
                && ["availableDestinations", "customizationActive", "showCustomizeSidebarAction"]
                    .iter()
                    .all(|name| ast.property(node, name).is_some())
        }),
        "Native sidebar destinations are unavailable",
    )?;
    let render = function(&ast, props).unwrap();
    let props_declaration = declaration(&ast, props)
        .ok_or_else(|| failure("Native sidebar props are unavailable"))?;
    let destinations = ast.property(props, "availableDestinations").unwrap();
    let destinations_name = ast.child(destinations, "value").unwrap();
    let customize = ast.property_value(props, "showCustomizeSidebarAction").unwrap();
    let native_jsx = unique(
        ast.all(render, |node| {
            ast.kind(node) == "CallExpression"
                && ast.array(node, "arguments").get(1).is_some_and(|object| {
                    ast.property(*object, "data-sidebar-primary-navigation").is_some()
                })
        }),
        "Native sidebar renderer is unavailable",
    )?;
    let jsx = ast
        .child(ast.unwrap(ast.child(native_jsx, "callee").unwrap()), "object")
        .ok_or_else(|| failure("Native sidebar JSX runtime is unavailable"))?;
    let native_context = unique(
        ast.all(render, |node| {
            ast.kind(node) == "MemberExpression" && ast.name(node).as_deref() == Some("useContext")
        }),
        "Native sidebar React runtime is unavailable",
    )?;
    let react = ast.text(ast.child(native_context, "object").unwrap());
    let account = unique(
        ast.all(render, |node| {
            ast.kind(node) == "MemberExpression" && ast.name(node).as_deref() == Some("Z")
                && ast.parent(node).is_some_and(|parent| {
                    ast.kind(parent) == "CallExpression"
                        && ast.child(parent, "callee") == Some(node)
                        && ast.array(parent, "arguments").len() == 2
                })
        }),
        "Native sidebar customization state is unavailable",
    )?;
    let account_read = ast.parent(account).unwrap();
    let account_id = ast.array(account_read, "arguments")[1];
    let state_namespace = ast.text(ast.child(account, "object").unwrap());
    let more = unique(
        ast.all(render, |node| {
            ast.kind(node) == "CallExpression"
                && ast.array(node, "arguments").get(1).is_some_and(|object| {
                    ast.property(*object, "sidebarMode").is_some()
                        && ast.property(*object, "items").is_some()
                        && ast.property(*object, "showCustomizeSidebarAction").is_some()
                })
        }),
        "Native sidebar More menu is unavailable",
    )?;
    let more_args = ast.array(more, "arguments");
    let more_show = ast.property_value(more_args[1], "showCustomizeSidebarAction").unwrap();
    let more_render = ast.value(more_args[0]);
    let more_disabled = unique(
        ast.all(more_render, |node| {
            ast.kind(node) == "LogicalExpression"
                && ast.field(node, "operator") == "&&"
                && ast.child(node, "right").is_some_and(|right| ast.text(right) == "!1")
                && function(&ast, node).is_some_and(|check| {
                    ast.array(check, "params").first().is_some_and(|param| {
                        ast.property(*param, "items").is_some_and(|_| {
                            ast.property_value(*param, "showCustomizeSidebarAction").is_some_and(|show| {
                                ast.child(node, "left").is_some_and(|left| ast.same_binding(left, show))
                            })
                        })
                    })
                })
        }),
        "Native sidebar More availability is unsupported",
    )?;
    let destinations_declaration = ast.end(ast.parent(props_declaration).unwrap());
    let jsx = ast.text(jsx);
    let entry = format!(
        r#"
        const panelShortcut=globalThis.__codexPanelSidebarEntryV1__;
        const panelShortcutOpen={react}.useSyncExternalStore(panelShortcut.subscribe,panelShortcut.getSnapshot,panelShortcut.getSnapshot);
        {react}.useLayoutEffect(()=>{{
            if(panelShortcut.registered)return;
            panelShortcut.registered=true;
            queueMicrotask(()=>globalThis.__codexPanelInjection__?.refresh());
        }},[panelShortcut]);
        const panelShortcutLabel=/^zh(?:-|$)/i.test(document.documentElement.lang||navigator.language)?"任务面板":"Panel";
        const {name}={react}.useMemo(()=>{{
            const destinations=panelShortcutOpen
                ?panelOriginalDestinations.map(item=>item.isCurrentDestination?{{...item,isCurrentDestination:false}}:item)
                :panelOriginalDestinations;
            const icon={jsx}.jsx("svg",{{className:"icon-leading",viewBox:"0 0 24 24",fill:"none",
                stroke:"currentColor",strokeWidth:1.8,strokeLinecap:"round",strokeLinejoin:"round",
                "aria-hidden":true,children:{jsx}.jsxs({jsx}.Fragment,{{children:[
                    {jsx}.jsx("rect",{{x:3.5,y:4,width:17,height:16,rx:2.5}}),
                    {jsx}.jsx("path",{{d:"M9 4v16M14.5 8h2.5M14.5 12h2.5M14.5 16h2.5"}})
                ]}})}});
            return [{{id:"builtin:codex-panel",label:panelShortcutLabel,icon,largeIcon:icon,
                isCurrentDestination:panelShortcutOpen,visibleByDefault:true,hasUnreadActivity:false,
                onSelect:panelShortcut.select}},...destinations];
        }},[panelOriginalDestinations,panelShortcutOpen,panelShortcutLabel,panelShortcut]);
        "#,
        name = ast.text(destinations_name)
    );
    Ok(Some(edits(source, vec![
        Edit {
            start: ast.start(destinations),
            end: ast.end(destinations),
            text: "availableDestinations:panelOriginalDestinations".into(),
        },
        Edit { start: destinations_declaration, end: destinations_declaration, text: entry },
        Edit {
            start: ast.start(account_id),
            end: ast.end(account_id),
            text: format!("{}??{state_namespace}.V", ast.text(account_id)),
        },
        Edit { start: ast.start(more_show), end: ast.end(more_show), text: ast.text(customize).into() },
        Edit {
            start: ast.start(more_disabled),
            end: ast.end(more_disabled),
            text: ast.text(ast.child(more_disabled, "left").unwrap()).into(),
        },
    ])?))
}

fn sidebar_entry_menu(ast: &Ast, context: &Context) -> Result<Option<String>, ApiError> {
    let render = unique(
        ast.all(ast.root, |node| {
            ast.kind(node) == "CallExpression"
                && ast.array(node, "arguments").get(1).is_some_and(|props| {
                    ["availableDestinations", "customizationActive", "showCustomizeSidebarAction"]
                        .iter()
                        .all(|name| ast.property(*props, name).is_some())
                })
        }),
        "Native sidebar customization renderer is unavailable",
    )?;
    let args = ast.array(render, "arguments");
    let (destinations_module, _) = context.imported(ast, args[0])
        .ok_or_else(|| failure("Native sidebar destinations component is unavailable"))?;
    let destinations = context.catalog.modules.get(&destinations_module)
        .ok_or_else(|| failure("未找到侧边栏快捷方式模块"))?;
    if !sidebar_entry_destinations_candidate(&destinations.source) {
        return Ok(None);
    }
    let available = ast.property_value(args[1], "availableDestinations").unwrap();
    let active = ast.property_value(args[1], "customizationActive").unwrap();
    let menu = ast.property_value(args[1], "showCustomizeSidebarAction").unwrap();
    let has_destinations = unique(
        ast.all(ast.value(active), |node| {
            let length_check = ast.value(node);
            ast.kind(node) == "Identifier"
                && ast.kind(length_check) == "BinaryExpression"
                && ast.field(length_check, "operator") == ">"
                && ast.child(length_check, "right").is_some_and(|right| ast.field(right, "value") == 0)
                && ast.child(length_check, "left").is_some_and(|length| {
                    ast.name(length).as_deref() == Some("length")
                        && ast.child(length, "object").is_some_and(|items| ast.same_binding(items, available))
                })
                && ast.all(ast.value(menu), |condition| ast.same_binding(condition, node)).len() == 1
        }),
        "Native sidebar customization availability is unsupported",
    )?;
    // Codex checks this before the destinations component adds the Panel shortcut.
    let length_check = ast.value(has_destinations);
    Ok(Some(edits(&ast.source, vec![Edit {
        start: ast.start(length_check),
        end: ast.end(length_check),
        text: format!("{}||!!globalThis.__codexPanelSidebarEntryV1__", ast.text(length_check)),
    }])?))
}

pub fn force_reload_skills(
    source: &str,
    module: &str,
    context: &Context,
) -> Result<Option<String>, ApiError> {
    if !source.contains("providePlanCommand") {
        return Ok(None);
    }
    let ast = context.ast(module)?;
    let renders = ast.all(ast.root, |node| {
        ast.kind(node) == "CallExpression"
            && ast.array(node, "arguments").get(1).is_some_and(|props| {
                ["providePlanCommand", "composerMode", "hostId", "roots"]
                    .iter()
                    .all(|key| ast.property(*props, key).is_some())
            })
    });
    if renders.is_empty() {
        return Ok(None);
    }
    let render = unique(renders, "Native planning skill component is ambiguous")?;
    let planning = ast.value(ast.array(render, "arguments")[0]);
    let composer = function(&ast, render).ok_or_else(|| failure("Native composer is unavailable"))?;
    let command = unique(
        ast.all(composer, |node| {
            call(&ast, node)
                && function(&ast, node) == Some(composer)
                && ast.array(node, "arguments").first().is_some_and(|arg| {
                    ast.field(*arg, "value") == "composer.addPhotos"
                })
        }),
        "Native composer command hook is unavailable",
    )?;
    let react = react(&ast, composer)?;
    let declaration = unique(
        ast.all(planning, |node| {
            ast.kind(node) == "VariableDeclarator"
                && ast.child(node, "id").is_some_and(|pattern| {
                    ast.kind(pattern) == "ObjectPattern"
                        && ast.property(pattern, "skills").is_some()
                })
                && ast.child(node, "init").is_some_and(|init| {
                    call(&ast, init) && ast.array(ast.unwrap(init), "arguments").len() == 3
                })
        }),
        "Native planning skills hook is unavailable",
    )?;
    let skills = ast.unwrap(ast.child(declaration, "init").unwrap());
    let native_skills = context.resolve(module, ast.child(skills, "callee").unwrap())?;
    if !native_skills.ast.text(native_skills.node).contains("forceReloadSkills") {
        return Err(failure("Native skills reload command is unavailable"));
    }
    let args = ast.array(skills, "arguments");
    let enabled = unique(
        binding_values(&ast, args[2], &mut HashSet::new())
            .into_iter()
            .filter_map(|options| ast.property_value(options, "enabled"))
            .collect(),
        "Native planning skills gate is unavailable",
    )?;
    let mode = unique(
        ast.all(planning, |node| ast.kind(node) == "ObjectPattern")
            .into_iter()
            .filter_map(|pattern| ast.property_value(pattern, "composerMode"))
            .collect(),
        "Native composer mode is unavailable",
    )?;
    let command_hook = ast.text(ast.child(command, "callee").unwrap());
    let pattern = ast.child(declaration, "id").unwrap();
    let runtime = "globalThis.__codexPanelForceReloadSkillsV1__";
    let start = body_start(&ast, ast.root)?;
    // 技能组件的局部变量可能遮蔽原生 React 和命令模块的导入名。
    let hooks = format!(
        "const panelUseForceReloadSkillsPreference=()=>\
         (0,{react}.useSyncExternalStore)({runtime}.subscribe,{runtime}.getSnapshot);\
         const panelUseForceReloadSkillsCommand=(handler,options)=>\
         ({command_hook})(\"forceReloadSkills\",handler,options);"
    );
    let register = format!(
        "panelUseForceReloadSkillsCommand(panelForceReloadSkills,{{\
         enabled:panelUseForceReloadSkillsPreference()&&!({})&&{}===\"local\"&&{}!==\"cloud\",\
         priority:\"fallback\"}});",
        ast.text(enabled), ast.text(args[1]), ast.text(mode)
    );
    Ok(Some(edits(source, vec![
        Edit { start, end: start, text: hooks },
        Edit {
            start: ast.start(pattern) + 1,
            end: ast.start(pattern) + 1,
            text: "forceReload:panelForceReloadSkills,".into(),
        },
        after_declaration(&ast, declaration, register)?,
    ])?))
}

fn quota_signal(context: &Context, module: &str, id: Id) -> Result<bool, ApiError> {
    let resolved = context.resolve(module, id)?;
    let ast = &resolved.ast;
    let node = ast.value(resolved.node);
    if !call(ast, node) {
        return Ok(false);
    }
    for callback in ast
        .array(node, "arguments")
        .into_iter()
        .filter(|node| ast.is_function(*node))
    {
        let Some(returned) = ast.return_value(callback) else {
            continue;
        };
        for array in ast.all(returned, |node| ast.kind(node) == "ArrayExpression") {
            let reasons = ast
                .array(array, "elements")
                .into_iter()
                .map(|mut node| {
                    node = ast.unwrap(node);
                    while ast.kind(node) == "LogicalExpression" {
                        if let Some(right) = ast.child(node, "right") {
                            node = ast.unwrap(right);
                        } else {
                            break;
                        }
                    }
                    ast.field(node, "value").clone()
                })
                .collect::<Vec<_>>();
            if reasons.len() == 2
                && reasons.contains(&json!("reserve-limit"))
                && reasons.contains(&json!("usage-limit"))
            {
                return Ok(true);
            }
        }
    }
    Ok(false)
}

pub fn quota(source: &str, module: &str, context: &Context) -> Result<Option<String>, ApiError> {
    if !source.contains("data-codex-composer-root") || source.contains("panelQuotaEnabled") {
        return Ok(None);
    }
    let ast = context.ast(module)?;
    let roots = ast.all(ast.root, |node| {
        ast.kind(node) == "Property"
            && ast.name(node).as_deref() == Some("data-codex-composer-root")
    });
    if roots.is_empty() {
        return Ok(None);
    }
    let mut functions = roots
        .iter()
        .filter_map(|node| function(&ast, *node))
        .collect::<Vec<_>>();
    functions.sort();
    functions.dedup();
    let candidates = functions
        .into_iter()
        .filter_map(|function| {
            let submitted = ast.all(function, |node| {
                ast.kind(node) == "Property"
                    && matches!(
                        ast.name(node).as_deref(),
                        Some("submitDisabledReasons" | "submitDisabled")
                    )
                    && self::function(&ast, node) == Some(function)
            });
            (!submitted.is_empty()).then_some((function, submitted))
        })
        .collect::<Vec<_>>();
    if candidates.is_empty() {
        return Ok(None);
    }
    if candidates.len() != 1 {
        return Err(failure("Native composer is ambiguous"));
    }
    let (function, submitted) = &candidates[0];
    let active = dependencies(
        &ast,
        submitted
            .iter()
            .filter_map(|node| ast.child(*node, "value"))
            .collect(),
    );
    let calls = ast.all(*function, |node| {
        ast.kind(node) == "CallExpression" && active.contains(&node)
    });
    let mut signals = Vec::new();
    for call in &calls {
        let args = ast.array(*call, "arguments");
        if args.len() == 2 && quota_signal(context, module, args[0])? {
            signals.push(*call);
        }
    }
    let reasons = ast.all(*function, |node| {
        active.contains(&node)
            && ast.kind(node) == "LogicalExpression"
            && ast.child(node, "right").is_some_and(|node| {
                matches!(
                    ast.field(ast.unwrap(node), "value").as_str(),
                    Some("reserve-limit" | "usage-limit")
                )
            })
    });
    let (host, host_quota, work_quota) = if !signals.is_empty() {
        let read = unique(signals.clone(), "Native quota signal read is ambiguous")?;
        (ast.array(read, "arguments")[1], None, None)
    } else if !reasons.is_empty() {
        let reserve = unique(
            reasons
                .iter()
                .copied()
                .filter(|node| {
                    ast.child(*node, "right").is_some_and(|right| {
                        ast.field(ast.unwrap(right), "value") == "reserve-limit"
                    })
                })
                .collect(),
            "Native reserve quota reason is ambiguous",
        )?;
        let left = ast.child(reserve, "left").unwrap();
        let read = unique(
            binding_values(&ast, left, &mut HashSet::new())
                .into_iter()
                .filter(|node| call(&ast, *node))
                .collect(),
            "Native reserve quota reader is unavailable",
        )?;
        let args = ast.array(read, "arguments");
        if args.len() < 2 {
            return Err(failure("Native reserve quota reader is unavailable"));
        }
        (args[1], Some(read), None)
    } else {
        let work = unique(
            calls
                .iter()
                .copied()
                .filter(|node| {
                    let args = ast.array(*node, "arguments");
                    args.len() == 1
                        && !ast
                            .all(args[0], |node| {
                                ast.kind(node) == "BinaryExpression"
                                    && matches!(
                                        ast.field(node, "operator").as_str(),
                                        Some("===" | "==")
                                    )
                                    && ["left", "right"].iter().any(|key| {
                                        ast.child(node, key).is_some_and(|node| {
                                            ast.field(ast.unwrap(node), "value") == "local"
                                        })
                                    })
                            })
                            .is_empty()
                })
                .collect(),
            "Native composer quota gate is unsupported",
        )?;
        let local = unique(
            ast.all(ast.array(work, "arguments")[0], |node| {
                ast.kind(node) == "BinaryExpression"
                    && ["left", "right"].iter().any(|key| {
                        ast.child(node, key)
                            .is_some_and(|node| ast.field(ast.unwrap(node), "value") == "local")
                    })
            }),
            "Native quota host is ambiguous",
        )?;
        let left = ast.child(local, "left").unwrap();
        let host = if ast.field(ast.unwrap(left), "value") == "local" {
            ast.child(local, "right").unwrap()
        } else {
            left
        };
        let work_object = ast
            .child(work, "callee")
            .map(|node| ast.unwrap(node))
            .and_then(|node| ast.child(node, "object"));
        let read = unique(
            calls
                .iter()
                .copied()
                .filter(|node| {
                    let args = ast.array(*node, "arguments");
                    args.len() == 2
                        && ast.same_binding(args[1], host)
                        && ast
                            .child(*node, "callee")
                            .map(|node| ast.unwrap(node))
                            .and_then(|node| ast.child(node, "object"))
                            .zip(work_object)
                            .is_some_and(|(a, b)| ast.same_binding(a, b))
                })
                .collect(),
            "Native host quota reader is unsupported",
        )?;
        (host, Some(read), Some(work))
    };
    let host_declaration = ast
        .binding(host)
        .and_then(|binding| declaration(&ast, ast.binding_node(binding)))
        .ok_or_else(|| failure("Native host quota reader is unsupported"))?;
    let host_read = ast
        .child(host_declaration, "init")
        .map(|node| ast.value(node))
        .ok_or_else(|| failure("Native host quota reader is unsupported"))?;
    let host_args = ast.array(host_read, "arguments");
    if !call(&ast, host_read) {
        return Err(failure("Native host quota reader is unsupported"));
    }
    let (thread, selector) = match host_args.as_slice() {
        [_, thread] => (*thread, None),
        [input] if call(&ast, *input) => {
            let input = ast.unwrap(*input);
            let args = ast.array(input, "arguments");
            let [_, thread] = args.as_slice() else {
                return Err(failure("Native host quota reader is unsupported"));
            };
            let selector = ast.child(input, "callee").unwrap();
            (*thread, Some(ast.text(ast.unwrap(selector))))
        }
        _ => return Err(failure("Native host quota reader is unsupported")),
    };
    let hook = ast
        .child(host_read, "callee")
        .map(|node| ast.text(ast.unwrap(node)))
        .ok_or_else(|| failure("Native quota hook is unavailable"))?;
    let provider = native_provider(context)?;
    let atoms = provider.map(|descriptor| {
        format!(
            "panelQuotaRequire({})[{}]",
            descriptor["id"], descriptor["exportName"]
        )
    });
    let runtime = "globalThis.__codexPanelProviderQuotaV1__";
    let read_atom = |atom: &str, key: &str| match selector {
        Some(selector) => format!("(0,{hook})((0,{selector})({atom},{key}))"),
        None => format!("(0,{hook})({atom},{key})"),
    };
    let read = format!(
        "const panelQuotaEnabled=(0,{}.useSyncExternalStore)({runtime}.subscribe,{runtime}.getSnapshot);\
         const panelQuotaTarget={};const panelQuotaThreadProvider={};const panelQuotaConfig={};\
         const panelQuotaProvider=panelQuotaThreadProvider??panelQuotaConfig.data?.model_provider;\
         const panelCustomQuota=panelQuotaEnabled&&{}===\"local\"&&typeof panelQuotaProvider===\"string\"&&panelQuotaProvider!==\"\"&&panelQuotaProvider!==\"openai\";",
        react(&ast, *function)?,
        read_atom(&atoms[0], ast.text(thread)),
        read_atom(&atoms[2], ast.text(thread)),
        read_atom(&atoms[1], "panelQuotaTarget"),
        ast.text(host)
    );
    let start = body_start(&ast, ast.root)?;
    let params = ast.array(ast.root, "params");
    if params.len() < 3 {
        return Err(failure("Native factory require is unavailable"));
    }
    let mut changes = vec![
        Edit {
            start,
            end: start,
            text: format!("const panelQuotaRequire={};", ast.text(params[2])),
        },
        after_declaration(&ast, host_declaration, read)?,
    ];
    if !signals.is_empty() {
        let mut node = signals[0];
        if selector.is_some() {
            node = ast
                .parent(node)
                .filter(|parent| call(&ast, *parent) && ast.array(*parent, "arguments") == [node])
                .ok_or_else(|| failure("Native composer quota gate is unsupported"))?;
        }
        changes.push(Edit {
            start: ast.start(node),
            end: ast.end(node),
            text: format!("((value)=>panelCustomQuota?null:value)({})", ast.text(node)),
        });
    } else if !reasons.is_empty() {
        for node in reasons {
            changes.push(Edit {
                start: ast.start(node),
                end: ast.end(node),
                text: format!(
                    "({})&&!panelCustomQuota&&{}",
                    ast.text(ast.child(node, "left").unwrap()),
                    ast.text(ast.child(node, "right").unwrap())
                ),
            });
        }
    } else {
        let gate = unique(
            submitted
                .iter()
                .copied()
                .filter(|node| ast.name(*node).as_deref() == Some("submitDisabled"))
                .collect(),
            "Native composer quota gate is unsupported",
        )?;
        let init = binding_values(&ast, ast.child(gate, "value").unwrap(), &mut HashSet::new());
        let bindings = [host_quota, work_quota]
            .into_iter()
            .flatten()
            .filter_map(|node| {
                declaration(&ast, node)
                    .and_then(|node| ast.child(node, "id"))
                    .and_then(|node| ast.binding(node))
            })
            .collect::<Vec<_>>();
        let references = init
            .into_iter()
            .flat_map(|root| {
                ast.all(root, |node| {
                    ast.kind(node) == "Identifier"
                        && ast
                            .binding(node)
                            .is_some_and(|binding| bindings.contains(&binding))
                })
            })
            .collect::<Vec<_>>();
        if references.len() != 2 {
            return Err(failure("Native composer quota gate is unsupported"));
        }
        for node in references {
            changes.push(Edit {
                start: ast.start(node),
                end: ast.end(node),
                text: format!("({}&&!panelCustomQuota)", ast.text(node)),
            });
        }
    }
    Ok(Some(edits(source, changes)?))
}

pub fn dot(source: &str, module: &str, context: &Context) -> Result<Option<String>, ApiError> {
    if !source.contains("isCapable") || source.contains("panelDotPreference") {
        return Ok(None);
    }
    let ast = context.ast(module)?;
    let mut candidates = Vec::new();
    for function in ast.all(ast.root, |node| ast.is_function(node)) {
        let parameters = ast.array(function, "params");
        let Some(request) = parameters
            .first()
            .copied()
            .filter(|node| ast.kind(*node) == "Identifier")
        else {
            continue;
        };
        let Some(reader) = parameters
            .iter()
            .copied()
            .find(|node| ast.kind(*node) == "ObjectPattern" && ast.property(*node, "get").is_some())
            .and_then(|node| ast.property_value(node, "get"))
        else {
            continue;
        };
        let lookups = ast.all(function, |node| {
            if ast.kind(node) != "VariableDeclarator" {
                return false;
            }
            let Some(init) = ast.child(node, "init").map(|node| ast.unwrap(node)) else {
                return false;
            };
            if ast.kind(init) != "MemberExpression" || !ast.boolean(init, "computed") {
                return false;
            }
            let Some(property) = ast.child(init, "property").map(|node| ast.unwrap(node)) else {
                return false;
            };
            ast.kind(property) == "MemberExpression"
                && ast.name(property).as_deref() == Some("name")
                && ast
                    .child(property, "object")
                    .is_some_and(|node| ast.same_binding(node, request))
        });
        if lookups.len() != 1
            || ast
                .all(function, |node| {
                    ast.kind(node) == "ObjectExpression"
                        && ast.property(node, "isCapable").is_some()
                })
                .is_empty()
        {
            continue;
        }
        if let Some(call) = ast
            .parent(function)
            .filter(|node| ast.kind(*node) == "CallExpression")
        {
            candidates.push((function, call, lookups[0], request, reader));
        }
    }
    if candidates.is_empty() {
        return Ok(None);
    }
    if candidates.len() != 1 {
        return Err(failure("Unsupported Rspack Dot capability structure"));
    }
    let (function, call, lookup, request, reader) = candidates[0];
    let family = ast
        .child(call, "callee")
        .ok_or_else(|| failure("Native reactive namespace for Dot unavailable"))?;
    let namespace = context
        .export_of(module, family)?
        .ok_or_else(|| failure("Native reactive namespace for Dot unavailable"))?;
    let namespace_id = namespace["id"]
        .as_str()
        .ok_or_else(|| failure("Native reactive namespace for Dot unavailable"))?;
    let native = context.ast(namespace_id)?;
    let mut signals = BTreeMap::<String, Value>::new();
    for (name, target) in native.exports() {
        let resolved = context.resolve(namespace_id, target)?;
        let function = resolved.ast.value(resolved.node);
        if !resolved.ast.is_function(function) {
            continue;
        }
        let Some(returned) = resolved
            .ast
            .return_value(function)
            .map(|node| resolved.ast.value(node))
        else {
            continue;
        };
        if !call_node(&resolved.ast, returned) {
            continue;
        }
        let signal_ast = &resolved.ast;
        let args = signal_ast.array(returned, "arguments");
        let tagged_signal = args
            .first()
            .is_some_and(|node| signal_ast.field(signal_ast.unwrap(*node), "value") == "signal");
        let scoped_signal = signal_ast
            .array(function, "params")
            .get(2)
            .is_some_and(|options| {
                ["onMount", "getServerSnapshot"].iter().all(|name| {
                    !signal_ast
                        .all(function, |node| {
                            signal_ast.name(node).as_deref() == Some(*name)
                                && signal_ast
                                    .child(node, "object")
                                    .is_some_and(|object| signal_ast.same_binding(object, *options))
                        })
                        .is_empty()
                })
            });
        if !tagged_signal && !scoped_signal {
            continue;
        }
        let identity = context.export_of(&resolved.module, function)?;
        let key = identity
            .map(|value| value.to_string())
            .unwrap_or_else(|| format!("{}:{}", resolved.module, resolved.ast.start(function)));
        let descriptor = json!({"id":namespace_id,"exportName":name});
        if !signals.contains_key(&key)
            || descriptor["exportName"].as_str() < signals[&key]["exportName"].as_str()
        {
            signals.insert(key, descriptor);
        }
    }
    if signals.len() != 1 {
        return Err(failure("Native signal helper for Dot unavailable"));
    }
    let signal = signals.into_values().next().unwrap();
    let scope = ast
        .array(call, "arguments")
        .into_iter()
        .find(|node| *node != function)
        .ok_or_else(|| failure("Native Dot scope is unavailable"))?;
    let lookup_id = ast
        .child(lookup, "id")
        .ok_or_else(|| failure("Native Dot lookup is unavailable"))?;
    let check=format!("if({}!=null&&({}.name===\"orbit\"||{}.name===\"orbit.navigation\")&&{}(panelDotPreference))return{{isLoading:false,isError:false,isCapable:true}};",ast.text(lookup_id),ast.text(request),ast.text(request),ast.text(reader));
    let insertion = after_declaration(&ast, lookup, check)?;
    let changed = edits(
        ast.text(call),
        vec![Edit {
            start: insertion.start - ast.start(call),
            end: insertion.end - ast.start(call),
            text: insertion.text,
        }],
    )?;
    let runtime = "globalThis.__codexPanelDotEntryV1__";
    let preference=format!("panelDotRequire({})[{}]({},()=>{runtime}.getSnapshot(),{{getServerSnapshot:()=>false,onMount(set){{set({runtime}.getSnapshot());return {runtime}.subscribe(()=>set({runtime}.getSnapshot()))}}}})",signal["id"],signal["exportName"],ast.text(scope));
    let start = body_start(&ast, ast.root)?;
    let params = ast.array(ast.root, "params");
    if params.len() < 3 {
        return Err(failure("Native factory require is unavailable"));
    }
    Ok(Some(edits(
        source,
        vec![
            Edit {
                start,
                end: start,
                text: format!("const panelDotRequire={};", ast.text(params[2])),
            },
            Edit {
                start: ast.start(call),
                end: ast.end(call),
                text: format!("((panelDotPreference)=>{changed})({preference})"),
            },
        ],
    )?))
}

fn call_node(ast: &Ast, node: Id) -> bool {
    ast.kind(ast.unwrap(node)) == "CallExpression"
}

pub fn queue(source: &str, module: &str, context: &Context) -> Result<Option<String>, ApiError> {
    if source.contains("data-codex-panel-queued-messages") || source.contains("panelQueueRequire") {
        return Ok(None);
    }
    if let Some(rail) = super::source_ast::queue_rail(source)? {
        return Ok(Some(rail));
    }
    if !source.contains("queuedMessages") {
        return Ok(None);
    }
    let ast = Ast::parse(source, true)?;
    let subscriptions = ast.all(ast.root, |node| {
        if ast.kind(node) != "CallExpression"
            || ast
                .child(node, "callee")
                .and_then(|node| ast.name(ast.unwrap(node)))
                .as_deref()
                != Some("subscribe")
        {
            return false;
        }
        ast.array(node, "arguments")
            .first()
            .and_then(|node| ast.property_value(*node, "field"))
            .is_some_and(|node| ast.field(node, "value") == "queuedMessages")
    });
    let candidates = subscriptions
        .into_iter()
        .filter_map(|node| {
            let callback = function(&ast, node)?;
            let subscription = ast.enclosing(callback, |node| {
                ast.kind(node) == "CallExpression"
                    && ast.array(node, "arguments").contains(&callback)
            })?;
            let callee = ast
                .child(subscription, "callee")
                .map(|node| ast.unwrap(node))?;
            (ast.kind(callee) == "MemberExpression"
                && ast.array(subscription, "arguments").len() >= 3)
                .then_some((subscription, callee))
        })
        .collect::<Vec<_>>();
    if candidates.is_empty() {
        return Ok(None);
    }
    if candidates.len() != 1 {
        return Err(failure("Native queued-follow-up subscription is ambiguous"));
    }
    let (subscription, callee) = candidates[0];
    let mut signals = BTreeMap::<String, Value>::new();
    for id in context.modules_containing("statsigEvaluations") {
        let tree = context.ast(&id)?;
        for member in tree.all(tree.root, |node| {
            tree.kind(node) == "MemberExpression"
                && tree.name(node).as_deref() == Some("statsigEvaluations")
        }) {
            let mount = tree.enclosing(member, |node| {
                tree.kind(node) == "Property" && tree.name(node).as_deref() == Some("onMount")
            });
            let create = mount.and_then(|mount| {
                tree.enclosing(mount, |node| tree.kind(node) == "CallExpression")
            });
            let declaration = create
                .and_then(|create| declaration(&tree, create))
                .and_then(|node| tree.child(node, "id"));
            if let Some(declaration) = declaration {
                if let Some(reference) = context.export_of(&id, declaration)? {
                    signals.insert(reference.to_string(), reference);
                }
            }
        }
    }
    let mut versions = BTreeMap::<String, Value>::new();
    for id in context.modules_containing("appServerVersion$") {
        let tree = context.ast(&id)?;
        for member in tree.all(tree.root, |node| {
            tree.kind(node) == "MemberExpression"
                && tree.name(node).as_deref() == Some("appServerVersion$")
        }) {
            let Some(read) = tree.parent(member).filter(|node| {
                tree.kind(*node) == "CallExpression"
                    && tree.array(*node, "arguments").contains(&member)
            }) else {
                continue;
            };
            let Some(callback) = function(&tree, read) else {
                continue;
            };
            let Some(mut result) = tree.return_value(callback).map(|node| tree.value(node)) else {
                continue;
            };
            if tree.kind(result) == "LogicalExpression"
                && tree.field(result, "operator") == "??"
                && tree.child(result, "right").is_some_and(|node| {
                    tree.kind(node) == "Literal" && tree.field(node, "value").is_null()
                })
            {
                result = tree.value(tree.child(result, "left").unwrap());
            }
            if result != read {
                continue;
            }
            let Some(create) = tree.parent(callback).filter(|node| {
                tree.kind(*node) == "CallExpression"
                    && tree.array(*node, "arguments").contains(&callback)
            }) else {
                continue;
            };
            if let Some(declaration) =
                declaration(&tree, create).and_then(|node| tree.child(node, "id"))
            {
                if let Some(reference) = context.export_of(&id, declaration)? {
                    versions.insert(reference.to_string(), reference);
                }
            }
        }
    }
    if signals.len() != 1 {
        return Err(failure("Native settings publication is unsupported"));
    }
    if versions.len() != 1 {
        return Err(failure("Native core version signal is unsupported"));
    }
    let publication = signals.into_values().next().unwrap();
    let version = versions.into_values().next().unwrap();
    let load = |reference: &Value| {
        format!(
            "panelQueueRequire({})[{}]",
            reference["id"], reference["exportName"]
        )
    };
    let reactive=format!("((...panelQueueArgs)=>panelQueueArgs[0].watch(({{get:panelQueueGet}})=>{{panelQueueGet({});panelQueueGet({},panelQueueArgs[1].hostId);return ({}) (...panelQueueArgs)}}))",load(&publication),load(&version),ast.text(ast.child(subscription,"callee").unwrap()));
    let start = body_start(&ast, ast.root)?;
    let parameters = ast.array(ast.root, "params");
    if parameters.len() < 3 {
        return Err(failure("Native queue factory require is unsupported"));
    }
    let _ = module;
    Ok(Some(edits(
        source,
        vec![
            Edit {
                start,
                end: start,
                text: format!("const panelQueueRequire={};", ast.text(parameters[2])),
            },
            Edit {
                start: ast.start(callee),
                end: ast.end(callee),
                text: reactive,
            },
        ],
    )?))
}

fn result_access_edits(ast: &Ast) -> Vec<Edit> {
    let mut changes = Vec::new();
    for object in ast.all(ast.root, |node| {
        ast.kind(node) == "ObjectExpression"
            && ast.property(node, "setServiceTier").is_some()
            && ast.property(node, "serviceTierAccess").is_none()
    }) {
        let Some(owner) = function(ast, object) else {
            continue;
        };
        let binding = ast
            .all(owner, |node| {
                ast.kind(node) == "VariableDeclarator"
                    && function(ast, node) == Some(owner)
                    && ast.child(node, "id").is_some_and(|pattern| {
                        ast.kind(pattern) == "ObjectPattern"
                            && ast.property(pattern, "serviceTierAccess").is_some()
                    })
            })
            .into_iter()
            .find(|node| {
                let pattern = ast.child(*node, "id").unwrap();
                let tier = ast.property_value(pattern, "serviceTierSettings");
                let target = ast.property_value(object, "serviceTierSettings");
                tier.zip(target)
                    .is_some_and(|(a, b)| ast.same_binding(a, b))
                    || ast
                        .array(pattern, "properties")
                        .into_iter()
                        .find(|node| ast.kind(*node) == "RestElement")
                        .and_then(|node| ast.child(node, "argument"))
                        .is_some_and(|rest| {
                            ast.array(object, "properties").into_iter().any(|node| {
                                ast.kind(node) == "SpreadElement"
                                    && ast
                                        .child(node, "argument")
                                        .is_some_and(|arg| ast.same_binding(arg, rest))
                            })
                        })
            });
        if let Some(binding) = binding {
            let access = ast
                .child(binding, "id")
                .and_then(|pattern| ast.property_value(pattern, "serviceTierAccess"))
                .unwrap();
            changes.push(Edit {
                start: ast.end(object) - 1,
                end: ast.end(object) - 1,
                text: format!(
                    "{}serviceTierAccess:{}",
                    if ast.array(object, "properties").is_empty() {
                        ""
                    } else {
                        ","
                    },
                    ast.text(access)
                ),
            });
        }
    }
    changes
}

fn custom_request_picker(ast: &Ast) -> Result<Vec<Edit>, ApiError> {
    // 普通聊天的模型菜单已实现速度子菜单，此处只连接选项和选择回调。
    for props in ast.all(ast.root, |id| {
        ast.kind(id) == "ObjectExpression"
            && [
                "modelPickerTriggerConfig",
                "onSelectModel",
                "selectedServiceTier",
                "onSelectServiceTier",
                "serviceTierOptions",
                "powerSelections",
            ]
            .iter()
            .all(|name| ast.property(id, name).is_some())
    }) {
        let Some(call) = ast
            .parent(props)
            .filter(|id| ast.kind(*id) == "CallExpression")
        else {
            continue;
        };
        let args = ast.array(call, "arguments");
        if args.len() != 2 || args[1] != props {
            continue;
        }
        // 菜单可以由嵌套回调渲染；强度选择器的上下文属于外层聊天组件。
        let mut matches: Vec<_> = ast.all(ast.root, |id| {
            ast.kind(id) == "Property" && ast.name(id).as_deref() == Some("resetContextKey")
        }).into_iter().filter_map(|anchor| {
            let owner = function(ast, anchor)?;
            if ast.start(owner) > ast.start(props) || ast.end(owner) < ast.end(props) { return None; }
            let value = ast.child(anchor, "value")?;
            let callee = ast.child(value, "callee")?;
            let scope = *ast.array(value, "arguments").first()?;
            (ast.name(ast.unwrap(callee)).as_deref() == Some("stringify") && ast.kind(scope) == "ArrayExpression"
                && ast.array(scope, "elements").len() == 3).then(|| (owner, ast.text(scope).to_owned()))
        }).collect();
        // Build 43690 移除了 resetContextKey，普通聊天菜单仍向原生查询传递这三个字段。
        if matches.is_empty() {
            for scope in ast.all(ast.root, |id| {
                ast.kind(id) == "ObjectExpression" && ast.array(id, "properties").len() == 3
            }) {
                let Some(owner) = function(ast, scope) else { continue };
                if ast.start(owner) > ast.start(props) || ast.end(owner) < ast.end(props) { continue; }
                let [Some(thread), Some(host), Some(cwd)] = ["conversationId", "hostId", "cwd"]
                    .map(|name| ast.property_value(scope, name)) else { continue };
                matches.push((owner, format!("[{},{},{}]", ast.text(thread), ast.text(host), ast.text(cwd))));
            }
        }
        let [(owner, scope)] = matches.as_slice() else { continue };
        let react = react(ast, *owner)?;
        // 原生菜单记录焦点时保留了所属 ComposerScope。同目录的两个草稿也有不同的 node。
        let composers = ast
            .all(*owner, |id| {
                ast.kind(id) == "ObjectExpression"
                    && ast.property(id, "input").is_some()
                    && ast.property(id, "escapeEvent").is_some()
            })
            .into_iter()
            .filter_map(|id| ast.property_value(id, "scope"))
            .filter(|id| ast.kind(*id) == "Identifier")
            .map(|id| ast.text(id))
            .collect::<BTreeSet<_>>();
        let composer = match composers.len() {
            1 => *composers.first().unwrap(),
            _ => "null",
        };
        return Ok(vec![
            Edit {
                start: ast.start(args[0]),
                end: ast.end(args[0]),
                text: "globalThis.__codexPanelProviderUltrafastV1__.RequestSpeedPicker".into(),
            },
            Edit {
                start: ast.start(props) + 1,
                end: ast.start(props) + 1,
                text: format!(
                    "panelPicker:{},panelReact:{react},panelSpeedScope:{},panelComposer:{composer},",
                    ast.text(args[0]),
                    scope
                ),
            },
        ]);
    }
    Ok(Vec::new())
}

fn model_menu(ast: &Ast) -> Result<Vec<Edit>, ApiError> {
    let candidates = ast.all(ast.root, |node| {
        ast.kind(node) == "VariableDeclarator"
            && ast.child(node, "id").is_some_and(|pattern| {
                ast.kind(pattern) == "ObjectPattern"
                    && ast.property(pattern, "serviceTierSettings").is_some()
                    && ast.property(pattern, "setServiceTier").is_some()
                    && ast.property(pattern, "serviceTierAccess").is_none()
            })
    });
    let mut changes = Vec::new();
    for settings in candidates {
        let Some(owner) = function(ast, settings) else {
            continue;
        };
        let pattern = ast.child(settings, "id").unwrap();
        let tier = ast.property_value(pattern, "serviceTierSettings").unwrap();
        let access = ast.all(owner, |node| {
            node != settings
                && ast.kind(node) == "VariableDeclarator"
                && function(ast, node) == Some(owner)
                && ast.child(node, "id").is_some_and(|pattern| {
                    ast.kind(pattern) == "ObjectPattern"
                        && ast.property(pattern, "serviceTierAccess").is_some()
                })
        });
        if access.len() != 1 {
            continue;
        }
        let allowed = ast
            .child(access[0], "id")
            .and_then(|pattern| ast.property_value(pattern, "serviceTierAccess"))
            .unwrap();
        // 菜单权限跟随设置返回值，不依赖 selectedServiceTier 的缓存次数或图标结构。
        changes.push(Edit {
            start: ast.start(pattern) + 1,
            end: ast.start(pattern) + 1,
            text: "serviceTierAccess:panelServiceTierAccess,".into(),
        });
        if let Some(binding) = ast.binding(allowed) {
            for reference in ast.references(binding) {
                let shorthand = ast.parent(*reference).filter(|parent| {
                    ast.kind(*parent) == "Property" && ast.boolean(*parent, "shorthand")
                });
                changes.push(match shorthand {
                    Some(parent) => Edit {
                        start: ast.start(parent),
                        end: ast.end(parent),
                        text: format!("{}:panelServiceTierAccess", ast.text(*reference)),
                    },
                    None => Edit {
                        start: ast.start(*reference),
                        end: ast.end(*reference),
                        text: "panelServiceTierAccess".into(),
                    },
                });
            }
        }
        let selected = ast.all(owner, |node| {
            ast.kind(node) == "MemberExpression"
                && ast.name(node).as_deref() == Some("selectedServiceTier")
                && ast
                    .child(node, "object")
                    .is_some_and(|object| ast.same_binding(object, tier))
        });
        if selected.len() != 1 {
            continue;
        }
        let value = declaration(ast, selected[0])
            .and_then(|node| ast.child(node, "id"))
            .unwrap_or(selected[0]);
        let icons = ast.all(owner, |node| {
            ast.kind(node) == "CallExpression"
                && matches!(ast.array(node, "arguments").as_slice(), [_, tier] if ast.same_binding(*tier, value))
                && ast.parent(node).is_some_and(|parent| {
                    ast.kind(parent) == "LogicalExpression" && ast.field(parent, "operator") == "&&"
                })
        });
        if icons.len() != 1 {
            continue;
        }
        let icon = icons[0];
        changes.push(Edit{start:ast.start(icon),end:ast.end(icon),text:format!("({}===\"ultrafast\"&&{}.availableOptions.some(option=>option.value===\"ultrafast\")||{})",ast.text(value),ast.text(tier),ast.text(icon))});
    }
    Ok(changes)
}

pub fn ultrafast(
    source: &str,
    module: &str,
    context: &Context,
) -> Result<Option<String>, ApiError> {
    if source.contains("startConversationWithPrimaryRuntimeForFirstTurn")
        && !source.contains(".withDraftSpeed(")
    {
        let ast = context.ast(module)?;
        let mut changes = Vec::new();
        for options in ast.all(ast.root, |id| {
            ast.kind(id) == "ObjectExpression"
                && ast.property(id, "clientThreadId").is_some()
                && ast.property(id, "serviceTier").is_some()
        }) {
            let Some(scope) = ast.property_value(options, "scope") else { continue };
            let Some(prop) = ast.property(options, "startConversationWithPrimaryRuntimeForFirstTurn") else { continue };
            let Some(start) = ast.child(prop, "value") else { continue };
            if ast.boolean(prop, "shorthand") || ast.kind(scope) != "Identifier" || ast.kind(start) != "Identifier" {
                continue;
            }
            changes.push(Edit {
                start: ast.start(start),
                end: ast.end(start),
                text: format!("globalThis.__codexPanelProviderUltrafastV1__.withDraftSpeed({},{})", ast.text(scope), ast.text(start)),
            });
        }
        if !changes.is_empty() { return Ok(Some(edits(source, changes)?)); }
    }
    if source.contains("mcp_request_enqueued") {
        if source.contains(".prepareCatalog?.(") {
            return Ok(None);
        }
        let ast = context.ast(module)?;
        let mut candidates = Vec::new();
        for owner in ast.all(ast.root, |node| ast.is_function(node) && ast.boolean(node, "async")) {
            let parameters = ast.array(owner, "params");
            if parameters.len() < 2
                || parameters[..2].iter().any(|node| ast.kind(*node) != "Identifier")
                || ast.parent(owner).and_then(|parent| ast.name(parent)).is_none()
            {
                continue;
            }
            let enqueues = ast.all(owner, |node| {
                if ast.kind(node) != "CallExpression" || function(&ast, node) != Some(owner) {
                    return false;
                }
                let arguments = ast.array(node, "arguments");
                arguments.len() >= 2
                    && ast.same_binding(arguments[0], parameters[0])
                    && ast.same_binding(arguments[1], parameters[1])
                    && ast.child(node, "callee").is_some_and(|callee| {
                        ast.name(callee).as_deref() == Some("enqueueRequest")
                            && ast.child(callee, "object").is_some_and(|object| ast.kind(object) == "ThisExpression")
                    })
            });
            let config_reads = ast.all(owner, |node| {
                function(&ast, node) == Some(owner)
                    && ast.kind(node) == "Literal" && ast.field(node, "value") == "config/read"
            });
            if enqueues.len() == 1 && !config_reads.is_empty() {
                candidates.push(owner);
            }
        }
        if !candidates.is_empty() {
            let owner = unique(candidates, "Native request entry is ambiguous")?;
            let method_name = ast.name(ast.parent(owner).unwrap()).unwrap();
            let parameters = ast.array(owner, "params");
            let mut entries = vec![(owner, ast.text(parameters[0]).to_owned(), parameters[1])];
            if let Some(class) = ast.parent(owner).and_then(|method| ast.parent(method)) {
                for sibling in ast.all(class, |node| {
                    node != owner && ast.is_function(node) && ast.boolean(node, "async")
                        && ast.parent(node).and_then(|method| ast.parent(method)) == Some(class)
                }) {
                    let parameters = ast.array(sibling, "params");
                    let enqueues = ast.all(sibling, |node| {
                        ast.kind(node) == "CallExpression" && function(&ast, node) == Some(sibling)
                            && ast.child(node, "callee").is_some_and(|callee| {
                                ast.name(callee).as_deref() == Some("enqueueRequest")
                                    && ast.child(callee, "object").is_some_and(|object| ast.kind(object) == "ThisExpression")
                            })
                    });
                    let tuple = parameters.first()
                        .filter(|parameter| ast.kind(**parameter) == "RestElement")
                        .and_then(|parameter| ast.child(*parameter, "argument"))
                        .filter(|argument| ast.kind(*argument) == "ArrayPattern")
                        .map(|argument| ast.array(argument, "elements")).unwrap_or_default();
                    let extension = tuple.len() >= 2
                        && tuple[..2].iter().all(|parameter| ast.kind(*parameter) == "Identifier")
                        && enqueues.iter().any(|call| ast.array(*call, "arguments").first()
                            .is_some_and(|method| ast.same_binding(*method, tuple[0])))
                        && !ast.all(sibling, |node| {
                            ast.kind(node) == "VariableDeclarator" && function(&ast, node) == Some(sibling)
                                && ast.child(node, "id").is_some_and(|pattern| ast.kind(pattern) == "ObjectPattern" && ast.property(pattern, "request").is_some())
                                && ast.child(node, "init").is_some_and(|value| ast.same_binding(value, tuple[1]))
                        }).is_empty();
                    if extension {
                        entries.push((sibling, ast.text(tuple[0]).to_owned(), tuple[1]));
                    } else if let Some(parameter) = parameters.first().filter(|parameter| ast.kind(**parameter) == "Identifier") {
                        if enqueues.iter().any(|call| {
                            let args = ast.array(*call, "arguments");
                            args.len() >= 2 && ast.field(args[0], "value") == "thread/start"
                                && ast.same_binding(args[1], *parameter)
                        }) {
                            entries.push((sibling, json!("thread/start").to_string(), *parameter));
                        }
                    }
                }
            }
            // 扩展和预热绕过普通发送入口，分别准备目录并保留原生派发回调。
            let mut changes = Vec::new();
            for (entry, method, params) in entries {
                let start = body_start(&ast, entry)?;
                changes.push(Edit {
                    start,
                    end: start,
                    text: format!("{}=await globalThis.__codexPanelProviderUltrafastV1__?.prepareCatalog?.(this.hostId,{method},{},(method,params)=>this[{}](method,params))??{};", ast.text(params), ast.text(params), json!(method_name), ast.text(params)),
                });
            }
            return Ok(Some(edits(source, changes)?));
        }
    }
    if source.contains("serviceTier.ultrafast.description") {
        let ast = context.ast(module)?;
        let mut changes = Vec::new();
        for object in ast.all(ast.root, |node| ast.kind(node) == "ObjectExpression") {
            if ast.property_value(object, "id").is_some_and(|id| ast.field(id, "value") == "serviceTier.ultrafast.description") {
                if let Some(message) = ast.property_value(object, "defaultMessage") {
                    // 原生语言在模块加载后才初始化，读取文案时再补中文，其余语言保留原文。
                    let property = ast.parent(message).ok_or_else(|| failure("Ultrafast description property is unavailable"))?;
                    changes.push(Edit { start: ast.start(property), end: ast.end(property),
                        text: format!("get defaultMessage(){{return /^zh(?:-|$)/i.test(globalThis.document?.documentElement?.lang??'')?'以最快速度响应对延迟敏感的任务':{}}}", ast.text(message)) });
                }
            }
        }
        for node in ast.all(ast.root, |node| ast.kind(node) == "LogicalExpression" && ast.field(node, "operator") == "||") {
            let Some(right) = ast.child(node, "right") else { continue; };
            if ast.name(right).as_deref() != Some("ultrafastDescription") { continue; }
            let Some(left) = ast.child(node, "left") else { continue; };
            let value = ast.text(left);
            // 目录自带的标准英文会覆盖默认翻译；仅将这句回退到本地化描述，自定义文案保留。
            changes.push(Edit { start: ast.start(left), end: ast.end(left),
                text: format!("(/^zh(?:-|$)/i.test(globalThis.document?.documentElement?.lang??'')&&['The fastest available responses for latency-sensitive work','The fastest available responses for latency-sensitive work.'].includes({value})?null:{value})") });
        }
        if !changes.is_empty() { return Ok(Some(edits(source, changes)?)); }
    }
    if !source.contains("serviceTierSettings")
        || source.contains("panelSpeedEnabled")
        || source.contains("panelServiceTierAccess")
        || source.contains(".RequestSpeedPicker")
    {
        return Ok(None);
    }
    let ast = context.ast(module)?;
    let mut candidates = Vec::new();
    for model in ast.all(ast.root, |node| {
        if ast.kind(node) != "CallExpression" {
            return false;
        }
        let args = ast.array(node, "arguments");
        args.len() >= 2
            && ast.name(ast.unwrap(args[0])).as_deref() == Some("models")
            && ast.name(ast.unwrap(args[1])).as_deref() == Some("model")
    }) {
        let Some(owner) = function(&ast, model) else {
            continue;
        };
        let access = ast.all(owner, |node| {
            ast.kind(node) == "VariableDeclarator"
                && function(&ast, node) == Some(owner)
                && ast.child(node, "id").is_some_and(|pattern| {
                    ast.kind(pattern) == "ObjectPattern"
                        && ast.property(pattern, "serviceTierAccess").is_some()
                })
                && ast.child(node, "init").is_some_and(|node| call(&ast, node))
        });
        if access.len() != 1 {
            continue;
        }
        let targets = ast.all(owner, |node| {
            ast.kind(node) == "VariableDeclarator"
                && function(&ast, node) == Some(owner)
                && ast
                    .child(node, "init")
                    .is_some_and(|node| ast.name(ast.unwrap(node)).as_deref() == Some("hostId"))
        });
        if targets.len() != 1 {
            continue;
        }
        let target = ast
            .child(targets[0], "init")
            .map(|node| ast.unwrap(node))
            .and_then(|node| ast.child(node, "object"))
            .unwrap();
        let Some(scope) = ast
            .binding(target)
            .and_then(|binding| declaration(&ast, ast.binding_node(binding)))
        else {
            continue;
        };
        let Some(scope_call) = ast.child(scope, "init").map(|node| ast.unwrap(node)) else {
            continue;
        };
        let args = ast.array(scope_call, "arguments");
        if !call(&ast, scope_call) || args.len() != 1 {
            continue;
        }
        let thread = args[0];
        let readers = ast.all(owner, |node| {
            ast.kind(node) == "CallExpression"
                && function(&ast, node) == Some(owner)
                && ast.array(node, "arguments").len() == 2
                && ast.same_binding(ast.array(node, "arguments")[1], thread)
                && ast
                    .child(node, "callee")
                    .is_some_and(|node| ast.kind(ast.unwrap(node)) == "MemberExpression")
        });
        // 新版先取得信号，再由外层 hook 订阅其值。复用原生的完整读取链。
        let hooks = readers.into_iter().map(|node| {
            let hook = ast.text(ast.unwrap(ast.child(node, "callee").unwrap()));
            let reader = ast.parent(node)
                .filter(|parent| call(&ast, *parent) && ast.array(*parent, "arguments") == [node])
                .and_then(|parent| ast.child(parent, "callee"))
                .map(|callee| ast.text(ast.unwrap(callee)));
            (hook, reader)
        }).collect::<BTreeSet<_>>();
        if hooks.len() == 1 {
            candidates.push((owner, model, access[0], scope_call, thread, *hooks.first().unwrap()));
        }
    }
    if candidates.is_empty() {
        let mut changes = model_menu(&ast)?;
        changes.extend(custom_request_picker(&ast)?);
        if !changes.is_empty() {
            return Ok(Some(edits(source, changes)?));
        }
        if !ast
            .all(ast.root, |node| {
                ast.kind(node) == "ObjectExpression"
                    && [
                        "hasManagedNewThreadSettings",
                        "serviceTierSettings",
                        "serviceTierAccess",
                    ]
                    .iter()
                    .all(|name| ast.property(node, name).is_some())
            })
            .is_empty()
        {
            return Err(failure("Unsupported Rspack Ultrafast settings structure"));
        }
        return Ok(None);
    }
    if candidates.len() != 1 {
        return Err(failure("Ambiguous Rspack Ultrafast settings"));
    }
    let (owner, model, access, scope, thread, (hook, reader)) = candidates[0];
    let provider = native_provider(context)?;
    let atoms = provider.map(|descriptor| {
        format!(
            "panelSpeedRequire({})[{}]",
            descriptor["id"], descriptor["exportName"]
        )
    });
    let runtime = "globalThis.__codexPanelProviderUltrafastV1__";
    let read_atom = |atom: &str, key: &str| {
        let signal = format!("(0,{hook})({atom},{key})");
        match reader {
            Some(read) => format!("(0,{read})({signal})"),
            None => signal,
        }
    };
    let args = ast.array(model, "arguments");
    let read=format!("const panelSpeedScope={};const panelSpeedEnabled=(0,{}.useSyncExternalStore)({runtime}.subscribe,{runtime}.getSnapshot);const panelSpeedTarget={};const panelSpeedConfig={};const panelSpeedThreadProvider={};const panelSpeedProvider=panelSpeedThreadProvider??panelSpeedConfig.data?.model_provider??\"openai\";const panelCatalogOnly={runtime}.storeCatalogOnly===true;const panelCustomSpeed=(!panelCatalogOnly||panelSpeedProvider!==\"openai\")&&panelSpeedEnabled&&panelSpeedScope.hostId===\"local\"&&typeof panelSpeedProvider===\"string\"&&panelSpeedProvider.trim()!==\"\";const panelUltrafastModel=/^(?:gpt-6[- ]astra|gpt-6\\.1[- ]sol|gpt-6\\.2[- ](?:astra|sol)|gpt-6\\.3[- ]astra)$/i.test({});",ast.text(scope),react(&ast,owner)?,read_atom(&atoms[0],ast.text(thread)),read_atom(&atoms[1],"panelSpeedTarget"),read_atom(&atoms[2],ast.text(thread)),ast.text(args[1]));
    let access_call = ast
        .child(access, "init")
        .map(|node| ast.unwrap(node))
        .unwrap();
    let access_text=format!("((native)=>({{...native,serviceTierAccess:panelCatalogOnly?(panelCustomSpeed&&panelUltrafastModel?{{...native.serviceTierAccess,fast:native.serviceTierAccess?.fast??true,ultrafast:native.serviceTierAccess?.ultrafast??true}}:native.serviceTierAccess):panelCustomSpeed?{{...native.serviceTierAccess,fast:panelUltrafastModel||native.serviceTierAccess?.fast===true,ultrafast:panelUltrafastModel}}:native.serviceTierAccess}}))({})",ast.text(access_call));
    let adapt_model = "const panelSpeedModel=model=>{if(panelCatalogOnly||!panelCustomSpeed||!model||!/^(?:gpt-6[- ]astra|gpt-6\\.1[- ]sol|gpt-6\\.2[- ](?:astra|sol)|gpt-6\\.3[- ]astra)$/i.test(model.model))return model;const missing=[{id:\"priority\",name:\"Fast\",description:\"\"},{id:\"ultrafast\",name:\"Ultrafast\",description:\"\"}].filter(tier=>!model.serviceTiers?.some(existing=>existing.id===tier.id));return missing.length?{...model,serviceTiers:[...(model.serviceTiers??[]),...missing]}:model};";
    let same_reference = |left, right| {
        let left = ast.unwrap(left);
        let right = ast.unwrap(right);
        ast.same_binding(left, right)
            || (ast.kind(left) == "MemberExpression" && ast.name(left) == ast.name(right)
                && ast.child(left, "object").zip(ast.child(right, "object"))
                    .is_some_and(|(left, right)| ast.same_binding(left, right)))
    };
    let selector = ast.child(model, "callee").unwrap();
    // 首页菜单的嵌套回调会重新查目录；按每次查询的目标模型保留原支持边界。
    let model_queries = ast.all(owner, |node| {
        let arguments = ast.array(node, "arguments");
        ast.kind(node) == "CallExpression" && arguments.len() == 2
            && ast.child(node, "callee").is_some_and(|callee| same_reference(callee, selector))
            && same_reference(arguments[0], args[0])
    });
    let start = body_start(&ast, ast.root)?;
    let owner_start = body_start(&ast, owner)?;
    let parameters = ast.array(ast.root, "params");
    if parameters.len() < 3 {
        return Err(failure("Native factory require is unavailable"));
    }
    let mut changes = vec![
        Edit {
            start,
            end: start,
            text: format!("const panelSpeedRequire={};", ast.text(parameters[2])),
        },
        Edit {
            start: owner_start,
            end: owner_start,
            text: read + adapt_model,
        },
        Edit {
            start: ast.start(scope),
            end: ast.end(scope),
            text: "panelSpeedScope".into(),
        },
        Edit {
            start: ast.start(access_call),
            end: ast.end(access_call),
            text: access_text,
        },
    ];
    changes.extend(model_queries.into_iter().map(|model| Edit {
        start: ast.start(model),
        end: ast.end(model),
        text: format!("panelSpeedModel({})", ast.text(model)),
    }));
    changes.extend(result_access_edits(&ast));
    let _ = module;
    Ok(Some(edits(source, changes)?))
}

#[cfg(test)]
mod tests {
    use super::super::adapters::{Module, Variant};
    use super::*;
    fn ultrafast_fixtures() -> BTreeMap<String, String> {
        serde_json::from_str(include_str!("../../tests/fixtures/rspack/ultrafast.json")).unwrap()
    }
    fn catalog(sources: Vec<(&str, String)>) -> Catalog {
        let modules = sources
            .into_iter()
            .map(|(id, source)| {
                (
                    id.into(),
                    Module {
                        source: source.clone(),
                        exports: Vec::new(),
                        variants: vec![Variant {
                            source,
                            chunks: Vec::new(),
                            asset_size: 0,
                        }],
                    },
                )
            })
            .collect();
        Catalog {
            main_url_path: String::new(),
            main_source: String::new(),
            digest: String::new(),
            modules,
            unreadable: Vec::new(),
        }
    }
    fn run_js(script: String) {
        let output = std::process::Command::new("node")
            .args(["-e", &script])
            .output()
            .expect("Frontend build toolchain must provide Node for differential checks");
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
    }
    #[test]
    fn queue_recovery_keeps_single_active_subscription() {
        let sources: BTreeMap<String, String> =
            serde_json::from_str(include_str!("../../tests/fixtures/rspack/queue.json")).unwrap();
        let queue_source = &sources["queueSource"];
        let catalog = catalog(vec![
            ("MYVk", queue_source.clone()),
            ("jMec", sources["publicationSource"].clone()),
            ("CfsC", sources["versionSource"].clone()),
            ("other", sources["otherSource"].clone()),
        ]);
        let context = Context::new(&catalog);
        let rewritten = queue(queue_source, "MYVk", &context).unwrap().unwrap();
        Ast::parse(&rewritten, true).unwrap();
        let script = format!(
            r#"const assert=require('node:assert/strict'),vm=require('node:vm');
const {{queueSource, publicationSource, versionSource, otherSource}} = {};
const rewritten = ({rewritten});
const createCodexRspackRuntime = {};
{}"#,
            json!(sources),
            include_str!("assets/rspack_runtime.js"),
            include_str!("../../tests/fixtures/rspack/queue.js")
        );
        run_js(script);
    }
    #[test]
    fn dot_preserves_other_capabilities_and_tracks_preference() {
        let source = r#"function(module,exports,load){load.d(exports,{capability:()=>capability});var reactive=load("reactive"),scope=load("scope");let definitions={orbit:{},"orbit.navigation":{},other:{}},capability=(0,reactive.family)(scope.value,(request,{get:read})=>{let config=definitions[request.name];if(config==null)return{isLoading:false,isError:false,isCapable:false};return {isLoading:false,isError:false,isCapable:false}})}"#;
        let catalog=catalog(vec![("subject",source.into()),("reactive",r#"function(module,exports,load){var state=load("state");load.d(exports,{signal:()=>state.value});}"#.into()),("state",r#"function(module,exports,load){load.d(exports,{}, {value:function(scope,read,options){let atom=(0,other.build)("signal",scope,read);return atom}})}"#.into())]);
        let context = Context::new(&catalog);
        let rewritten = dot(source, "subject", &context).unwrap().unwrap();
        Ast::parse(&rewritten, true).unwrap();
        run_js(format!(
            r#"const assert=require('node:assert/strict'),vm=require('node:vm');let enabled=true;const dependencies={{state:{{value:(_,read)=>({{read}})}},reactive:{{signal:(_,read)=>({{read}}),family:(_,read)=>request=>read(request,{{get:atom=>atom.read()}})}},scope:{{value:'scope'}}}},exports={{}},load=id=>dependencies[id];load.d=(exports,getters,values)=>{{for(const[name,get]of Object.entries(getters))Object.defineProperty(exports,name,{{get}});Object.assign(exports,values)}};vm.runInNewContext('('+{}+')',{{__codexPanelDotEntryV1__:{{getSnapshot:()=>enabled,subscribe(){{}}}}}})({{}},exports,load);assert.equal(exports.capability({{name:'orbit'}}).isCapable,true);assert.equal(exports.capability({{name:'other'}}).isCapable,false);enabled=false;assert.equal(exports.capability({{name:'orbit.navigation'}}).isCapable,false);"#,
            json!(rewritten)
        ));
    }
    #[test]
    fn ultrafast_draft_uses_the_native_composer_for_both_actions() {
        let picker = r#"function(m){m.exports=(composer,thread,host,cwd)=>{
            React.useState(null);
            const focus=()=>({scope:composer,input:editor.view.dom,escapeEvent:null});
            const reset={resetContextKey:JSON.stringify([thread,host,cwd])};
            const settings=state.serviceTierSettings;
            return jsx(Menu,{modelPickerTriggerConfig:{},onSelectModel:setModel,
                selectedServiceTier:null,onSelectServiceTier:setSpeed,serviceTierOptions:[],powerSelections:[]})
        }}"#;
        let submit = r#"function(m){m.exports=(scope,start)=>submit({
            scope:scope,clientThreadId:null,serviceTier:null,
            startConversationWithPrimaryRuntimeForFirstTurn:start
        })}"#;
        let inputs = catalog(vec![("menu", picker.into()), ("submit", submit.into())]);
        let context = Context::new(&inputs);
        for (id, source, mark) in [
            ("menu", picker, "panelComposer:composer,"),
            ("submit", submit, ".withDraftSpeed(scope,start)"),
        ] {
            let patched = ultrafast(source, id, &context).unwrap().unwrap();
            Ast::parse(&patched, true).unwrap();
            assert_eq!(patched.matches(mark).count(), 1);
            context.set_source(id, &patched).unwrap();
            assert!(ultrafast(&patched, id, &context).unwrap().is_none());
        }
    }

    #[test]
    fn ultrafast_catalog_is_scoped_to_native_thread_requests() {
        let source = r#"function(module){class Client{constructor(hostId){this.hostId=hostId;this.dispatchMessage=true;this.sent=[]}async sendRequest(method,params,options,abort){if(!this.dispatchMessage)throw Error('missing dispatcher');return method==='config/read'&&!abort?this.sendConfigReadRequest(params,options):this.enqueueRequest(method,params,options)}sendConfigReadRequest(params){return Promise.resolve({config:params})}enqueueRequest(method,params,options){console.debug('mcp_request_enqueued');const request={id:'fixture',method,params:options?.shared?{...params,threadAccess:'shared'}:params,trace:options?.trace};this.sent.push(request);return Promise.resolve(method==='thread/read'?{thread:{cwd:'/stored',modelProvider:'stored-provider'}}:request)}}module.exports=Client}"#;
        let source_catalog = catalog(vec![("request-client", source.into())]);
        let context = Context::new(&source_catalog);
        let rewritten = ultrafast(source, "request-client", &context).unwrap().unwrap();
        Ast::parse(&rewritten, true).unwrap();
        let second_catalog = catalog(vec![("request-client", rewritten.clone())]);
        assert!(ultrafast(&rewritten, "request-client", &Context::new(&second_catalog)).unwrap().is_none());
        run_js(format!(r#"
const assert=require('node:assert/strict'),vm=require('node:vm');
(async()=>{{
const state={{console:{{debug(){{}}}}}},module={{}};
vm.runInNewContext('('+{}+')',state)(module);
const local=new module.exports('local'),remote=new module.exports('remote');
const original={{cwd:'/fixture',modelProvider:'probe',config:{{model_reasoning_effort:'high'}}}};
assert.equal((await local.sendRequest('thread/start',original)).params,original);
let enabled=true,resolutions=[];
const runtime=state.__codexPanelProviderUltrafastV1__=({})({{getSnapshot:()=>enabled}});
runtime.resolveCatalog=async scope=>{{resolutions.push(scope);return{{catalogPath:'/fixture/session-'+resolutions.length+'.json'}}}};
for(const method of ['thread/start','thread/resume']){{
  const request=await local.sendRequest(method,original,{{shared:true,trace:'trace'}});
  assert.equal(request.id,'fixture');assert.equal(request.method,method);assert.equal(request.trace,'trace');
  assert.equal(request.params.threadAccess,'shared');
  assert.equal(request.params.config.model_catalog_json,'/fixture/session-'+resolutions.length+'.json');
  assert.equal(request.params.config.model_reasoning_effort,'high');
  assert.equal((await remote.sendRequest(method,original)).params,original);
}}
assert.equal(resolutions.length,2);
assert.deepEqual(original,{{cwd:'/fixture',modelProvider:'probe',config:{{model_reasoning_effort:'high'}}}});
for(const method of ['turn/start','config/batchWrite'])assert.equal((await local.sendRequest(method,original)).params,original);
assert.equal((await local.sendRequest('config/read',original)).config,original);
for(const path of ['/explicit/catalog.json',null]){{
  const explicit={{cwd:'/fixture',config:{{model_catalog_json:path}}}};
  assert.equal((await local.sendRequest('thread/start',explicit)).params,explicit);
}}
const resumed=await local.sendRequest('thread/resume',{{threadId:'old',cwd:'/provided'}});
assert.equal(resolutions.at(-1).cwd,'/provided');
assert.equal(resolutions.at(-1).modelProvider,'stored-provider');
assert.equal(resumed.params.threadId,'old');
const nativeRead=local.sent.find(request=>request.method==='thread/read');
assert.equal(nativeRead.params.threadId,'old');assert.equal(nativeRead.params.includeTurns,false);
await local.sendRequest('thread/start',{{cwd:'/config-provider',config:{{model_provider:'config-provider'}}}});
assert.equal(resolutions.at(-1).modelProvider,'config-provider');
const sentBefore=local.sent.length;
runtime.resolveCatalog=async()=>{{throw Error('resolve failed')}};
await assert.rejects(local.sendRequest('thread/start',original),/resolve failed/);
assert.equal(local.sent.length,sentBefore);
enabled=false;assert.equal((await local.sendRequest('thread/start',original)).params,original);
}})().catch(error=>{{console.error(error);process.exitCode=1}});
"#, json!(rewritten), include_str!("assets/ultrafast_runtime.js")));
    }

    #[test]
    fn ultrafast_catalog_covers_extension_and_prewarm_requests() {
        let client = include_str!("../../tests/fixtures/legacy/request-client.js");
        let source = format!("function(module){{{client};module.exports=Client}}");
        let catalog = catalog(vec![("requests", source.clone())]);
        let rewritten = ultrafast(&source, "requests", &Context::new(&catalog)).unwrap().unwrap();
        Ast::parse(&rewritten, true).unwrap();
        assert_eq!(rewritten.matches(".prepareCatalog?.(").count(), 3);
        run_js(format!(r#"
const assert=require('node:assert/strict'),vm=require('node:vm');
(async()=>{{
  const state={{}},module={{}};
  let enabled=true;
  state.__codexPanelProviderUltrafastV1__=vm.runInNewContext('('+{}+')',state)({{getSnapshot:()=>enabled}});
  const runtime=state.__codexPanelProviderUltrafastV1__,scopes=[];
  runtime.resolveCatalog=async scope=>{{scopes.push(scope);return {{catalogPath:scope.cwd+'/session.json'}}}};
  vm.runInNewContext('('+{}+')',state)(module);
  const client=new module.exports('local');
  const request={{cwd:'/fixture',config:{{custom:true}}}},wrapper={{request,daybreakProgramPropagationEnrolled:true}},options={{trace:'trace'}};
  const extension=await client.sendAppServerExtensionRequest('thread/start',wrapper,options);
  assert.equal(extension.params.config.model_catalog_json,'/fixture/session.json');
  assert.equal(extension.params.config.custom,true);
  assert.equal(extension.params.daybreakProgramPropagationEnrolled,true);
  assert.equal(extension.options,options);
  assert.equal(wrapper.request,request);
  assert.equal(request.config.model_catalog_json,undefined);
  const prewarmed=await client.prewarmThreadStart(request,options);
  assert.equal(prewarmed.params.config.model_catalog_json,'/fixture/session.json');
  assert.equal(prewarmed.options,options);
  assert.equal(client.prewarmed[0],prewarmed);
  assert.equal(scopes.length,2);
  runtime.bundledCua=true;
  state.__codexPanelInjection__={{requestSpeed:async({{threadId}})=>({{tier:threadId==='a'?'priority':null}})}};
  const turn={{threadId:'a',model:'gpt-6.3-astra'}};
  assert.equal((await client.sendRequest('turn/start',turn)).params.serviceTierForTurn,'priority');
  assert.equal((await client.sendAppServerExtensionRequest('turn/start',{{request:turn}},options)).params.serviceTierForTurn,'priority');
  assert.equal((await client.sendRequest('turn/start',{{...turn,threadId:'b'}})).params.serviceTierForTurn,undefined);
  assert.equal(turn.serviceTierForTurn,undefined);
  enabled=false;
  assert.equal((await client.prewarmThreadStart(request,options)).params,request);
  enabled=true;
  assert.equal((await new module.exports('remote').prewarmThreadStart(request,options)).params,request);
  const before=client.sent.length;
  runtime.resolveCatalog=async()=>{{throw Error('catalog failed')}};
  await assert.rejects(client.sendAppServerExtensionRequest('thread/start',wrapper,options),/catalog failed/);
  await assert.rejects(client.prewarmThreadStart(request,options),/catalog failed/);
  assert.equal(client.sent.length,before);
}})().catch(error=>{{console.error(error);process.exitCode=1}});
"#, json!(include_str!("assets/ultrafast_runtime.js")), json!(rewritten)));
    }

    #[test]
    fn ultrafast_description_uses_chinese_only_for_chinese_ui() {
        let source = "function(m){const messages={ultrafastDescription:{id:'serviceTier.ultrafast.description',defaultMessage:'The fastest available responses for latency-sensitive work'}};m.exports={message:messages.ultrafastDescription,describe:e=>e?.description||messages.ultrafastDescription}}";
        let catalog = catalog(vec![("description", source.into())]);
        let context = Context::new(&catalog);
        let rewritten = ultrafast(source, "description", &context).unwrap().unwrap();
        let script = format!(r#"const assert=require('node:assert/strict'),vm=require('node:vm');for(const [lang,expected] of [['zh-CN','以最快速度响应对延迟敏感的任务'],['zh-TW','以最快速度响应对延迟敏感的任务'],['en-US','The fastest available responses for latency-sensitive work']]){{const m={{}};const document={{documentElement:{{lang:'en-US'}}}};vm.runInNewContext('('+{}+')',{{document}})(m);document.documentElement.lang=lang;assert.equal(m.exports.message.defaultMessage,expected);for(const ending of ['', '.']){{const text='The fastest available responses for latency-sensitive work'+ending;const result=m.exports.describe({{description:text}});assert.equal(typeof result==='string'?result:result.defaultMessage,lang.startsWith('zh')?expected:text);}}assert.equal(m.exports.describe({{description:'Provider-specific description'}}),'Provider-specific description');}}"#, json!(rewritten));
        let result = std::process::Command::new("node").args(["-e", &script]).output().unwrap();
        assert!(result.status.success(), "{}", String::from_utf8_lossy(&result.stderr));
    }

    #[test]
    fn ultrafast_keeps_provider_and_model_scope() {
        let sources = ultrafast_fixtures();
        let source = sources["hookSource"].clone();
        let catalog = catalog(vec![
            ("subject", source.clone()),
            ("reader", sources["providerSource"].clone()),
            ("target-module", "function(){}".into()),
            ("config-module", "function(){}".into()),
            ("provider-module", "function(){}".into()),
        ]);
        let context = Context::new(&catalog);
        let rewritten = ultrafast(&source, "subject", &context).unwrap().unwrap();
        Ast::parse(&rewritten, true).unwrap();
        run_js(format!(
            r#"const assert=require('node:assert/strict'),vm=require('node:vm');let enabled=true;const options={{model:'gpt-6-astra',hostId:'local',threadProvider:'custom',configProvider:'custom',models:[{{model:'gpt-6-astra',serviceTiers:[{{id:'standard'}}]}},{{model:'unsupported',serviceTiers:[]}}]}};const dependencies={{react:{{use(){{}},useSyncExternalStore:(_,read)=>read()}},signal:{{read(atom){{if(atom==='target')return{{hostId:options.hostId,cwd:'/tmp'}};if(atom==='config')return{{data:{{model_provider:options.configProvider}}}};if(atom==='provider')return options.threadProvider;}}}},scope:{{target:()=>({{hostId:options.hostId}})}},access:{{read:()=>({{serviceTierAccess:{{ultrafast:false,standard:true}}}})}},model:{{select:(models,name)=>models.find(model=>model.model===name)}},extra:{{atom:'extra'}},'target-module':{{atom:'target'}},'config-module':{{atom:'config'}},'provider-module':{{atom:'provider'}}}},exports={{}},load=id=>dependencies[id];load.d=(exports,getters)=>{{for(const[name,get]of Object.entries(getters))Object.defineProperty(exports,name,{{get}})}};vm.runInNewContext('('+{}+')',{{__codexPanelProviderUltrafastV1__:{{subscribe(){{}},getSnapshot:()=>enabled}}}})({{}},exports,load);const settings=()=>exports.settings('thread',options);assert.equal(settings().serviceTierAccess.fast,true);assert.equal(settings().serviceTierSettings.selectedServiceTierForModel(options.model),'ultrafast');assert.equal(settings().serviceTierSettings.selectedServiceTierForModel('unsupported'),null);assert.equal(settings().setServiceTier('ultrafast'),true);options.threadProvider='openai';assert.equal(settings().setServiceTier('ultrafast'),true);options.threadProvider=undefined;options.configProvider=undefined;assert.equal(settings().setServiceTier('ultrafast'),true);for(const invalid of['',' ',false,7,{{}},[]]){{options.threadProvider=invalid;assert.equal(settings().setServiceTier('ultrafast'),false);}}options.threadProvider='custom';options.hostId='remote';assert.equal(settings().setServiceTier('ultrafast'),false);options.hostId='local';enabled=false;assert.equal(settings().setServiceTier('ultrafast'),false);assert.equal(settings().serviceTierSettings.selectedServiceTierForModel(options.model),null);"#,
            json!(rewritten)
        ));
    }
    #[test]
    fn store_ultrafast_preserves_catalog_tiers_and_explicit_restrictions() {
        let sources = ultrafast_fixtures();
        let source = sources["hookSource"].clone();
        let catalog = catalog(vec![
            ("settings", source.clone()),
            ("reader", sources["providerSource"].clone()),
            ("target-module", "function(){}".into()),
            ("config-module", "function(){}".into()),
            ("provider-module", "function(){}".into()),
        ]);
        let patched = ultrafast(&source, "settings", &Context::new(&catalog)).unwrap().unwrap();
        let script = r#"
const assert = require("node:assert/strict");
const runtime = globalThis.__codexPanelProviderUltrafastV1__ = {
  storeCatalogOnly: true, subscribe() {}, getSnapshot: () => true
};
let provider = "custom", native = {};
const modules = {
  react: { use() {}, useSyncExternalStore: (_, read) => read() },
  signal: { read: atom => atom === "provider" ? provider : null },
  scope: { target: () => ({ hostId: "local" }) },
  access: { read: () => ({ serviceTierAccess: native }) },
  model: { select: models => models[0] },
  extra: {}, "target-module": {}, "config-module": {}, "provider-module": { atom: "provider" }
};
const output = {}, load = id => modules[id];
load.d = (out, getters) => { out.settings = getters.settings() };
(__FACTORY__)({}, output, load);
const settings = (model, ids) => output.settings("thread", {
  model, models: [{ model, serviceTiers: ids.map(id => ({id})) }]
});
const fast = () => settings("gpt-6.3-astra", ["priority"]);
assert.equal(fast().serviceTierAccess.fast, true);
assert.deepEqual(fast().serviceTierSettings.availableOptions, [{value: "priority"}]);
const both = () => settings("gpt-6.2-sol", ["priority", "ultrafast"]);
assert.equal(both().serviceTierSettings.availableOptions.length, 2);
native = { fast: false, ultrafast: false };
assert.equal(fast().serviceTierAccess.fast, false);
assert.equal(both().serviceTierSettings.availableOptions.length, 1);
provider = "openai";
assert.equal(fast().serviceTierAccess, native);
"#;
        run_js(script.replace("__FACTORY__", &patched));
    }

    #[test]
    fn openai_ultrafast_reaches_compiled_menu_and_request() {
        let sources = ultrafast_fixtures();
        let source = sources["hookSource"]
            .replace("(0,signal.read)(extra.atom,e)", "signal.readValue(signal.read(extra.atom,e))")
            .replace("serviceTierForRequest:available.some(t=>t.value===\"ultrafast\")?\"ultrafast\":null", "serviceTierForRequest:selection.serviceTier!==\"ultrafast\"||allowed.ultrafast?selection.serviceTier:null")
            .replace("setServiceTier:t=>t!==\"ultrafast\"||allowed.ultrafast", "setServiceTier:t=>{if(t===\"ultrafast\"&&!allowed.ultrafast)return false;selection.serviceTier=t;return true}")
            .replace("let set=value=>value!==\"ultrafast\"||chosen.ultrafast;", "let set=value=>(value!==\"ultrafast\"||chosen.ultrafast)&&rest.setServiceTier(value);");
        let menu = sources["modernMenuSource"].clone();
        let catalog = catalog(vec![
            ("settings", source.clone()),
            ("menu", menu.clone()),
            ("reader", sources["providerSource"].clone()),
            ("target-module", "function(){}".into()),
            ("config-module", "function(){}".into()),
            ("provider-module", "function(){}".into()),
        ]);
        let context = Context::new(&catalog);
        let patched_source = ultrafast(&source, "settings", &context).unwrap().unwrap();
        let patched_menu = ultrafast(&menu, "menu", &context).unwrap().unwrap();
        let fixtures = json!({ "source": patched_source, "menu": patched_menu });
        let body = include_str!("../../tests/fixtures/rspack/ultrafast-menu.js");
        run_js(format!("const assert=require('node:assert/strict'),vm=require('node:vm');const fixtures={fixtures};{body}"));
    }
    #[test]
    fn quota_preserves_non_quota_blockers_and_provider_boundary() {
        let sources: BTreeMap<String, String> =
            serde_json::from_str(include_str!("../../tests/fixtures/rspack/quota.json")).unwrap();
        for shape in ["composer", "composerWithReasons", "composerWithQuotaSignal"] {
            let source = &sources[shape];
            let catalog = catalog(vec![
                ("composer", source.clone()),
                ("reader", sources["reader"].clone()),
                ("quota-signal", sources["quotaSignal"].clone()),
                ("targets", "function(){}".into()),
                ("config", "function(){}".into()),
                ("providers", "function(){}".into()),
            ]);
            let context = Context::new(&catalog);
            let rewritten = quota(source, "composer", &context).unwrap().unwrap();
            Ast::parse(&rewritten, true).unwrap();
            // 构建测试仍可使用 Node；交付运行时不调用它。这里实际执行改写后的浏览器函数以核对领域边界。
            let script = format!(
                r#"
const assert=require('node:assert/strict'),vm=require('node:vm');
const state={{enabled:true,host:'local',provider:'custom',configProvider:'openai',hostQuota:true,workQuota:true}};
const runtime={{subscribe:()=>()=>{{}},getSnapshot:()=>state.enabled}},memo=[];
const dependencies={{react:{{useState:()=>[null],useSyncExternalStore:(_,get)=>get()}},memo:{{c:()=>memo}},
hooks:{{read(atom){{if(atom==='thread-host')return state.host;if(atom==='host-quota')return state.hostQuota;if(atom==='scope')return{{cwd:'/isolated',hostId:state.host}};if(atom==='provider')return state.provider;if(atom==='config')return{{data:{{model_provider:state.configProvider}}}};if(atom==='quota-reason')return[state.hostQuota&&'reserve-limit',state.host==='local'&&state.workQuota&&'usage-limit'].filter(Boolean).join(',');throw Error(atom)}},atom:value=>value&&state.workQuota}},
thread:{{host:'thread-host'}},quota:{{host:'host-quota',work:'work-quota'}},targets:{{scope:'scope'}},config:{{options:'config'}},providers:{{name:'provider'}},'quota-signal':{{value:'quota-reason'}}}};
const exports={{}},load=id=>dependencies[id];load.d=(object,values)=>{{for(const[name,get]of Object.entries(values))Object.defineProperty(object,name,{{get}})}};
vm.runInNewContext('('+{}+')',{{__codexPanelProviderQuotaV1__:runtime}})({{}},exports,load);
const render=options=>exports.CodexComposerAdapter({{threadId:'test',...options}});
assert.equal(render().onSubmit(),true);state.enabled=false;assert.equal(render().onSubmit(),false);state.enabled=true;
for(const options of[{{external:true}},{{loading:true}},{{status:'failed',error:{{codexErrorInfo:'misalignmentPolicyViolation'}}}}])assert.equal(render(options).onSubmit(),false);
state.provider='openai';assert.equal(render().onSubmit(),false);state.provider='custom';state.host='remote';assert.equal(render().onSubmit(),false);
"#,
                json!(rewritten)
            );
            let output = std::process::Command::new("node")
                .args(["-e", &script])
                .output()
                .expect("Frontend build toolchain must provide Node for differential checks");
            assert!(
                output.status.success(),
                "{shape}: {}",
                String::from_utf8_lossy(&output.stderr)
            );
        }
    }
}
