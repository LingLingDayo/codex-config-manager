<script setup lang="ts">
import { Layers, Plus } from '@lucide/vue';

const emit = defineEmits<{
  (e: 'add-preset'): void;
}>();
</script>

<template>
  <div class="empty-state">
    <Layers :size="24" :stroke-width="1.5" class="empty-icon" aria-hidden="true" />
    <p class="empty-title">暂无保存的配置</p>
    <p class="empty-desc">添加常用中转站地址与 Key，随时一键切换</p>
    <button
      type="button"
      class="btn-add-empty"
      @click="emit('add-preset')"
    >
      <Plus :size="13" :stroke-width="2" />
      <span>添加第一个配置</span>
    </button>
  </div>
</template>

<style lang="scss" scoped>
@use '../../styles/variables' as *;
@use '../../styles/mixins' as *;

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 28px $space-4;
  text-align: center;
  gap: 6px;
  flex: 1;
  min-height: 0;

  .empty-icon {
    color: $ink-tertiary;
    margin-bottom: 4px;
    opacity: 0.75;
  }

  .empty-title {
    margin: 0;
    font-size: $font-size-md;
    font-weight: 500;
    color: $ink-primary;
  }

  .empty-desc {
    margin: 0 0 8px;
    font-size: $font-size-xs;
    color: $ink-secondary;
    line-height: 1.45;
  }

  .btn-add-empty {
    @include button-secondary;
    height: 30px;
    padding: 0 12px;
    font-size: $font-size-sm;
  }
}
</style>
