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
    apply_display_name_to_catalog, apply_managed_model_catalog_json_to_lines,
    apply_model_aliases_to_catalog, apply_model_catalog_json_to_lines,
    comment_out_managed_model_catalog_json_in_lines, heal_catalog_reasoning_summary,
    is_managed_catalog_value, load_official_models_from_cache,
    parse_active_catalog_file_from_lines, parse_display_name_from_catalog,
    parse_model_aliases_from_catalog, refresh_existing_catalog_with_official, resolve_catalog_path,
    resolve_model_reasoning_spec, restore_or_comment_out_managed_model_catalog_json_in_lines,
};
pub use parser::parse_codex_config_from_content;
pub use patcher::{
    apply_model_auto_compact_token_limit_to_lines, apply_model_context_window_to_lines,
    apply_model_reasoning_effort_to_lines, apply_model_to_lines,
    remove_context_limit_fields_from_lines,
};

/// 读取指定目录下的 Codex 配置（含模型列表覆盖开关与自管模型目录）
pub(crate) fn get_codex_config_in_dir(codex_dir: &Path) -> Result<CodexConfig, String> {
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
    let managed_catalog_file = config_content.as_deref().and_then(|content| {
        let lines: Vec<String> = content.lines().map(|s| s.to_string()).collect();
        let catalog_file = catalog::parse_active_catalog_file_from_lines(&lines)?;
        if catalog::is_managed_catalog_value(codex_dir, &catalog_file, default_catalog_file_name())
        {
            Some(catalog_file)
        } else {
            None
        }
    });
    let is_managed_catalog_active = managed_catalog_file.is_some();

    let catalog_content = managed_catalog_file.and_then(|catalog_file| {
        let catalog_path = catalog::resolve_catalog_path(codex_dir, &catalog_file);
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

    let mut config = parser::parse_codex_config_from_content(
        config_content.as_deref(),
        auth_content.as_deref(),
        catalog_content.as_deref(),
    );
    config.model_catalog_override = is_managed_catalog_active;
    Ok(config)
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
    get_codex_config_in_dir(&codex_dir)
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
    key: String,
    provider_url: String,
    model: Option<String>,
    model_reasoning_effort: Option<String>,
    model_display_name: Option<String>,
    model_aliases: Option<Vec<ModelAlias>>,
    model_context_window: Option<String>,
    model_auto_compact_token_limit: Option<String>,
    model_catalog_override: Option<bool>,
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
    match model_catalog_override {
        Some(false) => {
            // 关闭模型列表覆盖：不创建/修改自管目录文件，仅解除本工具自管接管（若有原配置则还原，否则安全注释）
            catalog::restore_or_comment_out_managed_model_catalog_json_in_lines(
                &mut lines,
                codex_dir,
                catalog_file_name,
            );
        }
        Some(true) => {
            if let Some(ref aliases) = model_aliases {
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
                let trimmed_dn = dn.trim();
                let catalog_path = codex_dir.join(catalog_file_name);
                if !slug.is_empty() && !trimmed_dn.is_empty() {
                    catalog::apply_managed_model_catalog_json_to_lines(
                        &mut lines,
                        codex_dir,
                        catalog_file_name,
                    );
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
                    ensure_existing_or_empty_managed_catalog(codex_dir, &mut lines)?;
                }
            } else {
                ensure_existing_or_empty_managed_catalog(codex_dir, &mut lines)?;
            }
        }
        None => {
            // 未指定模型列表覆盖开关（如局部保存），保持现有 model_catalog_json 与目录文件状态不变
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
    model_catalog_override: Option<bool>,
) -> Result<(), String> {
    let codex_dir = get_codex_dir()?;

    save_codex_config_in_dir(
        &codex_dir,
        key,
        provider_url,
        model,
        model_reasoning_effort,
        model_display_name,
        model_aliases,
        model_context_window,
        model_auto_compact_token_limit,
        model_catalog_override,
    )
}

/// 当显式开启覆盖但未传入具体模型列表时，刷新存量自管目录（或创建空目录文件）并挂载顶层配置
fn ensure_existing_or_empty_managed_catalog(
    codex_dir: &Path,
    lines: &mut Vec<String>,
) -> Result<(), String> {
    let catalog_file_name = default_catalog_file_name();
    let catalog_path = codex_dir.join(catalog_file_name);

    if catalog_path.exists() {
        let existing = fs::read_to_string(&catalog_path)
            .map_err(|e| format!("读取模型目录文件失败: {}", e))?;
        let official_models = catalog::load_official_models_from_cache(codex_dir);
        if let Some(refreshed) =
            catalog::refresh_existing_catalog_with_official(&existing, &official_models)?
        {
            fs::write(&catalog_path, refreshed)
                .map_err(|e| format!("写入模型目录文件失败: {}", e))?;
        }
    } else {
        let empty_catalog = serde_json::to_string_pretty(&serde_json::json!({ "models": [] }))
            .map_err(|e| format!("序列化模型目录失败: {}", e))?;
        fs::write(&catalog_path, empty_catalog)
            .map_err(|e| format!("写入模型目录文件失败: {}", e))?;
    }

    catalog::apply_managed_model_catalog_json_to_lines(lines, codex_dir, catalog_file_name);
    Ok(())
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
    if let Some(new_content) = catalog::apply_model_aliases_to_catalog_with_official(
        existing.as_deref(),
        aliases,
        &official_models,
    )? {
        fs::write(&catalog_path, new_content)
            .map_err(|e| format!("写入模型目录文件失败: {}", e))?;
    } else if !catalog_path.exists() {
        // 显式开启覆盖且别名列表为空时仍创建自管目录文件，确保配置落盘与往返状态一致
        let empty_catalog = serde_json::to_string_pretty(&serde_json::json!({ "models": [] }))
            .map_err(|e| format!("序列化模型目录失败: {}", e))?;
        fs::write(&catalog_path, empty_catalog)
            .map_err(|e| format!("写入模型目录文件失败: {}", e))?;
    }

    catalog::apply_managed_model_catalog_json_to_lines(lines, codex_dir, catalog_file_name);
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

    // 2. 修改 config.toml：注释自定义中转站配置、解除本工具对模型目录的接管（若有原配置则还原），并移除上下文限制
    if config_path.exists() {
        let config_content = fs::read_to_string(&config_path)
            .map_err(|e| format!("读取 config.toml 失败: {}", e))?;

        let mut lines: Vec<String> = config_content.lines().map(|s| s.to_string()).collect();

        patcher::comment_out_custom_provider_to_lines(&mut lines);
        catalog::restore_or_comment_out_managed_model_catalog_json_in_lines(
            &mut lines,
            codex_dir,
            catalog_file_name,
        );
        patcher::remove_context_limit_fields_from_lines(&mut lines);

        let new_content = toml_utils::join_lines_preserving_style(&config_content, &lines);
        fs::write(&config_path, new_content)
            .map_err(|e| format!("写入 config.toml 失败: {}", e))?;
    }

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
            "sk-demo".to_string(),
            "https://api.example.com".to_string(),
            Some("gpt-6.3-astra".to_string()),
            Some("persistent".to_string()),
            None,
            Some(aliases.clone()),
            Some("272000".to_string()),
            Some("244800".to_string()),
            Some(false),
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

        let loaded_off = get_codex_config_in_dir(&dir).unwrap();
        assert!(!loaded_off.model_catalog_override);
        assert!(loaded_off.model_aliases.is_empty());

        // 校验自动压缩阈值不能超过上下文窗口（v1.4.0 约束）
        assert!(save_codex_config_in_dir(
            &dir,
            "sk-demo".to_string(),
            "https://api.example.com".to_string(),
            None,
            None,
            None,
            None,
            Some("128000".to_string()),
            Some("200000".to_string()),
            Some(false),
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
            "sk-demo".to_string(),
            "https://api.example.com".to_string(),
            Some("gpt-6.3-astra".to_string()),
            Some("persistent".to_string()),
            None,
            Some(aliases),
            None,
            None,
            Some(true),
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

        let loaded_on = get_codex_config_in_dir(&dir).unwrap();
        assert!(loaded_on.model_catalog_override);
        assert_eq!(loaded_on.model_aliases.len(), 1);
        assert_eq!(loaded_on.model_aliases[0].display_name, "6.3 Astra 新");
    }

    #[test]
    fn test_save_override_creates_catalog_and_preserves_third_party_when_disabled() {
        let dir = make_temp_dir("account-override-lifecycle");
        let (config_file, _) = config_file_names();
        let catalog_file = default_catalog_file_name();
        let config_path = dir.join(config_file);
        let catalog_path = dir.join(catalog_file);

        // 1. 第三方目录配置在关闭覆盖时不应被误注释，且读回 model_catalog_override 为 false
        fs::write(
            &config_path,
            "# 保留注释\nmodel_catalog_json = \"third-party.json\"\n",
        )
        .unwrap();
        save_codex_config_in_dir(
            &dir,
            "sk-third".to_string(),
            "https://api.example.com".to_string(),
            None,
            None,
            None,
            None,
            None,
            None,
            Some(false),
        )
        .unwrap();
        let after_third_party = fs::read_to_string(&config_path).unwrap();
        assert!(after_third_party.contains("model_catalog_json = \"third-party.json\""));
        assert!(!catalog_path.exists());
        let loaded_third_party = get_codex_config_in_dir(&dir).unwrap();
        assert!(!loaded_third_party.model_catalog_override);

        // 2. 开启覆盖且目录文件尚不存在、别名列表为空 -> 仍创建软件自管模型列表文件并挂载
        fs::write(&config_path, "# 保留注释\nmodel = \"gpt-6.3-astra\"\n").unwrap();
        save_codex_config_in_dir(
            &dir,
            "sk-empty".to_string(),
            "https://api.example.com".to_string(),
            Some("gpt-6.3-astra".to_string()),
            None,
            None,
            Some(vec![]),
            None,
            None,
            Some(true),
        )
        .unwrap();
        assert!(catalog_path.exists(), "开启覆盖保存配置时应创建自管模型目录文件");
        let created_json: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(&catalog_path).unwrap()).unwrap();
        assert_eq!(created_json["models"].as_array().unwrap().len(), 0);
        let loaded_empty = get_codex_config_in_dir(&dir).unwrap();
        assert!(loaded_empty.model_catalog_override);
        assert!(loaded_empty.model_aliases.is_empty());

        // 3. 未传 model_catalog_override（None）的局部保存应保留既有挂载状态
        save_codex_config_in_dir(
            &dir,
            "sk-partial".to_string(),
            "https://api.example.com".to_string(),
            None,
            None,
            None,
            None,
            None,
            None,
            None,
        )
        .unwrap();
        assert!(get_codex_config_in_dir(&dir).unwrap().model_catalog_override);

        // 4. 存量自管目录在显式开启且不传新列表时自愈刷新并重新挂载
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
        save_codex_config_in_dir(
            &dir,
            "sk-heal".to_string(),
            "https://api.example.com".to_string(),
            Some("gpt-6.3-astra".to_string()),
            None,
            None,
            None,
            None,
            None,
            Some(true),
        )
        .unwrap();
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

    #[test]
    fn test_restore_codex_default_reverts_managed_and_previously_taken_over_catalogs() {
        let (config_file, _) = config_file_names();
        let catalog_file = default_catalog_file_name();

        // 场景 A：原本为 Codex 原生默认（无 model_catalog_json）-> 开启覆盖接管 -> 重置后删除自管文件并恢复原生默认
        let dir_native = make_temp_dir("restore-native-default");
        let cfg_native = dir_native.join(config_file);
        let cat_native = dir_native.join(catalog_file);
        fs::write(&cfg_native, "# 原生配置\nfile_opener = \"vscode\"\n").unwrap();

        save_codex_config_in_dir(
            &dir_native,
            "sk-native".to_string(),
            "https://api.example.com".to_string(),
            Some("gpt-6.3-astra".to_string()),
            Some("high".to_string()),
            None,
            Some(vec![ModelAlias {
                slug: "gpt-6.3-astra".to_string(),
                display_name: "6.3 Astra".to_string(),
            }]),
            None,
            None,
            Some(true),
        )
        .unwrap();
        assert!(cat_native.exists());
        assert!(get_codex_config_in_dir(&dir_native).unwrap().model_catalog_override);

        restore_codex_default_in_dir(&dir_native).unwrap();
        assert!(!cat_native.exists(), "重置后应清理自管模型目录文件");
        let after_native = fs::read_to_string(&cfg_native).unwrap();
        assert!(after_native.contains(&format!("# model_catalog_json = \"{}\"", catalog_file)));
        let loaded_native = get_codex_config_in_dir(&dir_native).unwrap();
        assert!(!loaded_native.is_enabled);
        assert!(!loaded_native.model_catalog_override);
        assert!(loaded_native.model_aliases.is_empty());

        // 场景 B：原本配置了第三方/原有 model_catalog_json -> 开启覆盖接管 -> 重置后无损还原为原本配置
        let dir_orig = make_temp_dir("restore-original-catalog");
        let cfg_orig = dir_orig.join(config_file);
        let cat_orig = dir_orig.join(catalog_file);
        fs::write(
            &cfg_orig,
            "# 原有配置\nmodel_catalog_json = \"cockpit-model-catalog.json\"\n",
        )
        .unwrap();

        save_codex_config_in_dir(
            &dir_orig,
            "sk-orig".to_string(),
            "https://api.example.com".to_string(),
            Some("gpt-6.3-astra".to_string()),
            None,
            None,
            Some(vec![ModelAlias {
                slug: "gpt-6.3-astra".to_string(),
                display_name: "6.3 Astra".to_string(),
            }]),
            None,
            None,
            Some(true),
        )
        .unwrap();
        assert!(cat_orig.exists());
        let taken_over = fs::read_to_string(&cfg_orig).unwrap();
        assert!(taken_over.contains(&format!("model_catalog_json = \"{}\"", catalog_file)));
        assert!(get_codex_config_in_dir(&dir_orig).unwrap().model_catalog_override);

        restore_codex_default_in_dir(&dir_orig).unwrap();
        assert!(!cat_orig.exists(), "重置后应清理自管模型目录文件");
        let restored = fs::read_to_string(&cfg_orig).unwrap();
        assert!(
            restored.contains("\nmodel_catalog_json = \"cockpit-model-catalog.json\"\n"),
            "重置后应把被接管的 model_catalog_json 无损还原为原本默认配置"
        );
        assert!(!restored.contains("# ccm-backup:"));
        assert!(!restored.contains(catalog_file));
        let loaded_orig = get_codex_config_in_dir(&dir_orig).unwrap();
        assert!(!loaded_orig.is_enabled);
        assert!(!loaded_orig.model_catalog_override);
        assert!(loaded_orig.model_aliases.is_empty());
    }
}

