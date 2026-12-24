<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue';
import { Plus, X } from '@lucide/vue';
import type { CodexConfig, PresetConfig } from '../types/config';
import { useSettings } from '../composables/useSettings';
import { isPresetActive as matchPresetActive } from '../utils/preset';
import { usePresetDragReorder } from '../composables/usePresetDragReorder';
import PresetListItem from './preset/PresetListItem.vue';
import PresetListEmpty from './preset/PresetListEmpty.vue';

const props = defineProps<{
  visible: boolean;
  presets: PresetConfig[];
  currentConfig: CodexConfig;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'select-preset', preset: PresetConfig): void;
  (e: 'apply-preset', preset: PresetConfig): void;
  (e: 'edit-preset', preset: PresetConfig): void;
  (e: 'delete-preset', preset: PresetConfig): void;
  (e: 'add-preset'): void;
  (e: 'reorder-presets', fromIndex: number, toIndex: number): void;
}>();

const { settings } = useSettings();
const presetListRef = ref<HTMLElement | null>(null);

const {
  draggedIndex,
  dragOverIndex,
  isDragging,
  onPointerDown,
  onListClickCapture,
  cancelDrag,
  cleanup,
} = usePresetDragReorder({
  getPresetsCount: () => props.presets.length,
  getListElement: () => presetListRef.value,
  onReorder: (from, to) => emit('reorder-presets', from, to),
});

const isPresetActive = (preset: PresetConfig): boolean => {
  return matchPresetActive(preset, props.currentConfig, {
    compareAliases: Boolean(settings.value.use_model_catalog_override),
  });
};

const handleKeyDown = (e: KeyboardEvent) => {
  if (e.key !== 'Escape' || !props.visible || e.defaultPrevented) return;
  if (isDragging.value) {
    e.preventDefault();
    cancelDrag();
    return;
  }
  if (
    document.querySelector(
      '.confirm-backdrop, .settings-fullscreen-overlay, .preset-form-backdrop'
    )
  ) {
    return;
  }
  e.preventDefault();
  emit('close');
};

watch(
  () => props.visible,
  (visible) => {
    if (!visible) {
      cleanup();
    }
  }
);

onMounted(() => {
  window.addEventListener('keydown', handleKeyDown);
});

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeyDown);
  cleanup();
});
</script>

<template>
  <div
    v-if="visible"
    class="modal-backdrop preset-list-backdrop"
    @click.self="emit('close')"
  >
    <div
      class="modal-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="preset-list-title"
    >
      <header class="modal-header">
        <div class="title-group">
          <h3 id="preset-list-title">配置列表</h3>
          <span v-if="presets.length > 0" class="preset-count">
            {{ presets.length }}
          </span>
        </div>

        <div class="header-actions">
          <button
            type="button"
            class="btn-add-preset"
            title="新增配置"
            @click="emit('add-preset')"
          >
            <Plus :size="13" :stroke-width="2" />
            <span>新增配置</span>
          </button>
          <button
            type="button"
            class="modal-close-btn"
            title="关闭 (Esc)"
            aria-label="关闭配置列表"
            @click="emit('close')"
          >
            <X :size="15" :stroke-width="1.75" />
          </button>
        </div>
      </header>

      <!-- 配置列表：无框发丝线平铺，支持单击切换、双击关闭、指针拖拽重排 -->
      <div
        v-if="presets.length > 0"
        ref="presetListRef"
        class="preset-list"
        :class="{ 'is-reordering': isDragging }"
        role="list"
        @click.capture="onListClickCapture"
        @dblclick.capture="onListClickCapture"
      >
        <PresetListItem
          v-for="(preset, index) in presets"
          :key="preset.id"
          :preset="preset"
          :is-active="isPresetActive(preset)"
          :draggable="presets.length > 1"
          :is-dragging="draggedIndex === index"
          :is-drag-over="dragOverIndex === index"
          :is-any-dragging="isDragging"
          @select="emit('select-preset', $event)"
          @apply="emit('apply-preset', $event)"
          @edit="emit('edit-preset', $event)"
          @delete="emit('delete-preset', $event)"
          @pointerdown="onPointerDown($event, index)"
        />
      </div>

      <!-- 空状态 -->
      <PresetListEmpty v-else @add-preset="emit('add-preset')" />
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
  z-index: $z-modal-list;
  padding: $space-3;
  animation: fadeIn $duration-fast $ease-out forwards;
}

.modal-dialog {
  width: 100%;
  max-width: 452px;
  max-height: calc(100vh - 24px);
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
  height: 44px;
  padding: 0 $space-4;
  border-bottom: 1px solid $line-subtle;
  flex-shrink: 0;
}

.title-group {
  display: flex;
  align-items: baseline;
  gap: $space-2;

  h3 {
    margin: 0;
    font-size: $font-size-lg;
    font-weight: 600;
    color: $ink-primary;
    letter-spacing: -0.01em;
  }
}

.preset-count {
  font-size: $font-size-xs;
  font-family: $font-family-mono;
  font-variant-numeric: tabular-nums;
  color: $ink-tertiary;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.btn-add-preset {
  @include button-secondary;
  height: 26px;
  padding: 0 9px;
  font-size: $font-size-xs;
}

.modal-close-btn {
  @include button-ghost;
  width: 26px;
  height: 26px;
  padding: 0;
}

.preset-list {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  @include custom-scrollbar;

  &.is-reordering {
    cursor: grabbing;
    user-select: none;

    :deep(.preset-item *) {
      pointer-events: none;
    }
  }
}
</style>
