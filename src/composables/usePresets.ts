import { ref } from 'vue';
import type { PresetConfig, PresetFormData } from '../types/config';
import {
  cloneModelAliases,
  migrateLegacyDisplayName,
  normalizeModelAliases,
} from '../utils/modelAliases';
import {
  DEFAULT_STATION_NAME,
  DEFAULT_STATION_URL,
  formatErrorMessage,
  isDefaultStation,
  normalizePositiveInt,
} from '../utils/format';
import {
  invokeCommand,
  isTauriEnv,
  readLocalJson,
  writeLocalJson,
} from '../utils/hybridStorage';
import { isPresetActive } from '../utils/preset';
import { useToast } from './useToast';
import { useConfirm } from './useConfirm';

export { isPresetActive };

const PRESETS_STORAGE_KEY = 'codex_presets';

export const DEFAULT_PRESETS: PresetConfig[] = [
  {
    id: 'preset_default_station',
    name: `${DEFAULT_STATION_NAME} (推荐)`,
    provider_url: DEFAULT_STATION_URL,
    key: '',
    model: '',
    model_reasoning_effort: '',
    model_display_name: '',
    model_aliases: [],
    model_catalog_override: false,
    model_context_window: null,
    model_auto_compact_token_limit: null,
    updated_at: Date.now(),
  },
];

function cloneDefaultPresets(): PresetConfig[] {
  return DEFAULT_PRESETS.map((preset) => ({
    ...preset,
    model_aliases: cloneModelAliases(preset.model_aliases),
  }));
}

const presets = ref<PresetConfig[]>([]);
const isPresetsLoading = ref<boolean>(false);

export function resetPresetsState() {
  presets.value = [];
  isPresetsLoading.value = false;
}

export function usePresets() {
  const { showToast } = useToast();
  const { showConfirm } = useConfirm();

  const normalizePresetList = (list: PresetConfig[]): PresetConfig[] => {
    return list.map((p) => {
      if (isDefaultStation(p.provider_url) && p.provider_url !== DEFAULT_STATION_URL) {
        return { ...p, provider_url: DEFAULT_STATION_URL };
      }
      return p;
    });
  };

  /**
   * 持久化保存预设列表；后端失败时不覆盖内存状态与本地缓存
   */
  const persistPresets = async (newList: PresetConfig[]): Promise<boolean> => {
    try {
      if (isTauriEnv()) {
        await invokeCommand('save_presets', { presets: newList });
      }
      presets.value = newList;
      writeLocalJson(PRESETS_STORAGE_KEY, newList);
      return true;
    } catch (e) {
      console.error('保存预设到后端失败:', e);
      showToast(formatErrorMessage(e, '保存预设失败，请重试'), 'error');
      return false;
    }
  };

  /**
   * 从后端/本地存储加载预设
   */
  const loadPresets = async () => {
    isPresetsLoading.value = true;
    try {
      if (isTauriEnv()) {
        const backendPresets = await invokeCommand<PresetConfig[]>('get_presets');
        if (Array.isArray(backendPresets)) {
          presets.value = normalizePresetList(backendPresets);
        } else {
          const localData = readLocalJson<PresetConfig[]>(PRESETS_STORAGE_KEY);
          if (localData) {
            presets.value = normalizePresetList(localData);
            await invokeCommand('save_presets', { presets: presets.value }).catch(() => {});
          } else {
            const defaults = cloneDefaultPresets();
            await persistPresets(defaults);
          }
        }
      } else {
        const localData = readLocalJson<PresetConfig[]>(PRESETS_STORAGE_KEY);
        presets.value = localData ? normalizePresetList(localData) : cloneDefaultPresets();
      }
    } catch (e) {
      console.warn('从后端读取预设失败，尝试从本地缓存读取', e);
      const localData = readLocalJson<PresetConfig[]>(PRESETS_STORAGE_KEY);
      presets.value = localData ? normalizePresetList(localData) : cloneDefaultPresets();
    } finally {
      isPresetsLoading.value = false;
    }
  };

  /**
   * 保存或更新预设
   */
  const saveOrUpdatePreset = async (data: PresetFormData): Promise<boolean> => {
    const name = data.name.trim();
    const providerUrl = data.provider_url.trim();
    const key = data.key.trim();

    if (!name || !providerUrl || !key) {
      showToast('请填写完整的配置信息', 'error');
      return false;
    }

    if (
      data.model_context_window !== undefined &&
      data.model_context_window !== null &&
      normalizePositiveInt(data.model_context_window) === null
    ) {
      showToast('上下文窗口必须为大于 0 的整数', 'error');
      return false;
    }
    if (
      data.model_auto_compact_token_limit !== undefined &&
      data.model_auto_compact_token_limit !== null &&
      normalizePositiveInt(data.model_auto_compact_token_limit) === null
    ) {
      showToast('自动压缩阈值必须为大于 0 的整数', 'error');
      return false;
    }

    const cwLimit = normalizePositiveInt(data.model_context_window);
    const acLimit = normalizePositiveInt(data.model_auto_compact_token_limit);
    if (cwLimit !== null && acLimit !== null && acLimit > cwLimit) {
      showToast('自动压缩阈值不能超过上下文窗口', 'error');
      return false;
    }

    const currentList = [...presets.value];
    let toastMessage = '';
    if (data.id) {
      const index = currentList.findIndex((p) => p.id === data.id);
      if (index !== -1) {
        currentList[index] = {
          ...currentList[index],
          name,
          provider_url: providerUrl,
          key,
          model: data.model !== undefined ? data.model.trim() : currentList[index].model,
          model_reasoning_effort:
            data.model_reasoning_effort !== undefined
              ? data.model_reasoning_effort.trim()
              : currentList[index].model_reasoning_effort,
          model_aliases:
            data.model_aliases !== undefined
              ? normalizeModelAliases(data.model_aliases)
              : migrateLegacyDisplayName(
                  currentList[index].model_aliases,
                  data.model !== undefined ? data.model.trim() : currentList[index].model,
                  data.model_display_name !== undefined
                    ? data.model_display_name.trim()
                    : currentList[index].model_display_name
                ),
          model_catalog_override:
            data.model_catalog_override !== undefined
              ? Boolean(data.model_catalog_override)
              : Boolean(currentList[index].model_catalog_override),
          model_context_window:
            data.model_context_window !== undefined
              ? normalizePositiveInt(data.model_context_window)
              : normalizePositiveInt(currentList[index].model_context_window),
          model_auto_compact_token_limit:
            data.model_auto_compact_token_limit !== undefined
              ? normalizePositiveInt(data.model_auto_compact_token_limit)
              : normalizePositiveInt(currentList[index].model_auto_compact_token_limit),
          updated_at: Date.now(),
        };
        toastMessage = `配置「${name}」已更新！`;
      }
    } else {
      const newPreset: PresetConfig = {
        id: 'preset_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
        name,
        provider_url: providerUrl,
        key,
        model: data.model ? data.model.trim() : '',
        model_reasoning_effort: data.model_reasoning_effort ? data.model_reasoning_effort.trim() : '',
        model_aliases: normalizeModelAliases(
          data.model_aliases ??
            migrateLegacyDisplayName([], data.model, data.model_display_name)
        ),
        model_catalog_override: Boolean(data.model_catalog_override),
        model_context_window: normalizePositiveInt(data.model_context_window),
        model_auto_compact_token_limit: normalizePositiveInt(data.model_auto_compact_token_limit),
        updated_at: Date.now(),
      };
      currentList.unshift(newPreset);
      toastMessage = `已添加新配置「${name}」！`;
    }

    const persisted = await persistPresets(currentList);
    if (persisted && toastMessage) {
      showToast(toastMessage);
    }
    return persisted;
  };

  /**
   * 删除预设
   */
  const deletePreset = async (preset: PresetConfig): Promise<boolean> => {
    const confirmed = await showConfirm({
      title: '删除配置预设',
      message: `确定要删除配置预设「${preset.name}」吗？`,
      detail: '删除后此预设配置将无法找回，请谨慎操作。',
      type: 'danger',
      confirmText: '确认删除',
      cancelText: '取消',
    });
    if (!confirmed) return false;

    const newList = presets.value.filter((p) => p.id !== preset.id);
    const persisted = await persistPresets(newList);
    if (persisted) {
      showToast(`已删除预设「${preset.name}」`);
    }
    return persisted;
  };

  /**
   * 重新排序预设列表并持久化
   */
  const reorderPresets = async (fromIndex: number, toIndex: number): Promise<boolean> => {
    if (
      fromIndex < 0 ||
      fromIndex >= presets.value.length ||
      toIndex < 0 ||
      toIndex >= presets.value.length ||
      fromIndex === toIndex
    ) {
      return false;
    }

    const currentList = [...presets.value];
    const [movedItem] = currentList.splice(fromIndex, 1);
    currentList.splice(toIndex, 0, movedItem);

    return await persistPresets(currentList);
  };

  return {
    presets,
    isPresetsLoading,
    loadPresets,
    saveOrUpdatePreset,
    deletePreset,
    isPresetActive,
    reorderPresets,
  };
}
