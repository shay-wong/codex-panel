use super::{
    features::Context,
    source_ast::{edits, unique, Ast, Edit, Id},
};
use crate::ApiError;

const TIERS: &str = "globalThis.__codexPanelRecommendedModelTiers__";
const CUSTOM: &str = "panelCustomProviderTiers";

fn provider_source(source: &str) -> bool {
    source.contains("model_provider")
        && source.contains("hasChatGptToken")
        && source.contains("presets")
}

fn picker_source(source: &str) -> bool {
    source.contains("onSelectDefault")
        && source.contains("sliderModelsConfig")
        && source.contains("authMethod")
}

fn selection_source(source: &str) -> bool {
    source.contains("sliderModelsConfig")
        && source.contains("removeXHigh")
        && source.contains("reasoning_effort")
}

pub(super) fn candidate(source: &str) -> bool {
    provider_source(source) || picker_source(source) || selection_source(source)
}

fn contract() -> ApiError {
    ApiError::new(
        422,
        "NATIVE_CONTRACT",
        "Native recommended model tiers contract is unavailable",
    )
}

fn replace(ast: &Ast, node: Id, text: String) -> Edit {
    Edit {
        start: ast.start(node),
        end: ast.end(node),
        text,
    }
}

fn comparison(ast: &Ast, node: Id, literal: &str) -> Option<Id> {
    if ast.kind(node) != "BinaryExpression" || ast.field(node, "operator") != "!==" {
        return None;
    }
    let left = ast.child(node, "left")?;
    let right = ast.child(node, "right")?;
    if ast.field(left, "value") == literal {
        Some(right)
    } else if ast.field(right, "value") == literal {
        Some(left)
    } else {
        None
    }
}

fn member(ast: &Ast, node: Id, name: &str) -> bool {
    ast.kind(ast.unwrap(node)) == "MemberExpression"
        && ast.name(ast.unwrap(node)).as_deref() == Some(name)
}

fn provider_edits(ast: &Ast) -> Result<Vec<Edit>, ApiError> {
    let check = unique(
        ast.all(ast.root, |node| comparison(ast, node, "openai").is_some()),
        "Native model provider check is ambiguous",
    )?;
    let provider = comparison(ast, check, "openai").unwrap();
    let config_property = unique(
        ast.all(provider, |node| member(ast, node, "model_provider")),
        "Native recommendation config is ambiguous",
    )?;
    let config = ast.child(config_property, "object").ok_or_else(contract)?;
    let function = ast
        .enclosing(check, |node| ast.is_function(node))
        .ok_or_else(contract)?;
    let choice = unique(
        ast.all(function, |node| {
            ast.kind(node) == "ConditionalExpression"
                && ast
                    .parent(node)
                    .is_some_and(|parent| ast.kind(parent) == "ReturnStatement")
                && ast.enclosing(node, |node| ast.is_function(node)) == Some(function)
                && ast
                    .child(node, "alternate")
                    .is_some_and(|value| ast.kind(value) == "CallExpression")
        }),
        "Native recommendation account read is ambiguous",
    )?;
    let read_account = ast
        .child(choice, "alternate")
        .filter(|node| ast.kind(*node) == "CallExpression")
        .ok_or_else(contract)?;
    let get = ast.child(read_account, "callee").ok_or_else(contract)?;
    // 部分版本将读取放入 derived$ 回调，主机参数由外层信号工厂捕获。
    let scope = std::iter::successors(Some(function), |owner| {
        ast.enclosing(*owner, |node| ast.is_function(node))
    })
    .flat_map(|owner| ast.array(owner, "params"))
    .find(|node| ast.kind(*node) == "ObjectPattern" && ast.property(*node, "hostId").is_some())
    .ok_or_else(contract)?;
    let host = ast.property_value(scope, "hostId").ok_or_else(contract)?;
    let test = ast.child(choice, "test").ok_or_else(contract)?;
    let reserve = unique(
        ast.all(test, |node| {
            let args = ast.array(node, "arguments");
            ast.kind(node) == "CallExpression"
                && args.len() == 2
                && ast.same_binding(args[1], host)
                && ast
                    .child(node, "callee")
                    .is_some_and(|callee| ast.same_binding(callee, get))
        }),
        "Native reserve model check is ambiguous",
    )?;
    let statement = ast
        .enclosing(check, |node| {
            matches!(ast.kind(node), "ReturnStatement" | "IfStatement")
        })
        .ok_or_else(contract)?;
    let custom = format!(
        r#"if({config}!=null&&({provider})!=="openai"){{
            if({reserve})return null;
            const account={account};
            const tiers={TIERS};
            if(tiers?.length)return{{...account,presets:[tiers,...(account?.presets??[])],panelOverrideGroup:tiers,{CUSTOM}:true}};
            return account?{{...account,{CUSTOM}:true}}:null;
        }}"#,
        config = ast.text(config),
        provider = ast.text(provider),
        reserve = ast.text(reserve),
        account = ast.text(read_account),
    );
    Ok(vec![
        Edit {
            start: ast.start(scope) + 1,
            end: ast.start(scope) + 1,
            text: "panelHostWithoutChatGpt,".into(),
        },
        Edit {
            start: ast.start(statement),
            end: ast.start(statement),
            text: custom,
        },
        replace(
            ast,
            read_account,
            format!("(panelHostWithoutChatGpt?null:{})", ast.text(read_account)),
        ),
    ])
}

fn picker_edits(ast: &Ast) -> Result<Vec<Edit>, ApiError> {
    let local_gate = unique(
        ast.all(ast.root, |node| {
            ast.kind(node) == "ConditionalExpression"
                && ast.child(node, "consequent").is_some_and(|value| {
                    ast.kind(value) == "Literal" && ast.field(value, "value").is_null()
                })
                && ast.child(node, "test").is_some_and(|test| {
                    !ast.all(test, |node| comparison(ast, node, "chatgpt").is_some())
                        .is_empty()
                        // 新版在渲染器中先把 isAeon === true 保存为局部布尔值。
                        && !ast.all(test, |node| {
                            if member(ast, node, "isAeon") {
                                return true;
                            }
                            let value = ast.value(node);
                            ast.kind(node) == "Identifier"
                                && ast.kind(value) == "BinaryExpression"
                                && ast.field(value, "operator") == "==="
                                && ast.child(value, "left").is_some_and(|left| member(ast, left, "isAeon"))
                                && ast.child(value, "right").is_some_and(|right| {
                                    ast.field(right, "value") == true || ast.text(right) == "!0"
                                })
                        }).is_empty()
                })
        }),
        "Native local model picker signal is ambiguous",
    )?;
    let test = ast.child(local_gate, "test").ok_or_else(contract)?;
    let auth = unique(
        ast.all(test, |node| comparison(ast, node, "chatgpt").is_some()),
        "Native local picker auth method is ambiguous",
    )?;
    let args = ast
        .parent(local_gate)
        .filter(|node| ast.kind(*node) == "CallExpression")
        .map(|call| ast.array(call, "arguments"))
        .ok_or_else(contract)?;
    if args.len() != 2 || args[0] != local_gate {
        return Err(contract());
    }
    // Pass the original host-auth decision to the provider signal so OpenAI keeps the same behavior.
    let scope = args[1];
    Ok(vec![
        replace(ast, auth, "false".into()),
        replace(
            ast,
            scope,
            format!(
                "({auth}?{{...{scope},panelHostWithoutChatGpt:true}}:{scope})",
                auth = ast.text(auth),
                scope = ast.text(scope)
            ),
        ),
    ])
}

fn selection_edits(ast: &Ast) -> Result<Vec<Edit>, ApiError> {
    let presets = unique(
        ast.all(ast.root, |node| {
            member(ast, node, "presets")
                && ast.parent(node).is_some_and(|parent| {
                    ast.kind(parent) == "ForOfStatement" && ast.child(parent, "right") == Some(node)
                })
        }),
        "Native recommended preset list is ambiguous",
    )?;
    let loop_node = ast.parent(presets).ok_or_else(contract)?;
    let config = ast.child(presets, "object").ok_or_else(contract)?;
    let threshold = unique(
        ast.all(loop_node, |node| {
            ast.kind(node) == "BinaryExpression"
                && ast.field(node, "operator") == ">="
                && ast
                    .child(node, "left")
                    .is_some_and(|value| member(ast, value, "length"))
                && ast
                    .child(node, "right")
                    .is_some_and(|value| ast.field(value, "value").as_i64() == Some(3))
        }),
        "Native recommended preset size check is ambiguous",
    )?;
    let minimum = ast.child(threshold, "right").ok_or_else(contract)?;
    let result = ast
        .parent(threshold)
        .filter(|node| ast.kind(*node) == "IfStatement")
        .and_then(|node| ast.child(node, "consequent"))
        .filter(|node| ast.kind(*node) == "ReturnStatement")
        .ok_or_else(contract)?;
    let selected = ast.child(result, "argument").ok_or_else(contract)?;
    let group = ast
        .child(loop_node, "left")
        .and_then(|node| ast.array(node, "declarations").first().copied())
        .and_then(|node| ast.child(node, "id"))
        .filter(|node| ast.kind(*node) == "Identifier")
        .ok_or_else(contract)?;
    // Preserve the native choice of a complete account preset before falling back to a partial one.
    Ok(vec![
        Edit {
            start: ast.start(loop_node),
            end: ast.start(loop_node),
            text: format!(
                r#"
                const panelNativePresetSize = {minimum};
                const panelMinimumPresetSize = {config}.{CUSTOM} ? 1 : panelNativePresetSize;
                const panelOverrideGroup = {config}.panelOverrideGroup;
                let panelOverrides = [];
                let panelAccount = [];
                "#,
                config = ast.text(config),
                minimum = ast.text(minimum),
            ),
        },
        replace(ast, minimum, "panelMinimumPresetSize".into()),
        replace(
            ast,
            result,
            format!(
                r#"{{
                    if ({group} === panelOverrideGroup) {{
                        panelOverrides = {selected};
                        continue;
                    }}
                    if ({selected}.length >= panelNativePresetSize) {{
                        panelAccount = {selected};
                        break;
                    }}
                    if (!panelAccount.length) panelAccount = {selected};
                }}"#,
                group = ast.text(group),
                selected = ast.text(selected)
            ),
        ),
        Edit {
            start: ast.end(loop_node),
            end: ast.end(loop_node),
            text: r#"
            if (panelAccount.length) {
                if (!panelOverrides.length) return panelAccount;
                const covered = new Set(panelOverrides.map(tier => tier.reasoningEffort));
                const combined = panelOverrides.slice();
                panelAccount.forEach((tier, index) => {
                    if (!covered.has(tier.reasoningEffort)) combined.splice(index, 0, tier);
                });
                return combined.map((tier, powerSettingIndex) => ({ ...tier, powerSettingIndex }));
            }
            if (panelOverrides.length) return panelOverrides;
            "#
            .into(),
        },
    ])
}

pub(super) fn rewrite(
    source: &str,
    module: &str,
    context: &Context,
) -> Result<Option<String>, ApiError> {
    if !candidate(source)
        || source.contains("panelHostWithoutChatGpt")
        || source.contains("panelMinimumPresetSize")
    {
        return Ok(None);
    }
    let ast = context.ast(module)?;
    let changes = if provider_source(source) {
        provider_edits(&ast)?
    } else if picker_source(source) {
        picker_edits(&ast)?
    } else {
        selection_edits(&ast)?
    };
    edits(source, changes).map(Some)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn provider_uses_host_from_enclosing_signal() {
        let source = r#"function(scope,{conversationId,hostId,cwd},{get}){
            return scope.derived$(null,()=>{
                if(hostId==="local"){
                    let config=get(settings,{hostId,cwd}).data;
                    if(!config||(get(thread,conversationId)??config.model_provider??"openai")!=="openai")return null;
                }else if(hostId!=="managed")return null;
                return get(reserve,hostId)?null:get(accountSignal);
            });
        }"#;
        let ast = Ast::parse(source, true).unwrap();
        let output = edits(source, provider_edits(&ast).unwrap()).unwrap();
        assert!(output.contains("{panelHostWithoutChatGpt,conversationId,hostId,cwd}"));
        Ast::parse(&output, true).unwrap();
    }

    #[test]
    fn picker_respects_cached_aeon_flag() {
        let source = r#"function(state,scope) {
            let auth=state.authMethod, aeon=state?.isAeon===!0;
            return read(state.cloud || "chatgpt"!==auth || aeon ? null : signal,scope);
        }"#;
        let ast = Ast::parse(source, true).unwrap();
        let output = edits(source, picker_edits(&ast).unwrap()).unwrap();
        assert!(output.contains("state.cloud || false || aeon"));
        assert!(output.contains("panelHostWithoutChatGpt:true"));
    }

    #[test]
    fn local_picker_reads_configured_or_account_tiers() {
        let provider = r#"function({hostId,conversationId},{get}) {
            if (hostId !== 'local') return null;
            let config=get('config');
            return !config || (get('thread',conversationId) ?? config.model_provider ?? 'openai') !== 'openai'
                || hasCatalog(config) || get('reserve',hostId) ? null : get('account');
        }"#;
        let scoped_provider = r#"function({hostId,conversationId},{get}) {
            if (hostId === 'local') {
                let config=get('config');
                if (!config || (get('thread',conversationId) ?? config.model_provider ?? 'openai') !== 'openai'
                    || hasCatalog(config)) return null;
            } else if (hostId !== 'managed') return null;
            return get('reserve',hostId) ? null : get('account');
        }"#;
        let picker = r#"function(state,scope) {
            const presets=read(state.cloud || state.authMethod !== 'chatgpt' || state.isAeon ? null : signal,scope);
            return presets;
        }"#;
        let selector = r#"function(config) {
            if(config){for(const group of config.presets){const available=group.filter(tier=>tier.model!=='missing').map((tier,powerSettingIndex)=>({...tier,reasoningEffort:tier.reasoning_effort,powerSettingIndex}));if(available.length>=3)return available}}
            return ['native fallback'];
        }"#;
        let changed = [
            (
                provider,
                provider_edits as fn(&Ast) -> Result<Vec<Edit>, ApiError>,
            ),
            (scoped_provider, provider_edits),
            (picker, picker_edits),
            (selector, selection_edits),
        ]
        .map(|(source, rewrite)| {
            let ast = Ast::parse(source, true).unwrap();
            edits(source, rewrite(&ast).unwrap()).unwrap()
        });
        let script = format!(
            r#"
            const assert=require('node:assert/strict');
            const signal={{}}, tier=(model,reasoning_effort)=>({{model,reasoning_effort}});
            const custom=[tier('customLow','low')], partialAccount={{presets:[
                [tier('earlyAccountLow','low'),tier('missing','medium')]
            ]}}, account={{presets:[
                ...partialAccount.presets,
                [tier('accountLow','low'),tier('accountMedium','medium'),tier('accountHigh','high')]
            ]}}; let state;
            const choose=({selector});
            const hasCatalog=config=>config.catalog;
            for (const provider of [({provider}),({scoped_provider})]) {{
            const picker=({picker});
            const read=(atom,scope)=>atom===null?null:provider(scope,{{get:key=>state[key]}});
            const pick=(overrides={{}})=>{{
                state={{config:{{model_provider:'custom',catalog:true}},account,authMethod:'apikey',...overrides}};
                return choose(picker(state,{{hostId:'local'}})).map(tier=>tier.model??tier);
            }};
            globalThis.__codexPanelRecommendedModelTiers__=custom;
            assert.deepEqual(pick(),['customLow','accountMedium','accountHigh']);
            globalThis.__codexPanelRecommendedModelTiers__=[...custom,tier('customHigh','high')];
            assert.deepEqual(pick(),['customLow','accountMedium','customHigh']);
            assert.deepEqual(pick({{account:null}}),['customLow','customHigh']);
            assert.deepEqual(pick({{thread:'openai'}}),['native fallback']);
            globalThis.__codexPanelRecommendedModelTiers__=[tier('customHigh','high')];
            assert.deepEqual(pick({{account:partialAccount}}),['earlyAccountLow','customHigh']);
            globalThis.__codexPanelRecommendedModelTiers__=[];
            assert.deepEqual(pick(),['accountLow','accountMedium','accountHigh']);
            assert.deepEqual(pick({{account:partialAccount}}),['earlyAccountLow']);
            assert.deepEqual(pick({{reserve:true}}),['native fallback']);
            assert.deepEqual(pick({{account:null}}),['native fallback']);
            assert.deepEqual(choose({{presets:[custom]}}),['native fallback']);
            }}
        "#,
            provider = changed[0],
            scoped_provider = changed[1],
            picker = changed[2],
            selector = changed[3]
        );
        let result = std::process::Command::new("node")
            .args(["-e", &script])
            .output()
            .unwrap();
        assert!(
            result.status.success(),
            "{}",
            String::from_utf8_lossy(&result.stderr)
        );
    }
}
