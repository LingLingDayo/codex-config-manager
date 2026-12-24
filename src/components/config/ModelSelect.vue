<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from 'vue';
import { Check, ChevronDown, Loader2, RefreshCw, X } from '@lucide/vue';
import { useToast } from '../../composables/useToast';
import { fetchProviderModels } from '../../utils/modelFetcher';

const props = withDefaults(
  defineProps<{
    modelValue: string;
    apiKey?: string;
    providerUrl?: string;
    placeholder?: string;
    disabled?: boolean;
    clearable?: boolean;
    id?: string;
    title?: string;
    seedModels?: string[];
  }>(),
  {
    modelValue: '',
    apiKey: '',
    providerUrl: '',
    placeholder: '例如: gpt-6.3-astra 或下拉选择',
    disabled: false,
    clearable: true,
    seedModels: () => [],
  }
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void;
  (e: 'change', value: string): void;
  (e: 'blur', event: FocusEvent): void;
  (e: 'enter'): void;
}>();

const { showToast } = useToast();

const containerRef = ref<HTMLElement | null>(null);
const inputRef = ref<HTMLInputElement | null>(null);
const listRef = ref<HTMLElement | null>(null);
const isOpen = ref<boolean>(false);
const isLoading = ref<boolean>(false);
const highlightedIndex = ref<number>(-1);
let fetchSeq = 0;

// 模型列表缓存机制
const cachedModels = ref<string[]>([]);
const lastFetchedKey = ref<string>('');
const lastFetchedUrl = ref<string>('');
const filterText = ref<string>('');

const listboxId = computed(() => `${props.id || 'model-select'}-listbox`);

// 当 key 或 url 变更时，自动失效过往缓存
watch(
  () => [props.apiKey, props.providerUrl],
  ([newKey, newUrl]) => {
    if (newKey !== lastFetchedKey.value || newUrl !== lastFetchedUrl.value) {
      fetchSeq += 1;
      isLoading.value = false;
      cachedModels.value = [];
      lastFetchedKey.value = '';
      lastFetchedUrl.value = '';
      highlightedIndex.value = -1;
    }
  }
);

watch(
  () => props.seedModels,
  (models) => {
    if (!models?.length) return;
    cachedModels.value = [...models];
    lastFetchedKey.value = props.apiKey?.trim() || lastFetchedKey.value;
    lastFetchedUrl.value = props.providerUrl?.trim() || lastFetchedUrl.value;
  },
  { deep: true }
);

// 过滤后的模型列表：若用户在下拉打开期间输入，支持即时模糊筛选
const filteredModels = computed<string[]>(() => {
  const query = filterText.value.trim().toLowerCase();
  if (!query) {
    return cachedModels.value;
  }
  return cachedModels.value.filter((m) => m.toLowerCase().includes(query));
});

const activeOptionId = computed(() => {
  if (!isOpen.value || highlightedIndex.value < 0) return undefined;
  return `${listboxId.value}-option-${highlightedIndex.value}`;
});

const scrollHighlightedIntoView = async () => {
  await nextTick();
  const activeEl = listRef.value?.querySelector<HTMLElement>('.dropdown-item.is-highlighted');
  activeEl?.scrollIntoView?.({ block: 'nearest' });
};

// 核心请求逻辑
const performFetch = async (url: string, key: string, isManualRefresh = false) => {
  const currentSeq = ++fetchSeq;
  isLoading.value = true;
  try {
    const models = await fetchProviderModels(url, key, { forceRefresh: isManualRefresh });
    if (currentSeq !== fetchSeq) return;
    cachedModels.value = models;
    lastFetchedKey.value = key;
    lastFetchedUrl.value = url;
    filterText.value = '';
    highlightedIndex.value = models.length > 0 ? 0 : -1;

    if (models.length === 0) {
      showToast('未获取到可用模型', 'warning');
    } else {
      isOpen.value = true;
      showToast(
        isManualRefresh
          ? `已刷新，共获取到 ${models.length} 个可用模型`
          : `已成功获取 ${models.length} 个可用模型`,
        'success'
      );
    }
  } catch (err: any) {
    if (currentSeq !== fetchSeq) return;
    const errorMsg = err?.message || '获取模型列表失败';
    showToast(errorMsg, 'error');
  } finally {
    if (currentSeq === fetchSeq) {
      isLoading.value = false;
    }
  }
};

// 点击右侧下拉按钮
const handleDropdownClick = async () => {
  if (props.disabled || isLoading.value) return;

  if (isOpen.value) {
    isOpen.value = false;
    return;
  }

  const key = props.apiKey?.trim() || '';
  const url = props.providerUrl?.trim() || '';

  if (!key && !url) {
    showToast('请先配置 API Key 和地址', 'warning');
    return;
  }
  if (!key) {
    showToast('请先配置 API Key', 'warning');
    return;
  }
  if (!url) {
    showToast('请先配置地址', 'warning');
    return;
  }

  if (
    cachedModels.value.length > 0 &&
    lastFetchedKey.value === key &&
    lastFetchedUrl.value === url
  ) {
    filterText.value = '';
    isOpen.value = true;
    const currentIdx = cachedModels.value.findIndex(
      (item) => item.trim() === props.modelValue.trim()
    );
    highlightedIndex.value = currentIdx >= 0 ? currentIdx : 0;
    inputRef.value?.focus();
    void scrollHighlightedIntoView();
    return;
  }

  await performFetch(url, key);
};

// 点击下拉面板内的“刷新”按钮强制重新拉取
const handleRefreshClick = async (event: MouseEvent) => {
  event.stopPropagation();
  const key = props.apiKey?.trim() || '';
  const url = props.providerUrl?.trim() || '';
  if (!key || !url || isLoading.value) return;

  await performFetch(url, key, true);
};

// 选中某个模型选项
const selectModel = (model: string) => {
  emit('update:modelValue', model);
  emit('change', model);
  isOpen.value = false;
  filterText.value = '';
  highlightedIndex.value = -1;
  inputRef.value?.focus();
};

const handleInput = (event: Event) => {
  const val = (event.target as HTMLInputElement).value;
  filterText.value = val;
  highlightedIndex.value = filteredModels.value.length > 0 ? 0 : -1;
  emit('update:modelValue', val);
  emit('change', val);
};

const handleClear = (event: MouseEvent) => {
  event.stopPropagation();
  if (props.disabled) return;
  emit('update:modelValue', '');
  emit('change', '');
  filterText.value = '';
  highlightedIndex.value = -1;
  inputRef.value?.focus();
};

// 键盘快捷键与上下导航
const handleKeyDown = (e: KeyboardEvent) => {
  if (e.key === 'Escape') {
    if (isOpen.value) {
      e.preventDefault();
      e.stopPropagation();
      isOpen.value = false;
    }
    return;
  }

  if (e.key === 'ArrowDown') {
    if (!isOpen.value) {
      void handleDropdownClick();
      e.preventDefault();
      return;
    }
    if (filteredModels.value.length > 0) {
      e.preventDefault();
      highlightedIndex.value = (highlightedIndex.value + 1) % filteredModels.value.length;
      void scrollHighlightedIntoView();
    }
    return;
  }

  if (e.key === 'ArrowUp' && isOpen.value && filteredModels.value.length > 0) {
    e.preventDefault();
    highlightedIndex.value =
      highlightedIndex.value <= 0
        ? filteredModels.value.length - 1
        : highlightedIndex.value - 1;
    void scrollHighlightedIntoView();
    return;
  }

  if (e.key === 'Enter') {
    if (
      isOpen.value &&
      highlightedIndex.value >= 0 &&
      filteredModels.value[highlightedIndex.value]
    ) {
      e.preventDefault();
      selectModel(filteredModels.value[highlightedIndex.value]);
      return;
    }
    if (isOpen.value) {
      isOpen.value = false;
    }
    emit('enter');
  }
};

// 点击外部区域收起下拉菜单
const handleClickOutside = (event: PointerEvent | MouseEvent) => {
  if (containerRef.value && !containerRef.value.contains(event.target as Node)) {
    isOpen.value = false;
  }
};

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
    class="model-select"
    :class="{ disabled, 'is-open': isOpen }"
    @keydown="handleKeyDown"
  >
    <!-- 输入与触发框 -->
    <div class="input-trigger" :title="title">
      <input
        ref="inputRef"
        :id="id"
        :value="modelValue"
        type="text"
        role="combobox"
        aria-autocomplete="list"
        :aria-expanded="isOpen"
        :aria-controls="listboxId"
        :aria-activedescendant="activeOptionId"
        :placeholder="placeholder"
        :disabled="disabled"
        :title="title"
        class="model-select-input"
        :class="{ 'has-clear': clearable && modelValue }"
        autocomplete="off"
        @input="handleInput"
        @blur="emit('blur', $event)"
      />

      <!-- 右侧操作栏（清空与下拉按钮） -->
      <div class="actions-wrapper">
        <button
          v-if="clearable && modelValue && !disabled"
          type="button"
          class="btn-icon btn-clear"
          title="清空模型"
          aria-label="清空模型"
          @click="handleClear"
        >
          <X :size="13" :stroke-width="1.75" />
        </button>

        <button
          type="button"
          class="btn-icon btn-dropdown"
          :class="{ rotated: isOpen && !isLoading, 'is-loading': isLoading }"
          :title="isLoading ? '正在获取模型列表...' : isOpen ? '收起模型列表' : '获取并展开可用模型列表'"
          :aria-label="isLoading ? '正在获取模型列表' : isOpen ? '收起模型列表' : '获取并展开可用模型列表'"
          :aria-expanded="isOpen"
          :disabled="disabled || isLoading"
          @click.stop="handleDropdownClick"
        >
          <Loader2 v-if="isLoading" :size="13" :stroke-width="2" class="spin" />
          <ChevronDown v-else :size="14" :stroke-width="1.75" />
        </button>
      </div>
    </div>

    <!-- 下拉选项菜单 -->
    <Transition name="select-dropdown">
      <div v-if="isOpen && !disabled" class="model-dropdown-menu">
        <div class="dropdown-header">
          <span class="models-count">
            {{
              filteredModels.length === cachedModels.length
                ? `共 ${cachedModels.length} 个模型`
                : `已匹配 ${filteredModels.length} / ${cachedModels.length} 个`
            }}
          </span>
          <button
            type="button"
            class="btn-refresh"
            title="重新拉取最新模型列表"
            aria-label="刷新可用模型列表"
            :disabled="isLoading"
            @click="handleRefreshClick"
          >
            <RefreshCw :size="11" :stroke-width="2" :class="{ spin: isLoading }" />
            <span>刷新</span>
          </button>
        </div>

        <ul :id="listboxId" ref="listRef" class="dropdown-list" role="listbox">
          <li
            v-for="(item, index) in filteredModels"
            :id="`${listboxId}-option-${index}`"
            :key="item"
            role="option"
            :aria-selected="modelValue.trim() === item.trim()"
            class="dropdown-item"
            :class="{
              active: modelValue.trim() === item.trim(),
              'is-highlighted': index === highlightedIndex,
            }"
            :title="item"
            @mouseenter="highlightedIndex = index"
            @click.stop="selectModel(item)"
          >
            <span class="item-label">{{ item }}</span>
            <Check
              v-if="modelValue.trim() === item.trim()"
              :size="13"
              :stroke-width="2.25"
              class="check-icon"
            />
          </li>
          <li v-if="filteredModels.length === 0 && cachedModels.length > 0" class="empty-tip">
            无匹配模型，回车即可作为自定义名称
          </li>
          <li v-if="cachedModels.length === 0" class="empty-tip">
            暂无可用模型
          </li>
        </ul>
      </div>
    </Transition>
  </div>
</template>

<style lang="scss" scoped>
@use '../../styles/variables' as *;
@use '../../styles/mixins' as *;
@use '../../styles/animations' as *;

.model-select {
  position: relative;
  width: 100%;

  &.disabled {
    opacity: 0.55;
    pointer-events: none;
  }
}

.input-trigger {
  position: relative;
  display: flex;
  align-items: center;
  width: 100%;
}

.model-select-input {
  @include input-base;
  height: 32px;
  padding: 0 32px 0 9px;
  font-size: $font-size-sm;
  font-family: $font-family-mono;
  width: 100%;

  &::placeholder {
    font-family: $font-family-base;
    font-size: $font-size-xs;
  }

  &.has-clear {
    padding-right: 54px;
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
  border-radius: $radius-xs;
  color: $ink-tertiary;

  &:hover:not(:disabled) {
    color: $ink-primary;
    background-color: rgba(255, 255, 255, 0.08);
  }
}

.btn-dropdown {
  svg:not(.spin) {
    transition: transform $duration-fast $ease-out;
  }

  &.rotated {
    color: $accent;

    svg:not(.spin) {
      transform: rotate(180deg);
    }
  }

  &.is-loading {
    color: $accent;
  }
}

.spin {
  animation: spin 0.8s linear infinite;
}

.model-dropdown-menu {
  @include surface-overlay;
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  z-index: $z-popover;
  max-height: 184px;
  display: flex;
  flex-direction: column;
  padding: 4px;
}

.dropdown-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 3px 6px 5px;
  border-bottom: 1px solid $line-subtle;
  margin-bottom: 3px;
}

.models-count {
  font-size: $font-size-xs;
  color: $ink-tertiary;
  user-select: none;
}

.btn-refresh {
  @include button-ghost;
  height: 22px;
  padding: 0 5px;
  gap: 3px;
  font-size: $font-size-xs;
  color: $accent;

  &:hover:not(:disabled) {
    background-color: $accent-soft;
    color: $accent-hover;
  }
}

.dropdown-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
  overflow-y: auto;
  max-height: 142px;
  @include custom-scrollbar;
}

.dropdown-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 8px;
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
      font-weight: 500;
    }
  }
}

.item-label {
  font-size: $font-size-sm;
  color: $ink-primary;
  font-family: $font-family-mono;
  line-height: 1.25;
  @include text-ellipsis;
}

.check-icon {
  color: $accent;
  flex-shrink: 0;
  margin-left: 6px;
}

.empty-tip {
  padding: 8px;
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
