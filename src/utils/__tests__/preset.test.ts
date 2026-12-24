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

    it('启用但模型或上下文限额不同时返回 false；compareAliases 为 true 时亦比对别名', () => {
      const detailedPreset: PresetConfig = {
        ...samplePreset,
        model: 'gpt-6.3-astra',
        model_reasoning_effort: 'persistent',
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
        model_context_window: 272000,
        model_auto_compact_token_limit: 244800,
      };
      expect(isPresetActive(detailedPreset, differentModel)).toBe(false);

      const differentContext: CodexConfig = {
        key: 'sk-secret-123',
        provider_url: 'https://api.example.com/v1',
        is_enabled: true,
        model: 'gpt-6.3-astra',
        model_reasoning_effort: 'persistent',
        model_context_window: 500000,
        model_auto_compact_token_limit: 244800,
      };
      expect(isPresetActive(detailedPreset, differentContext)).toBe(false);

      const sameModelNoAlias: CodexConfig = {
        key: 'sk-secret-123',
        provider_url: 'https://api.example.com/v1',
        is_enabled: true,
        model: 'gpt-6.3-astra',
        model_reasoning_effort: 'persistent',
        model_aliases: [],
        model_context_window: 272000,
        model_auto_compact_token_limit: 244800,
      };
      expect(isPresetActive(detailedPreset, sameModelNoAlias, { compareAliases: false })).toBe(
        true
      );
      expect(isPresetActive(detailedPreset, sameModelNoAlias, { compareAliases: true })).toBe(
        false
      );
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

    it('模型别名列表不一致时应返回 false；compareAliases 为 false 时忽略别名差异', () => {
      expect(
        isPresetContentEqual(samplePreset, {
          key: 'sk-secret-123',
          providerUrl: 'https://api.example.com/v1',
          model: 'gpt-4o',
          modelReasoningEffort: 'medium',
          modelAliases: [{ slug: 'gpt-4o', display_name: '新别名' }],
          modelContextWindow: 272000,
          modelAutoCompactTokenLimit: 244800,
        })
      ).toBe(false);

      expect(
        isPresetContentEqual(
          samplePreset,
          {
            key: 'sk-secret-123',
            providerUrl: 'https://api.example.com/v1',
            model: 'gpt-4o',
            modelReasoningEffort: 'medium',
            modelAliases: [],
            modelContextWindow: 272000,
            modelAutoCompactTokenLimit: 244800,
          },
          { compareAliases: false }
        )
      ).toBe(true);
    });

    it('兼容旧版单个 display_name 并正确比对别名', () => {
      const legacyPreset: PresetConfig = {
        id: 'p2',
        name: '旧版预设',
        provider_url: 'https://api.example.com/v1',
        key: 'sk-secret-legacy',
        model: 'gpt-4',
        model_display_name: '旧版 4 号',
      };

      expect(
        isPresetContentEqual(legacyPreset, {
          key: 'sk-secret-legacy',
          providerUrl: 'https://api.example.com/v1',
          model: 'gpt-4',
          modelReasoningEffort: '',
          modelAliases: [{ slug: 'gpt-4', display_name: '旧版 4 号' }],
        })
      ).toBe(true);
    });
  });
});
