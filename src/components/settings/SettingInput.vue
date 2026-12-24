<script setup lang="ts">
import { X } from '@lucide/vue';

const props = withDefaults(
  defineProps<{
    modelValue: string;
    placeholder?: string;
    type?: string;
    disabled?: boolean;
    clearable?: boolean;
    id?: string;
    title?: string;
    ariaLabel?: string;
    inputmode?: 'text' | 'numeric' | 'decimal';
    digitsOnly?: boolean;
    max?: number | null;
  }>(),
  {
    placeholder: '',
    type: 'text',
    disabled: false,
    clearable: true,
    digitsOnly: false,
    max: null,
  }
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void;
  (e: 'change', value: string): void;
  (e: 'blur', event: FocusEvent): void;
}>();

const handleInput = (event: Event) => {
  const inputEl = event.target as HTMLInputElement;
  const raw = inputEl.value;
  let val = props.digitsOnly ? raw.replace(/\D+/g, '') : raw;
  if (props.digitsOnly && props.max && props.max > 0 && val !== '') {
    const parsed = Number(val);
    if (Number.isSafeInteger(parsed) && parsed > props.max) {
      val = String(props.max);
    }
  }
  if (inputEl.value !== val) {
    inputEl.value = val;
  }
  emit('update:modelValue', val);
  emit('change', val);
};

const handleClear = () => {
  if (props.disabled) return;
  emit('update:modelValue', '');
  emit('change', '');
};
</script>

<template>
  <div class="setting-input-wrapper" :class="{ disabled }">
    <input
      :id="id"
      :type="type"
      :value="modelValue"
      :placeholder="placeholder"
      :disabled="disabled"
      :title="title"
      :aria-label="ariaLabel"
      :inputmode="inputmode"
      class="setting-input"
      autocomplete="off"
      @input="handleInput"
      @blur="emit('blur', $event)"
    />
    <button
      v-if="clearable && modelValue && !disabled"
      type="button"
      class="btn-clear"
      title="清空"
      aria-label="清空"
      @click="handleClear"
    >
      <X :size="13" :stroke-width="1.75" />
    </button>
  </div>
</template>

<style lang="scss" scoped>
@use '../../styles/variables' as *;
@use '../../styles/mixins' as *;

.setting-input-wrapper {
  position: relative;
  display: flex;
  align-items: center;
  width: 100%;

  &.disabled {
    opacity: 0.55;
    pointer-events: none;
  }
}

.setting-input {
  @include input-base;
  height: 32px;
  padding: 0 30px 0 10px;
  font-size: $font-size-sm;
  font-family: $font-family-mono;
}

.btn-clear {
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
</style>
