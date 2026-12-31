import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import {
  DEFAULT_APP_SETTINGS,
  onSettingsSaved,
  resetSettingsState,
  useSettings,
} from '../useSettings';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('useSettings composable', () => {
  const mockedInvoke = vi.mocked(invoke);

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    resetSettingsState();
    (window as any).__TAURI_INTERNALS__ = {};
  });

  afterEach(() => {
    delete (window as any).__TAURI_INTERNALS__;
  });

  describe('loadSettings', () => {
    it('默认设置不包含模型列表覆盖开关，且其他开关默认启用', () => {
      const { settings } = useSettings();
      expect(DEFAULT_APP_SETTINGS).toEqual({
        codex_path: '',
        launch_kill_previous: true,
        show_provider_presets: true,
      });
      expect(settings.value).toEqual(DEFAULT_APP_SETTINGS);
    });

    it('成功从后端获取设置时，应正确更新 settings', async () => {
      mockedInvoke.mockImplementation(async (cmd) => {
        if (cmd === 'get_app_settings') {
          return {
            codex_path: 'C:\\Program Files\\ChatGPT\\ChatGPT.exe',
            launch_kill_previous: true,
            show_provider_presets: false,
          };
        }
        if (cmd === 'detect_codex_path') {
          return 'C:\\Program Files\\ChatGPT\\ChatGPT.exe';
        }
        return null;
      });

      const { settings, loadSettings, detectedPath } = useSettings();
      await loadSettings();

      expect(settings.value.codex_path).toBe('C:\\Program Files\\ChatGPT\\ChatGPT.exe');
      expect(settings.value.launch_kill_previous).toBe(true);
      expect(settings.value.show_provider_presets).toBe(false);
      expect(detectedPath.value).toBe('C:\\Program Files\\ChatGPT\\ChatGPT.exe');
    });

    it('后端异常时应降级从 localStorage 读取设置', async () => {
      localStorage.setItem(
        'codex_app_settings',
        JSON.stringify({
          codex_path: 'D:\\Codex\\ChatGPT.exe',
          launch_kill_previous: false,
          show_provider_presets: false,
        })
      );
      mockedInvoke.mockRejectedValueOnce(new Error('Backend error'));

      const { settings, loadSettings } = useSettings();
      await loadSettings();

      expect(settings.value.codex_path).toBe('D:\\Codex\\ChatGPT.exe');
      expect(settings.value.launch_kill_previous).toBe(false);
      expect(settings.value.show_provider_presets).toBe(false);
    });

    it('非 Tauri 浏览器环境下应跳过 invoke 并直接读取本地存储', async () => {
      delete (window as any).__TAURI_INTERNALS__;
      localStorage.setItem(
        'codex_app_settings',
        JSON.stringify({
          codex_path: 'D:\\Preview\\ChatGPT.exe',
          show_provider_presets: false,
        })
      );

      const { settings, loadSettings, detectedPath } = useSettings();
      await loadSettings();

      expect(mockedInvoke).not.toHaveBeenCalled();
      expect(settings.value.codex_path).toBe('D:\\Preview\\ChatGPT.exe');
      expect(settings.value.show_provider_presets).toBe(false);
      expect(detectedPath.value).toBeNull();
    });
  });

  describe('saveSettings', () => {
    it('保存设置应调用后端、同步至 localStorage 并触发订阅回调', async () => {
      mockedInvoke.mockResolvedValueOnce(undefined);
      const listener = vi.fn();
      const unsubscribe = onSettingsSaved(listener);

      const { settings, saveSettings } = useSettings();
      const success = await saveSettings({
        codex_path: 'E:\\ChatGPT.exe',
        show_provider_presets: false,
      });

      expect(success).toBe(true);
      expect(settings.value.codex_path).toBe('E:\\ChatGPT.exe');
      expect(settings.value.show_provider_presets).toBe(false);

      const saved = JSON.parse(localStorage.getItem('codex_app_settings') || '{}');
      expect(saved.codex_path).toBe('E:\\ChatGPT.exe');
      expect(saved.show_provider_presets).toBe(false);
      expect(listener).toHaveBeenCalledWith(
        expect.objectContaining({ show_provider_presets: false }),
        expect.objectContaining({ show_provider_presets: true })
      );

      unsubscribe();
      mockedInvoke.mockResolvedValueOnce(undefined);
      await saveSettings({ show_provider_presets: true });
      expect(listener).toHaveBeenCalledTimes(1);
    });

    it('后端保存失败时应回滚保持原状态且不写 localStorage、不触发回调', async () => {
      mockedInvoke.mockRejectedValueOnce('写入失败');
      const listener = vi.fn();
      onSettingsSaved(listener);

      const { settings, saveSettings } = useSettings();
      const success = await saveSettings({ show_provider_presets: false });

      expect(success).toBe(false);
      expect(settings.value.show_provider_presets).toBe(true);
      expect(localStorage.getItem('codex_app_settings')).toBeNull();
      expect(listener).not.toHaveBeenCalled();
    });

    it('非 Tauri 环境下保存设置应仅更新内存与 localStorage', async () => {
      delete (window as any).__TAURI_INTERNALS__;
      const { settings, saveSettings } = useSettings();
      const success = await saveSettings({ show_provider_presets: false });

      expect(success).toBe(true);
      expect(mockedInvoke).not.toHaveBeenCalled();
      expect(settings.value.show_provider_presets).toBe(false);
      const saved = JSON.parse(localStorage.getItem('codex_app_settings') || '{}');
      expect(saved.show_provider_presets).toBe(false);
    });
  });

  describe('launchApp', () => {
    it('调用启动指令应返回结果并更新状态', async () => {
      mockedInvoke.mockResolvedValueOnce({
        success: true,
        killed_previous: true,
        message: '已结束已运行实例并重新启动 ChatGPT',
        target: 'ChatGPT.exe',
      });

      const { isLaunching, launchApp } = useSettings();
      expect(isLaunching.value).toBe(false);

      const promise = launchApp();
      expect(isLaunching.value).toBe(true);

      const res = await promise;
      expect(isLaunching.value).toBe(false);
      expect(res?.success).toBe(true);
      expect(res?.killed_previous).toBe(true);
    });

    it('启动发生异常时应捕获并重置 isLaunching', async () => {
      mockedInvoke.mockRejectedValueOnce('未找到安装程序');

      const { isLaunching, launchApp } = useSettings();
      const res = await launchApp();

      expect(isLaunching.value).toBe(false);
      expect(res).toBeNull();
    });

    it('非 Tauri 环境下调用 pickPath 与 launchApp 应返回 null 且不触发 invoke', async () => {
      delete (window as any).__TAURI_INTERNALS__;
      const { pickPath, launchApp } = useSettings();

      expect(await pickPath()).toBeNull();
      expect(await launchApp()).toBeNull();
      expect(mockedInvoke).not.toHaveBeenCalled();
    });
  });
});
