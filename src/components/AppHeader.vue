<script setup lang="ts">
import { Settings } from '@lucide/vue';

defineProps<{
  isEnabled: boolean;
  version?: string;
}>();

const emit = defineEmits<{
  (e: 'open-settings'): void;
  (e: 'open-github'): void;
}>();
</script>

<template>
  <header class="app-header">
    <div class="title-brand-wrapper">
      <div class="logo-frame">
        <img src="../assets/logo_minimal.png" alt="Codex 图标" class="app-logo" />
      </div>
      <div class="title-group">
        <div class="title-row">
          <h1>Codex 配置助手</h1>
          <span
            v-if="version"
            class="app-version"
            :title="`当前版本: ${version} (点击前往 GitHub)`"
            role="button"
            tabindex="0"
            @click="emit('open-github')"
            @keydown.enter="emit('open-github')"
            @keydown.space.prevent="emit('open-github')"
          >{{ version }}</span>
        </div>
        <p class="subtitle">多模型与中转预设，即时切换</p>
      </div>
    </div>

    <!-- 头部右侧状态与系统设置入口 -->
    <div class="header-right-actions">
      <div
        class="status-indicator"
        :class="{ active: isEnabled, inactive: !isEnabled }"
        :title="isEnabled ? '中转 API 接口已启用' : '当前未启用中转 API'"
      >
        <span class="status-dot" aria-hidden="true"></span>
        <span class="status-text">{{ isEnabled ? 'API 已启用' : '未启用' }}</span>
      </div>

      <button
        type="button"
        class="btn-header-settings"
        title="系统设置"
        aria-label="系统设置"
        @click="emit('open-settings')"
      >
        <Settings :size="15" :stroke-width="1.75" />
      </button>
    </div>
  </header>
</template>

<style lang="scss" scoped>
@use '../styles/variables' as *;
@use '../styles/mixins' as *;

.app-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 1px solid $line-subtle;
  padding-bottom: 10px;
  flex-shrink: 0;
  gap: $space-3;
}

.title-brand-wrapper {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.logo-frame {
  width: 28px;
  height: 28px;
  border-radius: $radius-sm;
  border: 1px solid $line-default;
  overflow: hidden;
  flex-shrink: 0;
  background-color: $surface-panel;
  display: flex;
  align-items: center;
  justify-content: center;
}

.app-logo {
  width: 100%;
  height: 100%;
  object-fit: cover;
  filter: saturate(0.75) brightness(0.95);
}

.title-group {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.title-row {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;

  h1 {
    font-size: $font-size-xl;
    font-weight: 600;
    line-height: 1.25;
    letter-spacing: -0.02em;
    color: $ink-primary;
    white-space: nowrap;
  }
}

.app-version {
  font-size: $font-size-2xs;
  line-height: 1;
  font-family: $font-family-mono;
  color: $ink-tertiary;
  letter-spacing: 0.02em;
  flex-shrink: 0;
  cursor: pointer;
  border-radius: $radius-xs;
  padding: 2px 4px;
  margin: -2px -4px;
  border: 1px solid transparent;
  transition:
    color $duration-fast $ease-out,
    background-color $duration-fast $ease-out,
    border-color $duration-fast $ease-out,
    box-shadow $duration-fast $ease-out;

  &:hover {
    color: $ink-primary;
    background-color: rgba(255, 255, 255, 0.06);
  }

  @include focus-ring;
}

.subtitle {
  font-size: $font-size-xs;
  line-height: 1.3;
  color: $ink-tertiary;
  @include text-ellipsis;
}

.header-right-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.status-indicator {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 8px;
  gap: 5px;
  border-radius: $radius-pill;
  background-color: $surface-panel;
  border: 1px solid $line-default;
  font-size: $font-size-xs;
  font-weight: 500;
  line-height: 1;
  color: $ink-secondary;
  white-space: nowrap;

  .status-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background-color: $ink-disabled;
    flex-shrink: 0;
  }

  &.active {
    color: $ink-primary;

    .status-dot {
      background-color: $status-success;
    }
  }

  &.inactive {
    color: $ink-secondary;

    .status-dot {
      background-color: $ink-disabled;
    }
  }
}

.btn-header-settings {
  @include button-ghost;
  width: 28px;
  height: 28px;
  padding: 0;
  border-radius: $radius-sm;
  color: $ink-secondary;
  flex-shrink: 0;

  &:hover:not(:disabled) {
    background-color: $surface-hover;
    border-color: $line-default;
    color: $ink-primary;
  }

  &:active:not(:disabled) {
    background-color: $surface-active;
  }
}
</style>
