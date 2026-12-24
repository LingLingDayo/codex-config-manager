<script setup lang="ts">
import { Pencil, Trash2 } from '@lucide/vue';
import type { PresetConfig } from '../../types/config';
import { normalizeUrl } from '../../utils/format';

const props = withDefaults(
  defineProps<{
    preset: PresetConfig;
    isActive: boolean;
    draggable?: boolean;
    isDragging?: boolean;
    isDragOver?: boolean;
    isAnyDragging?: boolean;
  }>(),
  {
    draggable: false,
    isDragging: false,
    isDragOver: false,
    isAnyDragging: false,
  }
);

const emit = defineEmits<{
  (e: 'select', preset: PresetConfig): void;
  (e: 'apply', preset: PresetConfig): void;
  (e: 'edit', preset: PresetConfig): void;
  (e: 'delete', preset: PresetConfig): void;
}>();

const handleRowClick = () => {
  if (props.isDragging || props.isAnyDragging) {
    return;
  }
  emit('select', props.preset);
};

const handleRowDblClick = () => {
  if (props.isDragging || props.isAnyDragging) {
    return;
  }
  emit('apply', props.preset);
};
</script>

<template>
  <div
    role="listitem"
    tabindex="0"
    class="preset-item"
    :class="{
      'is-active': isActive,
      'is-draggable': draggable,
      'is-dragging': isDragging,
      'is-drag-over': isDragOver,
    }"
    :aria-current="isActive ? 'true' : undefined"
    :title="isActive ? '当前正在生效，双击重新应用并关闭' : '单击切换配置，双击应用并关闭'"
    draggable="false"
    :data-draggable="draggable ? 'true' : 'false'"
    @click="handleRowClick"
    @dblclick="handleRowDblClick"
    @keydown.enter.self="handleRowClick"
    @keydown.space.prevent.self="handleRowClick"
  >
    <!-- 左侧基本信息（保持非 button 结构，确保整行指针拖拽不被子按钮拦截） -->
    <div class="preset-info">
      <div class="preset-title-row">
        <span
          class="status-indicator-dot"
          :class="{ active: isActive }"
          aria-hidden="true"
        ></span>
        <span class="preset-name">{{ preset.name }}</span>
      </div>
      <span class="preset-url" :title="preset.provider_url">
        {{ normalizeUrl(preset.provider_url) || '默认 URL' }}
      </span>
    </div>

    <!-- 右侧操作按钮 -->
    <div class="preset-actions" @click.stop @dblclick.stop @mousedown.stop @pointerdown.stop>
      <button
        type="button"
        class="btn-action-icon"
        title="编辑配置"
        :aria-label="`编辑配置 ${preset.name}`"
        @click.stop="emit('edit', preset)"
      >
        <Pencil :size="13" :stroke-width="1.75" />
      </button>

      <button
        type="button"
        class="btn-action-icon btn-delete"
        title="删除配置"
        :aria-label="`删除配置 ${preset.name}`"
        @click.stop="emit('delete', preset)"
      >
        <Trash2 :size="13" :stroke-width="1.75" />
      </button>
    </div>
  </div>
</template>

<style lang="scss" scoped>
@use '../../styles/variables' as *;
@use '../../styles/mixins' as *;

.preset-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: $space-2;
  padding: 8px $space-4;
  cursor: pointer;
  position: relative;
  user-select: none;
  outline: none;
  @include hairline-row;
  transition:
    background-color $duration-fast $ease-out,
    box-shadow $duration-fast $ease-out,
    opacity $duration-fast $ease-out;

  &:focus-visible {
    box-shadow: inset 0 0 0 1px $line-focus;
    background-color: $surface-hover;
  }

  &:hover {
    background-color: $surface-hover;
  }

  &.is-draggable {
    touch-action: none;
  }

  &.is-dragging {
    opacity: 0.42;
    background-color: $surface-subtle;
    box-shadow: inset 0 0 0 1px $accent-border;
    cursor: grabbing;

    * {
      pointer-events: none;
    }
  }

  &.is-drag-over {
    background-color: $accent-soft;
    box-shadow: inset 0 2px 0 $accent;
  }

  &.is-active {
    background-color: $accent-soft;
    box-shadow: inset 2px 0 0 $accent;

    &:hover {
      background-color: rgba(48, 184, 189, 0.14);
    }

    &.is-drag-over {
      box-shadow:
        inset 2px 0 0 $accent,
        inset 0 2px 0 $accent;
    }
  }
}

.preset-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.preset-title-row {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.status-indicator-dot {
  width: 5px;
  height: 5px;
  border-radius: $radius-pill;
  background-color: $ink-tertiary;
  opacity: 0.55;
  flex-shrink: 0;

  &.active {
    background-color: $status-success;
    opacity: 1;
  }
}

.preset-name {
  font-size: $font-size-md;
  font-weight: 500;
  color: $ink-primary;
  @include text-ellipsis;
}

.preset-url {
  font-size: $font-size-xs;
  color: $ink-secondary;
  font-family: $font-family-mono;
  padding-left: 12px;
  @include text-ellipsis;
}

.preset-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.btn-action-icon {
  @include button-ghost;
  width: 26px;
  height: 26px;
  padding: 0;
  color: $ink-tertiary;

  &:hover:not(:disabled) {
    color: $ink-primary;
  }

  &.btn-delete:hover:not(:disabled) {
    background-color: $status-danger-soft;
    color: $status-danger;
  }
}
</style>
