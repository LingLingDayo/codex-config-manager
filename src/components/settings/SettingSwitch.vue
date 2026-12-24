<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    modelValue: boolean;
    disabled?: boolean;
    ariaLabel?: string;
    id?: string;
  }>(),
  {
    disabled: false,
    ariaLabel: '开关切换',
  }
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
  (e: 'change', value: boolean): void;
}>();

const toggle = () => {
  if (props.disabled) return;
  const next = !props.modelValue;
  emit('update:modelValue', next);
  emit('change', next);
};
</script>

<template>
  <button
    :id="id"
    type="button"
    role="switch"
    :aria-checked="modelValue"
    :aria-label="ariaLabel"
    :disabled="disabled"
    class="setting-switch"
    :class="{ active: modelValue, disabled }"
    @click="toggle"
  >
    <span class="switch-thumb" aria-hidden="true"></span>
  </button>
</template>

<style lang="scss" scoped>
@use '../../styles/variables' as *;
@use '../../styles/mixins' as *;

.setting-switch {
  position: relative;
  width: 36px;
  height: 20px;
  border-radius: $radius-pill;
  background-color: $surface-hover;
  border: 1px solid $line-strong;
  cursor: pointer;
  outline: none;
  padding: 0;
  flex-shrink: 0;
  transition:
    background-color $duration-fast $ease-out,
    border-color $duration-fast $ease-out,
    box-shadow $duration-fast $ease-out;
  user-select: none;

  @include focus-ring;

  &:hover:not(:disabled) {
    border-color: rgba(255, 255, 255, 0.24);

    .switch-thumb {
      background-color: $ink-primary;
    }
  }

  &.active {
    background-color: $accent-solid;
    border-color: transparent;

    &:hover:not(:disabled) {
      background-color: $accent-solid-hover;
    }

    .switch-thumb {
      transform: translateX(16px);
      background-color: #ffffff;
    }
  }

  &.disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.switch-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: $radius-pill;
  background-color: $ink-secondary;
  transition:
    transform $duration-base $ease-out,
    background-color $duration-fast $ease-out;
}
</style>
