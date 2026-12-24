import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import { useAppWorkflow } from '../useAppWorkflow';
import { resetCodexConfigState } from '../useCodexConfig';
import { resetPresetsState, usePresets } from '../usePresets';
import { resetSettingsState } from '../useSettings';
import { useConfirm } from '../useConfirm';
import { resetToastState, useToast } from '../useToast';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('useAppWorkflow', () => {
  const mockedInvoke = vi.mocked(invoke);

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    resetCodexConfigState();
    resetPresetsState();
    resetSettingsState();
    resetToastState();
    useConfirm().resetConfirmState();
    (window as any).__TAURI_INTERNALS__ = {};
  });

  afterEach(() => {
    delete (window as any).__TAURI_INTERNALS__;
  });

  it('未检测到安装路径时启动应仅弹确认弹窗引导前往设置，不重复弹 Toast', async () => {
    mockedInvoke.mockImplementation(async (cmd) => {
      if (cmd === 'get_app_settings') {
        return {
          codex_path: '',
          launch_kill_previous: true,
          show_provider_presets: true,
          use_model_catalog_override: false,
        };
      }
      if (cmd === 'detect_codex_path') {
        return null;
      }
      return null;
    });

    const workflow = useAppWorkflow();
    await workflow.bootstrap();

    const { visible: toastVisible } = useToast();
    const { confirmState } = useConfirm();

    void workflow.handleLaunchApp({
      key: 'sk-test',
      providerUrl: 'https://api.test.com/v1',
    });
    await new Promise((r) => setTimeout(r, 20));

    expect(toastVisible.value).toBe(false);
    expect(confirmState.value.visible).toBe(true);
    expect(confirmState.value.message).toContain('未检测到 Codex 安装路径');
    expect(confirmState.value.confirmText).toBe('前往设置');
    expect(mockedInvoke).not.toHaveBeenCalledWith('launch_codex_app');
  });

  it('默认关闭模型列表覆盖时，保存与启动不应传递 modelAliases 覆盖载荷但保留上下文限额', async () => {
    mockedInvoke.mockImplementation(async (cmd) => {
      if (cmd === 'get_app_settings') {
        return {
          codex_path: 'C:\\Program Files\\ChatGPT\\ChatGPT.exe',
          launch_kill_previous: true,
          show_provider_presets: true,
          use_model_catalog_override: false,
        };
      }
      if (cmd === 'save_codex_config') {
        return undefined;
      }
      if (cmd === 'launch_codex_app') {
        return {
          success: true,
          killed_previous: false,
          message: '已成功启动 ChatGPT',
          target: 'ChatGPT.exe',
        };
      }
      return null;
    });

    const workflow = useAppWorkflow();
    await workflow.bootstrap();

    await workflow.handleLaunchApp({
      key: 'sk-test',
      providerUrl: 'https://api.test.com/v1',
      model: 'gpt-6.3-astra',
      modelReasoningEffort: 'persistent',
      modelAliases: [{ slug: 'gpt-6.3-astra', display_name: '6.3 Astra' }],
      modelContextWindow: 272000,
      modelAutoCompactTokenLimit: 244800,
    });

    expect(mockedInvoke).toHaveBeenCalledWith('save_codex_config', {
      key: 'sk-test',
      providerUrl: 'https://api.test.com/v1',
      model: 'gpt-6.3-astra',
      modelReasoningEffort: 'persistent',
      modelDisplayName: undefined,
      modelAliases: undefined,
      modelContextWindow: '272000',
      modelAutoCompactTokenLimit: '244800',
    });
    expect(mockedInvoke).toHaveBeenCalledWith('launch_codex_app');
  });

  it('开启模型列表覆盖时，保存与切换设置应正确透传 modelAliases 并重新拉取配置', async () => {
    mockedInvoke.mockImplementation(async (cmd) => {
      if (cmd === 'get_app_settings') {
        return {
          codex_path: 'C:\\Program Files\\ChatGPT\\ChatGPT.exe',
          launch_kill_previous: true,
          show_provider_presets: true,
          use_model_catalog_override: false,
        };
      }
      if (cmd === 'save_app_settings') {
        return undefined;
      }
      if (cmd === 'get_codex_config') {
        return {
          key: 'sk-test',
          provider_url: 'https://api.test.com/v1',
          is_enabled: true,
          model: 'gpt-6.3-astra',
          model_reasoning_effort: 'persistent',
          model_aliases: [{ slug: 'gpt-6.3-astra', display_name: '6.3 Astra' }],
        };
      }
      if (cmd === 'save_codex_config') {
        return undefined;
      }
      return null;
    });

    const workflow = useAppWorkflow();
    await workflow.bootstrap();
    mockedInvoke.mockClear();

    const toggled = await workflow.handleToggleModelCatalogOverride(true);
    expect(toggled).toBe(true);
    expect(workflow.useModelCatalogOverride.value).toBe(true);
    expect(mockedInvoke).toHaveBeenCalledWith('get_codex_config');
    expect(workflow.currentConfig.model_aliases).toEqual([
      { slug: 'gpt-6.3-astra', display_name: '6.3 Astra' },
    ]);

    await workflow.handleSaveCurrentConfig({
      key: 'sk-test',
      providerUrl: 'https://api.test.com/v1',
      model: 'gpt-6.3-astra',
      modelReasoningEffort: 'ultra',
      modelAliases: [{ slug: 'gpt-6.3-astra', display_name: '6.3 Astra' }],
    });
    expect(mockedInvoke).toHaveBeenCalledWith(
      'save_codex_config',
      expect.objectContaining({
        modelReasoningEffort: 'ultra',
        modelAliases: [{ slug: 'gpt-6.3-astra', display_name: '6.3 Astra' }],
      })
    );
  });

  it('启动 Codex 前的静默保存应同样补齐 /v1', async () => {
    mockedInvoke.mockImplementation(async (cmd) => {
      if (cmd === 'get_app_settings') {
        return {
          codex_path: 'C:\\Program Files\\ChatGPT\\ChatGPT.exe',
          launch_kill_previous: true,
          show_provider_presets: true,
          use_model_catalog_override: false,
        };
      }
      if (cmd === 'launch_codex_app') {
        return {
          success: true,
          killed_previous: false,
          message: '已成功启动 ChatGPT',
          target: 'ChatGPT.exe',
        };
      }
      return undefined;
    });

    const workflow = useAppWorkflow();
    await workflow.bootstrap();

    await workflow.handleLaunchApp({
      key: 'sk-test',
      providerUrl: 'https://api.fluxapi.vip',
    });

    expect(mockedInvoke).toHaveBeenCalledWith(
      'save_codex_config',
      expect.objectContaining({ providerUrl: 'https://api.fluxapi.vip/v1' })
    );
    expect(mockedInvoke).toHaveBeenCalledWith('launch_codex_app');
  });

  it('收藏配置缺少 Key 时应拒绝并提示', async () => {
    const workflow = useAppWorkflow();
    const { message, type } = useToast();

    await workflow.handleSaveAsPreset({
      key: '   ',
      providerUrl: 'https://api.test.com/v1',
    });

    expect(type.value).toBe('error');
    expect(message.value).toContain('请先在上方输入 API Key');
    expect(workflow.isModalVisible.value).toBe(false);
  });

  it('当前配置已保存过时，点击更新配置应直接更新预设，且覆盖关闭时保留既有别名', async () => {
    mockedInvoke.mockResolvedValue(undefined);
    const { presets } = usePresets();
    const { message } = useToast();
    presets.value = [
      {
        id: 'preset_exist',
        name: '已有配置',
        key: 'sk-exist',
        provider_url: 'https://api.test.com/v1',
        model: 'old-model',
        model_aliases: [{ slug: 'gpt-6.3-astra', display_name: '6.3 Astra' }],
      },
    ];

    const workflow = useAppWorkflow();
    await workflow.handleSaveAsPreset({
      key: 'sk-exist',
      providerUrl: 'https://api.test.com/v1',
      model: 'new-model',
      modelAliases: [],
    });

    expect(workflow.isModalVisible.value).toBe(false);
    const updated = presets.value.find((p) => p.id === 'preset_exist');
    expect(updated?.model).toBe('new-model');
    expect(updated?.model_aliases).toEqual([{ slug: 'gpt-6.3-astra', display_name: '6.3 Astra' }]);
    expect(message.value).toContain('配置「已有配置」已更新！');
  });

  it('handleReorderPresets 应成功委托调用 reorderPresets 并更新预设顺序', async () => {
    mockedInvoke.mockResolvedValue(undefined);
    const { presets } = usePresets();
    presets.value = [
      { id: 'p1', name: '配置一', provider_url: 'https://p1.com', key: 'k1' },
      { id: 'p2', name: '配置二', provider_url: 'https://p2.com', key: 'k2' },
    ];

    const workflow = useAppWorkflow();
    const result = await workflow.handleReorderPresets(0, 1);

    expect(result).toBe(true);
    expect(workflow.presets.value.map((p) => p.id)).toEqual(['p2', 'p1']);
  });

  it('handleSelectPreset 切换生效成功后应保持配置列表弹窗开启', async () => {
    mockedInvoke.mockResolvedValue(undefined);
    const { message } = useToast();
    const workflow = useAppWorkflow();
    workflow.isPresetListModalVisible.value = true;

    await workflow.handleSelectPreset({
      id: 'p1',
      name: '配置一',
      provider_url: 'https://p1.com/v1',
      key: 'sk-valid-key',
      model_aliases: [{ slug: 'gpt-6.3-astra', display_name: '6.3 Astra' }],
    });

    expect(workflow.isPresetListModalVisible.value).toBe(true);
    expect(message.value).toContain('已切换至「配置一」');
    expect(mockedInvoke).toHaveBeenCalledWith(
      'save_codex_config',
      expect.objectContaining({
        modelAliases: undefined,
      })
    );
  });

  it('handleApplyPreset 切换生效成功后应自动关闭配置列表弹窗', async () => {
    mockedInvoke.mockResolvedValue(undefined);
    const { message } = useToast();
    const workflow = useAppWorkflow();
    workflow.isPresetListModalVisible.value = true;

    await workflow.handleApplyPreset({
      id: 'p1',
      name: '配置一',
      provider_url: 'https://p1.com/v1',
      key: 'sk-valid-key',
    });

    expect(workflow.isPresetListModalVisible.value).toBe(false);
    expect(message.value).toContain('已切换至「配置一」');
  });

  it('切换至未配置上下文长度的预设时应主动清空旧的上下文长度配置', async () => {
    mockedInvoke.mockResolvedValue(undefined);
    const workflow = useAppWorkflow();

    await workflow.handleSelectPreset({
      id: 'p_empty_ctx',
      name: '普通配置',
      provider_url: 'https://p1.com/v1',
      key: 'sk-valid-key',
      model_context_window: null,
      model_auto_compact_token_limit: null,
    });

    expect(mockedInvoke).toHaveBeenCalledWith(
      'save_codex_config',
      expect.objectContaining({
        modelContextWindow: '',
        modelAutoCompactTokenLimit: '',
      })
    );
  });
});

