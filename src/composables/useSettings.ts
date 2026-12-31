import { ref } from 'vue';
import type { AppSettings, LaunchResult } from '../types/settings';
import { formatErrorMessage } from '../utils/format';
import {
  invokeCommand,
  isTauriEnv,
  readLocalJson,
  writeLocalJson,
} from '../utils/hybridStorage';
import { useToast } from './useToast';

const SETTINGS_STORAGE_KEY = 'codex_app_settings';

export const DEFAULT_APP_SETTINGS: AppSettings = {
  codex_path: '',
  launch_kill_previous: true,
  show_provider_presets: true,
};

export type SettingsSavedListener = (
  updated: AppSettings,
  previous: AppSettings
) => void | Promise<void>;

// 模块级单例状态，确保全局设置在不同组件间保持一致与响应式同步
const settings = ref<AppSettings>({ ...DEFAULT_APP_SETTINGS });
const isLoading = ref<boolean>(false);
const isSaving = ref<boolean>(false);
const isLaunching = ref<boolean>(false);
const detectedPath = ref<string | null>(null);
const settingsSavedListeners = new Set<SettingsSavedListener>();

function mergeSettings(raw?: Partial<AppSettings> | null): AppSettings {
  return {
    codex_path: raw?.codex_path ?? DEFAULT_APP_SETTINGS.codex_path,
    launch_kill_previous: raw?.launch_kill_previous ?? DEFAULT_APP_SETTINGS.launch_kill_previous,
    show_provider_presets: raw?.show_provider_presets ?? DEFAULT_APP_SETTINGS.show_provider_presets,
  };
}

/**
 * 订阅设置成功落盘后的变化，返回取消订阅函数
 */
export function onSettingsSaved(listener: SettingsSavedListener): () => void {
  settingsSavedListeners.add(listener);
  return () => {
    settingsSavedListeners.delete(listener);
  };
}

/**
 * 重置设置状态（供单元测试使用）
 */
export const resetSettingsState = () => {
  settings.value = { ...DEFAULT_APP_SETTINGS };
  isLoading.value = false;
  isSaving.value = false;
  isLaunching.value = false;
  detectedPath.value = null;
  settingsSavedListeners.clear();
};

export function useSettings() {
  const { showToast } = useToast();

  /**
   * 加载设置与默认路径检测
   */
  const loadSettings = async () => {
    isLoading.value = true;
    try {
      if (isTauriEnv()) {
        const backendSettings = await invokeCommand<AppSettings>('get_app_settings');
        if (backendSettings) {
          settings.value = mergeSettings(backendSettings);
        } else {
          const cached = readLocalJson<Partial<AppSettings>>(SETTINGS_STORAGE_KEY);
          settings.value = mergeSettings(cached);
        }
      } else {
        const cached = readLocalJson<Partial<AppSettings>>(SETTINGS_STORAGE_KEY);
        settings.value = mergeSettings(cached);
      }
    } catch (e) {
      console.warn('从后端加载设置失败，降级使用本地存储', e);
      const cached = readLocalJson<Partial<AppSettings>>(SETTINGS_STORAGE_KEY);
      settings.value = mergeSettings(cached);
    } finally {
      isLoading.value = false;
    }

    if (isTauriEnv()) {
      await detectPath().catch(() => {});
    } else {
      detectedPath.value = null;
    }
  };

  /**
   * 保存设置；后端写入失败时保持原状态不变，避免界面与磁盘不一致
   */
  const saveSettings = async (partial: Partial<AppSettings>): Promise<boolean> => {
    isSaving.value = true;
    const previous: AppSettings = { ...settings.value };
    const updated: AppSettings = mergeSettings({
      ...previous,
      ...partial,
    });

    try {
      if (isTauriEnv()) {
        await invokeCommand('save_app_settings', { settings: updated });
      }
      settings.value = updated;
      writeLocalJson(SETTINGS_STORAGE_KEY, updated);
      await Promise.all(
        Array.from(settingsSavedListeners).map(async (listener) => {
          try {
            await listener(updated, previous);
          } catch (err) {
            console.warn('设置保存回调执行失败', err);
          }
        })
      );
      return true;
    } catch (e) {
      console.error('保存设置失败', e);
      showToast(formatErrorMessage(e, '保存设置失败，请重试'), 'error');
      return false;
    } finally {
      isSaving.value = false;
    }
  };

  /**
   * 调起系统文件选择器选择路径
   */
  const pickPath = async (): Promise<string | null> => {
    if (!isTauriEnv()) {
      showToast('当前浏览器预览模式不支持调用系统文件选择器', 'warning');
      return null;
    }
    try {
      const selected = await invokeCommand<string | null>('pick_codex_path');
      if (selected) {
        const ok = await saveSettings({ codex_path: selected });
        if (ok) {
          showToast('已更新应用路径');
          return selected;
        }
      }
      return null;
    } catch (e) {
      console.error('选择应用路径失败', e);
      showToast(formatErrorMessage(e, '打开文件选择器失败'), 'error');
      return null;
    }
  };

  /**
   * 获取系统自动检测的默认路径
   */
  const detectPath = async (): Promise<string | null> => {
    if (!isTauriEnv()) {
      return null;
    }
    try {
      const path = await invokeCommand<string | null>('detect_codex_path');
      detectedPath.value = path;
      return path;
    } catch (e) {
      console.warn('自动检测安装路径异常', e);
      return null;
    }
  };

  /**
   * 启动/重启 Codex 应用
   */
  const launchApp = async (): Promise<LaunchResult | null> => {
    if (isLaunching.value) return null;
    if (!isTauriEnv()) {
      showToast('当前浏览器预览模式不支持启动本地应用', 'warning');
      return null;
    }
    isLaunching.value = true;

    try {
      const result = await invokeCommand<LaunchResult>('launch_codex_app');
      if (result.success) {
        showToast(result.message, 'success');
      } else {
        showToast(result.message || '启动应用失败', 'error');
      }
      return result;
    } catch (e) {
      console.error('启动 Codex 应用失败', e);
      showToast(formatErrorMessage(e, '启动应用失败，请检查设置中的安装路径'), 'error');
      return null;
    } finally {
      isLaunching.value = false;
    }
  };

  return {
    settings,
    isLoading,
    isSaving,
    isLaunching,
    detectedPath,
    loadSettings,
    saveSettings,
    pickPath,
    detectPath,
    launchApp,
  };
}
