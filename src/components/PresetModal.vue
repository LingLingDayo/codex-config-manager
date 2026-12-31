<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue';
import { ChevronRight, Eye, EyeOff, X } from '@lucide/vue';
import type { ModelAlias, PresetFormData } from '../types/config';
import { cloneModelAliases, migrateLegacyDisplayName } from '../utils/modelAliases';
import { useSettings } from '../composables/useSettings';
import { useToast } from '../composables/useToast';
import MoreConfigFields from './config/MoreConfigFields.vue';
import { PROVIDER_PRESETS } from '../constants/providers';
import {
  DEFAULT_STATION_NAME,
  DEFAULT_STATION_URL,
  applyStationAlias,
  formatOptionalPositiveInt,
  isDefaultStation,
  parseContextLimitInput,
} from '../utils/format';

const props = defineProps<{
  visible: boolean;
  title: string;
  initialData: PresetFormData | null;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'save', data: PresetFormData): void;
}>();

const { settings } = useSettings();
const { showToast } = useToast();

const formName = ref<string>('');
const formUrl = ref<string>('');
const formKey = ref<string>('');
const formModel = ref<string>('');
const formReasoningEffort = ref<string>('');
const formAliases = ref<ModelAlias[]>([]);
const formModelCatalogOverride = ref<boolean>(false);
const formContextWindow = ref<string>('');
const formAutoCompactTokenLimit = ref<string>('');
const isMoreExpanded = ref<boolean>(false);
const showKey = ref<boolean>(false);
const validationError = ref<string>('');

const modalDialogRef = ref<HTMLElement | null>(null);
const nameInputRef = ref<HTMLInputElement | null>(null);
const urlInputRef = ref<HTMLInputElement | null>(null);
const keyInputRef = ref<HTMLInputElement | null>(null);

const presetChips = PROVIDER_PRESETS;

const isChipActive = (chipUrl: string) => {
  if (chipUrl === DEFAULT_STATION_URL) {
    return isDefaultStation(formUrl.value);
  }
  return formUrl.value === chipUrl;
};

const hasConfiguredMore = computed(() => {
  return Boolean(
    formModel.value.trim() ||
      formReasoningEffort.value.trim() ||
      formModelCatalogOverride.value ||
      formContextWindow.value.trim() ||
      formAutoCompactTokenLimit.value.trim() ||
      formAliases.value.some((item) => item.slug.trim() || item.display_name.trim())
  );
});

watch(
  () => props.visible,
  async (newVal) => {
    if (newVal) {
      if (props.initialData) {
        formName.value = props.initialData.name;
        formUrl.value = isDefaultStation(props.initialData.provider_url)
          ? DEFAULT_STATION_URL
          : props.initialData.provider_url;
        formKey.value = props.initialData.key;
        formModel.value = props.initialData.model || '';
        formReasoningEffort.value = props.initialData.model_reasoning_effort || '';
        formAliases.value = migrateLegacyDisplayName(
          props.initialData.model_aliases,
          props.initialData.model,
          props.initialData.model_display_name
        );
        formModelCatalogOverride.value = Boolean(props.initialData.model_catalog_override);
        formContextWindow.value = formatOptionalPositiveInt(
          props.initialData.model_context_window
        );
        formAutoCompactTokenLimit.value = formatOptionalPositiveInt(
          props.initialData.model_auto_compact_token_limit
        );
      } else {
        formName.value = '';
        formUrl.value = '';
        formKey.value = '';
        formModel.value = '';
        formReasoningEffort.value = '';
        formAliases.value = [];
        formModelCatalogOverride.value = false;
        formContextWindow.value = '';
        formAutoCompactTokenLimit.value = '';
      }
      showKey.value = false;
      isMoreExpanded.value = false;
      validationError.value = '';
      await nextTick();
      if (props.visible) {
        nameInputRef.value?.focus();
      }
    }
  },
  { immediate: true }
);

const clearValidationError = () => {
  if (validationError.value) {
    validationError.value = '';
  }
};

const handleChipClick = (url: string) => {
  formUrl.value = url;
  clearValidationError();
};

const handleUrlInput = () => {
  formUrl.value = applyStationAlias(formUrl.value);
  clearValidationError();
};

const handleClose = () => {
  emit('close');
};

const handleSubmit = () => {
  const trimmedName = formName.value.trim();
  const trimmedUrl = formUrl.value.trim();
  const trimmedKey = formKey.value.trim();

  if (!trimmedName) {
    validationError.value = '请输入配置名称';
    nameInputRef.value?.focus();
    return;
  }
  if (!trimmedUrl) {
    validationError.value = '请输入模型提供商地址';
    urlInputRef.value?.focus();
    return;
  }
  if (!trimmedKey) {
    validationError.value = '请输入 API Key';
    keyInputRef.value?.focus();
    return;
  }

  const parsedContextWindow = parseContextLimitInput(formContextWindow.value);
  if (!parsedContextWindow.valid) {
    validationError.value = '上下文窗口必须为大于 0 的整数';
    showToast(validationError.value, 'error');
    return;
  }
  const parsedAutoCompactLimit = parseContextLimitInput(formAutoCompactTokenLimit.value);
  if (!parsedAutoCompactLimit.valid) {
    validationError.value = '自动压缩阈值必须为大于 0 的整数';
    showToast(validationError.value, 'error');
    return;
  }
  if (
    parsedContextWindow.value !== null &&
    parsedAutoCompactLimit.value !== null &&
    parsedAutoCompactLimit.value > parsedContextWindow.value
  ) {
    validationError.value = '自动压缩阈值不能超过上下文窗口';
    showToast(validationError.value, 'error');
    return;
  }

  validationError.value = '';
  emit('save', {
    id: props.initialData?.id,
    name: trimmedName,
    provider_url: trimmedUrl,
    key: trimmedKey,
    model: formModel.value.trim(),
    model_reasoning_effort: formReasoningEffort.value.trim(),
    model_aliases: cloneModelAliases(formAliases.value),
    model_catalog_override: formModelCatalogOverride.value,
    model_context_window: parsedContextWindow.value,
    model_auto_compact_token_limit: parsedAutoCompactLimit.value,
  });
};

const handleKeyDown = (e: KeyboardEvent) => {
  if (e.key !== 'Escape' || !props.visible || e.defaultPrevented) return;
  if (document.querySelector('.confirm-backdrop, .settings-fullscreen-overlay')) {
    return;
  }
  const hasExpandedPopover = Boolean(
    modalDialogRef.value?.querySelector(
      '[role="combobox"][aria-expanded="true"], .model-select.is-open, .setting-select.is-open'
    )
  );
  if (hasExpandedPopover) return;
  e.preventDefault();
  handleClose();
};

onMounted(() => {
  window.addEventListener('keydown', handleKeyDown);
});

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeyDown);
});
</script>

<template>
  <div
    v-if="visible"
    class="modal-backdrop preset-form-backdrop"
    @click.self="handleClose"
  >
    <div
      ref="modalDialogRef"
      class="modal-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="preset-modal-title"
    >
      <header class="modal-header">
        <h3 id="preset-modal-title">{{ title }}</h3>
        <button
          type="button"
          class="modal-close-btn"
          title="关闭 (Esc)"
          aria-label="关闭"
          @click="handleClose"
        >
          <X :size="15" :stroke-width="1.75" />
        </button>
      </header>

      <form class="modal-form" @submit.prevent="handleSubmit">
        <div class="modal-body">
          <div class="input-group">
            <label for="modal-preset-name">
              配置名称 <span class="required" aria-hidden="true">*</span>
            </label>
            <input
              id="modal-preset-name"
              ref="nameInputRef"
              v-model="formName"
              type="text"
              :placeholder="`例如：${DEFAULT_STATION_NAME} 主力、个人备用`"
              required
              autocomplete="off"
              @input="clearValidationError"
            />
          </div>

          <div class="input-group">
            <label for="modal-preset-url">
              模型提供商 <span class="required" aria-hidden="true">*</span>
            </label>
            <div v-if="settings.show_provider_presets !== false" class="preset-chips">
              <button
                v-for="chip in presetChips"
                :key="chip.label"
                type="button"
                class="chip"
                :class="{ active: isChipActive(chip.url) }"
                :aria-pressed="isChipActive(chip.url)"
                @click="handleChipClick(chip.url)"
              >
                {{ chip.label }}
              </button>
            </div>
            <input
              id="modal-preset-url"
              ref="urlInputRef"
              v-model="formUrl"
              type="text"
              :placeholder="`${DEFAULT_STATION_URL}（或输入 ${DEFAULT_STATION_NAME}）`"
              required
              autocomplete="off"
              @input="handleUrlInput"
            />
          </div>

          <div class="input-group">
            <label for="modal-preset-key">
              API Key <span class="required" aria-hidden="true">*</span>
            </label>
            <div class="password-wrapper">
              <input
                id="modal-preset-key"
                ref="keyInputRef"
                v-model="formKey"
                :type="showKey ? 'text' : 'password'"
                placeholder="sk-..."
                required
                autocomplete="off"
                @input="clearValidationError"
              />
              <button
                type="button"
                class="icon-button"
                :class="{ active: showKey }"
                :title="showKey ? '隐藏 API Key' : '显示 API Key'"
                :aria-label="showKey ? '隐藏 API Key' : '显示 API Key'"
                :aria-pressed="showKey"
                @click="showKey = !showKey"
              >
                <EyeOff v-if="showKey" :size="14" :stroke-width="1.75" />
                <Eye v-else :size="14" :stroke-width="1.75" />
              </button>
            </div>
          </div>

          <p v-if="validationError" class="validation-error" role="alert">
            {{ validationError }}
          </p>

          <div class="more-config-divider">
            <button
              type="button"
              class="more-config-toggle"
              :class="{ active: isMoreExpanded }"
              :aria-expanded="isMoreExpanded"
              @click="isMoreExpanded = !isMoreExpanded"
            >
              <span class="toggle-content">
                <ChevronRight
                  :size="14"
                  :stroke-width="2"
                  class="chevron-icon"
                  :class="{ rotated: isMoreExpanded }"
                  aria-hidden="true"
                />
                <span class="toggle-label">更多配置</span>
                <span class="toggle-hint">可选</span>
              </span>
              <span v-if="hasConfiguredMore" class="configured-badge">已配置</span>
            </button>
          </div>

          <Transition name="expand">
            <div v-if="isMoreExpanded" class="more-config-fields">
              <MoreConfigFields
                v-model:model="formModel"
                v-model:reasoning-effort="formReasoningEffort"
                v-model:model-aliases="formAliases"
                v-model:model-catalog-override="formModelCatalogOverride"
                v-model:model-context-window="formContextWindow"
                v-model:model-auto-compact-token-limit="formAutoCompactTokenLimit"
                :api-key="formKey"
                :provider-url="formUrl"
                id-prefix="modal-preset"
                @update:model-context-window="clearValidationError"
                @update:model-auto-compact-token-limit="clearValidationError"
              />
            </div>
          </Transition>
        </div>

        <footer class="modal-actions">
          <button type="button" class="btn btn-secondary" @click="handleClose">
            取消
          </button>
          <button type="submit" class="btn btn-primary">
            保存配置
          </button>
        </footer>
      </form>
    </div>
  </div>
</template>

<style lang="scss" scoped>
@use '../styles/variables' as *;
@use '../styles/mixins' as *;
@use '../styles/animations' as *;

.modal-backdrop {
  position: fixed;
  inset: 0;
  background-color: $backdrop-scrim;
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: $z-modal-form;
  padding: $space-2;
  animation: fadeIn $duration-fast $ease-out forwards;
}

.modal-dialog {
  width: 100%;
  max-width: 440px;
  max-height: calc(100vh - 16px);
  background-color: $surface-modal;
  border-radius: $radius-lg;
  box-shadow: $shadow-modal;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  animation: scaleIn $duration-base $ease-out forwards;
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  height: 38px;
  padding: 0 $space-4;
  border-bottom: 1px solid $line-subtle;
  flex-shrink: 0;

  h3 {
    margin: 0;
    font-size: $font-size-lg;
    font-weight: 600;
    color: $ink-primary;
    letter-spacing: -0.01em;
  }
}

.modal-close-btn {
  @include button-ghost;
  width: 26px;
  height: 26px;
  padding: 0;
}

.modal-form {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.modal-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 9px $space-4;
  display: flex;
  flex-direction: column;
  gap: 7px;
  @include custom-scrollbar;
}

.input-group {
  display: flex;
  flex-direction: column;
  gap: 3px;

  label {
    font-size: $font-size-xs;
    font-weight: 500;
    color: $ink-secondary;
    line-height: 1.3;
    width: fit-content;
  }

  .required {
    color: $status-danger;
    margin-left: 1px;
  }

  > input[type='text'] {
    @include input-base;
    height: 30px;
    padding: 0 10px;
    font-size: $font-size-sm;
  }
}

.preset-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-bottom: 1px;
}

.chip {
  @include button-base;
  height: 20px;
  padding: 0 7px;
  border-radius: $radius-xs;
  background-color: $surface-subtle;
  border-color: $line-default;
  font-size: $font-size-xs;
  font-weight: 500;
  color: $ink-secondary;

  &:hover:not(:disabled) {
    background-color: $surface-hover;
    border-color: $line-strong;
    color: $ink-primary;
  }

  &.active {
    background-color: $accent-soft;
    border-color: $accent-border;
    color: $accent;
  }
}

.password-wrapper {
  position: relative;
  width: 100%;

  input {
    @include input-base;
    height: 30px;
    padding: 0 34px 0 10px;
    font-size: $font-size-sm;
    font-family: $font-family-mono;
  }
}

.icon-button {
  @include button-ghost;
  position: absolute;
  right: 4px;
  top: 50%;
  transform: translateY(-50%);
  width: 24px;
  height: 24px;
  padding: 0;
  color: $ink-tertiary;
  border-radius: $radius-xs;

  &:hover:not(:disabled) {
    color: $ink-primary;
  }

  &.active {
    color: $accent;
  }
}

.validation-error {
  margin: 0;
  font-size: $font-size-xs;
  color: $status-danger;
  line-height: 1.4;
}

.more-config-divider {
  border-top: 1px solid $line-subtle;
  padding-top: 5px;
}

.more-config-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  background: transparent;
  border: none;
  border-radius: $radius-xs;
  padding: 2px;
  color: $ink-secondary;
  cursor: pointer;
  outline: none;
  transition: color $duration-fast $ease-out;
  @include focus-ring;

  &:hover,
  &.active {
    color: $ink-primary;
  }
}

.toggle-content {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: $font-size-sm;
  font-weight: 500;
}

.chevron-icon {
  color: $ink-tertiary;
  transition:
    transform $duration-fast $ease-out,
    color $duration-fast $ease-out;

  &.rotated {
    transform: rotate(90deg);
    color: $accent;
  }
}

.toggle-hint {
  font-size: $font-size-xs;
  font-weight: 400;
  color: $ink-tertiary;
}

.configured-badge {
  font-size: $font-size-xs;
  color: $accent;
  font-weight: 500;
}

.more-config-fields {
  display: flex;
  flex-direction: column;
  gap: $space-2;
  padding-top: 2px;
}

.expand-enter-active,
.expand-leave-active {
  transition:
    opacity $duration-fast $ease-out,
    transform $duration-fast $ease-out;
}

.expand-enter-from,
.expand-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: $space-2;
  padding: 8px $space-4;
  border-top: 1px solid $line-subtle;
  flex-shrink: 0;
}

.btn {
  height: 28px;
  padding: 0 13px;
  font-size: $font-size-sm;
}

.btn-primary {
  @include button-primary-cta;
}

.btn-secondary {
  @include button-secondary;
}
</style>
