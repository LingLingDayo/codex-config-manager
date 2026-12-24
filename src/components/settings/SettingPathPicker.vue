<script setup lang="ts">
import { FolderOpen, X } from '@lucide/vue';

const props = withDefaults(
  defineProps<{
    modelValue: string;
    detectedPath?: string | null;
    disabled?: boolean;
    isPicking?: boolean;
    id?: string;
    ariaLabel?: string;
  }>(),
  {
    detectedPath: null,
    disabled: false,
    isPicking: false,
  }
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void;
  (e: 'pick'): void;
}>();

const handleInput = (event: Event) => {
  const val = (event.target as HTMLInputElement).value;
  emit('update:modelValue', val);
};

const handleClear = () => {
  if (props.disabled) return;
  emit('update:modelValue', '');
};
</script>

<template>
  <div class="setting-path-picker" :class="{ disabled }">
    <div class="picker-input-row">
      <div class="input-wrapper">
        <input
          :id="id"
          type="text"
          :value="modelValue"
          placeholder="留空则自动识别系统安装路径"
          :disabled="disabled"
          :aria-label="ariaLabel || 'Codex 安装路径'"
          class="path-input"
          autocomplete="off"
          @input="handleInput"
        />
        <button
          v-if="modelValue && !disabled"
          type="button"
          class="btn-clear-path"
          title="清空并恢复自动识别"
          aria-label="清空并恢复自动识别"
          @click="handleClear"
        >
          <X :size="13" :stroke-width="1.75" />
        </button>
      </div>

      <button
        type="button"
        class="btn-browse"
        :disabled="disabled || isPicking"
        title="打开文件选择器"
        @click="emit('pick')"
      >
        <FolderOpen :size="13" :stroke-width="1.75" />
        <span>{{ isPicking ? '选择中...' : '浏览' }}</span>
      </button>
    </div>

    <div class="path-status-bar">
      <template v-if="!modelValue">
        <span class="status-dot" :class="{ found: Boolean(detectedPath) }" aria-hidden="true"></span>
        <span class="status-mode">自动识别</span>
        <span v-if="detectedPath" class="status-detected" :title="detectedPath">
          {{ detectedPath }}
        </span>
        <span v-else class="status-hint">启动时自动检索系统默认安装位置</span>
      </template>
      <template v-else>
        <span class="status-dot custom" aria-hidden="true"></span>
        <span class="status-mode custom">自定义路径</span>
        <span class="status-hint" :title="modelValue">优先使用指定可执行文件</span>
      </template>
    </div>
  </div>
</template>

<style lang="scss" scoped>
@use '../../styles/variables' as *;
@use '../../styles/mixins' as *;

.setting-path-picker {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 100%;

  &.disabled {
    opacity: 0.55;
    pointer-events: none;
  }
}

.picker-input-row {
  display: flex;
  gap: $space-2;
  align-items: center;
}

.input-wrapper {
  position: relative;
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
}

.path-input {
  @include input-base;
  height: 32px;
  padding: 0 30px 0 10px;
  font-family: $font-family-mono;
  font-size: $font-size-sm;
}

.btn-clear-path {
  @include button-ghost;
  position: absolute;
  right: 4px;
  top: 50%;
  transform: translateY(-50%);
  width: 22px;
  height: 22px;
  padding: 0;
  color: $ink-tertiary;
  border-radius: $radius-xs;

  &:hover:not(:disabled) {
    color: $ink-primary;
  }
}

.btn-browse {
  @include button-secondary;
  flex-shrink: 0;
  height: 32px;
  padding: 0 11px;
  font-size: $font-size-sm;
}

.path-status-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: $font-size-xs;
  line-height: 1.35;
}

.status-dot {
  width: 5px;
  height: 5px;
  border-radius: $radius-pill;
  background-color: $ink-tertiary;
  flex-shrink: 0;

  &.found {
    background-color: $status-success;
  }

  &.custom {
    background-color: $accent;
  }
}

.status-mode {
  flex-shrink: 0;
  font-weight: 500;
  color: $ink-secondary;

  &.custom {
    color: $accent;
  }
}

.status-detected {
  min-width: 0;
  color: $ink-tertiary;
  font-family: $font-family-mono;
  font-size: $font-size-2xs;
  @include text-ellipsis;
}

.status-hint {
  min-width: 0;
  color: $ink-tertiary;
  @include text-ellipsis;
}
</style>
