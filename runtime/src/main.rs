#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if std::env::args_os().next().is_some_and(|path| {
        codex_panel_runtime::native_cli::is_proxy_alias(std::path::Path::new(&path))
    }) {
        match codex_panel_runtime::native_cli::run(&args).await {
            Ok(code) => std::process::exit(code),
            Err(error) => {
                eprintln!("{}", error.json());
                std::process::exit(1);
            }
        }
    }
    let Some((command, tail)) = args.split_first() else {
        eprintln!("Usage: codex-panel-runtime serve|inject|ctl|turn-owner|models|pet-animations|codex-update [options]");
        std::process::exit(2);
    };
    let result = match command.as_str() {
        "serve" => codex_panel_runtime::server::run(tail).await,
        "inject" => codex_panel_runtime::injector::run(tail).await,
        "codex-update" => codex_panel_runtime::injector::run_updates(tail).await,
        "turn-owner" => codex_panel_runtime::server::run_turn_owner(tail).await,
        "pet-animations" => codex_panel_runtime::pets::run(tail)
            .await
            .map(|value| println!("{value}")),
        "models" => codex_panel_runtime::models::run(tail)
            .await
            .map(|value| println!("{value}")),
        "ctl" => std::process::exit(codex_panel_runtime::cli::run(tail).await),
        "--help" | "-h" => {
            println!("Usage: codex-panel-runtime serve|inject|ctl|turn-owner|models|pet-animations|codex-update [options]");
            Ok(())
        }
        _ => Err(codex_panel_runtime::ApiError::new(
            400,
            "USAGE_ERROR",
            "Unknown runtime command",
        )),
    };
    if let Err(error) = result {
        eprintln!("{}", error.json());
        std::process::exit(1);
    }
}
