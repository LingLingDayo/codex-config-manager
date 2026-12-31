import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { isConfigDirty, resetCodexConfigState, useCodexConfig } from '../useCodexConfig';
import { REASONING_EFFORT_OPTIONS, type CodexConfig } from '../../types/config';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('useCodexConfig composable', () => {
  const mockedInvoke = vi.mocked(invoke);

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    resetCodexConfigState();
    // 默认模拟非 Tauri 环境
    delete (window as any).__TAURI_INTERNALS__;
  });

  afterEach(() => {
    delete (window as any).__TAURI_INTERNALS__;
  });

  describe('loadConfig', () => {
    it('在非 Tauri (浏览器) 环境下应从 localStorage 读取配置', async () => {
      const localData: CodexConfig = {
        key: 'sk-browser-123',
        provider_url: 'https://api.openai.com/v1',
        is_enabled: true,
        model: 'gpt-4o',
      };
      localStorage.setItem('codex_current_config', JSON.stringify(localData));

      const { currentConfig, loadConfig } = useCodexConfig();
      await loadConfig();

      expect(currentConfig.key).toBe('sk-browser-123');
      expect(currentConfig.provider_url).toBe('https://api.openai.com/v1');
      expect(currentConfig.is_enabled).toBe(true);
      expect(currentConfig.model).toBe('gpt-4o');
    });

    it('在 Tauri 环境下应优先从 invoke(get_codex_config) 加载配置', async () => {
      (window as any).__TAURI_INTERNALS__ = {};
      const backendConfig: CodexConfig = {
        key: 'sk-tauri-key',
        provider_url: 'https://api.deepseek.com',
        is_enabled: true,
        model: 'deepseek-chat',
      };
      mockedInvoke.mockResolvedValueOnce(backendConfig);

      const { currentConfig, loadConfig } = useCodexConfig();
      await loadConfig();

      expect(mockedInvoke).toHaveBeenCalledWith('get_codex_config');
      expect(currentConfig.key).toBe('sk-tauri-key');
      expect(currentConfig.provider_url).toBe('https://api.deepseek.com/v1');
      expect(currentConfig.model).toBe('deepseek-chat');
    });

    it('应从后端配置中读取模型别名', async () => {
      (window as any).__TAURI_INTERNALS__ = {};
      const backendConfig: CodexConfig = {
        key: 'sk-tauri-key',
        provider_url: 'https://api.example.com/v1',
        is_enabled: true,
        model: 'gpt-5.6-sol',
        model_display_name: '5.6 Sol',
        model_aliases: [
          { slug: 'gpt-5.6-sol', display_name: '5.6 Sol' },
          { slug: 'glm-5.3', display_name: 'GLM 5.3' },
        ],
        model_catalog_override: true,
        model_context_window: 272000,
        model_auto_compact_token_limit: 244800,
      };
      mockedInvoke.mockResolvedValueOnce(backendConfig);

      const { currentConfig, loadConfig } = useCodexConfig();
      await loadConfig();

      expect(currentConfig.model).toBe('gpt-5.6-sol');
      expect(currentConfig.model_display_name).toBe('5.6 Sol');
      expect(currentConfig.model_catalog_override).toBe(true);
      expect(currentConfig.model_aliases).toEqual([
        { slug: 'gpt-5.6-sol', display_name: '5.6 Sol' },
        { slug: 'glm-5.3', display_name: 'GLM 5.3' },
      ]);
      expect(currentConfig.model_context_window).toBe(272000);
      expect(currentConfig.model_auto_compact_token_limit).toBe(244800);
    });
  });

  describe('saveConfig', () => {
    it('缺少 key 或 providerUrl 时应返回 false 并阻止保存', async () => {
      const { saveConfig } = useCodexConfig();
      const result = await saveConfig('', 'https://api.openai.com');
      expect(result).toBe(false);

      const result2 = await saveConfig('sk-key', '');
      expect(result2).toBe(false);
    });

    it('合法参数下应成功更新配置并持久化到本地与 Tauri 后端', async () => {
      (window as any).__TAURI_INTERNALS__ = {};
      mockedInvoke.mockResolvedValueOnce(undefined);

      const { currentConfig, saveConfig } = useCodexConfig();
      const success = await saveConfig('sk-valid-key', 'https://api.openai.com/v1', {
        model: 'gpt-4o',
      });

      expect(success).toBe(true);
      expect(mockedInvoke).toHaveBeenCalledWith('save_codex_config', {
        key: 'sk-valid-key',
        providerUrl: 'https://api.openai.com/v1',
        model: 'gpt-4o',
      });
      expect(currentConfig.key).toBe('sk-valid-key');
      expect(currentConfig.is_enabled).toBe(true);
      expect(currentConfig.model).toBe('gpt-4o');
      expect(localStorage.getItem('codex_current_config')).toBeTruthy();
    });

    it('保存时自动补齐缺失的 /v1，保证 Codex 启动后请求路径正确', async () => {
      (window as any).__TAURI_INTERNALS__ = {};
      mockedInvoke.mockResolvedValueOnce(undefined);

      const { currentConfig, saveConfig } = useCodexConfig();
      const success = await saveConfig('sk-key', 'https://api.fluxapi.vip');

      expect(success).toBe(true);
      expect(mockedInvoke).toHaveBeenCalledWith(
        'save_codex_config',
        expect.objectContaining({
          key: 'sk-key',
          providerUrl: 'https://api.fluxapi.vip/v1',
        })
      );
      expect(currentConfig.provider_url).toBe('https://api.fluxapi.vip/v1');
    });

    it('payload 携带模型别名列表时应透传至后端并同步本地状态', async () => {
      (window as any).__TAURI_INTERNALS__ = {};
      mockedInvoke.mockResolvedValueOnce(undefined);

      const { currentConfig, saveConfig } = useCodexConfig();
      const aliases = [
        { slug: 'gpt-5.6-sol', display_name: '5.6 Sol' },
        { slug: 'glm-5.3', display_name: 'GLM 5.3' },
      ];
      const success = await saveConfig('sk-alias-key', 'https://api.openai.com/v1', {
        model: 'gpt-5.6-sol',
        modelReasoningEffort: 'high',
        modelCatalogOverride: true,
        modelAliases: aliases,
      });

      expect(success).toBe(true);
      expect(mockedInvoke).toHaveBeenCalledWith(
        'save_codex_config',
        expect.objectContaining({
          key: 'sk-alias-key',
          providerUrl: 'https://api.openai.com/v1',
          model: 'gpt-5.6-sol',
          modelReasoningEffort: 'high',
          modelCatalogOverride: true,
          modelAliases: aliases,
        })
      );
      expect(currentConfig.model_catalog_override).toBe(true);
      expect(currentConfig.model_display_name).toBe('5.6 Sol');
      expect(currentConfig.model_aliases).toEqual(aliases);

      // 显式关闭覆盖时同步清空本地 model_aliases 以与磁盘配置保持一致
      mockedInvoke.mockResolvedValueOnce(undefined);
      const offSuccess = await saveConfig('sk-alias-key', 'https://api.openai.com/v1', {
        model: 'gpt-5.6-sol',
        modelCatalogOverride: false,
      });
      expect(offSuccess).toBe(true);
      expect(currentConfig.model_catalog_override).toBe(false);
      expect(currentConfig.model_aliases).toEqual([]);
      expect(currentConfig.model_display_name).toBe('');
    });

    it('payload 携带上下文长度配置时应透传字符串值并在清空时传空串移除', async () => {
      (window as any).__TAURI_INTERNALS__ = {};
      mockedInvoke.mockResolvedValue(undefined);

      const { currentConfig, saveConfig } = useCodexConfig();
      const ok1 = await saveConfig('sk-ctx', 'https://api.openai.com/v1', {
        modelContextWindow: 272000,
        modelAutoCompactTokenLimit: 244800,
      });
      expect(ok1).toBe(true);
      expect(mockedInvoke).toHaveBeenLastCalledWith(
        'save_codex_config',
        expect.objectContaining({
          modelContextWindow: '272000',
          modelAutoCompactTokenLimit: '244800',
        })
      );
      expect(currentConfig.model_context_window).toBe(272000);
      expect(currentConfig.model_auto_compact_token_limit).toBe(244800);

      const ok2 = await saveConfig('sk-ctx', 'https://api.openai.com/v1', {
        modelContextWindow: null,
        modelAutoCompactTokenLimit: null,
      });
      expect(ok2).toBe(true);
      expect(mockedInvoke).toHaveBeenLastCalledWith(
        'save_codex_config',
        expect.objectContaining({
          modelContextWindow: '',
          modelAutoCompactTokenLimit: '',
        })
      );
      expect(currentConfig.model_context_window).toBeNull();
      expect(currentConfig.model_auto_compact_token_limit).toBeNull();
    });

    it('自动压缩阈值超过上下文窗口时应拦截保存并返回 false', async () => {
      const { saveConfig } = useCodexConfig();
      const ok = await saveConfig('sk-ctx', 'https://api.openai.com/v1', {
        modelContextWindow: 272000,
        modelAutoCompactTokenLimit: 300000,
      });
      expect(ok).toBe(false);
    });

    it('payload 未提供的字段不应改动既有本地状态', async () => {
      (window as any).__TAURI_INTERNALS__ = {};
      mockedInvoke.mockResolvedValue(undefined);

      const { currentConfig, saveConfig } = useCodexConfig();
      currentConfig.model = 'gpt-5.6-sol';
      currentConfig.model_display_name = '5.6 Sol';
      currentConfig.model_aliases = [{ slug: 'gpt-5.6-sol', display_name: '5.6 Sol' }];

      const success = await saveConfig('sk-partial-key', 'https://api.openai.com/v1');

      expect(success).toBe(true);
      expect(currentConfig.model).toBe('gpt-5.6-sol');
      expect(currentConfig.model_display_name).toBe('5.6 Sol');
      expect(currentConfig.model_aliases).toEqual([
        { slug: 'gpt-5.6-sol', display_name: '5.6 Sol' },
      ]);
    });

    it('当传入 options.silent 为 true 时应成功保存且静默', async () => {
      (window as any).__TAURI_INTERNALS__ = {};
      mockedInvoke.mockResolvedValueOnce(undefined);

      const { currentConfig, saveConfig } = useCodexConfig();
      const success = await saveConfig(
        'sk-silent-key',
        'https://api.openai.com/v1',
        { model: 'gpt-4o' },
        { silent: true }
      );

      expect(success).toBe(true);
      expect(currentConfig.key).toBe('sk-silent-key');
    });
  });

  describe('saveModel', () => {
    it('应能正确保存自定义模型名称', async () => {
      (window as any).__TAURI_INTERNALS__ = {};
      mockedInvoke.mockResolvedValueOnce(undefined);

      const { currentConfig, saveModel } = useCodexConfig();
      const success = await saveModel('claude-3-5-sonnet-20241022');

      expect(success).toBe(true);
      expect(mockedInvoke).toHaveBeenCalledWith('save_codex_model', {
        model: 'claude-3-5-sonnet-20241022',
      });
      expect(currentConfig.model).toBe('claude-3-5-sonnet-20241022');
    });

    it('当传入空模型名时应能清空模型设置', async () => {
      (window as any).__TAURI_INTERNALS__ = {};
      mockedInvoke.mockResolvedValueOnce(undefined);

      const { currentConfig, saveModel } = useCodexConfig();
      const success = await saveModel('   ');

      expect(success).toBe(true);
      expect(currentConfig.model).toBe('');
      expect(mockedInvoke).toHaveBeenCalledWith('save_codex_model', { model: '' });
    });
  });

  describe('restoreDefault', () => {
    it('恢复默认应清空当前配置并调用后端与清理缓存', async () => {
      (window as any).__TAURI_INTERNALS__ = {};
      mockedInvoke.mockResolvedValueOnce(undefined);

      const { currentConfig, restoreDefault } = useCodexConfig();
      currentConfig.key = 'existing-key';
      currentConfig.is_enabled = true;
      currentConfig.model_reasoning_effort = 'high';
      currentConfig.model_display_name = 'Some Alias';
      currentConfig.model_aliases = [{ slug: 'gpt-5.6-sol', display_name: 'Some Alias' }];
      currentConfig.model_catalog_override = true;
      currentConfig.model_context_window = 272000;
      currentConfig.model_auto_compact_token_limit = 244800;
      localStorage.setItem('codex_current_config', 'something');

      const success = await restoreDefault();

      expect(success).toBe(true);
      expect(mockedInvoke).toHaveBeenCalledWith('restore_codex_default');
      expect(currentConfig.key).toBe('');
      expect(currentConfig.is_enabled).toBe(false);
      expect(currentConfig.model_reasoning_effort).toBe('');
      expect(currentConfig.model_display_name).toBe('');
      expect(currentConfig.model_aliases).toEqual([]);
      expect(currentConfig.model_catalog_override).toBe(false);
      expect(currentConfig.model_context_window).toBeNull();
      expect(currentConfig.model_auto_compact_token_limit).toBeNull();
      expect(localStorage.getItem('codex_current_config')).toBeNull();
    });
  });

  describe('saveReasoningEffort', () => {
    it('应能正确保存思考强度', async () => {
      (window as any).__TAURI_INTERNALS__ = {};
      mockedInvoke.mockResolvedValueOnce(undefined);

      const { currentConfig, saveReasoningEffort } = useCodexConfig();
      const success = await saveReasoningEffort('high');

      expect(success).toBe(true);
      expect(mockedInvoke).toHaveBeenCalledWith('save_codex_reasoning_effort', {
        reasoningEffort: 'high',
      });
      expect(currentConfig.model_reasoning_effort).toBe('high');
    });
  });

  describe('singleton state', () => {
    it('多次调用 useCodexConfig 应共享同一份配置状态', async () => {
      const first = useCodexConfig();
      first.currentConfig.key = 'sk-shared';
      const second = useCodexConfig();
      expect(second.currentConfig.key).toBe('sk-shared');
    });
  });

  describe('saveModel & reasoning options & isConfigDirty', () => {
    it('saveModel 应同步更新 model_display_name', async () => {
      (window as any).__TAURI_INTERNALS__ = {};
      mockedInvoke.mockResolvedValueOnce(undefined);

      const { currentConfig, saveModel } = useCodexConfig();
      currentConfig.model_aliases = [{ slug: 'gpt-6.3-astra', display_name: '6.3 Astra' }];

      const success = await saveModel('gpt-6.3-astra');
      expect(success).toBe(true);
      expect(currentConfig.model_display_name).toBe('6.3 Astra');
    });

    it('REASONING_EFFORT_OPTIONS 应同时包含 ultra 与 persistent', () => {
      const values = REASONING_EFFORT_OPTIONS.map((opt) => opt.value);
      expect(values).toContain('ultra');
      expect(values).toContain('persistent');
    });

    it('isConfigDirty 应准确识别表单变更、上下文限额、覆盖开关及开启时的别名比对', () => {
      const persistedOff: CodexConfig = {
        key: 'sk-1',
        provider_url: 'https://api.openai.com/v1/',
        is_enabled: true,
        model: 'gpt-6.3-astra',
        model_reasoning_effort: 'persistent',
        model_catalog_override: false,
        model_aliases: [],
        model_context_window: 272000,
        model_auto_compact_token_limit: 244800,
      };

      // 关闭覆盖时，别名变化不触发未保存状态
      expect(
        isConfigDirty(
          {
            key: 'sk-1',
            providerUrl: 'https://api.openai.com/v1',
            model: 'gpt-6.3-astra',
            modelReasoningEffort: 'persistent',
            modelCatalogOverride: false,
            modelAliases: [{ slug: 'gpt-6.3-astra', display_name: 'Different' }],
            modelContextWindow: 272000,
            modelAutoCompactTokenLimit: 244800,
          },
          persistedOff
        )
      ).toBe(false);

      // 切换覆盖开关立即视为未保存
      expect(
        isConfigDirty(
          {
            key: 'sk-1',
            providerUrl: 'https://api.openai.com/v1',
            model: 'gpt-6.3-astra',
            modelReasoningEffort: 'persistent',
            modelCatalogOverride: true,
            modelAliases: [],
            modelContextWindow: 272000,
            modelAutoCompactTokenLimit: 244800,
          },
          persistedOff
        )
      ).toBe(true);

      const persistedOn: CodexConfig = {
        ...persistedOff,
        model_catalog_override: true,
        model_aliases: [{ slug: 'gpt-6.3-astra', display_name: '6.3 Astra' }],
      };

      expect(
        isConfigDirty(
          {
            key: 'sk-1',
            providerUrl: 'https://api.openai.com/v1',
            model: 'gpt-6.3-astra',
            modelReasoningEffort: 'persistent',
            modelCatalogOverride: true,
            modelAliases: [{ slug: 'gpt-6.3-astra', display_name: 'Different' }],
            modelContextWindow: 272000,
            modelAutoCompactTokenLimit: 244800,
          },
          persistedOn
        )
      ).toBe(true);

      expect(
        isConfigDirty(
          {
            key: 'sk-1',
            providerUrl: 'https://api.openai.com/v1',
            model: 'gpt-6.3-astra',
            modelReasoningEffort: 'persistent',
            modelCatalogOverride: false,
            modelContextWindow: 500000,
            modelAutoCompactTokenLimit: 244800,
          },
          persistedOff
        )
      ).toBe(true);
    });
  });
});
