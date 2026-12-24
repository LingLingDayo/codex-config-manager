<script setup lang="ts">
import { Check, Loader2, Play, RotateCcw, SlidersHorizontal } from '@lucide/vue';

withDefaults(
  defineProps<{
    isLoading?: boolean;
    isLaunching?: boolean;
    isDirty?: boolean;
  }>(),
  {
    isLoading: false,
    isLaunching: false,
    isDirty: false,
  }
);

const emit = defineEmits<{
  (e: 'launch'): void;
  (e: 'open-drawer'): void;
  (e: 'restore'): void;
}>();
</script>

<template>
  <div class="actions">
    <!-- 1. 保存配置（次级实心行动，存在未保存变更时显示克制圆点提示） -->
    <button
      type="submit"
      class="btn btn-primary"
      :class="{ 'is-dirty': isDirty && !isLoading }"
      :disabled="isLoading"
      :title="isDirty ? '存在未保存的更改，点击保存当前配置' : '保存当前配置'"
    >
      <Loader2 v-if="isLoading" :size="14" :stroke-width="2" class="spin" />
      <Check v-else :size="14" :stroke-width="2" />
      <span>{{ isLoading ? '保存中...' : '保存配置' }}</span>
      <span v-if="isDirty && !isLoading" class="dirty-dot" aria-label="有未保存更改"></span>
    </button>

    <!-- 2. 启动 Codex（主视口唯一高对比主行动 CTA） -->
    <button
      type="button"
      class="btn btn-launch"
      :disabled="isLoading || isLaunching"
      title="保存当前配置并启动 Codex/ChatGPT"
      @click="emit('launch')"
    >
      <Loader2 v-if="isLaunching" :size="13" :stroke-width="2" class="spin" />
      <Play v-else :size="12" :stroke-width="2" fill="currentColor" />
      <span class="launch-text">{{ isLaunching ? '重启中...' : '启动 Codex' }}</span>
    </button>

    <!-- 3. 更多配置抽屉入口（纯图标） -->
    <button
      type="button"
      class="btn btn-secondary btn-icon btn-more"
      title="更多配置"
      aria-label="更多配置"
      :disabled="isLoading"
      @click="emit('open-drawer')"
    >
      <SlidersHorizontal :size="15" :stroke-width="1.75" />
    </button>

    <!-- 4. 恢复默认配置（纯图标） -->
    <button
      type="button"
      class="btn btn-secondary btn-icon btn-restore"
      title="恢复默认配置（清除中转配置，恢复后将变成使用账号登录）"
      aria-label="恢复默认配置（清除中转配置，恢复后将变成使用账号登录）"
      :disabled="isLoading"
      @click="emit('restore')"
    >
      <RotateCcw :size="15" :stroke-width="1.75" />
    </button>
  </div>
</template>

<style lang="scss" scoped>
@use '../../styles/variables' as *;
@use '../../styles/mixins' as *;
@use '../../styles/animations' as *;

.actions {
  display: flex;
  align-items: center;
  gap: $space-2;
  padding-top: 2px;
  flex-shrink: 0;
}

.btn {
  height: 36px;
  padding: 0 12px;
  font-size: $font-size-sm;

  svg {
    flex-shrink: 0;
  }
}

.btn-primary {
  @include button-secondary;
  height: 36px;
  flex: 1;
  font-weight: 500;

  &.is-dirty {
    border-color: $accent-border;
  }
}

.dirty-dot {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background-color: $accent;
  flex-shrink: 0;
}

.btn-launch {
  @include button-primary-cta;
  height: 36px;
  flex: 1;

  &:disabled {
    opacity: 0.56;
    cursor: wait;
  }
}

.btn-secondary {
  @include button-secondary;
  color: $ink-secondary;

  &:hover:not(:disabled) {
    color: $ink-primary;
  }
}

.btn-icon {
  flex: 0 0 36px;
  width: 36px;
  height: 36px;
  padding: 0;
  color: $ink-secondary;

  &:hover:not(:disabled) {
    color: $ink-primary;
  }
}

.btn-restore {
  &:hover:not(:disabled) {
    color: $status-warning;
    border-color: $status-warning-border;
    background-color: $status-warning-soft;
  }
}

.spin {
  animation: spin 0.8s linear infinite;
}
</style>
