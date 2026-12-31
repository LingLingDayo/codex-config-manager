<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { X } from '@lucide/vue';
import MoreConfigFields from './config/MoreConfigFields.vue';
import type { ModelAlias } from '../types/config';

const props = withDefaults(
  defineProps<{
    visible: boolean;
    modelValue: string;
    reasoningEffort?: string;
    modelAliases?: ModelAlias[];
    modelContextWindow?: string;
    modelAutoCompactTokenLimit?: string;
    apiKey?: string;
    providerUrl?: string;
    modelCatalogOverride?: boolean;
    isDirty?: boolean;
  }>(),
  {
    reasoningEffort: '',
    modelAliases: () => [],
    modelContextWindow: '',
    modelAutoCompactTokenLimit: '',
    apiKey: '',
    providerUrl: '',
    modelCatalogOverride: false,
    isDirty: false,
  }
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void;
  (e: 'update:reasoningEffort', value: string): void;
  (e: 'update:modelAliases', value: ModelAlias[]): void;
  (e: 'update:modelCatalogOverride', value: boolean): void;
  (e: 'update:modelContextWindow', value: string): void;
  (e: 'update:modelAutoCompactTokenLimit', value: string): void;
  (e: 'close'): void;
}>();

const drawerPanelRef = ref<HTMLElement | null>(null);

const handleKeyDown = (e: KeyboardEvent) => {
  if (e.key !== 'Escape' || !props.visible || e.defaultPrevented) return;
  // 若抽屉内存在展开的下拉浮层，交由其先行收起，避免误关整个抽屉
  const hasExpandedPopover = Boolean(
    drawerPanelRef.value?.querySelector(
      '[aria-expanded="true"], .model-select.is-open, .setting-select.is-open'
    )
  );
  if (hasExpandedPopover) return;
  e.stopPropagation();
  emit('close');
};

onMounted(() => {
  window.addEventListener('keydown', handleKeyDown);
});

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeyDown);
});
</script>

<template>
  <Teleport to="body">
    <Transition name="drawer">
      <div v-if="visible" class="drawer-backdrop" @click.self="emit('close')">
        <div
          ref="drawerPanelRef"
          class="drawer-panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby="config-drawer-title"
        >
          <div class="drawer-grab-bar" aria-hidden="true"></div>

          <header class="drawer-header">
            <div class="drawer-title-group">
              <h3 id="config-drawer-title">更多配置</h3>
              <span v-if="isDirty" class="drawer-dirty-hint">未保存，关闭后请点击「保存配置」</span>
              <span v-else class="drawer-subtitle">针对当前中转配置</span>
            </div>

            <button
              type="button"
              class="btn-drawer-close"
              title="关闭 (Esc)"
              aria-label="关闭更多配置抽屉"
              @click="emit('close')"
            >
              <X :size="15" :stroke-width="1.75" />
            </button>
          </header>

          <!-- 抽屉配置项主体：无框平铺复用统一的更多配置表单组件 -->
          <div class="drawer-content">
            <MoreConfigFields
              :model="modelValue"
              :reasoning-effort="reasoningEffort"
              :model-aliases="modelAliases"
              :model-context-window="modelContextWindow"
              :model-auto-compact-token-limit="modelAutoCompactTokenLimit"
              :api-key="apiKey"
              :provider-url="providerUrl"
              :model-catalog-override="modelCatalogOverride"
              @update:model="emit('update:modelValue', $event)"
              @update:reasoning-effort="emit('update:reasoningEffort', $event)"
              @update:model-aliases="emit('update:modelAliases', $event)"
              @update:model-catalog-override="emit('update:modelCatalogOverride', $event)"
              @update:model-context-window="emit('update:modelContextWindow', $event)"
              @update:model-auto-compact-token-limit="emit('update:modelAutoCompactTokenLimit', $event)"
              @enter="emit('close')"
            />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style lang="scss" scoped>
@use '../styles/variables' as *;
@use '../styles/mixins' as *;

.drawer-enter-active,
.drawer-leave-active {
  transition: opacity $duration-panel $ease-out;

  .drawer-panel {
    transition: transform $duration-panel $ease-drawer;
  }
}

.drawer-enter-from,
.drawer-leave-to {
  opacity: 0;

  .drawer-panel {
    transform: translateY(100%);
  }
}

.drawer-backdrop {
  position: fixed;
  inset: 0;
  background-color: $backdrop-scrim;
  z-index: $z-drawer;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

.drawer-panel {
  position: relative;
  width: 100%;
  height: 80%;
  background-color: $surface-panel;
  border-top-left-radius: $radius-lg;
  border-top-right-radius: $radius-lg;
  border-top: 1px solid $line-strong;
  box-shadow: $shadow-drawer;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.drawer-grab-bar {
  width: 32px;
  height: 3px;
  border-radius: $radius-pill;
  background-color: rgba(255, 255, 255, 0.14);
  margin: 5px auto 2px;
  flex-shrink: 0;
}

.drawer-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: $space-2;
  padding: 2px $space-4 6px;
  border-bottom: 1px solid $line-subtle;
  flex-shrink: 0;
}

.drawer-title-group {
  display: flex;
  align-items: baseline;
  gap: $space-2;
  min-width: 0;

  h3 {
    font-size: $font-size-lg;
    font-weight: 600;
    color: $ink-primary;
    letter-spacing: -0.01em;
    white-space: nowrap;
  }
}

.drawer-subtitle {
  font-size: $font-size-xs;
  color: $ink-tertiary;
  @include text-ellipsis;
}

.drawer-dirty-hint {
  font-size: $font-size-xs;
  color: $accent;
  @include text-ellipsis;
}

.btn-drawer-close {
  @include button-ghost;
  width: 26px;
  height: 26px;
  padding: 0;
  border-radius: $radius-sm;
  color: $ink-secondary;
  flex-shrink: 0;
}

.drawer-content {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 8px $space-4 8px;
  @include custom-scrollbar;
}
</style>
