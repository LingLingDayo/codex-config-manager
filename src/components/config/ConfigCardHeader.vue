<script setup lang="ts">
import { computed } from 'vue';
import { PanelLeft, Star } from '@lucide/vue';

const props = withDefaults(
  defineProps<{
    activePresetName?: string;
    isSaved?: boolean;
    isModified?: boolean;
  }>(),
  {
    isSaved: false,
    isModified: false,
  }
);

const emit = defineEmits<{
  (e: 'open-presets'): void;
  (e: 'save-as-preset'): void;
}>();

const saveActionText = computed(() => {
  return props.isSaved && props.isModified ? '更新配置' : '收藏配置';
});

const shouldShowSaveButton = computed(() => {
  if (props.isSaved && !props.isModified) {
    return false;
  }
  return true;
});

const saveActionTitle = computed(() => {
  if (props.isSaved) {
    return props.isModified
      ? '当前配置与已保存项不一致，点击可更新配置'
      : '当前配置已在配置列表中，点击可编辑';
  }
  return '将当前填写的配置收藏到配置列表';
});
</script>

<template>
  <div class="card-header">
    <div class="card-title-group">
      <h2>当前生效配置</h2>

      <span
        v-if="activePresetName"
        class="active-preset-tag"
        :title="`当前匹配配置: ${activePresetName}`"
      >
        <span class="active-preset-dot" aria-hidden="true"></span>
        <span class="active-preset-name">{{ activePresetName }}</span>
      </span>
    </div>

    <div class="header-actions">
      <button
        v-if="shouldShowSaveButton"
        type="button"
        class="btn-text-action"
        :class="{ 'is-saved': isSaved, 'is-modified': isSaved && isModified }"
        :aria-label="saveActionTitle"
        :title="saveActionTitle"
        @click="emit('save-as-preset')"
      >
        <Star
          :size="13"
          :stroke-width="1.75"
          :fill="isSaved ? 'currentColor' : 'none'"
          class="action-icon"
          :class="{ 'star-saved': isSaved }"
        />
        <span>{{ saveActionText }}</span>
      </button>

      <button
        type="button"
        class="btn-header-preset"
        aria-label="打开配置列表"
        title="点击打开配置列表"
        @click="emit('open-presets')"
      >
        <PanelLeft :size="13" :stroke-width="1.75" />
        <span>配置列表</span>
      </button>
    </div>
  </div>
</template>

<style lang="scss" scoped>
@use '../../styles/variables' as *;
@use '../../styles/mixins' as *;

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: nowrap;
  gap: $space-2;
  border-bottom: 1px solid $line-subtle;
  padding-bottom: 10px;
  flex-shrink: 0;
}

.card-title-group {
  display: flex;
  align-items: center;
  gap: $space-2;
  min-width: 0;
  flex: 1;

  h2 {
    font-size: $font-size-lg;
    font-weight: 600;
    line-height: 1.3;
    color: $ink-primary;
    letter-spacing: -0.01em;
    white-space: nowrap;
    flex-shrink: 0;
  }
}

.active-preset-tag {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 20px;
  padding: 0 7px;
  border-radius: $radius-pill;
  background-color: $surface-subtle;
  border: 1px solid $line-default;
  color: $ink-secondary;
  font-size: $font-size-xs;
  font-weight: 500;
  min-width: 0;
  max-width: 148px;

  .active-preset-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background-color: $accent;
    flex-shrink: 0;
  }

  .active-preset-name {
    @include text-ellipsis;
  }
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.btn-text-action {
  @include button-ghost;
  height: 26px;
  padding: 0 8px;
  gap: 4px;
  font-size: $font-size-xs;
  font-weight: 500;
  color: $ink-secondary;

  .action-icon {
    flex-shrink: 0;
  }

  &.is-saved {
    color: $ink-primary;

    .star-saved {
      color: $status-warning;
    }

    &:hover:not(:disabled) {
      background-color: $status-warning-soft;
      color: $ink-primary;
    }
  }
}

.btn-header-preset {
  @include button-secondary;
  height: 26px;
  padding: 0 9px;
  gap: 5px;
  font-size: $font-size-xs;
  font-weight: 500;
  color: $ink-secondary;

  &:hover:not(:disabled) {
    color: $ink-primary;
  }
}
</style>
