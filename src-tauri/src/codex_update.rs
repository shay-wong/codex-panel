use objc2::{rc::autoreleasepool, runtime::AnyObject, AllocAnyThread};
use objc2_foundation::{
    NSData, NSNumber, NSPropertyListFormat, NSPropertyListReadOptions,
    NSPropertyListSerialization, NSString, NSUserDefaults,
};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
    thread,
    time::{Duration, Instant},
};
use uuid::Uuid;

pub(super) const CODEX_PREFERENCES_DOMAIN: &str = "com.openai.codex";

#[derive(Clone, Copy)]
pub(super) enum AutomaticUpdatePreference {
    Installation,
    Checks,
}

#[derive(Clone, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum SavedUpdatePreference {
    Unset,
    Value(Vec<u8>),
}

impl SavedUpdatePreference {
    fn capture(value: Option<&AnyObject>) -> Result<Self, String> {
        let Some(value) = value else {
            return Ok(Self::Unset);
        };
        // Preserve the native type, including older values written as strings.
        let data = unsafe {
            NSPropertyListSerialization::dataWithPropertyList_format_options_error(
                value,
                NSPropertyListFormat::BinaryFormat_v1_0,
                0,
            )
        }
        .map_err(|error| error.to_string())?;
        Ok(Self::Value(data.to_vec()))
    }

    fn store(&self, defaults: &NSUserDefaults, key: &NSString) -> Result<(), String> {
        match self {
            Self::Unset => defaults.removeObjectForKey(key),
            Self::Value(data) => {
                let value = unsafe {
                    NSPropertyListSerialization::propertyListWithData_options_format_error(
                        &NSData::with_bytes(data),
                        NSPropertyListReadOptions::Immutable,
                        std::ptr::null_mut(),
                    )
                }
                .map_err(|error| error.to_string())?;
                // The deserialized object is a valid property list value.
                unsafe { defaults.setObject_forKey(Some(&value), key) };
            }
        }
        if !defaults.synchronize() {
            return Err("无法保存 Codex 更新偏好".into());
        }
        Ok(())
    }
}

pub(super) fn set_automatic_update_blocked(
    path: &Path,
    preferences: &mut super::LauncherPreferences,
    domain: &str,
    preference: AutomaticUpdatePreference,
    blocked: bool,
) -> Result<(), String> {
    let mut next = preferences.clone();
    autoreleasepool(|_| {
        let (key, was_blocked, previous, saved) = match preference {
            AutomaticUpdatePreference::Installation => {
                next.disable_codex_auto_update = blocked;
                (
                    "SUAutomaticallyUpdate",
                    preferences.disable_codex_auto_update,
                    preferences.codex_automatic_installation_before_block.as_ref(),
                    &mut next.codex_automatic_installation_before_block,
                )
            }
            AutomaticUpdatePreference::Checks => {
                next.disable_codex_auto_update_check = blocked;
                (
                    "SUEnableAutomaticChecks",
                    preferences.disable_codex_auto_update_check,
                    preferences.codex_automatic_checks_before_block.as_ref(),
                    &mut next.codex_automatic_checks_before_block,
                )
            }
        };
        if !blocked && previous.is_none() {
            if was_blocked {
                super::write_preferences(path, &next)?;
                *preferences = next;
            }
            return Ok(());
        }

        let domain = NSString::from_str(domain);
        let key = NSString::from_str(key);
        let defaults = NSUserDefaults::initWithSuiteName(NSUserDefaults::alloc(), Some(&domain))
            .ok_or("无法打开 Codex 更新偏好")?;
        let current = SavedUpdatePreference::capture(
            defaults
                .persistentDomainForName(&domain)
                .and_then(|values| values.objectForKey(&key))
                .as_deref(),
        )?;
        let disabled = SavedUpdatePreference::capture(Some(&NSNumber::numberWithBool(false)))?;
        let target = if blocked {
            if previous.is_none() {
                *saved = Some(current.clone());
            }
            &disabled
        } else {
            *saved = None;
            previous.filter(|_| current == disabled).unwrap_or(&current)
        };
        let changed = &current != target;

        // 开启时先保存原值，确保进程退出后仍可恢复。
        let save_before_block = blocked && (!was_blocked || previous.is_none());
        if save_before_block {
            super::write_preferences(path, &next)?;
        }
        let result = (|| {
            if changed {
                target.store(&defaults, &key)?;
            }
            if !blocked {
                super::write_preferences(path, &next)?;
            }
            Ok(())
        })();
        if let Err(error) = result {
            if changed {
                if let Err(restore) = current.store(&defaults, &key) {
                    if save_before_block {
                        *preferences = next;
                    }
                    return Err(format!("{error}。无法恢复 Codex 更新偏好。{restore}"));
                }
            }
            if save_before_block {
                if let Err(restore) = super::write_preferences(path, preferences) {
                    *preferences = next;
                    return Err(format!("{error}。无法恢复 Panel 偏好。{restore}"));
                }
            }
            return Err(error);
        }
        *preferences = next;
        Ok(())
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StagedMetadata {
    version: u32,
    available_version: String,
    available_build_version: String,
    installed_build_version: Option<String>,
}

#[derive(Clone, Debug, PartialEq)]
struct BundleVersion {
    version: String,
    build: String,
}

pub(super) struct StagedUpdate {
    source: PathBuf,
    work_directory: PathBuf,
    expected_version: BundleVersion,
    installed_version: BundleVersion,
    downgrade: bool,
}

impl StagedUpdate {
    pub(super) fn version(&self) -> &str {
        &self.expected_version.version
    }

    pub(super) fn build(&self) -> &str {
        &self.expected_version.build
    }

    pub(super) fn is_downgrade(&self) -> bool {
        self.downgrade
    }
}

impl Drop for StagedUpdate {
    fn drop(&mut self) {
        // A failed rollback leaves the previous App here for recovery.
        if !self.work_directory.join("previous.app").exists() {
            let _ = fs::remove_dir_all(&self.work_directory);
        }
    }
}

fn reject_symlink(path: &Path) -> Result<(), String> {
    if fs::symlink_metadata(path)
        .map_err(|error| error.to_string())?
        .file_type()
        .is_symlink()
    {
        return Err(format!(
            "拒绝 Codex 更新路径中的符号链接：{}",
            path.display()
        ));
    }
    Ok(())
}

fn bundle_value(app: &Path, key: &str) -> Result<String, String> {
    let plist = app.join("Contents/Info.plist");
    reject_symlink(&app.join("Contents"))?;
    reject_symlink(&plist)?;
    let output = Command::new("/usr/bin/plutil")
        .args(["-extract", key, "raw", "-o", "-"])
        .arg(&plist)
        .output()
        .map_err(|error| error.to_string())?;
    if !output.status.success() {
        return Err(format!("无法读取 Codex 应用信息：{key}"));
    }
    let value = String::from_utf8(output.stdout).map_err(|error| error.to_string())?;
    let value = value.trim();
    if value.is_empty() {
        return Err(format!("Codex 应用缺少信息：{key}"));
    }
    Ok(value.into())
}

pub(super) fn bundle_executable(app: &Path) -> Result<PathBuf, String> {
    let name = bundle_value(app, "CFBundleExecutable")?;
    if Path::new(&name).file_name().and_then(|s| s.to_str()) != Some(name.as_str()) {
        return Err("无法识别 Codex 主程序名称".into());
    }
    Ok(app.join("Contents/MacOS").join(name))
}

fn bundle_version(app: &Path) -> Result<BundleVersion, String> {
    Ok(BundleVersion {
        version: bundle_value(app, "CFBundleShortVersionString")?,
        build: bundle_value(app, "CFBundleVersion")?,
    })
}

fn build_number(value: &str) -> Result<Vec<u64>, String> {
    value
        .split('.')
        .map(|part| {
            part.parse::<u64>()
                .map_err(|_| "Codex 更新构建号无效".into())
        })
        .collect()
}

fn verify_staged_app(
    app: &Path,
    expected: &BundleVersion,
    verify: &impl Fn(&Path) -> Result<(), String>,
) -> Result<(), String> {
    reject_symlink(app)?;
    verify(app)?;
    if bundle_version(app)? != *expected {
        return Err("Codex 更新版本与下载记录不一致，请重新下载".into());
    }
    Ok(())
}

// Validate before asking the running App to quit, including write access to its parent.
pub(super) fn prepare_staged_installation(
    data_directory: &Path,
    app: &Path,
    verify: impl Fn(&Path) -> Result<(), String>,
) -> Result<Option<StagedUpdate>, String> {
    let update_root = data_directory.join("codex-update");
    let staged = update_root.join("staged");
    match fs::symlink_metadata(&staged) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.to_string()),
        Ok(_) => {}
    }
    let source = staged.join("ChatGPT.app");
    let metadata_path = staged.join("metadata.json");
    for path in [
        data_directory,
        &update_root,
        &staged,
        &source,
        &metadata_path,
        app,
    ] {
        reject_symlink(path)?;
    }
    let metadata: StagedMetadata =
        serde_json::from_slice(&fs::read(&metadata_path).map_err(|error| error.to_string())?)
            .map_err(|error| format!("Codex 更新下载记录无效：{error}"))?;
    if metadata.version != 1 {
        return Err("Codex 更新下载记录版本不受支持，请重新下载".into());
    }
    let expected_version = BundleVersion {
        version: metadata.available_version,
        build: metadata.available_build_version,
    };
    verify_staged_app(&source, &expected_version, &verify)?;
    let installed_version = bundle_version(app)?;
    let target_build = build_number(&expected_version.build)?;
    let installed_build = build_number(&installed_version.build)?;
    if target_build == installed_build {
        return Err("已安装所选 Codex 构建，请重新检查更新".into());
    }
    let downgrade = target_build < installed_build;
    let downloaded_from = metadata
        .installed_build_version
        .as_deref()
        .map(build_number)
        .transpose()?;
    let downloaded_to_downgrade = downloaded_from.as_ref().is_some_and(|source| &target_build < source);
    if (downgrade || downloaded_to_downgrade) && downloaded_from.as_ref() != Some(&installed_build) {
        return Err("当前 Codex 构建与下载时不同，请重新选择并下载要回退的版本".into());
    }
    let parent = app.parent().ok_or("无法定位 Codex 安装目录")?;
    reject_symlink(parent)?;
    let work_directory = parent.join(format!(".codex-panel-update-{}", Uuid::new_v4()));
    fs::create_dir(&work_directory).map_err(|error| {
        format!(
            "无法写入 Codex 安装目录 {}，尚未退出 Codex：{error}",
            parent.display()
        )
    })?;
    Ok(Some(StagedUpdate {
        source,
        work_directory,
        expected_version,
        installed_version,
        downgrade,
    }))
}

fn replace_verified_app(
    app: &Path,
    work_directory: &Path,
    copy: impl FnOnce(&Path) -> Result<(), String>,
    verify: impl Fn(&Path) -> Result<(), String>,
) -> Result<(), String> {
    let incoming = work_directory.join("incoming.app");
    let previous = work_directory.join("previous.app");
    copy(&incoming)?;
    verify(&incoming)?;
    fs::rename(app, &previous).map_err(|error| format!("无法保留现有 Codex：{error}"))?;
    let promotion = fs::rename(&incoming, app)
        .map_err(|error| format!("无法替换 Codex 更新：{error}"))
        .and_then(|_| verify(app));
    if let Err(error) = promotion {
        let rollback = (|| {
            if fs::symlink_metadata(app).is_ok() {
                fs::rename(app, &incoming).map_err(|error| error.to_string())?;
            }
            fs::rename(&previous, app).map_err(|error| error.to_string())
        })();
        return match rollback {
            Ok(()) => Err(format!("{error}；已恢复原 Codex，未自动启动")),
            Err(rollback_error) => Err(format!(
                "{error}；恢复失败：{rollback_error}。原 Codex 保留在 {}",
                previous.display()
            )),
        };
    }
    // The copied and installed App both passed verification before removing the old one.
    let _ = fs::remove_dir_all(&previous);
    Ok(())
}

pub(super) fn install_staged_update(
    update: &StagedUpdate,
    app: &Path,
    verify: impl Fn(&Path) -> Result<(), String>,
) -> Result<(), String> {
    let installed = bundle_version(app)?;
    if installed == update.expected_version {
        // Sparkle 可能在 Codex 退出时完成安装，只接受与用户选择完全一致的版本。
        verify(app)?;
    } else {
        if installed != update.installed_version {
            return Err(format!(
                "Codex 已安装 {}（{}），与选定的 {}（{}）不一致",
                installed.version, installed.build, update.expected_version.version, update.expected_version.build
            ));
        }
        verify_staged_app(&update.source, &update.expected_version, &verify)?;
        replace_verified_app(
            app,
            &update.work_directory,
            |incoming| {
                let output = Command::new("/usr/bin/ditto")
                    .arg("--noqtn")
                    .arg(&update.source)
                    .arg(incoming)
                    .output()
                    .map_err(|error| error.to_string())?;
                if !output.status.success() {
                    return Err(format!(
                        "复制 Codex 更新失败：{}",
                        String::from_utf8_lossy(&output.stderr).trim()
                    ));
                }
                Ok(())
            },
            |candidate| verify_staged_app(candidate, &update.expected_version, &verify),
        )?;
    }
    // 保留安装失败的下载，只有验证通过后才删除暂存包。
    let _ = fs::remove_dir_all(
        update
            .source
            .parent()
            .ok_or("无法定位 Codex 更新暂存目录")?,
    );
    Ok(())
}

// Sparkle installs on normal quit. Do not reopen the old or partially replaced bundle.
pub(super) fn wait_for_installation(
    app_path: &Path,
    original_info: &[u8],
    timeout: Duration,
    verify: impl Fn(&Path) -> Result<(), String>,
) -> Result<(), String> {
    let deadline = Instant::now() + timeout;
    loop {
        if fs::read(app_path.join("Contents/Info.plist")).is_ok_and(|info| info != original_info)
            && verify(app_path).is_ok()
        {
            return Ok(());
        }
        if Instant::now() >= deadline {
            return Err(
                "等待 Codex 安装更新超时，未自动启动。请确认官方安装是否完成，再点击打开 Codex。"
                    .into(),
            );
        }
        thread::sleep(Duration::from_millis(200));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn automatic_update_switches_round_trip_their_system_preferences() {
        let id = Uuid::new_v4();
        let domain = format!("com.shay.codex-panel.tests.{id}");
        let path = std::env::temp_dir()
            .join(format!("panel-sparkle-{id}"))
            .join("preferences.json");
        let defaults = |args: &[&str]| Command::new("/usr/bin/defaults").args(args).output().unwrap();
        let read = |key| {
            let output = defaults(&["read", &domain, key]);
            output
                .status
                .success()
                .then(|| String::from_utf8(output.stdout).unwrap().trim().to_owned())
        };
        use AutomaticUpdatePreference::{Checks, Installation};
        let installation = "SUAutomaticallyUpdate";
        let checks = "SUEnableAutomaticChecks";
        for (preference, key, other_key) in [
            (Installation, installation, checks),
            (Checks, checks, installation),
        ] {
            for key in [key, other_key] {
                assert!(defaults(&["write", &domain, key, "-bool", "true"]).status.success());
            }
            let set = |preferences: &mut super::super::LauncherPreferences, enabled| {
                set_automatic_update_blocked(&path, preferences, &domain, preference, enabled).unwrap();
            };

            let mut preferences = super::super::LauncherPreferences::default();
            preferences.disable_codex_auto_update = matches!(preference, Installation);
            super::super::write_preferences(&path, &preferences).unwrap();
            set(&mut preferences, true);
            assert_eq!(read(key).as_deref(), Some("0"));
            assert_eq!(read(other_key).as_deref(), Some("1"));
            let mut preferences = super::super::read_preferences(&path).unwrap();
            assert!(match preference {
                Installation => preferences.disable_codex_auto_update,
                Checks => preferences.disable_codex_auto_update_check,
            });
            set(&mut preferences, false);
            assert_eq!(read(key).as_deref(), Some("1"));

            assert!(defaults(&["delete", &domain, key]).status.success());
            set(&mut preferences, true);
            assert_eq!(read(key).as_deref(), Some("0"));
            set(&mut preferences, false);
            assert_eq!(read(key), None);

            assert!(defaults(&["write", &domain, key, "-string", "false"]).status.success());
            set(&mut preferences, true);
            assert_eq!(read(key).as_deref(), Some("0"));
            let mut preferences = super::super::read_preferences(&path).unwrap();
            set(&mut preferences, false);
            assert_eq!(read(key).as_deref(), Some("false"));

            set(&mut preferences, true);
            assert!(defaults(&["write", &domain, key, "-bool", "true"]).status.success());
            set(&mut preferences, false);
            assert_eq!(read(key).as_deref(), Some("1"));
        }
        assert!(defaults(&["delete", &domain]).status.success());
        fs::remove_dir_all(path.parent().unwrap()).unwrap();
    }

    fn fixture() -> (PathBuf, PathBuf, PathBuf) {
        let root = std::env::temp_dir().join(format!("codex-update-swap-{}", Uuid::new_v4()));
        let app = root.join("ChatGPT.app");
        let work = root.join("work");
        fs::create_dir_all(&app).unwrap();
        fs::create_dir(&work).unwrap();
        fs::write(app.join("version"), "old").unwrap();
        (root, app, work)
    }

    fn copy_fixture(incoming: &Path) -> Result<(), String> {
        fs::create_dir(incoming).map_err(|error| error.to_string())?;
        fs::write(incoming.join("version"), "new").map_err(|error| error.to_string())
    }

    #[test]
    fn staged_installation_reads_metadata_and_installs_disposable_bundle() {
        let write_plist = |bundle: &Path, build: u32| {
            fs::create_dir_all(bundle.join("Contents")).unwrap();
            fs::write(bundle.join("Contents/Info.plist"), format!(
                "<?xml version=\"1.0\"?><plist version=\"1.0\"><dict><key>CFBundleExecutable</key><string>Codex</string><key>CFBundleShortVersionString</key><string>26.1.1</string><key>CFBundleVersion</key><string>{build}</string></dict></plist>"
            )).unwrap();
        };
        for (installed, target) in [(1, 2), (41015, 40556)] {
            let (root, app, _) = fixture();
            let data = root.join("data");
            let staged = data.join("codex-update/staged");
            write_plist(&app, installed);
            write_plist(&staged.join("ChatGPT.app"), target);
            let mut metadata = serde_json::json!({
                "version": 1,
                "availableVersion": "26.1.1",
                "availableBuildVersion": target.to_string(),
            });
            if target < installed {
                metadata["installedBuildVersion"] = installed.to_string().into();
            }
            fs::write(staged.join("metadata.json"), metadata.to_string()).unwrap();
            let update = prepare_staged_installation(&data, &app, |_| Ok(()))
                .unwrap()
                .unwrap();
            assert_eq!(update.is_downgrade(), target < installed);
            install_staged_update(&update, &app, |_| Ok(())).unwrap();
            assert_eq!(bundle_version(&app).unwrap().build, target.to_string());
            assert_eq!(bundle_executable(&app).unwrap(), app.join("Contents/MacOS/Codex"));
            assert!(!staged.exists());
            drop(update);
            fs::remove_dir_all(root).unwrap();
        }
    }

    #[test]
    fn native_installation_completed_on_quit_requires_exact_target() {
        for (installed_version, installed_build) in [("26.1.1", 2), ("26.1.1", 3), ("26.1.2", 2)] {
            let (root, app, work) = fixture();
            fs::create_dir(app.join("Contents")).unwrap();
            fs::write(app.join("Contents/Info.plist"), format!(
                "<?xml version=\"1.0\"?><plist version=\"1.0\"><dict><key>CFBundleShortVersionString</key><string>{installed_version}</string><key>CFBundleVersion</key><string>{installed_build}</string></dict></plist>"
            )).unwrap();
            let staged = root.join("staged");
            fs::create_dir(&staged).unwrap();
            let update = StagedUpdate {
                source: staged.join("ChatGPT.app"),
                work_directory: work,
                expected_version: BundleVersion {
                    version: "26.1.1".into(),
                    build: "2".into(),
                },
                installed_version: BundleVersion {
                    version: "26.1.0".into(),
                    build: "1".into(),
                },
                downgrade: false,
            };
            let result = install_staged_update(&update, &app, |candidate| {
                assert_eq!(candidate, app);
                assert!(staged.exists());
                Ok(())
            });
            let matched = installed_version == "26.1.1" && installed_build == 2;
            assert_eq!(result.is_ok(), matched);
            assert_eq!(
                bundle_version(&app).unwrap().build,
                installed_build.to_string()
            );
            assert_eq!(fs::read_to_string(app.join("version")).unwrap(), "old");
            assert_eq!(staged.exists(), !matched);
            drop(update);
            fs::remove_dir_all(root).unwrap();
        }
    }

    #[test]
    fn staged_app_is_verified_before_swap_and_old_app_is_removed_after_success() {
        let (root, app, work) = fixture();
        replace_verified_app(&app, &work, copy_fixture, |candidate| {
            assert_eq!(
                fs::read_to_string(candidate.join("version")).unwrap(),
                "new"
            );
            if candidate != app {
                assert_eq!(fs::read_to_string(app.join("version")).unwrap(), "old");
            }
            Ok(())
        })
        .unwrap();
        assert_eq!(fs::read_to_string(app.join("version")).unwrap(), "new");
        assert!(!work.join("previous.app").exists());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn verification_failure_preserves_or_restores_original_app() {
        for fail_after_swap in [false, true] {
            let (root, app, work) = fixture();
            let result = replace_verified_app(&app, &work, copy_fixture, |candidate| {
                if (candidate == app) == fail_after_swap {
                    Err("invalid signature".into())
                } else {
                    Ok(())
                }
            });
            assert!(result.is_err());
            assert_eq!(fs::read_to_string(app.join("version")).unwrap(), "old");
            assert!(!work.join("previous.app").exists());
            fs::remove_dir_all(root).unwrap();
        }
    }
}
