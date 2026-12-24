<script setup lang="ts">
withDefaults(
  defineProps<{
    label: string;
    description?: string;
    direction?: 'horizontal' | 'vertical';
    required?: boolean;
    span?: 1 | 2 | '1' | '2';
    title?: string;
    labelFor?: string;
  }>(),
  {
    direction: 'horizontal',
    required: false,
    span: 2,
  }
);
</script>

<template>
  <div class="setting-item" :class="[direction, `col-span-${span}`]">
    <div class="item-info">
      <div class="item-label-wrap" :title="title">
        <label v-if="labelFor" :for="labelFor" class="item-label is-clickable">
          {{ label }}
        </label>
        <span v-else class="item-label">{{ label }}</span>
        <span v-if="required" class="required-mark">*</span>
      </div>
      <p v-if="description" class="item-desc">{{ description }}</p>
    </div>
    <div class="item-control">
      <slot />
    </div>
  </div>
</template>

<style lang="scss" scoped>
@use '../../styles/variables' as *;

.setting-item {
  display: flex;
  justify-content: space-between;
  gap: $space-3;
  box-sizing: border-box;

  &.col-span-1 {
    grid-column: span 1;
    min-width: 0;
  }

  &.col-span-2 {
    grid-column: span 2;
    min-width: 0;
  }

  &.horizontal {
    flex-direction: row;
    align-items: center;
    gap: $space-4;

    .item-info {
      flex: 1;
      min-width: 0;
    }

    .item-control {
      flex-shrink: 0;
      display: flex;
      align-items: center;
    }
  }

  &.vertical {
    flex-direction: column;
    align-items: stretch;
    gap: 6px;

    .item-control {
      width: 100%;
    }
  }
}

.item-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.item-label-wrap {
  display: flex;
  align-items: center;
  gap: $space-1;
  width: fit-content;

  &[title]:not([title='']) {
    cursor: help;

    .item-label:not(.is-clickable) {
      cursor: help;
    }
  }
}

.item-label {
  font-size: $font-size-sm;
  font-weight: 500;
  color: $ink-primary;
  line-height: 1.4;

  &.is-clickable {
    cursor: pointer;
  }
}

.required-mark {
  color: $status-danger;
  font-size: $font-size-sm;
  line-height: 1;
}

.item-desc {
  margin: 0;
  font-size: $font-size-xs;
  color: $ink-secondary;
  line-height: 1.48;
}
</style>
