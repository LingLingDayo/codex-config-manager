import type { CodexConfig, ModelAlias, PresetConfig } from '../types/config';
import { normalizePositiveInt, normalizeUrl } from './format';
import {
  migrateLegacyDisplayName,
  modelAliasesEqual,
  normalizeModelAliases,
} from './modelAliases';

export interface PresetComparisonTarget {
  key: string;
  providerUrl: string;
  model?: string;
  modelReasoningEffort?: string;
  modelAliases?: ModelAlias[];
  modelCatalogOverride?: boolean;
  modelContextWindow?: number | null;
  modelAutoCompactTokenLimit?: number | null;
}

export interface PresetMatchOptions {
  model?: string;
  modelReasoningEffort?: string;
  modelAliases?: ModelAlias[];
  modelCatalogOverride?: boolean;
  modelContextWindow?: number | null;
  modelAutoCompactTokenLimit?: number | null;
}

export function matchesPresetIdentity(
  preset: PresetConfig,
  key: string,
  providerUrl: string,
  options?: PresetMatchOptions
): boolean {
  const trimmedKey = key.trim();
  const trimmedPresetKey = preset.key.trim();
  if (!trimmedKey || !trimmedPresetKey) return false;
  const baseMatch =
    trimmedPresetKey === trimmedKey &&
    normalizeUrl(preset.provider_url) === normalizeUrl(providerUrl);
  if (!baseMatch || !options) {
    return baseMatch;
  }

  if (options.model !== undefined) {
    if ((preset.model ?? '').trim() !== options.model.trim()) {
      return false;
    }
  }
  if (options.modelReasoningEffort !== undefined) {
    if ((preset.model_reasoning_effort ?? '').trim() !== options.modelReasoningEffort.trim()) {
      return false;
    }
  }
  if (options.modelCatalogOverride !== undefined) {
    if (Boolean(preset.model_catalog_override) !== Boolean(options.modelCatalogOverride)) {
      return false;
    }
  }
  if (options.modelAliases !== undefined) {
    const presetAliases = migrateLegacyDisplayName(
      preset.model_aliases,
      preset.model,
      preset.model_display_name
    );
    if (!modelAliasesEqual(presetAliases, normalizeModelAliases(options.modelAliases))) {
      return false;
    }
  }
  if (options.modelContextWindow !== undefined) {
    if (
      normalizePositiveInt(preset.model_context_window) !==
      normalizePositiveInt(options.modelContextWindow)
    ) {
      return false;
    }
  }
  if (options.modelAutoCompactTokenLimit !== undefined) {
    if (
      normalizePositiveInt(preset.model_auto_compact_token_limit) !==
      normalizePositiveInt(options.modelAutoCompactTokenLimit)
    ) {
      return false;
    }
  }
  return true;
}

export function isPresetActive(preset: PresetConfig, currentConfig: CodexConfig): boolean {
  if (!currentConfig.is_enabled) return false;
  const presetOverride = Boolean(preset.model_catalog_override);
  const currentOverride = Boolean(currentConfig.model_catalog_override);
  if (presetOverride !== currentOverride) return false;

  return matchesPresetIdentity(preset, currentConfig.key, currentConfig.provider_url, {
    model: currentConfig.model ?? '',
    modelReasoningEffort: currentConfig.model_reasoning_effort ?? '',
    modelCatalogOverride: currentOverride,
    modelAliases: currentOverride ? currentConfig.model_aliases ?? [] : undefined,
    modelContextWindow: normalizePositiveInt(currentConfig.model_context_window),
    modelAutoCompactTokenLimit: normalizePositiveInt(
      currentConfig.model_auto_compact_token_limit
    ),
  });
}

/**
 * 判断当前配置与已保存预设项的完整配置内容是否一致
 * 比较维度包含：Key、Provider URL、Model、Reasoning Effort、上下文限额、模型列表覆盖开关，及开启覆盖时的 Model Aliases
 */
export function isPresetContentEqual(
  preset: PresetConfig,
  target: PresetComparisonTarget
): boolean {
  if (preset.key.trim() !== target.key.trim()) {
    return false;
  }
  if (normalizeUrl(preset.provider_url) !== normalizeUrl(target.providerUrl)) {
    return false;
  }
  if ((preset.model || '').trim() !== (target.model || '').trim()) {
    return false;
  }
  if (
    (preset.model_reasoning_effort || '').trim() !==
    (target.modelReasoningEffort || '').trim()
  ) {
    return false;
  }

  const presetOverride = Boolean(preset.model_catalog_override);
  const targetOverride = Boolean(target.modelCatalogOverride);
  if (presetOverride !== targetOverride) {
    return false;
  }

  if (presetOverride) {
    const targetAliases = normalizeModelAliases(target.modelAliases);
    const presetAliases = migrateLegacyDisplayName(
      preset.model_aliases,
      preset.model,
      preset.model_display_name
    );

    if (!modelAliasesEqual(targetAliases, presetAliases)) {
      return false;
    }
  }

  if (
    normalizePositiveInt(preset.model_context_window) !==
    normalizePositiveInt(target.modelContextWindow)
  ) {
    return false;
  }

  if (
    normalizePositiveInt(preset.model_auto_compact_token_limit) !==
    normalizePositiveInt(target.modelAutoCompactTokenLimit)
  ) {
    return false;
  }

  return true;
}
