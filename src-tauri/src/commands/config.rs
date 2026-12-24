use std::fs;
use std::path::Path;

use crate::models::{CodexConfig, ModelAlias, ModelReasoningSpecDto};
use crate::utils::{
    config_file_names, default_catalog_file_name, get_codex_dir, normalize_provider_base_url,
};

pub mod auth;
pub mod catalog;
pub mod field_patcher;
pub mod parser;
pub mod patcher;
pub mod toml_utils;

// 公开重导出以保持与现有调用及测试的 100% 向后兼容性
pub use catalog::{
    apply_display_name_to_catalog, apply_model_aliases_to_catalog, apply_model_catalog_json_to_lines,
    comment_out_managed_model_catalog_json_in_lines, heal_catalog_reasoning_summary,
    is_managed_catalog_value, load_official_models_from_cache,
    parse_active_catalog_file_from_lines, parse_display_name_from_catalog,
    parse_model_aliases_from_catalog, refresh_existing_catalog_with_official, resolve_catalog_path,
    resolve_model_reasoning_spec,
};
pub use parser::parse_codex_config_from_content;
pub use patcher::{
    apply_model_auto_compact_token_limit_to_lines, apply_model_context_window_to_lines,
    apply_model_reasoning_effort_to_lines, apply_model_to_lines,
    remove_context_limit_fields_from_lines,
};

/// 安全清理 config(_dev).toml 顶层指向本工具自管目录文件的 model_catalog_json 行
/// 保留用户注释、排列、无关字段及第三方目录配置；不物理删除 ccm-model-catalog(_dev).json
pub fn cleanup_managed_model_catalog(codex_dir: &Path) -> Result<bool, String> {
    let (config_file, _) = config_file_names();
    let config_path = codex_dir.join(config_file);
    if !config_path.exists() {
        return Ok(false);
    }

    let config_content =
        fs::read_to_string(&config_path).map_err(|e| format!("读取 {} 失败: {}", config_file, e))?;
    let mut lines: Vec<String> = config_content.lines().map(|s| s.to_string()).collect();

    let changed = catalog::comment_out_managed_model_catalog_json_in_lines(
        &mut lines,
        codex_dir,
        default_catalog_file_name(),
    );
    if !changed {
        return Ok(false);
    }

    let new_content = toml_utils::join_lines_preserving_style(&config_content, &lines);
    fs::write(&config_path, new_content)
        .map_err(|e| format!("写入 {} 失败: {}", config_file, e))?;
    Ok(true)
}

/// 当显式开启模型目录覆盖且磁盘上已存在自管目录文件时，执行自愈刷新并重新挂载顶层 model_catalog_json
pub fn sync_existing_managed_model_catalog(codex_dir: &Path) -> Result<bool, String> {
    let catalog_file_name = default_catalog_file_name();
    let catalog_path = codex_dir.join(catalog_file_name);
    if !catalog_path.exists() {
        return Ok(false);
    }

    let existing = fs::read_to_string(&catalog_path)
        .map_err(|e| format!("读取模型目录文件失败: {}", e))?;
    let official_models = catalog::load_official_models_from_cache(codex_dir);
    let effective_content = if let Some(refreshed) =
        catalog::refresh_existing_catalog_with_official(&existing, &official_models)?
    {
        fs::write(&catalog_path, &refreshed)
            .map_err(|e| format!("写入模型目录文件失败: {}", e))?;
        refreshed
    } else {
        existing
    };

    let has_models = serde_json::from_str::<serde_json::Value>(&effective_content)
        .ok()
        .and_then(|v| {
            v.get("models")
                .and_then(|m| m.as_array().map(|a| !a.is_empty()))
        })
        .unwrap_or(false);
    if !has_models {
        return Ok(false);
    }

    let (config_file, _) = config_file_names();
    let config_path = codex_dir.join(config_file);
    let config_content = if config_path.exists() {
        fs::read_to_string(&config_path)
            .map_err(|e| format!("读取 {} 失败: {}", config_file, e))?
    } else {
        String::new()
    };

    let mut lines: Vec<String> = config_content.lines().map(|s| s.to_string()).collect();
    let before = lines.clone();
    catalog::apply_model_catalog_json_to_lines(&mut lines, catalog_file_name);
    if lines == before {
        return Ok(false);
    }

    let new_content = toml_utils::join_lines_preserving_style(&config_content, &lines);
    fs::write(&config_path, new_content)
        .map_err(|e| format!("写入 {} 失败: {}", config_file, e))?;
    Ok(true)
}

#[tauri::command]
pub fn get_model_reasoning_spec(slug: Option<String>) -> Result<ModelReasoningSpecDto, String> {
    let raw = slug.unwrap_or_default();
    let spec = catalog::resolve_model_reasoning_spec(&raw);
    Ok(ModelReasoningSpecDto {
        default_level: spec.default_level.to_string(),
        supported_levels: spec.supported_levels.iter().map(|s| s.to_string()).collect(),
    })
}

#[tauri::command]
pub fn get_codex_config() -> Result<CodexConfig, String> {
    let codex_dir = get_codex_dir()?;
    let (config_file, auth_file) = config_file_names();
    let config_path = codex_dir.join(config_file);
    let auth_path = codex_dir.join(auth_file);

    let config_content = if config_path.exists() {
        Some(fs::read_to_string(&config_path).map_err(|e| format!("读取 config.toml 失败: {}", e))?)
    } else {
        None
    };

    let auth_content = if auth_path.exists() {
        fs::read_to_string(&auth_path).ok()
    } else {
        None
    };

    // 依据 config.toml 中生效的 model_catalog_json 定位并读取模型目录文件
    // 严格隔离原则：仅读取本工具自管的专属目录文件，绝不读取第三方工具的文件
    let catalog_content = config_content.as_deref().and_then(|content| {
        let lines: Vec<String> = content.lines().map(|s| s.to_string()).collect();
        let catalog_file = catalog::parse_active_catalog_file_from_lines(&lines)?;
        if !catalog::is_managed_catalog_value(&codex_dir, &catalog_file, default_catalog_file_name())
        {
            return None;
        }
        let catalog_path = catalog::resolve_catalog_path(&codex_dir, &catalog_file);
        if catalog_path.exists() {
            let raw = fs::read_to_string(&catalog_path).ok()?;
            // 启动时自愈：历史目录文件里 summary=none 会让部分网关卡死，主动纠正并写回，
            // 这样用户升级后无需手动重新保存配置即可生效。
            if let Ok(Some(healed)) = heal_catalog_reasoning_summary(&raw) {
                if fs::write(&catalog_path, &healed).is_ok() {
                    return Some(healed);
                }
            }
            Some(raw)
        } else {
            None
        }
    });

    Ok(parser::parse_codex_config_from_content(
        config_content.as_deref(),
        auth_content.as_deref(),
        catalog_content.as_deref(),
    ))
}

#[tauri::command]
pub fn save_codex_model(model: String) -> Result<(), String> {
    let codex_dir = get_codex_dir()?;
    if !codex_dir.exists() {
        fs::create_dir_all(&codex_dir).map_err(|e| format!("创建 .codex 目录失败: {}", e))?;
    }
    let (config_file, _) = config_file_names();
    let config_path = codex_dir.join(config_file);

    if !config_path.exists() {
        fs::write(&config_path, "").map_err(|e| format!("创建 config.toml 失败: {}", e))?;
    }

    let config_content =
        fs::read_to_string(&config_path).map_err(|e| format!("读取 config.toml 失败: {}", e))?;

    let mut lines: Vec<String> = config_content.lines().map(|s| s.to_string()).collect();

    patcher::apply_model_to_lines(&mut lines, &model);

    let new_content = toml_utils::join_lines_preserving_style(&config_content, &lines);
    fs::write(&config_path, new_content).map_err(|e| format!("写入 config.toml 失败: {}", e))?;

    Ok(())
}

#[tauri::command]
pub fn save_codex_reasoning_effort(reasoning_effort: String) -> Result<(), String> {
    let codex_dir = get_codex_dir()?;
    if !codex_dir.exists() {
        fs::create_dir_all(&codex_dir).map_err(|e| format!("创建 .codex 目录失败: {}", e))?;
    }
    let (config_file, _) = config_file_names();
    let config_path = codex_dir.join(config_file);

    if !config_path.exists() {
        fs::write(&config_path, "").map_err(|e| format!("创建 config.toml 失败: {}", e))?;
    }

    let config_content =
        fs::read_to_string(&config_path).map_err(|e| format!("读取 config.toml 失败: {}", e))?;

    let mut lines: Vec<String> = config_content.lines().map(|s| s.to_string()).collect();

    patcher::apply_model_reasoning_effort_to_lines(&mut lines, &reasoning_effort);

    let new_content = toml_utils::join_lines_preserving_style(&config_content, &lines);
    fs::write(&config_path, new_content).map_err(|e| format!("写入 config.toml 失败: {}", e))?;

    Ok(())
}

fn parse_optional_positive_u64(raw: &str, field_label: &str) -> Result<Option<u64>, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let val = trimmed
        .parse::<u64>()
        .map_err(|_| format!("{}必须是大于 0 的整数", field_label))?;
    if val == 0 {
        return Err(format!("{}必须是大于 0 的整数", field_label));
    }
    Ok(Some(val))
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn save_codex_config_in_dir(
    codex_dir: &Path,
    override_enabled: bool,
    key: String,
    provider_url: String,
    model: Option<String>,
    model_reasoning_effort: Option<String>,
    model_display_name: Option<String>,
    model_aliases: Option<Vec<ModelAlias>>,
    model_context_window: Option<String>,
    model_auto_compact_token_limit: Option<String>,
) -> Result<(), String> {
    let parsed_context_window = model_context_window
        .as_deref()
        .map(|raw| parse_optional_positive_u64(raw, "上下文窗口"))
        .transpose()?;
    let parsed_auto_compact_limit = model_auto_compact_token_limit
        .as_deref()
        .map(|raw| parse_optional_positive_u64(raw, "自动压缩阈值"))
        .transpose()?;

    if let (Some(Some(cw)), Some(Some(ac))) = (parsed_context_window, parsed_auto_compact_limit) {
        if ac > cw {
            return Err("自动压缩阈值不能超过上下文窗口".to_string());
        }
    }

    if !codex_dir.exists() {
        fs::create_dir_all(codex_dir).map_err(|e| format!("创建 .codex 目录失败: {}", e))?;
    }
    let (config_file, auth_file) = config_file_names();
    let config_path = codex_dir.join(config_file);
    let auth_path = codex_dir.join(auth_file);

    if !config_path.exists() {
        fs::write(&config_path, "").map_err(|e| format!("创建 config.toml 失败: {}", e))?;
    }

    // Codex 会在 base_url 后自行拼接 /responses，缺失版本段会导致请求落到站点根路径而报错
    let real_url = normalize_provider_base_url(&provider_url);

    // 1. 读取并修改 config.toml
    let config_content =
        fs::read_to_string(&config_path).map_err(|e| format!("读取 config.toml 失败: {}", e))?;

    let mut lines: Vec<String> = config_content.lines().map(|s| s.to_string()).collect();

    if let Some(ref m) = model {
        patcher::apply_model_to_lines(&mut lines, m);
    }

    if let Some(ref e) = model_reasoning_effort {
        patcher::apply_model_reasoning_effort_to_lines(&mut lines, e);
    }

    let catalog_file_name = default_catalog_file_name();
    if !override_enabled {
        // 默认关闭模型目录覆盖：不创建/写入自管目录文件，仅安全注释旧的自管 model_catalog_json 行
        catalog::comment_out_managed_model_catalog_json_in_lines(
            &mut lines,
            codex_dir,
            catalog_file_name,
        );
    } else if let Some(ref aliases) = model_aliases {
        // 处理模型别名：优先写入多项别名列表；未提供时回退到单个别名字段
        persist_managed_catalog(codex_dir, &mut lines, aliases)?;
    } else if let Some(ref dn) = model_display_name {
        let slug = match &model {
            Some(m) if !m.trim().is_empty() => m.trim().to_string(),
            _ => {
                let active = parser::parse_active_model_from_lines(&lines);
                if active.is_empty() && !dn.trim().is_empty() {
                    "gpt-5.6-sol".to_string()
                } else {
                    active
                }
            }
        };
        if !slug.is_empty() {
            let trimmed_dn = dn.trim();
            let catalog_path = codex_dir.join(catalog_file_name);

            if !trimmed_dn.is_empty() {
                // 1. 设置别名：强制将 config.toml 中的 model_catalog_json 统一指向本工具专属文件
                catalog::apply_model_catalog_json_to_lines(&mut lines, catalog_file_name);

                let existing = if catalog_path.exists() {
                    Some(
                        fs::read_to_string(&catalog_path)
                            .map_err(|e| format!("读取模型目录文件失败: {}", e))?,
                    )
                } else {
                    None
                };
                let official_models = catalog::load_official_models_from_cache(codex_dir);
                if let Some(new_content) = catalog::apply_display_name_to_catalog_with_official(
                    existing.as_deref(),
                    &slug,
                    trimmed_dn,
                    &official_models,
                )? {
                    fs::write(&catalog_path, new_content)
                        .map_err(|e| format!("写入模型目录文件失败: {}", e))?;
                }
            } else {
                // 2. 清除别名：如果专属文件存在，在专属文件中清除该 slug 的别名
                if catalog_path.exists() {
                    let existing = fs::read_to_string(&catalog_path)
                        .map_err(|e| format!("读取模型目录文件失败: {}", e))?;
                    let official_models = catalog::load_official_models_from_cache(codex_dir);
                    if let Some(new_content) =
                        catalog::apply_display_name_to_catalog_with_official(
                            Some(&existing),
                            &slug,
                            "",
                            &official_models,
                        )?
                    {
                        // 检查 models 数组是否已空，若已空则删除专属文件并注释掉 config.toml 中的自管配置
                        let is_empty_models = serde_json::from_str::<serde_json::Value>(&new_content)
                            .ok()
                            .and_then(|v| {
                                v.get("models")
                                    .and_then(|m| m.as_array().map(|a| a.is_empty()))
                            })
                            .unwrap_or(false);

                        if is_empty_models {
                            let _ = fs::remove_file(&catalog_path);
                            catalog::comment_out_managed_model_catalog_json_in_lines(
                                &mut lines,
                                codex_dir,
                                catalog_file_name,
                            );
                        } else {
                            fs::write(&catalog_path, new_content)
                                .map_err(|e| format!("写入模型目录文件失败: {}", e))?;
                        }
                    }
                } else {
                    // 若专属文件原本就不存在，且当前 config.toml 顶层有指向专属文件的生效行，则安全注释掉
                    catalog::comment_out_managed_model_catalog_json_in_lines(
                        &mut lines,
                        codex_dir,
                        catalog_file_name,
                    );
                }
            }
        }
    }

    // 规范化 model_provider 行并安全合并/创建 [model_providers.custom] 节
    patcher::apply_custom_provider_to_lines(&mut lines, &key, &real_url);

    // 写入或移除顶层上下文窗口与自动压缩阈值（置于顶层区域末尾）
    if let Some(val) = parsed_context_window {
        patcher::apply_model_context_window_to_lines(&mut lines, val);
    }
    if let Some(val) = parsed_auto_compact_limit {
        patcher::apply_model_auto_compact_token_limit_to_lines(&mut lines, val);
    }

    // 清理 Codex 已废弃的顶层配置，避免每次启动产生 ignored 警告
    patcher::remove_deprecated_top_level_keys(&mut lines);

    // 写回 config.toml
    let new_content = toml_utils::join_lines_preserving_style(&config_content, &lines);
    fs::write(&config_path, new_content).map_err(|e| format!("写入 config.toml 失败: {}", e))?;

    // 2. 写入 auth.json
    auth::save_auth_key(&auth_path, &key)?;

    Ok(())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn save_codex_config(
    key: String,
    provider_url: String,
    model: Option<String>,
    model_reasoning_effort: Option<String>,
    model_display_name: Option<String>,
    model_aliases: Option<Vec<ModelAlias>>,
    model_context_window: Option<String>,
    model_auto_compact_token_limit: Option<String>,
) -> Result<(), String> {
    let codex_dir = get_codex_dir()?;
    let override_enabled = crate::commands::settings::get_app_settings()
        .unwrap_or_default()
        .use_model_catalog_override;

    save_codex_config_in_dir(
        &codex_dir,
        override_enabled,
        key,
        provider_url,
        model,
        model_reasoning_effort,
        model_display_name,
        model_aliases,
        model_context_window,
        model_auto_compact_token_limit,
    )
}

fn persist_managed_catalog(
    codex_dir: &Path,
    lines: &mut Vec<String>,
    aliases: &[ModelAlias],
) -> Result<(), String> {
    let catalog_file_name = default_catalog_file_name();
    let catalog_path = codex_dir.join(catalog_file_name);
    let existing = if catalog_path.exists() {
        Some(fs::read_to_string(&catalog_path).map_err(|e| format!("读取模型目录文件失败: {}", e))?)
    } else {
        None
    };

    let official_models = catalog::load_official_models_from_cache(codex_dir);
    let Some(new_content) = catalog::apply_model_aliases_to_catalog_with_official(
        existing.as_deref(),
        aliases,
        &official_models,
    )?
    else {
        // 内容无变化时仍需确保顶层 model_catalog_json 指向自管文件（若目录非空）
        if let Some(ref content) = existing {
            let has_models = serde_json::from_str::<serde_json::Value>(content)
                .ok()
                .and_then(|v| {
                    v.get("models")
                        .and_then(|m| m.as_array().map(|a| !a.is_empty()))
                })
                .unwrap_or(false);
            if has_models {
                catalog::apply_model_catalog_json_to_lines(lines, catalog_file_name);
            }
        }
        return Ok(());
    };

    let is_empty_models = serde_json::from_str::<serde_json::Value>(&new_content)
        .ok()
        .and_then(|v| {
            v.get("models")
                .and_then(|m| m.as_array().map(|a| a.is_empty()))
        })
        .unwrap_or(false);

    if is_empty_models {
        if catalog_path.exists() {
            let _ = fs::remove_file(&catalog_path);
        }
        catalog::comment_out_managed_model_catalog_json_in_lines(
            lines,
            codex_dir,
            catalog_file_name,
        );
        return Ok(());
    }

    catalog::apply_model_catalog_json_to_lines(lines, catalog_file_name);
    fs::write(&catalog_path, new_content).map_err(|e| format!("写入模型目录文件失败: {}", e))?;
    Ok(())
}

pub(crate) fn restore_codex_default_in_dir(codex_dir: &Path) -> Result<(), String> {
    let (config_file, auth_file) = config_file_names();
    let config_path = codex_dir.join(config_file);
    let auth_path = codex_dir.join(auth_file);

    // 1. 物理移除本工具专属生成的模型目录文件（彻底清理，不留残留）
    let catalog_file_name = default_catalog_file_name();
    let catalog_path = codex_dir.join(catalog_file_name);
    if catalog_path.exists() {
        let _ = fs::remove_file(&catalog_path);
    }

    if !config_path.exists() {
        return Ok(());
    }

    // 2. 修改 config.toml，注释掉自定义中转站配置及本工具自管模型目录关联配置，并移除上下文限制字段
    let config_content =
        fs::read_to_string(&config_path).map_err(|e| format!("读取 config.toml 失败: {}", e))?;

    let mut lines: Vec<String> = config_content.lines().map(|s| s.to_string()).collect();

    patcher::comment_out_custom_provider_to_lines(&mut lines);
    catalog::comment_out_managed_model_catalog_json_in_lines(
        &mut lines,
        codex_dir,
        catalog_file_name,
    );
    patcher::remove_context_limit_fields_from_lines(&mut lines);

    let new_content = toml_utils::join_lines_preserving_style(&config_content, &lines);
    fs::write(&config_path, new_content).map_err(|e| format!("写入 config.toml 失败: {}", e))?;

    // 3. 清理 auth.json 中的 OPENAI_API_KEY，保留有效 JSON 结构及其他凭证
    auth::restore_auth_default(&auth_path)?;

    Ok(())
}

#[tauri::command]
pub fn restore_codex_default() -> Result<(), String> {
    let codex_dir = get_codex_dir()?;
    restore_codex_default_in_dir(&codex_dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn make_temp_dir(label: &str) -> PathBuf {
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join(".temp")
            .join(format!(
                "backend-test-{}-{}",
                label,
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn test_get_model_reasoning_spec_command() {
        let res = get_model_reasoning_spec(Some("gpt-5.6-sol".to_string())).unwrap();
        assert_eq!(res.default_level, "medium");
        assert_eq!(
            res.supported_levels,
            vec!["none", "low", "medium", "high", "xhigh", "max", "ultra"]
        );

        let res_astra = get_model_reasoning_spec(Some("gpt-6.3-astra".to_string())).unwrap();
        assert_eq!(res_astra.default_level, "medium");
        assert_eq!(
            res_astra.supported_levels,
            vec!["low", "medium", "high", "xhigh", "max", "ultra", "persistent"]
        );

        let res_fallback = get_model_reasoning_spec(None).unwrap();
        assert_eq!(res_fallback.default_level, "medium");
        assert_eq!(
            res_fallback.supported_levels,
            vec!["low", "medium", "high", "xhigh", "max", "ultra", "persistent"]
        );
    }

    #[test]
    fn test_parse_optional_positive_u64() {
        assert_eq!(parse_optional_positive_u64("", "上下文窗口").unwrap(), None);
        assert_eq!(parse_optional_positive_u64("   ", "上下文窗口").unwrap(), None);
        assert_eq!(
            parse_optional_positive_u64("272000", "上下文窗口").unwrap(),
            Some(272000)
        );
        assert!(parse_optional_positive_u64("0", "上下文窗口").is_err());
        assert!(parse_optional_positive_u64("-100", "上下文窗口").is_err());
        assert!(parse_optional_positive_u64("abc", "上下文窗口").is_err());
    }

    #[test]
    fn test_save_codex_config_respects_override_flag_and_cleans_safely() {
        let dir = make_temp_dir("override-gate");
        let (config_file, _) = config_file_names();
        let catalog_file = default_catalog_file_name();
        let config_path = dir.join(config_file);
        let catalog_path = dir.join(catalog_file);

        let initial_toml = format!(
            "# 顶部自定义注释\nmodel = \"gpt-6.3-astra\"\nmodel_catalog_json = \"{}\"\ndisable_response_storage = true\n[desktop]\nlocaleOverride = \"zh-CN\"\n",
            catalog_file
        );
        fs::write(&config_path, &initial_toml).unwrap();
        fs::write(
            &catalog_path,
            r#"{ "models": [ { "slug": "gpt-6.3-astra", "display_name": "6.3 Astra" } ] }"#,
        )
        .unwrap();

        let aliases = vec![ModelAlias {
            slug: "gpt-6.3-astra".to_string(),
            display_name: "6.3 Astra 新".to_string(),
        }];

        // 关闭覆盖：注释自管 model_catalog_json，保留注释/无关字段与既有自管目录文件（不改写它）；
        // 同时保留 v1.4.0 的 BaseURL 补齐、上下文限制写入与废弃键清理
        save_codex_config_in_dir(
            &dir,
            false,
            "sk-demo".to_string(),
            "https://api.example.com".to_string(),
            Some("gpt-6.3-astra".to_string()),
            Some("persistent".to_string()),
            None,
            Some(aliases.clone()),
            Some("272000".to_string()),
            Some("244800".to_string()),
        )
        .unwrap();

        let after_off = fs::read_to_string(&config_path).unwrap();
        assert!(after_off.contains("# 顶部自定义注释"));
        assert!(after_off.contains(&format!("# model_catalog_json = \"{}\"", catalog_file)));
        assert!(after_off.contains("model_reasoning_effort = \"persistent\""));
        assert!(after_off.contains("base_url = \"https://api.example.com/v1\""));
        assert!(after_off.contains("model_context_window = 272000"));
        assert!(after_off.contains("model_auto_compact_token_limit = 244800"));
        assert!(!after_off.contains("disable_response_storage = true"));
        assert!(after_off.contains("localeOverride = \"zh-CN\""));
        assert!(!after_off.contains("\r\n"), "原 LF 换行风格应完整保留");
        assert!(catalog_path.exists(), "关闭覆盖时不应物理删除自管目录文件");
        let unchanged_catalog = fs::read_to_string(&catalog_path).unwrap();
        assert!(unchanged_catalog.contains("6.3 Astra\""));

        // 校验自动压缩阈值不能超过上下文窗口（v1.4.0 约束）
        assert!(save_codex_config_in_dir(
            &dir,
            false,
            "sk-demo".to_string(),
            "https://api.example.com".to_string(),
            None,
            None,
            None,
            None,
            Some("128000".to_string()),
            Some("200000".to_string()),
        )
        .is_err());

        // 准备官方缓存，模拟开启覆盖时自动克隆完整 6.3-astra 元数据
        fs::write(
            dir.join("models_cache.json"),
            r#"{
  "models": [
    {
      "slug": "gpt-6.3-astra",
      "display_name": "GPT-6.3-Astra",
      "description": "Our most capable and intuitive model.",
      "shell_type": "unified_exec",
      "multi_agent_reasoning_effort": "xhigh",
      "supported_reasoning_levels": [
        { "effort": "ultra", "description": "Auto delegation" },
        { "effort": "persistent", "description": "Keep working on long-running tasks" }
      ],
      "model_messages": {
        "persistent_turn_budget": { "budget_seconds": 86400 }
      }
    }
  ]
}"#,
        )
        .unwrap();

        save_codex_config_in_dir(
            &dir,
            true,
            "sk-demo".to_string(),
            "https://api.example.com".to_string(),
            Some("gpt-6.3-astra".to_string()),
            Some("persistent".to_string()),
            None,
            Some(aliases),
            None,
            None,
        )
        .unwrap();

        let after_on = fs::read_to_string(&config_path).unwrap();
        assert!(after_on.contains(&format!("\nmodel_catalog_json = \"{}\"", catalog_file)));
        let updated_catalog: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&catalog_path).unwrap()).unwrap();
        let entry = &updated_catalog["models"][0];
        assert_eq!(entry["display_name"], "6.3 Astra 新");
        assert_eq!(
            entry["model_messages"]["persistent_turn_budget"]["budget_seconds"],
            86400
        );
    }

    #[test]
    fn test_toggle_off_and_on_syncs_managed_catalog_without_touching_third_party() {
        let dir = make_temp_dir("toggle-sync");
        let (config_file, _) = config_file_names();
        let catalog_file = default_catalog_file_name();
        let config_path = dir.join(config_file);
        let catalog_path = dir.join(catalog_file);

        // 第三方目录配置不应被 cleanup 修改
        fs::write(
            &config_path,
            "# 保留注释\nmodel_catalog_json = \"third-party.json\"\n",
        )
        .unwrap();
        assert!(!cleanup_managed_model_catalog(&dir).unwrap());
        assert_eq!(
            fs::read_to_string(&config_path).unwrap(),
            "# 保留注释\nmodel_catalog_json = \"third-party.json\"\n"
        );

        // 写入存量自管目录后切换开启 -> 自动自愈刷新并重新挂载顶层 model_catalog_json
        fs::write(
            &config_path,
            format!(
                "# 保留注释\nmodel = \"gpt-6.3-astra\"\n# model_catalog_json = \"{}\"\n",
                catalog_file
            ),
        )
        .unwrap();
        fs::write(
            &catalog_path,
            r#"{ "models": [ { "slug": "gpt-6.3-astra", "display_name": "Astra" } ] }"#,
        )
        .unwrap();

        assert!(sync_existing_managed_model_catalog(&dir).unwrap());
        let remounted = fs::read_to_string(&config_path).unwrap();
        assert!(remounted.contains(&format!("\nmodel_catalog_json = \"{}\"\n", catalog_file)));
        let healed: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&catalog_path).unwrap()).unwrap();
        let efforts: Vec<&str> = healed["models"][0]["supported_reasoning_levels"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|i| i["effort"].as_str())
            .collect();
        assert!(efforts.contains(&"ultra"));
        assert!(efforts.contains(&"persistent"));

        // 再次关闭 -> 仅注释顶层自管行，保留注释与换行风格
        assert!(cleanup_managed_model_catalog(&dir).unwrap());
        let cleaned = fs::read_to_string(&config_path).unwrap();
        assert!(cleaned.contains(&format!("\n# model_catalog_json = \"{}\"\n", catalog_file)));
    }

    #[test]
    fn test_restore_codex_default_preserves_third_party_catalog_and_removes_context_limits() {
        let dir = make_temp_dir("restore-default");
        let (config_file, _) = config_file_names();
        let config_path = dir.join(config_file);

        fs::write(
            &config_path,
            "# 保留注释\nmodel = \"gpt-6.3-astra\"\nmodel_provider = \"custom\"\nmodel_catalog_json = \"third-party.json\"\nmodel_context_window = 272000\nmodel_auto_compact_token_limit = 244800\n",
        )
        .unwrap();

        restore_codex_default_in_dir(&dir).unwrap();
        let after = fs::read_to_string(&config_path).unwrap();
        assert!(after.contains("# 保留注释\n"));
        assert!(after.contains("# model = \"gpt-6.3-astra\"\n"));
        assert!(after.contains("# model_provider = \"custom\"\n"));
        assert!(
            after.contains("\nmodel_catalog_json = \"third-party.json\"\n"),
            "第三方目录配置在恢复默认时不应被误注释"
        );
        assert!(!after.contains("model_context_window"));
        assert!(!after.contains("model_auto_compact_token_limit"));
        assert!(!after.contains("\r\n"));
    }
}

