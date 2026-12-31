<script setup lang="ts">
import { ref, watch, computed } from 'vue';
import { Copy, Eye, EyeOff } from '@lucide/vue';
import ConfigCardHeader from './config/ConfigCardHeader.vue';
import ConfigCardActions from './config/ConfigCardActions.vue';
import ConfigDrawer from './ConfigDrawer.vue';
import type { CodexConfig, ConfigFormPayload, ModelAlias, PresetConfig } from '../types/config';
import { isConfigDirty } from '../composables/useCodexConfig';
import { cloneModelAliases, migrateLegacyDisplayName } from '../utils/modelAliases';
import {
  DEFAULT_STATION_NAME,
  DEFAULT_STATION_URL,
  applyStationAlias,
  formatOptionalPositiveInt,
  isDefaultStation,
  parseContextLimitInput,
} from '../utils/format';
import { isPresetContentEqual, matchesPresetIdentity } from '../utils/preset';
import { copyToClipboard } from '../utils/clipboard';
import { useToast } from '../composables/useToast';

const props = withDefaults(
  defineProps<{
    config: CodexConfig;
    isLoading: boolean;
    isLaunching?: boolean;
    presetsCount?: number;
    activePresetName?: string;
    presets?: PresetConfig[];
  }>(),
  {
    isLaunching: false,
    presetsCount: 0,
    presets: () => [],
  }
);

const emit = defineEmits<{
  (e: 'save-config', data: ConfigFormPayload): void;
  (e: 'restore-default'): void;
  (e: 'save-as-preset', data: ConfigFormPayload): void;
  (e: 'open-presets'): void;
  (e: 'launch-app', data?: ConfigFormPayload): void;
}>();

const { showToast } = useToast();

const apiKey = ref<string>('');
const providerUrl = ref<string>('');
const customModel = ref<string>('');
const reasoningEffort = ref<string>('');
const modelAliases = ref<ModelAlias[]>([]);
const modelCatalogOverride = ref<boolean>(false);
const modelContextWindow = ref<string>('');
const modelAutoCompactTokenLimit = ref<string>('');
const showKey = ref<boolean>(false);
const isConfigDrawerOpen = ref<boolean>(false);

const openConfigDrawer = () => {
  isConfigDrawerOpen.value = true;
};

const closeConfigDrawer = () => {
  isConfigDrawerOpen.value = false;
};

// 同步外部配置
watch(
  () => props.config,
  (newVal) => {
    apiKey.value = newVal.key;
    providerUrl.value = isDefaultStation(newVal.provider_url)
      ? DEFAULT_STATION_URL
      : newVal.provider_url;
    customModel.value = newVal.model || '';
    reasoningEffort.value = newVal.model_reasoning_effort || '';
    modelAliases.value = migrateLegacyDisplayName(
      newVal.model_aliases,
      newVal.model,
      newVal.model_display_name
    );
    modelCatalogOverride.value = Boolean(newVal.model_catalog_override);
    modelContextWindow.value = formatOptionalPositiveInt(newVal.model_context_window);
    modelAutoCompactTokenLimit.value = formatOptionalPositiveInt(
      newVal.model_auto_compact_token_limit
    );
  },
  { immediate: true, deep: true }
);

const handleProviderInput = () => {
  providerUrl.value = applyStationAlias(providerUrl.value);
};

const handleCopyKey = async () => {
  const key = apiKey.value.trim();
  if (!key) {
    showToast('请先填写 API Key', 'warning');
    return;
  }

  const copied = await copyToClipboard(key);
  showToast(
    copied ? 'API Key 已复制到剪贴板' : '复制失败，请手动复制',
    copied ? 'success' : 'error'
  );
};

const buildConfigPayload = (): ConfigFormPayload | null => {
  const parsedContextWindow = parseContextLimitInput(modelContextWindow.value);
  if (!parsedContextWindow.valid) {
    showToast('上下文窗口必须为大于 0 的整数', 'error');
    return null;
  }
  const parsedAutoCompactLimit = parseContextLimitInput(modelAutoCompactTokenLimit.value);
  if (!parsedAutoCompactLimit.valid) {
    showToast('自动压缩阈值必须为大于 0 的整数', 'error');
    return null;
  }
  if (
    parsedContextWindow.value !== null &&
    parsedAutoCompactLimit.value !== null &&
    parsedAutoCompactLimit.value > parsedContextWindow.value
  ) {
    showToast('自动压缩阈值不能超过上下文窗口', 'error');
    return null;
  }
  return {
    key: apiKey.value,
    providerUrl: providerUrl.value,
    model: customModel.value,
    modelReasoningEffort: reasoningEffort.value,
    modelAliases: cloneModelAliases(modelAliases.value),
    modelCatalogOverride: modelCatalogOverride.value,
    modelContextWindow: parsedContextWindow.value,
    modelAutoCompactTokenLimit: parsedAutoCompactLimit.value,
  };
};

const handleSave = () => {
  const payload = buildConfigPayload();
  if (payload) {
    emit('save-config', payload);
  }
};

const handleRestore = () => {
  emit('restore-default');
};

const handleLaunch = () => {
  const payload = buildConfigPayload();
  if (payload) {
    emit('launch-app', payload);
  }
};

const handleSaveAsPreset = () => {
  const payload = buildConfigPayload();
  if (payload) {
    emit('save-as-preset', payload);
  }
};

const isDirty = computed(() => {
  const parsedContextWindow = parseContextLimitInput(modelContextWindow.value);
  const parsedAutoCompactLimit = parseContextLimitInput(modelAutoCompactTokenLimit.value);
  if (!parsedContextWindow.valid || !parsedAutoCompactLimit.valid) {
    return true;
  }
  return isConfigDirty(
    {
      key: apiKey.value,
      providerUrl: providerUrl.value,
      model: customModel.value,
      modelReasoningEffort: reasoningEffort.value,
      modelAliases: cloneModelAliases(modelAliases.value),
      modelCatalogOverride: modelCatalogOverride.value,
      modelContextWindow: parsedContextWindow.value,
      modelAutoCompactTokenLimit: parsedAutoCompactLimit.value,
    },
    props.config
  );
});

const matchingPreset = computed(() => {
  const currentKey = apiKey.value.trim();
  if (!currentKey || !providerUrl.value.trim() || !props.presets?.length) return null;

  const parsedContextWindow = parseContextLimitInput(modelContextWindow.value);
  const parsedAutoCompactLimit = parseContextLimitInput(modelAutoCompactTokenLimit.value);
  if (parsedContextWindow.valid && parsedAutoCompactLimit.valid) {
    const exact = props.presets.find((p) =>
      isPresetContentEqual(p, {
        key: apiKey.value,
        providerUrl: providerUrl.value,
        model: customModel.value,
        modelReasoningEffort: reasoningEffort.value,
        modelAliases: modelAliases.value,
        modelCatalogOverride: modelCatalogOverride.value,
        modelContextWindow: parsedContextWindow.value,
        modelAutoCompactTokenLimit: parsedAutoCompactLimit.value,
      })
    );
    if (exact) return exact;
  }

  return (
    props.presets.find((p) => matchesPresetIdentity(p, currentKey, providerUrl.value)) || null
  );
});

const isSaved = computed(() => {
  if (props.presets && props.presets.length > 0) {
    return Boolean(matchingPreset.value);
  }
  return Boolean(props.activePresetName);
});

const isPresetModified = computed(() => {
  if (!matchingPreset.value) return false;
  const parsedContextWindow = parseContextLimitInput(modelContextWindow.value);
  const parsedAutoCompactLimit = parseContextLimitInput(modelAutoCompactTokenLimit.value);
  if (!parsedContextWindow.valid || !parsedAutoCompactLimit.valid) {
    return true;
  }
  return !isPresetContentEqual(matchingPreset.value, {
    key: apiKey.value,
    providerUrl: providerUrl.value,
    model: customModel.value,
    modelReasoningEffort: reasoningEffort.value,
    modelAliases: modelAliases.value,
    modelCatalogOverride: modelCatalogOverride.value,
    modelContextWindow: parsedContextWindow.value,
    modelAutoCompactTokenLimit: parsedAutoCompactLimit.value,
  });
});
</script>

<template>
  <section class="card config-card">
    <!-- 面板头部：标题、配置徽章与操作入口 -->
    <ConfigCardHeader
      :active-preset-name="activePresetName"
      :is-saved="isSaved"
      :is-modified="isPresetModified"
      @open-presets="emit('open-presets')"
      @save-as-preset="handleSaveAsPreset"
    />

    <!-- 表单主体 -->
    <form class="config-form" @submit.prevent="handleSave">
      <div class="form-fields">
        <div class="input-group">
          <label for="provider-url">模型提供商 (Base URL)</label>
          <input
            id="provider-url"
            v-model="providerUrl"
            type="text"
            :placeholder="`输入地址或 '${DEFAULT_STATION_NAME}' 自动填充`"
            required
            autocomplete="off"
            @input="handleProviderInput"
          />
        </div>

        <div class="input-group">
          <label for="api-key">API Key</label>
          <div class="password-wrapper">
            <input
              id="api-key"
              v-model="apiKey"
              :type="showKey ? 'text' : 'password'"
              placeholder="输入 Bearer Token / API Key"
              required
              autocomplete="off"
            />
            <div class="key-actions">
              <button
                type="button"
                class="icon-button btn-copy-key"
                title="复制 API Key"
                aria-label="复制 API Key"
                @click="handleCopyKey"
              >
                <Copy :size="14" :stroke-width="1.75" />
              </button>
              <button
                type="button"
                class="icon-button btn-toggle-key"
                :class="{ active: showKey }"
                :title="showKey ? '隐藏 API Key' : '显示 API Key'"
                :aria-label="showKey ? '隐藏 API Key' : '显示 API Key'"
                :aria-pressed="showKey"
                @click="showKey = !showKey"
              >
                <EyeOff v-if="showKey" :size="15" :stroke-width="1.75" />
                <Eye v-else :size="15" :stroke-width="1.75" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- 操作按钮栏 -->
      <ConfigCardActions
        :is-loading="isLoading"
        :is-launching="isLaunching"
        :is-dirty="isDirty"
        @launch="handleLaunch"
        @open-drawer="openConfigDrawer"
        @restore="handleRestore"
      />
    </form>

    <!-- 底部向上弹出 80% 高度更多配置抽屉 -->
    <ConfigDrawer
      :visible="isConfigDrawerOpen"
      v-model="customModel"
      v-model:reasoning-effort="reasoningEffort"
      v-model:model-aliases="modelAliases"
      v-model:model-catalog-override="modelCatalogOverride"
      v-model:model-context-window="modelContextWindow"
      v-model:model-auto-compact-token-limit="modelAutoCompactTokenLimit"
      :api-key="apiKey"
      :provider-url="providerUrl"
      :is-dirty="isDirty"
      @close="closeConfigDrawer"
    />
  </section>
</template>

<style lang="scss" scoped>
@use '../styles/variables' as *;
@use '../styles/mixins' as *;

.config-card {
  @include surface-panel;
  padding: 14px $space-4;
  display: flex;
  flex-direction: column;
  gap: 12px;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.config-form {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 12px;
  flex: 1;
  min-height: 0;
}

.form-fields {
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.input-group {
  display: flex;
  flex-direction: column;
  gap: 5px;

  label {
    font-size: $font-size-sm;
    font-weight: 500;
    line-height: 1.3;
    color: $ink-secondary;
    width: fit-content;
  }

  > input[type='text'] {
    @include input-base;
    height: 35px;
    padding: 0 11px;
    font-family: $font-family-mono;
    font-size: $font-size-sm;

    &::placeholder {
      font-family: $font-family-base;
      font-size: $font-size-sm;
    }
  }
}

.password-wrapper {
  position: relative;
  width: 100%;

  input {
    @include input-base;
    height: 35px;
    padding: 0 60px 0 11px;
    font-family: $font-family-mono;
    font-size: $font-size-sm;

    &::placeholder {
      font-family: $font-family-base;
      font-size: $font-size-sm;
    }
  }
}

.key-actions {
  position: absolute;
  right: 4px;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  align-items: center;
  gap: 2px;
}

.icon-button {
  @include button-ghost;
  width: 26px;
  height: 26px;
  padding: 0;
  border-radius: $radius-xs;
  color: $ink-tertiary;
  flex-shrink: 0;

  &:hover:not(:disabled) {
    color: $ink-primary;
    background-color: rgba(255, 255, 255, 0.06);
  }

  &.active {
    color: $accent;
  }
}
</style>
