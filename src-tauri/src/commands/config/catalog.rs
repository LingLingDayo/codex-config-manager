use std::collections::HashMap;
use std::fs;
use std::path::{Component, Path, PathBuf};

use crate::models::ModelAlias;

use super::field_patcher::apply_top_level_string_field;
use super::toml_utils::{is_line_exact_key, parse_toml_string_value};

/// Codex 官方本地缓存文件（按优先级只读用作模型元数据基座，绝不读取第三方工具目录）
const OFFICIAL_MODELS_CACHE_FILES: &[&str] =
    &["models_cache.json", "models_cache.codex_work_desktop.json"];

const OFFICIAL_6_3_EXPERIMENTAL_TOOLS: &[&str] = &[
    "request_user_input_async",
    "send_message_to_user_async",
    "clock",
    "literature_search_query",
    "multi_agent_v2_in_code_mode",
];

/// 从模型目录 JSON 中查询指定 slug 的显示别名（display_name）
pub fn parse_display_name_from_catalog(catalog_content: &str, slug: &str) -> String {
    let slug = slug.trim();
    if slug.is_empty() {
        return String::new();
    }
    if let Ok(v) = serde_json::from_str::<serde_json::Value>(catalog_content) {
        if let Some(models) = v.get("models").and_then(|m| m.as_array()) {
            for entry in models {
                if entry.get("slug").and_then(|s| s.as_str()) == Some(slug) {
                    if let Some(dn) = entry.get("display_name").and_then(|s| s.as_str()) {
                        return dn.to_string();
                    }
                }
            }
        }
    }
    String::new()
}

/// 解析模型目录中的全部 slug → display_name 映射，供多项别名列表回填
pub fn parse_model_aliases_from_catalog(catalog_content: &str) -> Vec<ModelAlias> {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(catalog_content) else {
        return Vec::new();
    };
    let Some(models) = v.get("models").and_then(|m| m.as_array()) else {
        return Vec::new();
    };

    let mut aliases = Vec::new();
    for entry in models {
        let Some(slug) = entry.get("slug").and_then(|s| s.as_str()).map(str::trim) else {
            continue;
        };
        if slug.is_empty() {
            continue;
        }
        let display_name = entry
            .get("display_name")
            .and_then(|s| s.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(slug)
            .to_string();
        aliases.push(ModelAlias {
            slug: slug.to_string(),
            display_name,
        });
    }
    aliases
}

/// 规范化别名列表：去掉空 slug、别名为空时回退为 slug 本身，重复 slug 保留最后一次
pub fn normalize_model_aliases(aliases: &[ModelAlias]) -> Vec<ModelAlias> {
    let mut result: Vec<ModelAlias> = Vec::new();
    for alias in aliases {
        let slug = alias.slug.trim();
        if slug.is_empty() {
            continue;
        }
        let trimmed_dn = alias.display_name.trim();
        let display_name = if trimmed_dn.is_empty() {
            slug.to_string()
        } else {
            trimmed_dn.to_string()
        };
        if let Some(existing) = result.iter_mut().find(|item| item.slug == slug) {
            existing.display_name = display_name;
        } else {
            result.push(ModelAlias {
                slug: slug.to_string(),
                display_name,
            });
        }
    }
    result
}

/// 解析 lines 中当前生效（未注释）的 model_catalog_json 指向的目录文件名
/// 顶层字段仅存在于首个 section 之前，section 内的同名行属于该 section 而不生效
pub fn parse_active_catalog_file_from_lines(lines: &[String]) -> Option<String> {
    for line in lines {
        let trimmed = line.trim();
        if trimmed.starts_with('[') {
            break;
        }
        if trimmed.starts_with('#') {
            continue;
        }
        if is_line_exact_key(line, "model_catalog_json") {
            if let Some((_, raw_val)) = trimmed.split_once('=') {
                let v = parse_toml_string_value(raw_val);
                if !v.is_empty() {
                    return Some(v);
                }
            }
        }
    }
    None
}

/// 将 config.toml 中的 model_catalog_json 值解析为绝对路径（相对路径基于 .codex 目录）
pub fn resolve_catalog_path(codex_dir: &Path, catalog_file: &str) -> PathBuf {
    let p = Path::new(catalog_file);
    if p.is_absolute() {
        p.to_path_buf()
    } else {
        codex_dir.join(p)
    }
}

fn normalize_path_for_compare(path: &Path) -> String {
    let mut parts: Vec<String> = Vec::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                if matches!(parts.last(), Some(last) if last != "..") {
                    parts.pop();
                } else {
                    parts.push("..".to_string());
                }
            }
            other => {
                parts.push(other.as_os_str().to_string_lossy().to_string());
            }
        }
    }
    let joined = parts.join("/");
    if cfg!(windows) {
        joined.replace('\\', "/").to_lowercase()
    } else {
        joined
    }
}

/// 判断 model_catalog_json 的值是否指向本工具自管的目录文件（兼容相对名与绝对路径）
pub fn is_managed_catalog_value(
    codex_dir: &Path,
    catalog_value: &str,
    managed_file_name: &str,
) -> bool {
    let trimmed = catalog_value.trim();
    if trimmed.is_empty() {
        return false;
    }
    if cfg!(windows) {
        if trimmed.eq_ignore_ascii_case(managed_file_name) {
            return true;
        }
    } else if trimmed == managed_file_name {
        return true;
    }
    let candidate = resolve_catalog_path(codex_dir, trimmed);
    let managed = codex_dir.join(managed_file_name);
    normalize_path_for_compare(&candidate) == normalize_path_for_compare(&managed)
}

/// 确保 lines 顶层存在生效的指向本工具专属文件（如 ccm-model-catalog.json）的 model_catalog_json 行：
/// 绝不复用第三方工具的目录文件；若存在旧的行，统一规范为本工具专属文件；
/// 仅有注释行则恢复启用为专属文件；完全缺失则在顶层规范位置插入。
pub fn apply_model_catalog_json_to_lines(lines: &mut Vec<String>, file_name: &str) {
    apply_top_level_string_field(
        lines,
        "model_catalog_json",
        file_name,
        &["model_reasoning_effort", "model"],
        &["model_provider"],
    );
}

/// 将 lines 中所有未注释的 model_catalog_json 行注释掉，彻底解除目录接管
pub fn comment_out_model_catalog_json_in_lines(lines: &mut Vec<String>) {
    for line in lines.iter_mut() {
        let trimmed = line.trim();
        if !trimmed.starts_with('#') && is_line_exact_key(line, "model_catalog_json") {
            let without_comment = trimmed.trim_start_matches('#').trim();
            *line = format!("# {}", without_comment);
        }
    }
}

/// 接管原有非自管 model_catalog_json 时的无损备份注释前缀
const MANAGED_CATALOG_BACKUP_PREFIX: &str = "# ccm-backup: ";

fn parse_catalog_backup_line(line: &str) -> Option<String> {
    let trimmed = line.trim();
    let rest = trimmed.strip_prefix(MANAGED_CATALOG_BACKUP_PREFIX)?.trim();
    if rest.starts_with('#') || !is_line_exact_key(rest, "model_catalog_json") {
        return None;
    }
    Some(rest.to_string())
}

/// 接管顶层 model_catalog_json 为本工具自管文件：
/// 若接管前存在非自管的生效 model_catalog_json（如原有/第三方目录配置），先以备份注释保存其原值，
/// 以便后续关闭覆盖或执行重置时无损还原为原本默认配置。
pub fn apply_managed_model_catalog_json_to_lines(
    lines: &mut Vec<String>,
    codex_dir: &Path,
    managed_file_name: &str,
) {
    let limit = lines
        .iter()
        .position(|l| l.trim().starts_with('['))
        .unwrap_or(lines.len());
    let has_backup = lines[..limit]
        .iter()
        .any(|l| parse_catalog_backup_line(l).is_some());

    if !has_backup {
        let mut non_managed_line: Option<(usize, String)> = None;
        for (i, line) in lines[..limit].iter().enumerate() {
            let trimmed = line.trim();
            if trimmed.starts_with('#') || !is_line_exact_key(line, "model_catalog_json") {
                continue;
            }
            if let Some((_, raw_val)) = trimmed.split_once('=') {
                let value = parse_toml_string_value(raw_val);
                if !value.is_empty()
                    && !is_managed_catalog_value(codex_dir, &value, managed_file_name)
                {
                    non_managed_line = Some((i, trimmed.to_string()));
                    break;
                }
            }
        }
        if let Some((idx, original)) = non_managed_line {
            lines.insert(idx, format!("{}{}", MANAGED_CATALOG_BACKUP_PREFIX, original));
        }
    }

    apply_model_catalog_json_to_lines(lines, managed_file_name);
}

/// 解除本工具对顶层 model_catalog_json 的接管：
/// - 若存在接管前的备份原行（# ccm-backup: model_catalog_json = ...），无损恢复该原本配置并移除自管行；
/// - 若原本无 model_catalog_json（Codex 原生默认），仅注释掉本工具自管行；
/// - 若当前生效的是非自管（第三方）配置，保持原样绝不触碰。
pub fn restore_or_comment_out_managed_model_catalog_json_in_lines(
    lines: &mut Vec<String>,
    codex_dir: &Path,
    managed_file_name: &str,
) -> bool {
    let limit = lines
        .iter()
        .position(|l| l.trim().starts_with('['))
        .unwrap_or(lines.len());

    let mut active_managed_indices = Vec::new();
    let mut has_active_non_managed = false;
    let mut backup_indices = Vec::new();
    let mut first_backup_line: Option<String> = None;

    for (i, line) in lines[..limit].iter().enumerate() {
        if let Some(restored) = parse_catalog_backup_line(line) {
            if first_backup_line.is_none() {
                first_backup_line = Some(restored);
            }
            backup_indices.push(i);
            continue;
        }
        let trimmed = line.trim();
        if trimmed.starts_with('#') || !is_line_exact_key(line, "model_catalog_json") {
            continue;
        }
        if let Some((_, raw_val)) = trimmed.split_once('=') {
            let value = parse_toml_string_value(raw_val);
            if is_managed_catalog_value(codex_dir, &value, managed_file_name) {
                active_managed_indices.push(i);
            } else if !value.is_empty() {
                has_active_non_managed = true;
            }
        }
    }

    if has_active_non_managed {
        return false;
    }

    if let Some(restored) = first_backup_line {
        if let Some(&first_managed) = active_managed_indices.first() {
            lines[first_managed] = restored;
            let mut to_remove: Vec<usize> = active_managed_indices
                .into_iter()
                .skip(1)
                .chain(backup_indices)
                .collect();
            to_remove.sort_unstable();
            to_remove.dedup();
            for idx in to_remove.into_iter().rev() {
                lines.remove(idx);
            }
            return true;
        }
        // 顶层已无生效行但存在遗留备份行时，直接把首个备份行还原为原值
        if let Some(&first_backup) = backup_indices.first() {
            lines[first_backup] = restored;
            let mut to_remove: Vec<usize> = backup_indices.into_iter().skip(1).collect();
            to_remove.sort_unstable();
            to_remove.dedup();
            for idx in to_remove.into_iter().rev() {
                lines.remove(idx);
            }
            return true;
        }
    }

    if active_managed_indices.is_empty() {
        return false;
    }
    for idx in active_managed_indices {
        let trimmed = lines[idx].trim().to_string();
        lines[idx] = format!("# {}", trimmed);
    }
    true
}

/// 仅注释顶层（首个 [section] 之前）指向本工具自管文件的 model_catalog_json 行，
/// 完整保留注释、顺序、无关字段以及第三方/用户自定义的 model_catalog_json。
pub fn comment_out_managed_model_catalog_json_in_lines(
    lines: &mut [String],
    codex_dir: &Path,
    managed_file_name: &str,
) -> bool {
    let mut changed = false;
    for line in lines.iter_mut() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') {
            break;
        }
        if trimmed.starts_with('#') || !is_line_exact_key(line, "model_catalog_json") {
            continue;
        }
        let Some((_, raw_val)) = trimmed.split_once('=') else {
            continue;
        };
        let value = parse_toml_string_value(raw_val);
        if is_managed_catalog_value(codex_dir, &value, managed_file_name) {
            *line = format!("# {}", trimmed);
            changed = true;
        }
    }
    changed
}

/// 从 Codex 官方本地缓存只读加载 slug -> 完整模型元数据映射
/// 优先使用 models_cache.json，缺失的 slug 回退到 models_cache.codex_work_desktop.json
pub fn load_official_models_from_cache(codex_dir: &Path) -> HashMap<String, serde_json::Value> {
    let mut map = HashMap::new();
    for file_name in OFFICIAL_MODELS_CACHE_FILES {
        let cache_path = codex_dir.join(file_name);
        let Ok(content) = fs::read_to_string(&cache_path) else {
            continue;
        };
        let Ok(value) = serde_json::from_str::<serde_json::Value>(&content) else {
            continue;
        };
        let Some(models) = value.get("models").and_then(|m| m.as_array()) else {
            continue;
        };
        for entry in models {
            if !entry.is_object() {
                continue;
            }
            let Some(slug) = entry
                .get("slug")
                .and_then(|s| s.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
            else {
                continue;
            };
            map.entry(slug.to_string()).or_insert_with(|| entry.clone());
        }
    }
    map
}

/// 确保条目符合 Codex 校验要求：必须包含 base_instructions 或 model_messages.instructions_template
pub fn ensure_model_entry_validity(entry: &mut serde_json::Value) {
    if !entry.is_object() {
        return;
    }
    let has_base = entry
        .get("base_instructions")
        .and_then(|v| v.as_str())
        .is_some();
    let has_template = entry
        .get("model_messages")
        .and_then(|m| m.get("instructions_template"))
        .and_then(|v| v.as_str())
        .is_some();

    if !has_base && !has_template {
        entry["base_instructions"] = serde_json::Value::String(String::new());
        if entry.get("model_messages").is_none() || entry["model_messages"].is_null() {
            entry["model_messages"] = serde_json::json!({
                "approvals": null,
                "auto_review": null,
                "collaboration_modes": null,
                "instructions_template": "",
                "instructions_variables": null,
                "multi_agent": null,
                "permissions": null,
                "token_budget": null
            });
        }
    }

    // 支持推理的模型不应将思考摘要写死为 none：部分网关收到 summary=none 会挂起，
    // 导致 Codex 发送后长期无响应。统一纠正为 auto（官方对推理模型的标准值）。
    if entry.get("default_reasoning_summary").and_then(|v| v.as_str()) == Some("none") {
        entry["default_reasoning_summary"] = serde_json::Value::String("auto".to_string());
    }
}

/// 自愈整个模型目录文件：把每个条目的 default_reasoning_summary=none 纠正为 auto。
/// 返回 Some(新内容) 表示内容发生变化、需要写回；None 表示无需改动。
/// 用于启动时主动修正历史遗留目录文件，避免用户必须手动重新保存配置才生效。
pub fn heal_catalog_reasoning_summary(catalog_content: &str) -> Result<Option<String>, String> {
    if catalog_content.trim().is_empty() {
        return Ok(None);
    }
    let mut v: serde_json::Value = serde_json::from_str(catalog_content)
        .map_err(|e| format!("模型目录文件解析失败，已跳过自愈: {}", e))?;
    if !v.is_object() {
        return Ok(None);
    }
    let Some(models) = v.get_mut("models").and_then(|m| m.as_array_mut()) else {
        return Ok(None);
    };
    let mut changed = false;
    for entry in models.iter_mut() {
        if entry.is_object()
            && entry.get("default_reasoning_summary").and_then(|x| x.as_str()) == Some("none")
        {
            entry["default_reasoning_summary"] = serde_json::Value::String("auto".to_string());
            changed = true;
        }
    }
    if !changed {
        return Ok(None);
    }
    serde_json::to_string_pretty(&v)
        .map(Some)
        .map_err(|e| format!("序列化模型目录失败: {}", e))
}

/// 单个模型所支持的思考强度配置规格
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ModelReasoningSpec {
    pub default_level: &'static str,
    pub supported_levels: &'static [&'static str],
}

/// 系列级思考强度规则（归一化系列标识前缀匹配，同系列新增模型自动命中）
#[derive(Debug, Clone, Copy)]
pub struct SeriesReasoningRule {
    /// 归一化系列标识（如 "gpt-6.1"）
    pub series: &'static str,
    /// 显式匹配标识（为空时按系列名匹配；用于 deepseek-flash 等官方别名）
    pub patterns: &'static [&'static str],
    /// 该系列默认思考强度
    pub default_level: &'static str,
    /// 该系列支持的思考强度档位列表
    pub supported_levels: &'static [&'static str],
}

/// 单模型覆盖规则（继承所属系列配置，仅覆盖差异项；优先于系列规则）
#[derive(Debug, Clone, Copy)]
pub struct ModelReasoningOverride {
    /// 所属系列（对应 SeriesReasoningRule.series）
    pub series: &'static str,
    /// 归一化模型标识（如 "gpt-6-astra"）
    pub model: &'static str,
    /// 显式匹配标识（为空时按模型名匹配）
    pub patterns: &'static [&'static str],
    /// 覆盖默认思考强度（None 继承系列）
    pub default_level: Option<&'static str>,
    /// 覆盖支持的思考强度档位列表（None 继承系列）
    pub supported_levels: Option<&'static [&'static str]>,
}

/// 默认兜底思考强度规格（未在已知数据中的模型沿用完整列表）
pub const DEFAULT_REASONING_SPEC: ModelReasoningSpec = ModelReasoningSpec {
    default_level: "medium",
    supported_levels: &["low", "medium", "high", "xhigh", "max", "ultra", "persistent"],
};

/// 第一层：系列思考强度规则表（系列基线不含 ultra，由单模型覆盖按需声明）
pub const SERIES_REASONING_RULES: &[SeriesReasoningRule] = &[
    // OpenAI GPT 系列
    SeriesReasoningRule {
        series: "gpt-5.6",
        patterns: &[],
        default_level: "medium",
        supported_levels: &["none", "low", "medium", "high", "xhigh", "max"],
    },
    SeriesReasoningRule {
        series: "gpt-6",
        patterns: &[],
        default_level: "medium",
        supported_levels: &["none", "low", "medium", "high", "xhigh", "max"],
    },
    SeriesReasoningRule {
        series: "gpt-6.1",
        patterns: &[],
        default_level: "medium",
        supported_levels: &["low", "medium", "high", "xhigh", "max"],
    },
    SeriesReasoningRule {
        series: "gpt-6.2",
        patterns: &[],
        default_level: "medium",
        supported_levels: &["low", "medium", "high", "xhigh", "max"],
    },
    SeriesReasoningRule {
        series: "gpt-6.3",
        patterns: &[],
        default_level: "medium",
        supported_levels: &["low", "medium", "high", "xhigh", "max"],
    },
    // 智谱 GLM-5.3 系列（默认 max，强制思考）
    SeriesReasoningRule {
        series: "glm-5.3",
        patterns: &[],
        default_level: "max",
        supported_levels: &["low", "high", "max"],
    },
    // 月之暗面 Kimi K3（默认 max，强制思考）
    SeriesReasoningRule {
        series: "kimi-k3",
        patterns: &[],
        default_level: "max",
        supported_levels: &["low", "high", "max"],
    },
    // DeepSeek 系列（默认 high，可关闭思考；deepseek-flash 为 V4.1 官方别名）
    SeriesReasoningRule {
        series: "deepseek-v4",
        patterns: &[],
        default_level: "high",
        supported_levels: &["none", "low", "high", "max"],
    },
    SeriesReasoningRule {
        series: "deepseek-v4.1",
        patterns: &["deepseek-v4.1", "deepseek-flash"],
        default_level: "high",
        supported_levels: &["none", "low", "high", "max"],
    },
    // xAI Grok 系列（默认 high，不可关闭思考）
    SeriesReasoningRule {
        series: "grok-4.6",
        patterns: &[],
        default_level: "high",
        supported_levels: &["low", "medium", "high", "xhigh"],
    },
    SeriesReasoningRule {
        series: "grok-4.7",
        patterns: &[],
        default_level: "high",
        supported_levels: &["low", "medium", "high", "xhigh"],
    },
];

/// 第二层：单模型覆盖表
/// ultra / persistent 为 Codex 客户端专属档位，客户端仅按目录条目的 supported_reasoning_levels 展示；
/// 按型号单独声明以兼容 sol / astra（含 gpt-6.3-astra 的持续与极致模式）。
pub const MODEL_REASONING_OVERRIDES: &[ModelReasoningOverride] = &[
    ModelReasoningOverride {
        series: "gpt-5.6",
        model: "gpt-5.6-sol",
        patterns: &[],
        default_level: None,
        supported_levels: Some(&["none", "low", "medium", "high", "xhigh", "max", "ultra"]),
    },
    ModelReasoningOverride {
        series: "gpt-6",
        model: "gpt-6-sol",
        patterns: &[],
        default_level: None,
        supported_levels: Some(&["none", "low", "medium", "high", "xhigh", "max", "ultra"]),
    },
    ModelReasoningOverride {
        series: "gpt-6",
        model: "gpt-6-astra",
        patterns: &[],
        default_level: None,
        supported_levels: Some(&["low", "medium", "high", "xhigh", "max", "ultra"]),
    },
    ModelReasoningOverride {
        series: "gpt-6.1",
        model: "gpt-6.1-sol",
        patterns: &[],
        default_level: None,
        supported_levels: Some(&["low", "medium", "high", "xhigh", "max", "ultra"]),
    },
    ModelReasoningOverride {
        series: "gpt-6.3",
        model: "gpt-6.3-astra",
        patterns: &[],
        default_level: None,
        supported_levels: Some(&["low", "medium", "high", "xhigh", "max", "ultra", "persistent"]),
    },
];

/// 规范化模型 slug（去除大小写、前缀命名空间与 tag）
pub fn normalize_model_slug(raw: &str) -> String {
    let s = raw.to_ascii_lowercase();
    let name = s.split('/').last().unwrap_or(&s).trim();
    let name = name.split(':').next().unwrap_or(name);
    name.replace(['_', ' '], "-")
}

/// 获取思考强度档位对应的标准英文描述
pub fn reasoning_level_description(effort: &str) -> &'static str {
    match effort {
        "none" => "Disables reasoning",
        "minimal" => "Minimal reasoning depth",
        "low" => "Fast responses with lighter reasoning",
        "medium" => "Balances speed and reasoning depth for everyday tasks",
        "high" => "Greater reasoning depth for complex problems",
        "xhigh" => "Extra high reasoning depth for complex problems",
        "max" => "Maximum reasoning depth for the hardest problems",
        "ultra" => "Maximum reasoning with automatic task delegation",
        "persistent" => "Keep working on long-running tasks",
        _ => "",
    }
}

/// 归一化标识的精确或带边界前缀匹配（如 gpt-6.1 命中 gpt-6.1-sol，但不命中 gpt-6.10）
fn matches_pattern(clean: &str, pattern: &str) -> bool {
    clean == pattern || clean.starts_with(&format!("{}-", pattern))
}

/// 显式 patterns 优先；未提供时按系列名/模型名匹配
fn matches_rule(clean: &str, target: &str, patterns: &[&str]) -> bool {
    if patterns.is_empty() {
        return matches_pattern(clean, target);
    }
    patterns.iter().any(|p| matches_pattern(clean, p))
}

/// 特异性取标识与显式 patterns 中最长者，保证更具体的规则优先
fn rule_specificity(target: &str, patterns: &[&str]) -> usize {
    patterns
        .iter()
        .map(|p| p.len())
        .chain(std::iter::once(target.len()))
        .max()
        .unwrap_or(0)
}

/// 根据模型 slug 解析其支持的思考强度列表与默认值
/// 匹配优先级：单模型覆盖 > 系列规则；同层内特异性高者优先
pub fn resolve_model_reasoning_spec(slug: &str) -> ModelReasoningSpec {
    let clean = normalize_model_slug(slug);
    if clean.is_empty() {
        return DEFAULT_REASONING_SPEC;
    }

    let mut best_override: Option<&ModelReasoningOverride> = None;
    let mut best_score = 0;
    for rule in MODEL_REASONING_OVERRIDES {
        if matches_rule(&clean, rule.model, rule.patterns) {
            let score = rule_specificity(rule.model, rule.patterns);
            if best_override.is_none() || score > best_score {
                best_override = Some(rule);
                best_score = score;
            }
        }
    }
    if let Some(override_rule) = best_override {
        if let Some(series) = SERIES_REASONING_RULES
            .iter()
            .find(|r| r.series == override_rule.series)
        {
            let supported_levels = override_rule
                .supported_levels
                .unwrap_or(series.supported_levels);
            let default_level = override_rule.default_level.unwrap_or(series.default_level);
            let default_level = if supported_levels.contains(&default_level) {
                default_level
            } else {
                supported_levels[0]
            };
            return ModelReasoningSpec {
                default_level,
                supported_levels,
            };
        }
    }

    let mut best_series: Option<&SeriesReasoningRule> = None;
    let mut best_score = 0;
    for rule in SERIES_REASONING_RULES {
        if matches_rule(&clean, rule.series, rule.patterns) {
            let score = rule_specificity(rule.series, rule.patterns);
            if best_series.is_none() || score > best_score {
                best_series = Some(rule);
                best_score = score;
            }
        }
    }
    if let Some(series) = best_series {
        return ModelReasoningSpec {
            default_level: series.default_level,
            supported_levels: series.supported_levels,
        };
    }

    DEFAULT_REASONING_SPEC
}

/// 将规则表解析的思考强度规格写入条目（目录思考字段的单一事实来源）
fn apply_reasoning_spec_to_entry(entry: &mut serde_json::Value, slug: &str) {
    let spec = resolve_model_reasoning_spec(slug);
    entry["default_reasoning_level"] = serde_json::json!(spec.default_level);
    entry["supported_reasoning_levels"] = serde_json::Value::Array(
        spec.supported_levels
            .iter()
            .map(|&effort| {
                serde_json::json!({
                    "effort": effort,
                    "description": reasoning_level_description(effort),
                })
            })
            .collect(),
    );
}

/// 为指定 slug 创建一个结构完整且对齐 Codex 6.3 ModelInfo 规范的兜底模型条目
pub fn create_model_entry(slug: &str, display_name: &str) -> serde_json::Value {
    let mut entry = serde_json::json!({
        "slug": slug,
        "display_name": display_name,
        "description": display_name,
        "default_reasoning_summary": "auto",
        "default_service_tier": null,
        "default_verbosity": "low",
        "experimental_supported_tools": OFFICIAL_6_3_EXPERIMENTAL_TOOLS,
        "hidden": false,
        "input_modalities": ["text", "image"],
        "base_instructions": "",
        "model_messages": {
            "approvals": null,
            "auto_review": null,
            "collaboration_modes": null,
            "instructions_template": "",
            "instructions_variables": null,
            "multi_agent": null,
            "permissions": null,
            "token_budget": null
        },
        "instructions": null,
        "instructions_variables": null,
        "model_specialty": null,
        "multi_agent": null,
        "multi_agent_reasoning_effort": "xhigh",
        "multi_agent_version": "v2",
        "node_repl_auto_review_required": true,
        "node_repl_disabled": false,
        "permissions": null,
        "prefer_websockets": true,
        "priority": 10,
        "service_tiers": [
            { "description": "2x speed, increased usage", "id": "priority", "name": "Fast" }
        ],
        "shell_type": "unified_exec"
    });
    let obj = entry.as_object_mut().unwrap();
    obj.insert("additional_speed_tiers".to_string(), serde_json::json!(["fast"]));
    obj.insert("apply_patch_tool_type".to_string(), serde_json::json!("freeform"));
    obj.insert("context_window".to_string(), serde_json::json!(272000));
    obj.insert("effective_context_window_percent".to_string(), serde_json::json!(95));
    obj.insert("max_context_window".to_string(), serde_json::json!(872000));
    obj.insert("support_verbosity".to_string(), serde_json::json!(true));
    obj.insert("supported_in_api".to_string(), serde_json::json!(true));
    obj.insert("supports_image_detail_original".to_string(), serde_json::json!(true));
    obj.insert("supports_parallel_tool_calls".to_string(), serde_json::json!(true));
    obj.insert("supports_personality".to_string(), serde_json::json!(false));
    obj.insert("supports_reasoning_effort_updates".to_string(), serde_json::json!(true));
    obj.insert("supports_reasoning_summaries".to_string(), serde_json::json!(true));
    obj.insert("supports_reasoning_summary_parameter".to_string(), serde_json::json!(true));
    obj.insert("supports_search_tool".to_string(), serde_json::json!(false));
    obj.insert("tool_mode".to_string(), serde_json::json!("code_mode_only"));
    obj.insert("truncation_policy".to_string(), serde_json::json!({ "limit": 10000, "mode": "tokens" }));
    obj.insert("upgrade".to_string(), serde_json::Value::Null);
    obj.insert("use_responses_lite".to_string(), serde_json::json!(false));
    obj.insert("visibility".to_string(), serde_json::json!("list"));
    obj.insert("web_search_tool_type".to_string(), serde_json::json!("text_and_image"));
    apply_reasoning_spec_to_entry(&mut entry, slug);
    entry
}

fn merge_with_official_entry(
    existing: Option<serde_json::Value>,
    official: &serde_json::Value,
    display_name: &str,
) -> Result<serde_json::Value, String> {
    if !official.is_object() {
        return Err("官方模型缓存条目结构异常，已拒绝覆盖".to_string());
    }
    let mut merged = official.clone();
    let merged_obj = merged.as_object_mut().unwrap();

    // 保留旧条目中官方元数据未包含的用户扩展字段，同时用官方条目刷新能力字段
    if let Some(prev) = existing {
        if !prev.is_object() {
            return Err("模型目录条目结构异常，已拒绝覆盖".to_string());
        }
        if let Some(prev_obj) = prev.as_object() {
            for (k, v) in prev_obj {
                if !merged_obj.contains_key(k) {
                    merged_obj.insert(k.clone(), v.clone());
                }
            }
        }
    }

    merged_obj.insert(
        "display_name".to_string(),
        serde_json::Value::String(display_name.to_string()),
    );
    if merged_obj
        .get("description")
        .and_then(|v| v.as_str())
        .is_none_or(|s| s.trim().is_empty())
    {
        merged_obj.insert(
            "description".to_string(),
            serde_json::Value::String(display_name.to_string()),
        );
    }

    // 保障必填校验字段存在，并纠正 default_reasoning_summary=none 以免部分网关卡死；
    // 完整保留官方的 supported_reasoning_levels 与 model_messages（含 persistent_turn_budget）
    ensure_model_entry_validity(&mut merged);
    Ok(merged)
}

fn heal_fallback_entry(
    mut entry: serde_json::Value,
    slug: &str,
    display_name: &str,
) -> Result<serde_json::Value, String> {
    let Some(obj) = entry.as_object_mut() else {
        return Err("模型目录条目结构异常，已拒绝覆盖".to_string());
    };

    let prev_dn = obj
        .get("display_name")
        .and_then(|v| v.as_str())
        .map(str::to_string);
    let should_sync_desc = match obj.get("description").and_then(|v| v.as_str()) {
        None => true,
        Some(desc) => desc.trim().is_empty() || prev_dn.as_deref() == Some(desc),
    };

    obj.insert(
        "display_name".to_string(),
        serde_json::Value::String(display_name.to_string()),
    );
    if should_sync_desc {
        obj.insert(
            "description".to_string(),
            serde_json::Value::String(display_name.to_string()),
        );
    }

    let skeleton = create_model_entry(slug, display_name);
    let skeleton_obj = skeleton.as_object().unwrap();

    // 仅在缺失时补齐关键能力字段，不覆盖用户已自定义的 context_window 等参数
    for key in [
        "additional_speed_tiers",
        "apply_patch_tool_type",
        "context_window",
        "effective_context_window_percent",
        "max_context_window",
        "multi_agent_reasoning_effort",
        "multi_agent_version",
        "node_repl_auto_review_required",
        "service_tiers",
        "supports_reasoning_effort_updates",
        "tool_mode",
    ] {
        if !obj.contains_key(key) {
            if let Some(val) = skeleton_obj.get(key) {
                obj.insert(key.to_string(), val.clone());
            }
        }
    }

    if matches!(
        obj.get("shell_type").and_then(|v| v.as_str()),
        None | Some("shell_command")
    ) {
        obj.insert(
            "shell_type".to_string(),
            serde_json::Value::String("unified_exec".to_string()),
        );
    }

    let tools = obj
        .entry("experimental_supported_tools".to_string())
        .or_insert_with(|| serde_json::json!([]));
    if let Some(tool_arr) = tools.as_array_mut() {
        for tool in ["clock", "multi_agent_v2_in_code_mode"] {
            if !tool_arr.iter().any(|item| item.as_str() == Some(tool)) {
                tool_arr.push(serde_json::Value::String(tool.to_string()));
            }
        }
    }

    ensure_model_entry_validity(&mut entry);
    apply_reasoning_spec_to_entry(&mut entry, slug);
    Ok(entry)
}

fn build_catalog_entry(
    existing: Option<serde_json::Value>,
    slug: &str,
    display_name: &str,
    official_models: &HashMap<String, serde_json::Value>,
) -> Result<serde_json::Value, String> {
    if let Some(official) = official_models.get(slug) {
        return merge_with_official_entry(existing, official, display_name);
    }
    match existing {
        Some(prev) => heal_fallback_entry(prev, slug, display_name),
        None => Ok(create_model_entry(slug, display_name)),
    }
}

/// 在专属模型目录 JSON 中为指定 slug 写入/更新/清除显示别名（display_name）
/// 返回 Ok(Some(新内容)) 表示需要写回；Ok(None) 表示无需变更；Err 表示目录文件结构异常，已拒绝覆盖
pub fn apply_display_name_to_catalog(
    catalog_content: Option<&str>,
    slug: &str,
    display_name: &str,
) -> Result<Option<String>, String> {
    apply_display_name_to_catalog_with_official(catalog_content, slug, display_name, &HashMap::new())
}

/// 带官方缓存基座的单个别名同步：命中官方缓存时克隆完整能力字段，否则使用升级后的兜底骨架
pub fn apply_display_name_to_catalog_with_official(
    catalog_content: Option<&str>,
    slug: &str,
    display_name: &str,
    official_models: &HashMap<String, serde_json::Value>,
) -> Result<Option<String>, String> {
    let slug = slug.trim();
    if slug.is_empty() {
        return Ok(None);
    }
    let trimmed_dn = display_name.trim();

    if trimmed_dn.is_empty() {
        // 清除别名：在专属自管文件中直接移除该模型条目
        let content = match catalog_content {
            Some(c) if !c.trim().is_empty() => c,
            _ => return Ok(None),
        };
        let mut v: serde_json::Value = serde_json::from_str(content)
            .map_err(|e| format!("模型目录文件解析失败，已跳过别名清理: {}", e))?;
        let models = match v.get_mut("models").and_then(|m| m.as_array_mut()) {
            Some(m) => m,
            None => return Ok(None),
        };
        let idx = match models
            .iter()
            .position(|e| e.get("slug").and_then(|s| s.as_str()) == Some(slug))
        {
            Some(i) => i,
            None => return Ok(None),
        };

        models.remove(idx);
        return serde_json::to_string_pretty(&v)
            .map(Some)
            .map_err(|e| format!("序列化模型目录失败: {}", e));
    }

    // 写入/更新别名
    let mut v: serde_json::Value = match catalog_content {
        Some(c) if !c.trim().is_empty() => serde_json::from_str(c)
            .map_err(|e| format!("模型目录文件解析失败，已拒绝覆盖: {}", e))?,
        _ => serde_json::json!({ "models": [] }),
    };
    if !v.is_object() {
        return Err("模型目录文件结构异常（顶层非对象），已拒绝覆盖".to_string());
    }
    if v.get("models").is_some() && !v["models"].is_array() {
        return Err("模型目录文件结构异常（models 非数组），已拒绝覆盖".to_string());
    }
    if v.get("models").is_none() {
        v["models"] = serde_json::json!([]);
    }
    let original_v = v.clone();
    let models = v["models"].as_array_mut().unwrap();

    if let Some(idx) = models
        .iter()
        .position(|e| e.get("slug").and_then(|s| s.as_str()) == Some(slug))
    {
        let existing = models[idx].clone();
        models[idx] = build_catalog_entry(Some(existing), slug, trimmed_dn, official_models)?;
    } else {
        models.push(build_catalog_entry(None, slug, trimmed_dn, official_models)?);
    }

    if original_v == v && catalog_content.is_some() {
        return Ok(None);
    }

    serde_json::to_string_pretty(&v)
        .map(Some)
        .map_err(|e| format!("序列化模型目录失败: {}", e))
}

/// 将多项模型别名整体同步到专属模型目录 JSON。
/// 以传入列表为唯一事实来源：保留已有条目的扩展字段，缺失的条目按 Codex ModelInfo 骨架新建，
/// 列表中不再出现的 slug 会从自管目录中移除。
pub fn apply_model_aliases_to_catalog(
    catalog_content: Option<&str>,
    aliases: &[ModelAlias],
) -> Result<Option<String>, String> {
    apply_model_aliases_to_catalog_with_official(catalog_content, aliases, &HashMap::new())
}

/// 带官方缓存基座的多项别名整体同步：确保支持 `6.3-astra` 的 `persistent` 与 `ultra` 能力字段
pub fn apply_model_aliases_to_catalog_with_official(
    catalog_content: Option<&str>,
    aliases: &[ModelAlias],
    official_models: &HashMap<String, serde_json::Value>,
) -> Result<Option<String>, String> {
    let normalized = normalize_model_aliases(aliases);

    let mut v: serde_json::Value = match catalog_content {
        Some(c) if !c.trim().is_empty() => serde_json::from_str(c)
            .map_err(|e| format!("模型目录文件解析失败，已拒绝覆盖: {}", e))?,
        _ => serde_json::json!({ "models": [] }),
    };
    if !v.is_object() {
        return Err("模型目录文件结构异常（顶层非对象），已拒绝覆盖".to_string());
    }
    if v.get("models").is_some() && !v["models"].is_array() {
        return Err("模型目录文件结构异常（models 非数组），已拒绝覆盖".to_string());
    }
    if v.get("models").is_none() {
        v["models"] = serde_json::json!([]);
    }

    let existing_models = v["models"].as_array().cloned().unwrap_or_default();
    if normalized.is_empty() {
        if existing_models.is_empty() {
            return Ok(None);
        }
        v["models"] = serde_json::json!([]);
        return serde_json::to_string_pretty(&v)
            .map(Some)
            .map_err(|e| format!("序列化模型目录失败: {}", e));
    }

    let mut by_slug: HashMap<String, serde_json::Value> = HashMap::new();
    for entry in existing_models {
        if let Some(slug) = entry
            .get("slug")
            .and_then(|s| s.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            by_slug.insert(slug.to_string(), entry);
        }
    }

    let mut new_models: Vec<serde_json::Value> = Vec::with_capacity(normalized.len());
    for alias in &normalized {
        let existing = by_slug.remove(&alias.slug);
        new_models.push(build_catalog_entry(
            existing,
            &alias.slug,
            &alias.display_name,
            official_models,
        )?);
    }

    v["models"] = serde_json::Value::Array(new_models);

    if let Some(original) = catalog_content {
        if let Ok(old_v) = serde_json::from_str::<serde_json::Value>(original) {
            if old_v == v {
                return Ok(None);
            }
        }
    }

    serde_json::to_string_pretty(&v)
        .map(Some)
        .map_err(|e| format!("序列化模型目录失败: {}", e))
}

/// 刷新存量自管模型目录的能力字段（保留全部原有 slug 与用户 display_name）
pub fn refresh_existing_catalog_with_official(
    catalog_content: &str,
    official_models: &HashMap<String, serde_json::Value>,
) -> Result<Option<String>, String> {
    let aliases = parse_model_aliases_from_catalog(catalog_content);
    if aliases.is_empty() {
        // 校验 JSON 合法性，防止损坏文件被误当作空目录跳过
        let v: serde_json::Value = serde_json::from_str(catalog_content)
            .map_err(|e| format!("模型目录文件解析失败，已拒绝覆盖: {}", e))?;
        if !v.is_object() {
            return Err("模型目录文件结构异常（顶层非对象），已拒绝覆盖".to_string());
        }
        return Ok(None);
    }
    apply_model_aliases_to_catalog_with_official(Some(catalog_content), &aliases, official_models)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::ModelAlias;

    #[test]
    fn test_parse_display_name_from_catalog_edge_cases() {
        let catalog =
            r#"{ "models": [ { "slug": "a" }, { "slug": "b", "display_name": "B 别名" } ] }"#;
        assert_eq!(parse_display_name_from_catalog(catalog, "b"), "B 别名");
        assert_eq!(parse_display_name_from_catalog(catalog, "a"), "");
        assert_eq!(parse_display_name_from_catalog(catalog, "c"), "");
        assert_eq!(parse_display_name_from_catalog(catalog, ""), "");
        assert_eq!(parse_display_name_from_catalog("not json", "b"), "");
    }

    #[test]
    fn test_parse_active_catalog_file_from_lines() {
        let lines = vec![
            "model = \"gpt-5.6-sol\"".to_string(),
            "model_catalog_json = \"cockpit-model-catalog.json\"".to_string(),
        ];
        assert_eq!(
            parse_active_catalog_file_from_lines(&lines),
            Some("cockpit-model-catalog.json".to_string())
        );

        let lines = vec!["# model_catalog_json = \"old.json\"".to_string()];
        assert_eq!(parse_active_catalog_file_from_lines(&lines), None);

        let lines = vec!["model_catalog_json_backup = \"x.json\"".to_string()];
        assert_eq!(parse_active_catalog_file_from_lines(&lines), None);
    }

    #[test]
    fn test_apply_model_catalog_json_overwrites_existing_active_line() {
        // 关键测试：若已存在第三方行，必须强制覆盖指向本工具专属文件，绝不复用第三方文件
        let mut lines = vec![
            "model = \"gpt-5.6-sol\"".to_string(),
            "model_catalog_json = \"cockpit-model-catalog.json\"".to_string(),
        ];
        apply_model_catalog_json_to_lines(&mut lines, "ccm-model-catalog.json");
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[1], "model_catalog_json = \"ccm-model-catalog.json\"");
    }

    #[test]
    fn test_apply_model_catalog_json_restores_commented_line() {
        let mut lines = vec![
            "model = \"gpt-5.6-sol\"".to_string(),
            "# model_catalog_json = \"old.json\"".to_string(),
            "# model_catalog_json = \"dup.json\"".to_string(),
        ];
        apply_model_catalog_json_to_lines(&mut lines, "ccm-model-catalog.json");
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[1], "model_catalog_json = \"ccm-model-catalog.json\"");
    }

    #[test]
    fn test_comment_out_model_catalog_json_in_lines() {
        let mut lines = vec![
            "model = \"gpt-5.6-sol\"".to_string(),
            "model_catalog_json = \"ccm-model-catalog.json\"".to_string(),
        ];
        comment_out_model_catalog_json_in_lines(&mut lines);
        assert_eq!(
            lines[1],
            "# model_catalog_json = \"ccm-model-catalog.json\""
        );
    }

    #[test]
    fn test_apply_model_catalog_json_inserts_after_model() {
        let mut lines = vec![
            "model = \"gpt-5.6-sol\"".to_string(),
            "model_reasoning_effort = \"high\"".to_string(),
            "model_provider = \"custom\"".to_string(),
            "[model_providers.custom]".to_string(),
            "model_catalog_json = \"misplaced.json\"".to_string(),
        ];
        apply_model_catalog_json_to_lines(&mut lines, "ccm-model-catalog.json");
        assert_eq!(lines.len(), 5);
        assert_eq!(lines[2], "model_catalog_json = \"ccm-model-catalog.json\"");
        assert_eq!(lines[3], "model_provider = \"custom\"");
    }

    #[test]
    fn test_apply_display_name_to_catalog_creates_complete_entry() {
        let result = apply_display_name_to_catalog(None, "glm-5.3", "GLM 5.3").unwrap();
        let content = result.expect("应生成新目录内容");
        let v: serde_json::Value = serde_json::from_str(&content).unwrap();
        let models = v["models"].as_array().unwrap();
        assert_eq!(models.len(), 1);
        assert_eq!(models[0]["slug"], "glm-5.3");
        assert_eq!(models[0]["display_name"], "GLM 5.3");
        assert_eq!(models[0]["shell_type"], "unified_exec");
        assert_eq!(models[0]["multi_agent_reasoning_effort"], "xhigh");
        assert_eq!(models[0]["visibility"], "list");
        assert_eq!(models[0]["priority"], 10);
        assert_eq!(models[0]["default_reasoning_summary"], "auto");

        // gpt-6.3-astra 兜底条目应包含 ultra 与 persistent
        let astra_content =
            apply_display_name_to_catalog(None, "gpt-6.3-astra", "6.3 Astra")
                .unwrap()
                .expect("应生成 6.3-astra 目录内容");
        let astra_v: serde_json::Value = serde_json::from_str(&astra_content).unwrap();
        let efforts: Vec<&str> = astra_v["models"][0]["supported_reasoning_levels"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|item| item["effort"].as_str())
            .collect();
        assert!(efforts.contains(&"ultra"));
        assert!(efforts.contains(&"persistent"));
    }

    #[test]
    fn test_apply_display_name_to_catalog_updates_existing_and_preserves_others() {
        let catalog = r#"{
  "models": [
    { "slug": "gpt-5.6-sol", "display_name": "Old Name", "context_window": 272000 },
    { "slug": "gpt-5.6-terra", "display_name": "5.6 Terra" }
  ]
}"#;
        let result =
            apply_display_name_to_catalog(Some(catalog), "gpt-5.6-sol", "5.6 Sol").unwrap();
        let content = result.expect("应产生更新");
        let v: serde_json::Value = serde_json::from_str(&content).unwrap();
        let models = v["models"].as_array().unwrap();
        assert_eq!(models.len(), 2);
        assert_eq!(models[0]["display_name"], "5.6 Sol");
        assert_eq!(models[0]["context_window"], 272000);
        assert_eq!(models[1]["display_name"], "5.6 Terra");

        let no_change =
            apply_display_name_to_catalog(Some(&content), "gpt-5.6-sol", "5.6 Sol").unwrap();
        assert!(no_change.is_none());
    }

    #[test]
    fn test_apply_display_name_to_catalog_clear_alias() {
        let catalog = r#"{ "models": [ { "slug": "glm-5.3", "display_name": "GLM" } ] }"#;
        let result = apply_display_name_to_catalog(Some(catalog), "glm-5.3", "").unwrap();
        let content = result.expect("应产生清除变更");
        let v: serde_json::Value = serde_json::from_str(&content).unwrap();
        assert_eq!(v["models"].as_array().unwrap().len(), 0);
    }

    #[test]
    fn test_apply_display_name_to_catalog_rejects_invalid_structure() {
        assert!(apply_display_name_to_catalog(Some("not json"), "a", "A").is_err());
        assert!(apply_display_name_to_catalog(Some(r#"{ "models": {} }"#), "a", "A").is_err());
        assert!(apply_display_name_to_catalog(Some(r#"["a"]"#), "a", "A").is_err());
    }

    fn alias(slug: &str, display_name: &str) -> ModelAlias {
        ModelAlias {
            slug: slug.to_string(),
            display_name: display_name.to_string(),
        }
    }

    #[test]
    fn test_parse_model_aliases_from_catalog() {
        let catalog = r#"{
  "models": [
    { "slug": "gpt-5.6-sol", "display_name": "5.6 Sol" },
    { "slug": "glm-5.3" },
    { "slug": "  " },
    { "display_name": "orphan" }
  ]
}"#;
        let aliases = parse_model_aliases_from_catalog(catalog);
        assert_eq!(aliases.len(), 2);
        assert_eq!(aliases[0].slug, "gpt-5.6-sol");
        assert_eq!(aliases[0].display_name, "5.6 Sol");
        assert_eq!(aliases[1].slug, "glm-5.3");
        assert_eq!(aliases[1].display_name, "glm-5.3");
        assert!(parse_model_aliases_from_catalog("not json").is_empty());
    }

    #[test]
    fn test_normalize_model_aliases_trims_and_deduplicates() {
        let aliases = vec![
            alias(" gpt-5.6-sol ", ""),
            alias("", "ignored"),
            alias("glm-5.3", "GLM"),
            alias("gpt-5.6-sol", "5.6 Sol"),
        ];
        let normalized = normalize_model_aliases(&aliases);
        assert_eq!(normalized.len(), 2);
        assert_eq!(normalized[0].slug, "gpt-5.6-sol");
        assert_eq!(normalized[0].display_name, "5.6 Sol");
        assert_eq!(normalized[1].slug, "glm-5.3");
        assert_eq!(normalized[1].display_name, "GLM");
    }

    #[test]
    fn test_apply_model_aliases_to_catalog_creates_complete_entries() {
        let aliases = vec![
            alias("glm-5.3", "GLM 5.3"),
            alias("gpt-5.6-sol", ""),
            alias("gpt-6.3-astra", "6.3 Astra"),
        ];
        let result = apply_model_aliases_to_catalog(None, &aliases).unwrap();
        let content = result.expect("应生成新目录内容");
        let v: serde_json::Value = serde_json::from_str(&content).unwrap();
        let models = v["models"].as_array().unwrap();
        assert_eq!(models.len(), 3);
        assert_eq!(models[0]["slug"], "glm-5.3");
        assert_eq!(models[0]["display_name"], "GLM 5.3");
        assert_eq!(models[0]["shell_type"], "unified_exec");
        assert_eq!(models[0]["multi_agent_reasoning_effort"], "xhigh");
        assert_eq!(models[0]["visibility"], "list");
        assert_eq!(models[0]["base_instructions"], "");
        assert!(models[0].get("model_messages").is_some());
        assert_eq!(models[1]["slug"], "gpt-5.6-sol");
        assert_eq!(models[1]["display_name"], "gpt-5.6-sol");
        assert_eq!(models[1]["priority"], 10);
        assert_eq!(models[1]["base_instructions"], "");
        assert!(models[1].get("model_messages").is_some());
        let astra_efforts: Vec<&str> = models[2]["supported_reasoning_levels"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|item| item["effort"].as_str())
            .collect();
        assert!(astra_efforts.contains(&"ultra"));
        assert!(astra_efforts.contains(&"persistent"));
    }

    #[test]
    fn test_apply_model_aliases_to_catalog_updates_preserves_and_removes() {
        let catalog = r#"{
  "models": [
    { "slug": "gpt-5.6-sol", "display_name": "Old Name", "context_window": 272000 },
    { "slug": "obsolete", "display_name": "Gone" }
  ]
}"#;
        let aliases = vec![
            alias("gpt-5.6-sol", "5.6 Sol"),
            alias("glm-5.3", "GLM 5.3"),
        ];
        let result = apply_model_aliases_to_catalog(Some(catalog), &aliases).unwrap();
        let content = result.expect("应产生更新");
        let v: serde_json::Value = serde_json::from_str(&content).unwrap();
        let models = v["models"].as_array().unwrap();
        assert_eq!(models.len(), 2);
        assert_eq!(models[0]["slug"], "gpt-5.6-sol");
        assert_eq!(models[0]["display_name"], "5.6 Sol");
        assert_eq!(models[0]["context_window"], 272000);
        assert_eq!(models[0]["base_instructions"], "");
        assert!(models[0].get("model_messages").is_some());
        assert_eq!(models[1]["slug"], "glm-5.3");
        assert_eq!(models[1]["display_name"], "GLM 5.3");
        assert_eq!(models[1]["visibility"], "list");
        assert_eq!(models[1]["base_instructions"], "");

        let no_change = apply_model_aliases_to_catalog(Some(&content), &aliases).unwrap();
        assert!(no_change.is_none());
    }

    #[test]
    fn test_apply_model_aliases_to_catalog_clears_all() {
        let catalog = r#"{ "models": [ { "slug": "glm-5.3", "display_name": "GLM" } ] }"#;
        let result = apply_model_aliases_to_catalog(Some(catalog), &[]).unwrap();
        let content = result.expect("应清空 models");
        let v: serde_json::Value = serde_json::from_str(&content).unwrap();
        assert_eq!(v["models"].as_array().unwrap().len(), 0);

        assert!(apply_model_aliases_to_catalog(None, &[]).unwrap().is_none());
    }

    #[test]
    fn test_apply_model_aliases_to_catalog_rejects_invalid_structure() {
        assert!(apply_model_aliases_to_catalog(Some("not json"), &[alias("a", "A")]).is_err());
        assert!(
            apply_model_aliases_to_catalog(Some(r#"{ "models": {} }"#), &[alias("a", "A")])
                .is_err()
        );
    }

    #[test]
    fn test_heal_catalog_reasoning_summary_none_to_auto() {
        let catalog = r#"{
            "models": [
                { "slug": "gpt-6-luna", "default_reasoning_summary": "none" },
                { "slug": "gpt-6.2-sol", "default_reasoning_summary": "auto" },
                { "slug": "no-summary-field" }
            ]
        }"#;
        let healed = heal_catalog_reasoning_summary(catalog).unwrap().unwrap();
        let v: serde_json::Value = serde_json::from_str(&healed).unwrap();
        assert_eq!(v["models"][0]["default_reasoning_summary"], "auto");
        assert_eq!(v["models"][1]["default_reasoning_summary"], "auto");
        assert!(v["models"][2].get("default_reasoning_summary").is_none());
    }

    #[test]
    fn test_heal_catalog_reasoning_summary_no_change_when_all_auto() {
        let catalog = r#"{ "models": [ { "slug": "a", "default_reasoning_summary": "auto" } ] }"#;
        assert!(heal_catalog_reasoning_summary(catalog).unwrap().is_none());
    }

    #[test]
    fn test_ensure_model_entry_validity_repairs_summary_none() {
        let mut entry = serde_json::json!({
            "slug": "gpt-6-luna",
            "base_instructions": "",
            "default_reasoning_summary": "none"
        });
        ensure_model_entry_validity(&mut entry);
        assert_eq!(entry["default_reasoning_summary"], "auto");
    }

    #[test]
    fn test_ensure_model_entry_validity_repairs_missing_fields() {
        let mut entry = serde_json::json!({
            "slug": "custom-model",
            "display_name": "Custom Model"
        });
        ensure_model_entry_validity(&mut entry);
        assert_eq!(entry["base_instructions"], "");
        assert_eq!(
            entry["model_messages"]["instructions_template"],
            ""
        );

        // 已有完整 base_instructions 的条目不应被覆盖
        let mut complete_entry = serde_json::json!({
            "slug": "rich-model",
            "base_instructions": "Existing system instructions"
        });
        ensure_model_entry_validity(&mut complete_entry);
        assert_eq!(
            complete_entry["base_instructions"],
            "Existing system instructions"
        );
    }

    #[test]
    fn test_resolve_model_reasoning_spec_all_models() {
        // GPT-5.6 Sol（单模型覆盖声明 ultra）
        let spec = resolve_model_reasoning_spec("gpt-5.6-sol");
        assert_eq!(spec.default_level, "medium");
        assert_eq!(
            spec.supported_levels,
            &["none", "low", "medium", "high", "xhigh", "max", "ultra"]
        );

        // GPT-5.6 Terra / Luna（系列基线，无 ultra）
        let spec = resolve_model_reasoning_spec("GPT-5.6 Terra");
        assert_eq!(spec.default_level, "medium");
        assert_eq!(
            spec.supported_levels,
            &["none", "low", "medium", "high", "xhigh", "max"]
        );

        let spec = resolve_model_reasoning_spec("gpt-5.6_luna");
        assert_eq!(spec.default_level, "medium");
        assert_eq!(
            spec.supported_levels,
            &["none", "low", "medium", "high", "xhigh", "max"]
        );

        // GPT-6 Astra（覆盖：不可关闭思考，含 ultra）
        let spec = resolve_model_reasoning_spec("gpt-6-astra");
        assert_eq!(spec.default_level, "medium");
        assert_eq!(
            spec.supported_levels,
            &["low", "medium", "high", "xhigh", "max", "ultra"]
        );

        // GPT-6 Sol（单模型覆盖声明 ultra）
        let spec = resolve_model_reasoning_spec("gpt-6-sol");
        assert_eq!(spec.default_level, "medium");
        assert_eq!(
            spec.supported_levels,
            &["none", "low", "medium", "high", "xhigh", "max", "ultra"]
        );

        // GPT-6 Luna（系列基线，无 ultra）
        let spec = resolve_model_reasoning_spec("gpt-6-luna");
        assert_eq!(spec.default_level, "medium");
        assert_eq!(
            spec.supported_levels,
            &["none", "low", "medium", "high", "xhigh", "max"]
        );

        // GPT-6.1 Sol（单模型覆盖声明 ultra）
        let spec = resolve_model_reasoning_spec("gpt-6.1-sol");
        assert_eq!(spec.default_level, "medium");
        assert_eq!(
            spec.supported_levels,
            &["low", "medium", "high", "xhigh", "max", "ultra"]
        );

        // GPT-6.2 系列（同系列新增模型自动命中系列规则）
        let spec = resolve_model_reasoning_spec("gpt-6.2-sol");
        assert_eq!(spec.default_level, "medium");
        assert_eq!(
            spec.supported_levels,
            &["low", "medium", "high", "xhigh", "max"]
        );

        let spec = resolve_model_reasoning_spec("gpt-6.2-luna-2026-11");
        assert_eq!(spec.default_level, "medium");
        assert_eq!(
            spec.supported_levels,
            &["low", "medium", "high", "xhigh", "max"]
        );

        // Zhipu GLM-5.3 & GLM-5.3-FLASH
        let spec = resolve_model_reasoning_spec("glm-5.3");
        assert_eq!(spec.default_level, "max");
        assert_eq!(spec.supported_levels, &["low", "high", "max"]);

        let spec = resolve_model_reasoning_spec("GLM-5.3-FLASH");
        assert_eq!(spec.default_level, "max");
        assert_eq!(spec.supported_levels, &["low", "high", "max"]);

        // Moonshot Kimi K3
        let spec = resolve_model_reasoning_spec("kimi-k3");
        assert_eq!(spec.default_level, "max");
        assert_eq!(spec.supported_levels, &["low", "high", "max"]);

        // DeepSeek DeepSeek-V4-Pro & DeepSeek-V4.1-Flash & deepseek-flash
        let spec = resolve_model_reasoning_spec("deepseek-v4-pro");
        assert_eq!(spec.default_level, "high");
        assert_eq!(spec.supported_levels, &["none", "low", "high", "max"]);

        let spec = resolve_model_reasoning_spec("deepseek-v4.1-flash");
        assert_eq!(spec.default_level, "high");
        assert_eq!(spec.supported_levels, &["none", "low", "high", "max"]);

        let spec = resolve_model_reasoning_spec("deepseek-flash");
        assert_eq!(spec.default_level, "high");
        assert_eq!(spec.supported_levels, &["none", "low", "high", "max"]);

        let spec = resolve_model_reasoning_spec("DeepSeek-Flash");
        assert_eq!(spec.default_level, "high");
        assert_eq!(spec.supported_levels, &["none", "low", "high", "max"]);

        // xAI Grok-4.6 & Grok-4.7
        let spec = resolve_model_reasoning_spec("grok-4.6");
        assert_eq!(spec.default_level, "high");
        assert_eq!(
            spec.supported_levels,
            &["low", "medium", "high", "xhigh"]
        );

        let spec = resolve_model_reasoning_spec("grok-4.7");
        assert_eq!(spec.default_level, "high");
        assert_eq!(
            spec.supported_levels,
            &["low", "medium", "high", "xhigh"]
        );

        // GPT-6.3 系列与 GPT-6.3 Astra（覆盖：含 ultra 与 persistent）
        let spec = resolve_model_reasoning_spec("gpt-6.3-luna");
        assert_eq!(spec.default_level, "medium");
        assert_eq!(
            spec.supported_levels,
            &["low", "medium", "high", "xhigh", "max"]
        );

        let spec = resolve_model_reasoning_spec("gpt-6.3-astra");
        assert_eq!(spec.default_level, "medium");
        assert_eq!(
            spec.supported_levels,
            &["low", "medium", "high", "xhigh", "max", "ultra", "persistent"]
        );

        // 未知模型兜底（完整列表，含 persistent）
        let spec = resolve_model_reasoning_spec("claude-3-7-sonnet");
        assert_eq!(spec.default_level, "medium");
        assert_eq!(
            spec.supported_levels,
            &["low", "medium", "high", "xhigh", "max", "ultra", "persistent"]
        );

        // 前缀与特殊格式（如 openai/gpt-5.6-sol:latest）
        let spec = resolve_model_reasoning_spec("openai/gpt-5.6-sol:latest");
        assert_eq!(spec.default_level, "medium");
        assert_eq!(
            spec.supported_levels,
            &["none", "low", "medium", "high", "xhigh", "max", "ultra"]
        );
    }

    #[test]
    fn test_resolve_model_reasoning_spec_override_precedence() {
        // 后缀变体命中单模型覆盖（ultra 随覆盖继承）
        let spec = resolve_model_reasoning_spec("gpt-6-sol-2026-11");
        assert_eq!(spec.default_level, "medium");
        assert_eq!(
            spec.supported_levels,
            &["none", "low", "medium", "high", "xhigh", "max", "ultra"]
        );

        // 系列前缀带边界：gpt-6 不越界命中 gpt-6.1 / gpt-6.2
        let spec = resolve_model_reasoning_spec("gpt-6.1-luna");
        assert_eq!(
            spec.supported_levels,
            &["low", "medium", "high", "xhigh", "max"]
        );

        // 显式 patterns 别名命中 V4.1 系列而非 V4
        let spec = resolve_model_reasoning_spec("deepseek-flash");
        assert_eq!(spec.default_level, "high");
        assert_eq!(spec.supported_levels, &["none", "low", "high", "max"]);
    }

    #[test]
    fn test_apply_model_aliases_to_catalog_refreshes_reasoning_fields() {
        // 旧目录条目缺失/过时思考字段时，同步应按规则表刷新（恢复 ultra），并保留扩展字段
        let catalog = r#"{
  "models": [
    {
      "slug": "gpt-6-sol",
      "display_name": "Sol",
      "context_window": 272000,
      "supported_reasoning_levels": [ { "effort": "low", "description": "" } ]
    }
  ]
}"#;
        let result =
            apply_model_aliases_to_catalog(Some(catalog), &[alias("gpt-6-sol", "Sol")]).unwrap();
        let content = result.expect("应刷新思考强度字段");
        let v: serde_json::Value = serde_json::from_str(&content).unwrap();
        let entry = &v["models"][0];
        let efforts: Vec<&str> = entry["supported_reasoning_levels"]
            .as_array()
            .unwrap()
            .iter()
            .map(|e| e["effort"].as_str().unwrap())
            .collect();
        assert!(efforts.contains(&"ultra"));
        assert_eq!(entry["default_reasoning_level"], "medium");
        assert_eq!(entry["context_window"], 272000);

        let no_change =
            apply_model_aliases_to_catalog(Some(&content), &[alias("gpt-6-sol", "Sol")]).unwrap();
        assert!(no_change.is_none());
    }

    #[test]
    fn test_create_model_entry_custom_reasoning_levels() {
        let entry = create_model_entry("glm-5.3", "智谱 GLM 5.3");
        assert_eq!(entry["default_reasoning_level"], "max");
        let levels = entry["supported_reasoning_levels"].as_array().unwrap();
        assert_eq!(levels.len(), 3);
        assert_eq!(levels[0]["effort"], "low");
        assert_eq!(levels[1]["effort"], "high");
        assert_eq!(levels[2]["effort"], "max");

        let entry = create_model_entry("deepseek-v4-pro", "DeepSeek V4 Pro");
        assert_eq!(entry["default_reasoning_level"], "high");
        let levels = entry["supported_reasoning_levels"].as_array().unwrap();
        assert_eq!(levels.len(), 4);
        assert_eq!(levels[0]["effort"], "none");
        assert_eq!(levels[0]["description"], "Disables reasoning");
        assert_eq!(levels[1]["effort"], "low");
        assert_eq!(levels[2]["effort"], "high");
        assert_eq!(levels[3]["effort"], "max");
    }

    #[test]
    fn test_create_model_entry_default_reasoning_summary_is_auto() {
        // 必须为 auto：none 会让部分中转站的 responses 流式请求间歇超时，表现为发送后无响应
        let entry = create_model_entry("gpt-6.2-sol", "GPT-6.2 Sol");
        assert_eq!(entry["default_reasoning_summary"], "auto");
        assert_eq!(entry["supports_reasoning_summaries"], true);

        // 经别名流程落盘的条目也必须保持 auto
        let aliases = vec![alias("gpt-6.2-sol", "6.2 Sol")];
        let content = apply_model_aliases_to_catalog(None, &aliases)
            .unwrap()
            .expect("应生成新目录内容");
        let v: serde_json::Value = serde_json::from_str(&content).unwrap();
        assert_eq!(v["models"][0]["default_reasoning_summary"], "auto");
    }

    #[test]
    fn test_comment_out_managed_catalog_preserves_comments_sections_and_third_party() {
        let codex_dir = PathBuf::from(if cfg!(windows) {
            r"C:\Users\demo\.codex"
        } else {
            "/home/demo/.codex"
        });
        let abs_managed = codex_dir.join("ccm-model-catalog.json");

        // 1. 仅注释顶层指向本工具自管文件的行（相对路径与绝对路径均支持）
        let mut lines = vec![
            "# 用户注释保留".to_string(),
            "model = \"gpt-6.3-astra\"".to_string(),
            "model_catalog_json = \"ccm-model-catalog.json\"".to_string(),
            "[desktop]".to_string(),
            "model_catalog_json = \"ccm-model-catalog.json\"".to_string(),
        ];
        assert!(comment_out_managed_model_catalog_json_in_lines(
            &mut lines,
            &codex_dir,
            "ccm-model-catalog.json"
        ));
        assert_eq!(lines[0], "# 用户注释保留");
        assert_eq!(lines[2], "# model_catalog_json = \"ccm-model-catalog.json\"");
        assert_eq!(lines[4], "model_catalog_json = \"ccm-model-catalog.json\"");

        // 2. 第三方目录文件绝不触碰
        let mut third_party = vec![
            "model_catalog_json = \"custom-user-catalog.json\"".to_string(),
            "model = \"gpt-6.3-astra\"".to_string(),
        ];
        assert!(!comment_out_managed_model_catalog_json_in_lines(
            &mut third_party,
            &codex_dir,
            "ccm-model-catalog.json"
        ));
        assert_eq!(
            third_party[0],
            "model_catalog_json = \"custom-user-catalog.json\""
        );

        // 3. 绝对路径（含 Windows 转义反斜杠）指向自管文件时也应安全注释
        let mut abs_lines = vec![format!(
            "model_catalog_json = \"{}\"",
            abs_managed.to_string_lossy().replace('\\', "\\\\")
        )];
        assert!(comment_out_managed_model_catalog_json_in_lines(
            &mut abs_lines,
            &codex_dir,
            "ccm-model-catalog.json"
        ));
        assert!(abs_lines[0].starts_with("# model_catalog_json = "));
    }

    #[test]
    fn test_takeover_and_restore_preserves_original_model_catalog_json() {
        let codex_dir = PathBuf::from(if cfg!(windows) {
            r"C:\Users\demo\.codex"
        } else {
            "/home/demo/.codex"
        });

        // 原本已有非自管配置 -> 接管时备份原行，解除接管或重置时无损还原
        let mut lines = vec![
            "# 用户注释".to_string(),
            "model_catalog_json = \"cockpit-model-catalog.json\"".to_string(),
            "model_provider = \"custom\"".to_string(),
        ];
        apply_managed_model_catalog_json_to_lines(&mut lines, &codex_dir, "ccm-model-catalog.json");
        assert!(lines
            .iter()
            .any(|l| l == "# ccm-backup: model_catalog_json = \"cockpit-model-catalog.json\""));
        assert!(lines
            .iter()
            .any(|l| l == "model_catalog_json = \"ccm-model-catalog.json\""));

        // 再次保存开启覆盖时不应覆盖已有备份行
        apply_managed_model_catalog_json_to_lines(&mut lines, &codex_dir, "ccm-model-catalog.json");
        assert_eq!(
            lines
                .iter()
                .filter(|l| l.starts_with("# ccm-backup:"))
                .count(),
            1
        );

        // 解除接管/重置 -> 无损还原原本配置且清理备份注释
        assert!(restore_or_comment_out_managed_model_catalog_json_in_lines(
            &mut lines,
            &codex_dir,
            "ccm-model-catalog.json"
        ));
        assert_eq!(
            lines,
            vec![
                "# 用户注释".to_string(),
                "model_catalog_json = \"cockpit-model-catalog.json\"".to_string(),
                "model_provider = \"custom\"".to_string(),
            ]
        );
    }

    #[test]
    fn test_official_cache_cloning_and_stale_catalog_healing() {
        let mut official = HashMap::new();
        official.insert(
            "gpt-6.3-astra".to_string(),
            serde_json::json!({
                "slug": "gpt-6.3-astra",
                "display_name": "GPT-6.3-Astra",
                "description": "Our most capable and intuitive model.",
                "shell_type": "unified_exec",
                "multi_agent_reasoning_effort": "xhigh",
                "experimental_supported_tools": ["clock", "multi_agent_v2_in_code_mode"],
                "supported_reasoning_levels": [
                    { "effort": "low", "description": "Fast" },
                    { "effort": "ultra", "description": "Auto delegation" },
                    { "effort": "persistent", "description": "Keep working on long-running tasks" }
                ],
                "model_messages": {
                    "persistent_turn_budget": { "budget_seconds": 86400 },
                    "persistent_instructions": "stay persistent",
                    "multi_agent": { "role": { "root": "r", "subagent": "s" }, "mode": null }
                },
                "service_tiers": [
                    { "id": "priority", "name": "Fast", "description": "2x speed, increased usage" }
                ]
            }),
        );
        official.insert(
            "gpt-6-sol".to_string(),
            serde_json::json!({
                "slug": "gpt-6-sol",
                "display_name": "GPT-6 Sol",
                "description": "Official without ultra",
                "supported_reasoning_levels": [
                    { "effort": "medium", "description": "Balanced" }
                ]
            }),
        );

        let stale = r#"{
  "models": [
    {
      "slug": "gpt-6.3-astra",
      "display_name": "6.3 Astra 自定义",
      "shell_type": "shell_command",
      "custom_user_note": "keep-me",
      "supported_reasoning_levels": [
        { "effort": "high", "description": "old" }
      ]
    },
    {
      "slug": "gpt-6-sol",
      "display_name": "6 Sol",
      "supported_reasoning_levels": [
        { "effort": "medium", "description": "old" }
      ]
    },
    {
      "slug": "custom-model",
      "display_name": "自定义",
      "shell_type": "shell_command",
      "experimental_supported_tools": [],
      "supported_reasoning_levels": [
        { "effort": "high", "description": "old" }
      ]
    }
  ]
}"#;

        let refreshed = refresh_existing_catalog_with_official(stale, &official)
            .unwrap()
            .expect("存量目录应被自愈刷新");
        let parsed: serde_json::Value = serde_json::from_str(&refreshed).unwrap();
        let models = parsed["models"].as_array().unwrap();

        // 1. gpt-6.3-astra：克隆官方完整字段（含 persistent/ultra/model_messages）并保留用户 display_name 与自定义扩展键
        assert_eq!(models[0]["display_name"], "6.3 Astra 自定义");
        assert_eq!(models[0]["description"], "Our most capable and intuitive model.");
        assert_eq!(models[0]["custom_user_note"], "keep-me");
        assert_eq!(models[0]["shell_type"], "unified_exec");
        assert_eq!(
            models[0]["model_messages"]["persistent_turn_budget"]["budget_seconds"],
            86400
        );
        let astra_efforts: Vec<&str> = models[0]["supported_reasoning_levels"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|i| i["effort"].as_str())
            .collect();
        assert!(astra_efforts.contains(&"ultra"));
        assert!(astra_efforts.contains(&"persistent"));

        // 2. gpt-6-sol：严格对齐官方能力，不强行注入 ultra/persistent
        let sol_efforts: Vec<&str> = models[1]["supported_reasoning_levels"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|i| i["effort"].as_str())
            .collect();
        assert_eq!(sol_efforts, vec!["medium"]);

        // 3. 未知自定义模型：兜底补齐 ultra、persistent、unified_exec、multi_agent_reasoning_effort 与工具列表
        assert_eq!(models[2]["shell_type"], "unified_exec");
        assert_eq!(models[2]["multi_agent_reasoning_effort"], "xhigh");
        let custom_efforts: Vec<&str> = models[2]["supported_reasoning_levels"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|i| i["effort"].as_str())
            .collect();
        assert!(custom_efforts.contains(&"ultra"));
        assert!(custom_efforts.contains(&"persistent"));
        let custom_tools: Vec<&str> = models[2]["experimental_supported_tools"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|i| i.as_str())
            .collect();
        assert!(custom_tools.contains(&"clock"));
        assert!(custom_tools.contains(&"multi_agent_v2_in_code_mode"));

        // 再次刷新幂等无变更
        assert!(refresh_existing_catalog_with_official(&refreshed, &official)
            .unwrap()
            .is_none());
    }

    #[test]
    fn test_load_official_models_from_cache_priority() {
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .join(".temp")
            .join(format!(
                "catalog-cache-test-{}",
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
        fs::create_dir_all(&dir).unwrap();

        fs::write(
            dir.join("models_cache.json"),
            r#"{ "models": [ { "slug": "gpt-6.3-astra", "display_name": "Primary Astra" } ] }"#,
        )
        .unwrap();
        fs::write(
            dir.join("models_cache.codex_work_desktop.json"),
            r#"{ "models": [ { "slug": "gpt-6.3-astra", "display_name": "Fallback Astra" }, { "slug": "gpt-6-sol", "display_name": "Work Sol" } ] }"#,
        )
        .unwrap();

        let loaded = load_official_models_from_cache(&dir);
        assert_eq!(loaded["gpt-6.3-astra"]["display_name"], "Primary Astra");
        assert_eq!(loaded["gpt-6-sol"]["display_name"], "Work Sol");
    }
}
