<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, useId, nextTick } from 'vue';
import { Check, ChevronDown, X } from '@lucide/vue';

export interface SelectOptionItem {
  label: string;
  value: string;
  description?: string;
}

const props = withDefaults(
  defineProps<{
    modelValue: string;
    options: Array<string | SelectOptionItem>;
    placeholder?: string;
    disabled?: boolean;
    clearable?: boolean;
    allowCustom?: boolean;
    title?: string;
    id?: string;
    ariaLabel?: string;
    inputmode?: 'text' | 'numeric' | 'decimal';
    digitsOnly?: boolean;
  }>(),
  {
    placeholder: '请选择或输入',
    disabled: false,
    clearable: true,
    allowCustom: true,
    digitsOnly: false,
  }
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void;
  (e: 'change', value: string): void;
  (e: 'blur', event: FocusEvent): void;
}>();

const listboxId = `setting-select-list-${useId()}`;
const containerRef = ref<HTMLElement | null>(null);
const inputRef = ref<HTMLInputElement | null>(null);
const dropdownRef = ref<HTMLElement | null>(null);
const isOpen = ref<boolean>(false);
const activeIndex = ref<number>(-1);

const normalizedOptions = computed<SelectOptionItem[]>(() => {
  return props.options.map((opt) => {
    if (typeof opt === 'string') {
      return { label: opt, value: opt };
    }
    return opt;
  });
});

const isOptionSelected = (item: SelectOptionItem): boolean => {
  return props.modelValue.trim() === item.value.trim();
};

const activeOptionId = computed<string | undefined>(() => {
  if (!isOpen.value || activeIndex.value < 0) return undefined;
  return `${listboxId}-opt-${activeIndex.value}`;
});

const syncActiveIndexToValue = () => {
  const idx = normalizedOptions.value.findIndex((item) => isOptionSelected(item));
  activeIndex.value = idx >= 0 ? idx : normalizedOptions.value.length > 0 ? 0 : -1;
};

const scrollActiveOptionIntoView = async () => {
  await nextTick();
  if (!dropdownRef.value || activeIndex.value < 0) return;
  const activeEl = dropdownRef.value.querySelectorAll<HTMLElement>('.dropdown-item')[
    activeIndex.value
  ];
  activeEl?.scrollIntoView?.({ block: 'nearest' });
};

const openDropdown = () => {
  if (props.disabled) return;
  isOpen.value = true;
  syncActiveIndexToValue();
  inputRef.value?.focus();
  void scrollActiveOptionIntoView();
};

const closeDropdown = () => {
  isOpen.value = false;
  activeIndex.value = -1;
};

const toggleDropdown = () => {
  if (props.disabled) return;
  if (isOpen.value) {
    closeDropdown();
  } else {
    openDropdown();
  }
};

// 只读模式下允许点击触发区域展开，可输入模式下点击保留纯输入态
const handleTriggerClick = () => {
  if (props.disabled) return;
  if (!props.allowCustom) {
    toggleDropdown();
  }
};

const selectOption = (item: SelectOptionItem) => {
  emit('update:modelValue', item.value);
  emit('change', item.value);
  closeDropdown();
};

const handleInput = (event: Event) => {
  const inputEl = event.target as HTMLInputElement;
  const raw = inputEl.value;
  const val = props.digitsOnly ? raw.replace(/\D+/g, '') : raw;
  if (props.digitsOnly && inputEl.value !== val) {
    inputEl.value = val;
  }
  emit('update:modelValue', val);
  emit('change', val);
};

const handleClear = (event: MouseEvent) => {
  event.stopPropagation();
  if (props.disabled) return;
  emit('update:modelValue', '');
  emit('change', '');
  inputRef.value?.focus();
};

const handleKeyDown = (e: KeyboardEvent) => {
  if (props.disabled) return;
  const count = normalizedOptions.value.length;

  if (e.key === 'Escape') {
    if (isOpen.value) {
      e.preventDefault();
      e.stopPropagation();
      closeDropdown();
    }
    return;
  }

  if (e.key === 'ArrowDown') {
    e.preventDefault();
    if (!isOpen.value) {
      openDropdown();
      return;
    }
    if (count > 0) {
      activeIndex.value = activeIndex.value < count - 1 ? activeIndex.value + 1 : 0;
      void scrollActiveOptionIntoView();
    }
    return;
  }

  if (e.key === 'ArrowUp') {
    e.preventDefault();
    if (!isOpen.value) {
      openDropdown();
      return;
    }
    if (count > 0) {
      activeIndex.value = activeIndex.value > 0 ? activeIndex.value - 1 : count - 1;
      void scrollActiveOptionIntoView();
    }
    return;
  }

  if (e.key === 'Enter') {
    if (isOpen.value && activeIndex.value >= 0 && activeIndex.value < count) {
      e.preventDefault();
      e.stopPropagation();
      selectOption(normalizedOptions.value[activeIndex.value]);
      return;
    }
    closeDropdown();
  }
};

const handleClickOutside = (event: MouseEvent) => {
  if (containerRef.value && !containerRef.value.contains(event.target as Node)) {
    closeDropdown();
  }
};

watch(
  () => normalizedOptions.value.length,
  (len) => {
    if (activeIndex.value >= len) {
      activeIndex.value = len - 1;
    }
  }
);

onMounted(() => {
  window.addEventListener('pointerdown', handleClickOutside);
});

onUnmounted(() => {
  window.removeEventListener('pointerdown', handleClickOutside);
});
</script>

<template>
  <div
    ref="containerRef"
    class="setting-select"
    :class="{ disabled, 'is-open': isOpen }"
    @keydown="handleKeyDown"
  >
    <div class="select-trigger" :title="title" @click="handleTriggerClick">
      <input
        :id="id"
        ref="inputRef"
        :value="modelValue"
        type="text"
        role="combobox"
        :aria-expanded="isOpen"
        aria-autocomplete="list"
        :aria-controls="isOpen ? listboxId : undefined"
        :aria-activedescendant="activeOptionId"
        :aria-label="ariaLabel"
        :placeholder="placeholder"
        :disabled="disabled"
        :readonly="!allowCustom"
        :title="title"
        :inputmode="inputmode"
        class="select-input"
        autocomplete="off"
        @input="handleInput"
        @blur="emit('blur', $event)"
      />

      <div class="actions-wrapper">
        <button
          v-if="clearable && modelValue && !disabled"
          type="button"
          class="btn-icon btn-clear"
          title="清空"
          aria-label="清空"
          @click="handleClear"
        >
          <X :size="13" :stroke-width="1.75" />
        </button>

        <button
          type="button"
          class="btn-icon btn-arrow"
          :class="{ rotated: isOpen }"
          :title="isOpen ? '收起选项' : '展开选项'"
          :aria-label="isOpen ? '收起选项' : '展开选项'"
          :aria-expanded="isOpen"
          tabindex="-1"
          @click.stop="toggleDropdown"
        >
          <ChevronDown :size="14" :stroke-width="1.75" />
        </button>
      </div>
    </div>

    <Transition name="select-dropdown">
      <div v-if="isOpen && !disabled" ref="dropdownRef" class="select-dropdown-menu">
        <ul :id="listboxId" class="dropdown-list" role="listbox">
          <li
            v-for="(item, idx) in normalizedOptions"
            :id="`${listboxId}-opt-${idx}`"
            :key="item.value"
            role="option"
            :aria-selected="isOptionSelected(item)"
            class="dropdown-item"
            :class="{
              active: isOptionSelected(item),
              'is-highlighted': idx === activeIndex,
            }"
            @mouseenter="activeIndex = idx"
            @click.stop="selectOption(item)"
          >
            <div class="item-text">
              <span class="item-label">{{ item.label }}</span>
              <span v-if="item.description" class="item-desc">{{ item.description }}</span>
            </div>
            <Check
              v-if="isOptionSelected(item)"
              :size="13"
              :stroke-width="2.25"
              class="check-icon"
              aria-hidden="true"
            />
          </li>
          <li v-if="normalizedOptions.length === 0" class="empty-tip" role="presentation">
            暂无预设选项，可直接输入
          </li>
        </ul>
      </div>
    </Transition>
  </div>
</template>

<style lang="scss" scoped>
@use '../../styles/variables' as *;
@use '../../styles/mixins' as *;

.setting-select {
  position: relative;
  width: 100%;

  &.disabled {
    opacity: 0.55;
    pointer-events: none;
  }
}

.select-trigger {
  position: relative;
  display: flex;
  align-items: center;
  width: 100%;
}

.select-input {
  @include input-base;
  height: 32px;
  padding: 0 50px 0 10px;
  font-size: $font-size-sm;
  font-family: $font-family-mono;
  width: 100%;
  cursor: text;

  &[readonly] {
    cursor: pointer;
  }
}

.actions-wrapper {
  position: absolute;
  right: 4px;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  align-items: center;
  gap: 2px;
}

.btn-icon {
  @include button-ghost;
  width: 22px;
  height: 22px;
  padding: 0;
  color: $ink-tertiary;
  border-radius: $radius-xs;

  &:hover:not(:disabled) {
    color: $ink-primary;
  }
}

.btn-arrow {
  svg {
    transition: transform $duration-fast $ease-out;
  }

  &.rotated {
    color: $accent;

    svg {
      transform: rotate(180deg);
    }
  }
}

.select-dropdown-menu {
  @include surface-overlay;
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  z-index: $z-popover;
  max-height: 176px;
  overflow-y: auto;
  @include custom-scrollbar;
  padding: 4px;
}

.dropdown-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.dropdown-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: $space-2;
  padding: 6px 8px;
  border-radius: $radius-xs;
  cursor: pointer;
  transition:
    background-color $duration-fast $ease-out,
    color $duration-fast $ease-out;

  &:hover,
  &.is-highlighted {
    background-color: $surface-hover;
  }

  &.active {
    background-color: $accent-soft;

    .item-label {
      color: $accent;
      font-weight: 600;
    }

    &.is-highlighted {
      background-color: rgba(48, 184, 189, 0.16);
    }
  }
}

.item-text {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.item-label {
  font-size: $font-size-sm;
  font-family: $font-family-mono;
  color: $ink-primary;
  line-height: 1.3;
}

.item-desc {
  font-size: $font-size-xs;
  color: $ink-secondary;
  line-height: 1.3;
}

.check-icon {
  color: $accent;
  flex-shrink: 0;
}

.empty-tip {
  padding: 10px 8px;
  text-align: center;
  font-size: $font-size-xs;
  color: $ink-tertiary;
}

.select-dropdown-enter-active,
.select-dropdown-leave-active {
  transition:
    opacity $duration-fast $ease-out,
    transform $duration-fast $ease-out;
}

.select-dropdown-enter-from,
.select-dropdown-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
</style>
