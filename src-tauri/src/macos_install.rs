// 本地安装与旧版 Tauri 原地更新后的首次启动共用同一套 App 替换和迁移逻辑。
use super::{codex_update::bundle_executable, PanelVersion};
use std::{
    env, fs, io,
    os::unix::{
        fs::{DirBuilderExt, PermissionsExt},
        process::CommandExt,
    },
    path::{Path, PathBuf},
    process::Command,
};
use uuid::Uuid;

const APP: &str = "Codex Panel.app";
const STAGING_PREFIX: &str = ".codex-panel-tauri-";
const REGISTER: &str = "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister";

fn run(command: &mut Command) -> io::Result<String> {
    let output = command.output()?;
    if !output.status.success() {
        return Err(io::Error::other(format!(
            "{}: {}{}",
            command.get_program().to_string_lossy(),
            String::from_utf8_lossy(&output.stderr),
            String::from_utf8_lossy(&output.stdout),
        )));
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().into())
}

fn marker(app: &Path) -> Option<serde_json::Value> {
    if !fs::symlink_metadata(app).ok()?.is_dir() {
        return None;
    }
    let bytes = fs::read(app.join("Contents/Resources/codex-panel-launcher.json")).ok()?;
    let marker: serde_json::Value = serde_json::from_slice(&bytes).ok()?;
    (marker["generator"] == "codex-panel").then_some(marker)
}

fn running_bundle() -> io::Result<PathBuf> {
    let executable = env::current_exe()?;
    executable
        .ancestors()
        .nth(3)
        .map(Path::to_owned)
        .ok_or_else(|| io::Error::other("无法定位 Codex Panel.app"))
}

// 先找带数据库的目录。旧包中空的 .data 不能遮住另一份旧包里的数据。
fn initialize_data(
    data: &Path,
    home: Option<&Path>,
    target: &Path,
    project: Option<PathBuf>,
) -> io::Result<()> {
    if data.join("panel.sqlite").try_exists()? {
        return Ok(());
    }
    let populated = data.try_exists()? && fs::read_dir(data)?.next().transpose()?.is_some();
    let user_app = home.map(|home| home.join("Applications").join(APP));
    let sources = user_app
        .as_deref()
        .into_iter()
        .chain([target])
        .filter(|app| marker(app).is_some())
        .flat_map(|app| {
            ["runtime", "app"].map(|dir| app.join("Contents/Resources").join(dir).join(".data"))
        })
        .chain(project.filter(|_| !populated));
    let mut first = None;
    for source in sources {
        if source.join("panel.sqlite").try_exists()? {
            first = Some(source);
            break;
        }
        if !populated && first.is_none() && source.is_dir() {
            first = Some(source);
        }
    }
    let Some(source) = first else {
        return fs::create_dir_all(data);
    };
    let parent = data
        .parent()
        .ok_or_else(|| io::Error::other("无效的数据目录"))?;
    fs::create_dir_all(parent)?;
    let stage = parent.join(format!(".codex-panel-data-{}", Uuid::new_v4()));
    fs::DirBuilder::new().mode(0o700).create(&stage)?;
    let result = (|| {
        for entry in fs::read_dir(&source)? {
            let entry = entry?;
            let name = entry.file_name();
            match name.to_str() {
                Some(".gitkeep" | "panel.sqlite-wal" | "panel.sqlite-shm") => continue,
                Some("panel.sqlite") => {
                    // .backup 读取一致快照，包括尚未合并的 WAL，不复制数据库边车文件。
                    run(Command::new("/usr/bin/sqlite3")
                        .current_dir(&stage)
                        .args(["-init", "/dev/null", "-readonly"])
                        .arg(entry.path())
                        .arg(".backup panel.sqlite"))?;
                    fs::set_permissions(stage.join(&name), fs::Permissions::from_mode(0o600))?;
                }
                _ => {
                    run(Command::new("/usr/bin/ditto")
                        .arg(entry.path())
                        .arg(stage.join(name)))?;
                }
            }
        }
        if !populated {
            return fs::rename(&stage, data);
        }
        // 适配缓存可能先于数据库写入。保留已有项，旧包附件有重名时不删除来源。
        let files = fs::read_dir(&stage)?.collect::<io::Result<Vec<_>>>()?;
        for entry in &files {
            let dest = data.join(entry.file_name());
            if dest.try_exists()? || dest.is_symlink() {
                return Err(io::Error::other(format!(
                    "迁移数据已存在：{}",
                    dest.display()
                )));
            }
        }
        for entry in files {
            if entry.file_name() != "panel.sqlite" {
                fs::rename(entry.path(), data.join(entry.file_name()))?;
            }
        }
        fs::rename(stage.join("panel.sqlite"), data.join("panel.sqlite"))
    })();
    if result.is_err() || populated {
        let _ = fs::remove_dir_all(stage);
    }
    result
}

// 暂存目录在目标卷上。即使用户主目录在其他卷，也能在注册失败时还原原包。
fn replace(staging: &Path, target: &Path) -> io::Result<()> {
    let staged = staging.join(APP);
    let previous = staging.join("previous.app");
    let existing = target.try_exists()? || target.is_symlink();
    if existing {
        if marker(target).is_none() {
            return Err(io::Error::other(format!(
                "拒绝覆盖非受管应用 {}",
                target.display()
            )));
        }
        fs::rename(target, &previous)?;
    }
    let install = fs::rename(&staged, target)
        .and_then(|()| run(Command::new(REGISTER).arg("-f").arg(target)).map(|_| ()));
    if let Err(error) = install {
        if !staged.try_exists()? {
            fs::rename(target, staged)?;
        }
        if existing {
            fs::rename(previous, target)?;
        }
        return Err(error);
    }
    if existing {
        fs::remove_dir_all(previous)?;
    }
    Ok(())
}

fn finish_migration(home: &Path, target: &Path) -> io::Result<()> {
    let legacy = home.join("Applications").join(APP);
    if marker(&legacy).is_none() || legacy.canonicalize()? == target.canonicalize()? {
        return Ok(());
    }
    let plist = home.join("Library/LaunchAgents/Codex Panel.plist");
    if plist.try_exists()? && fs::symlink_metadata(&plist)?.is_file() {
        let buddy = || Command::new("/usr/libexec/PlistBuddy");
        let current = run(buddy()
            .args(["-c", "Print :ProgramArguments:0"])
            .arg(&plist))?;
        if Path::new(&current) == bundle_executable(&legacy).map_err(io::Error::other)? {
            let executable = bundle_executable(target).map_err(io::Error::other)?;
            let set = format!("Set :ProgramArguments:0 {}", executable.display());
            run(buddy().args(["-c", &set]).arg(plist))?;
        }
    }
    let _ = Command::new(REGISTER).arg("-u").arg(&legacy).output();
    fs::remove_dir_all(legacy)
}

pub(super) fn install_local() -> io::Result<()> {
    let staged = running_bundle()?;
    let staging = staged
        .parent()
        .filter(|p| {
            p.file_name()
                .is_some_and(|name| name.to_string_lossy().starts_with(STAGING_PREFIX))
        })
        .ok_or_else(|| io::Error::other("本地安装必须从暂存目录运行"))?;
    if staged.file_name().is_none_or(|name| name != APP) || marker(&staged).is_none() {
        return Err(io::Error::other("无法识别待安装的 Codex Panel"));
    }
    let target = staging.parent().unwrap().join(APP);
    let mut args = env::args_os().skip(2).map(PathBuf::from);
    let data = args
        .next()
        .ok_or_else(|| io::Error::other("缺少数据目录"))?;
    let project = args.next();
    let home = args.next();
    initialize_data(&data, home.as_deref(), &target, project)?;
    replace(staging, &target)?;
    if let Some(home) = home {
        finish_migration(&home, &target)?;
    }
    Ok(())
}

fn verify_panel(app: &Path) -> io::Result<()> {
    run(Command::new("/usr/bin/codesign")
        .args([
            "--verify",
            "--deep",
            "--strict",
            r#"-R=identifier "com.shay.codex-panel""#,
        ])
        .arg(app))?;
    Ok(())
}

pub(super) enum MigrationError {
    Data(io::Error),
    Application(io::Error),
}

impl From<io::Error> for MigrationError {
    fn from(error: io::Error) -> Self {
        Self::Application(error)
    }
}

pub(super) fn migrate_on_startup(
    home: &Path,
    applications: &Path,
    data: &Path,
) -> Result<(), MigrationError> {
    let legacy = home.join("Applications").join(APP);
    if !legacy.is_dir() {
        return Ok(());
    }
    let running = running_bundle()?;
    let target = applications.join(APP);
    if running != legacy && running != target {
        return Ok(());
    }
    let Some(user_marker) = marker(&legacy) else {
        return Ok(());
    };
    initialize_data(data, Some(home), &target, None).map_err(MigrationError::Data)?;
    let version = |m: &serde_json::Value| m["version"].as_str().and_then(PanelVersion::parse);
    let installed = marker(&target);
    let user_version = version(&user_marker);
    let system_version = installed.as_ref().and_then(version);
    if running == target {
        if installed.is_some() && system_version >= user_version {
            verify_panel(&target)?;
            finish_migration(home, &target)?;
        }
        return Ok(());
    }

    // 旧更新器只会在原路径重启。先复制和验签，系统副本拿到单实例锁后再清理旧路径。
    // 同一版本的旧构建可能没有迁移逻辑，此时以刚刚启动的更新包为准。
    if system_version > user_version {
        verify_panel(&target)?;
    } else {
        let staging = applications.join(format!("{STAGING_PREFIX}{}", Uuid::new_v4()));
        fs::create_dir(&staging)?;
        let staged = staging.join(APP);
        let result = (|| {
            run(Command::new("/usr/bin/ditto").arg(&legacy).arg(&staged))?;
            verify_panel(&staged)?;
            replace(&staging, &target)
        })();
        if !staging.join("previous.app").exists() {
            let _ = fs::remove_dir_all(&staging);
        }
        result?;
    }
    let executable = bundle_executable(&target).map_err(io::Error::other)?;
    Err(Command::new(executable)
        .args(env::args_os().skip(1))
        .exec()
        .into())
}
