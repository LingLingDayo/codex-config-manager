import { describe, it, expect } from 'vitest';
import { isPresetActive, isPresetContentEqual, matchesPresetIdentity } from '../preset';
import type { CodexConfig, PresetConfig } from '../../types/config';

const samplePreset: PresetConfig = {
  id: 'p1',
  name: '测试站',
  provider_url: 'https://api.example.com/v1/',
  key: 'sk-secret-123',
  model: 'gpt-4o',
  model_reasoning_effort: 'medium',
  model_aliases: [{ slug: 'gpt-4o', display_name: 'GPT-4o' }],
  model_context_window: 272000,
  model_auto_compact_token_limit: 244800,
};

describe('preset utils', () => {
  describe('matchesPresetIdentity', () => {
    it('Key 与归一化 URL 均匹配时应返回 true', () => {
      expect(
        matchesPresetIdentity(samplePreset, 'sk-secret-123', 'https://api.example.com/v1')
      ).toBe(true);
    });

    it('Key 为空或不匹配时应返回 false', () => {
      expect(matchesPresetIdentity(samplePreset, '', 'https://api.example.com/v1')).toBe(false);
      expect(matchesPresetIdentity(samplePreset, 'sk-other', 'https://api.example.com/v1')).toBe(
        false
      );
    });

    it('传入扩展选项时应区分 model、reasoningEffort、上下文限额与 modelAliases', () => {
      const detailedPreset: PresetConfig = {
        ...samplePreset,
        model: 'gpt-6.3-astra',
        model_reasoning_effort: 'persistent',
        model_aliases: [{ slug: 'gpt-6.3-astra', display_name: '6.3 Astra' }],
        model_context_window: 272000,
        model_auto_compact_token_limit: 244800,
      };

      expect(
        matchesPresetIdentity(detailedPreset, 'sk-secret-123', 'https://api.example.com/v1', {
          model: 'gpt-6.3-astra',
          modelReasoningEffort: 'persistent',
          modelContextWindow: 272000,
          modelAutoCompactTokenLimit: 244800,
        })
      ).toBe(true);

      expect(
        matchesPresetIdentity(detailedPreset, 'sk-secret-123', 'https://api.example.com/v1', {
          model: 'gpt-5.6-sol',
          modelReasoningEffort: 'persistent',
        })
      ).toBe(false);

      expect(
        matchesPresetIdentity(detailedPreset, 'sk-secret-123', 'https://api.example.com/v1', {
          model: 'gpt-6.3-astra',
          modelReasoningEffort: 'ultra',
        })
      ).toBe(false);

      expect(
        matchesPresetIdentity(detailedPreset, 'sk-secret-123', 'https://api.example.com/v1', {
          model: 'gpt-6.3-astra',
          modelReasoningEffort: 'persistent',
          modelContextWindow: 128000,
        })
      ).toBe(false);

      expect(
        matchesPresetIdentity(detailedPreset, 'sk-secret-123', 'https://api.example.com/v1', {
          model: 'gpt-6.3-astra',
          modelReasoningEffort: 'persistent',
          modelAliases: [{ slug: 'gpt-6.3-astra', display_name: 'Other Name' }],
        })
      ).toBe(false);
    });
  });

  describe('isPresetActive', () => {
    it('当前配置未启用时返回 false', () => {
      const config: CodexConfig = {
        key: 'sk-secret-123',
        provider_url: 'https://api.example.com/v1',
        is_enabled: false,
        model: 'gpt-4o',
        model_reasoning_effort: 'medium',
        model_context_window: 272000,
        model_auto_compact_token_limit: 244800,
      };
      expect(isPresetActive(samplePreset, config)).toBe(false);
    });

    it('启用且身份与配置参数匹配时返回 true', () => {
      const config: CodexConfig = {
        key: 'sk-secret-123',
        provider_url: 'https://api.example.com/v1',
        is_enabled: true,
        model: 'gpt-4o',
        model_reasoning_effort: 'medium',
        model_context_window: 272000,
        model_auto_compact_token_limit: 244800,
      };
      expect(isPresetActive(samplePreset, config)).toBe(true);
    });

    it('启用但模型、上下文限额或模型列表覆盖口径不同时返回 false', () => {
      const detailedPresetOff: PresetConfig = {
        ...samplePreset,
        model: 'gpt-6.3-astra',
        model_reasoning_effort: 'persistent',
        model_catalog_override: false,
        model_aliases: [{ slug: 'gpt-6.3-astra', display_name: '6.3 Astra' }],
        model_context_window: 272000,
        model_auto_compact_token_limit: 244800,
      };
      const differentModel: CodexConfig = {
        key: 'sk-secret-123',
        provider_url: 'https://api.example.com/v1',
        is_enabled: true,
        model: 'gpt-5.6-sol',
        model_reasoning_effort: 'persistent',
        model_catalog_override: false,
        model_context_window: 272000,
        model_auto_compact_token_limit: 244800,
      };
      expect(isPresetActive(detailedPresetOff, differentModel)).toBe(false);

      const differentContext: CodexConfig = {
        key: 'sk-secret-123',
        provider_url: 'https://api.example.com/v1',
        is_enabled: true,
        model: 'gpt-6.3-astra',
        model_reasoning_effort: 'persistent',
        model_catalog_override: false,
        model_context_window: 500000,
        model_auto_compact_token_limit: 244800,
      };
      expect(isPresetActive(detailedPresetOff, differentContext)).toBe(false);

      // 预设与当前配置均关闭覆盖时，忽略未生效的别名差异
      const sameModelNoAliasOff: CodexConfig = {
        key: 'sk-secret-123',
        provider_url: 'https://api.example.com/v1',
        is_enabled: true,
        model: 'gpt-6.3-astra',
        model_reasoning_effort: 'persistent',
        model_catalog_override: false,
        model_aliases: [],
        model_context_window: 272000,
        model_auto_compact_token_limit: 244800,
      };
      expect(isPresetActive(detailedPresetOff, sameModelNoAliasOff)).toBe(true);

      // 预设开启覆盖但当前配置未开启覆盖时返回 false
      const detailedPresetOn: PresetConfig = {
        ...detailedPresetOff,
        model_catalog_override: true,
      };
      expect(isPresetActive(detailedPresetOn, sameModelNoAliasOff)).toBe(false);

      // 双方均开启覆盖时，别名不同返回 false，一致返回 true
      expect(
        isPresetActive(detailedPresetOn, {
          ...sameModelNoAliasOff,
          model_catalog_override: true,
          model_aliases: [],
        })
      ).toBe(false);
      expect(
        isPresetActive(detailedPresetOn, {
          ...sameModelNoAliasOff,
          model_catalog_override: true,
          model_aliases: [{ slug: 'gpt-6.3-astra', display_name: '6.3 Astra' }],
        })
      ).toBe(true);
    });
  });

  describe('isPresetContentEqual', () => {
    it('所有配置项完全一致时应返回 true', () => {
      expect(
        isPresetContentEqual(samplePreset, {
          key: 'sk-secret-123',
          providerUrl: 'https://api.example.com/v1',
          model: 'gpt-4o',
          modelReasoningEffort: 'medium',
          modelAliases: [{ slug: 'gpt-4o', display_name: 'GPT-4o' }],
          modelContextWindow: 272000,
          modelAutoCompactTokenLimit: 244800,
        })
      ).toBe(true);
    });

    it('上下文窗口或自动压缩阈值不一致时应返回 false', () => {
      expect(
        isPresetContentEqual(samplePreset, {
          key: 'sk-secret-123',
          providerUrl: 'https://api.example.com/v1',
          model: 'gpt-4o',
          modelReasoningEffort: 'medium',
          modelAliases: [{ slug: 'gpt-4o', display_name: 'GPT-4o' }],
          modelContextWindow: 128000,
          modelAutoCompactTokenLimit: 244800,
        })
      ).toBe(false);

      expect(
        isPresetContentEqual(samplePreset, {
          key: 'sk-secret-123',
          providerUrl: 'https://api.example.com/v1',
          model: 'gpt-4o',
          modelReasoningEffort: 'medium',
          modelAliases: [{ slug: 'gpt-4o', display_name: 'GPT-4o' }],
          modelContextWindow: 272000,
          modelAutoCompactTokenLimit: null,
        })
      ).toBe(false);
    });

    it('Key 不一致时应返回 false', () => {
      expect(
        isPresetContentEqual(samplePreset, {
          key: 'sk-other',
          providerUrl: 'https://api.example.com/v1',
          model: 'gpt-4o',
          modelReasoningEffort: 'medium',
          modelAliases: [{ slug: 'gpt-4o', display_name: 'GPT-4o' }],
        })
      ).toBe(false);
    });

    it('Provider URL 规范化后不一致时应返回 false', () => {
      expect(
        isPresetContentEqual(samplePreset, {
          key: 'sk-secret-123',
          providerUrl: 'https://api.different.com/v1',
          model: 'gpt-4o',
          modelReasoningEffort: 'medium',
          modelAliases: [{ slug: 'gpt-4o', display_name: 'GPT-4o' }],
        })
      ).toBe(false);
    });

    it('Model 不一致时应返回 false', () => {
      expect(
        isPresetContentEqual(samplePreset, {
          key: 'sk-secret-123',
          providerUrl: 'https://api.example.com/v1',
          model: 'o1-mini',
          modelReasoningEffort: 'medium',
          modelAliases: [{ slug: 'gpt-4o', display_name: 'GPT-4o' }],
        })
      ).toBe(false);
    });

    it('推理强度不一致时应返回 false', () => {
      expect(
        isPresetContentEqual(samplePreset, {
          key: 'sk-secret-123',
          providerUrl: 'https://api.example.com/v1',
          model: 'gpt-4o',
          modelReasoningEffort: 'high',
          modelAliases: [{ slug: 'gpt-4o', display_name: 'GPT-4o' }],
        })
      ).toBe(false);
    });

    it('覆盖开关不一致时返回 false；双方开启覆盖时比对别名，关闭覆盖时忽略别名差异', () => {
      const overrideOnPreset: PresetConfig = {
        ...samplePreset,
        model_catalog_override: true,
      };
      expect(
        isPresetContentEqual(overrideOnPreset, {
          key: 'sk-secret-123',
          providerUrl: 'https://api.example.com/v1',
          model: 'gpt-4o',
          modelReasoningEffort: 'medium',
          modelCatalogOverride: false,
          modelAliases: [{ slug: 'gpt-4o', display_name: 'GPT-4o' }],
          modelContextWindow: 272000,
          modelAutoCompactTokenLimit: 244800,
        })
      ).toBe(false);

      expect(
        isPresetContentEqual(overrideOnPreset, {
          key: 'sk-secret-123',
          providerUrl: 'https://api.example.com/v1',
          model: 'gpt-4o',
          modelReasoningEffort: 'medium',
          modelCatalogOverride: true,
          modelAliases: [{ slug: 'gpt-4o', display_name: '新别名' }],
          modelContextWindow: 272000,
          modelAutoCompactTokenLimit: 244800,
        })
      ).toBe(false);

      expect(
        isPresetContentEqual(samplePreset, {
          key: 'sk-secret-123',
          providerUrl: 'https://api.example.com/v1',
          model: 'gpt-4o',
          modelReasoningEffort: 'medium',
          modelCatalogOverride: false,
          modelAliases: [],
          modelContextWindow: 272000,
          modelAutoCompactTokenLimit: 244800,
        })
      ).toBe(true);
    });

    it('兼容旧版单个 display_name 并在开启覆盖时正确比对别名', () => {
      const legacyPreset: PresetConfig = {
        id: 'p2',
        name: '旧版预设',
        provider_url: 'https://api.example.com/v1',
        key: 'sk-secret-legacy',
        model: 'gpt-4',
        model_display_name: '旧版 4 号',
        model_catalog_override: true,
      };

      expect(
        isPresetContentEqual(legacyPreset, {
          key: 'sk-secret-legacy',
          providerUrl: 'https://api.example.com/v1',
          model: 'gpt-4',
          modelReasoningEffort: '',
          modelCatalogOverride: true,
          modelAliases: [{ slug: 'gpt-4', display_name: '旧版 4 号' }],
        })
      ).toBe(true);
    });
  });
});
