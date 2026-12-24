<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { Plus, RefreshCw, Trash2 } from '@lucide/vue';
import type { ModelAlias } from '../../types/config';
import {
  cloneModelAliases,
  mergeFetchedModels,
  modelAliasesEqual,
  normalizeModelAliases,
} from '../../utils/modelAliases';
import { fetchProviderModels } from '../../utils/modelFetcher';

interface AliasRow extends ModelAlias {
  id: string;
}

const props = withDefaults(
  defineProps<{
    modelValue?: ModelAlias[];
    apiKey?: string;
    providerUrl?: string;
    autoFetch?: boolean;
    idPrefix?: string;
    overrideEnabled?: boolean;
  }>(),
  {
    modelValue: () => [],
    apiKey: '',
    providerUrl: '',
    autoFetch: true,
    idPrefix: '',
    overrideEnabled: true,
  }
);

const emit = defineEmits<{
  (e: 'update:modelValue', value: ModelAlias[]): void;
  (e: 'fetched', models: string[]): void;
}>();

let rowSeq = 0;
let fetchSeq = 0;
const nextRowId = () => `${props.idPrefix || 'alias'}-${++rowSeq}`;

const toRows = (list?: ModelAlias[] | null): AliasRow[] =>
  cloneModelAliases(list).map((item) => ({ ...item, id: nextRowId() }));

const rows = ref<AliasRow[]>(toRows(props.modelValue));
const fetchedModels = ref<string[]>([]);
const isLoading = ref(false);
const fetchError = ref('');
const hasFetched = ref(false);
const autoFilled = ref(false);

const canManageList = computed(() =>
  Boolean(props.apiKey.trim() && props.providerUrl.trim())
);

const duplicateSlugs = computed(() => {
  const counts = new Map<string, number>();
  for (const row of rows.value) {
    const slug = row.slug.trim();
    if (!slug) continue;
    counts.set(slug, (counts.get(slug) || 0) + 1);
  }
  const dupes = new Set<string>();
  for (const [slug, count] of counts.entries()) {
    if (count > 1) dupes.add(slug);
  }
  return dupes;
});

const statusText = computed(() => {
  if (isLoading.value) return '正在获取可用模型...';
  if (fetchError.value) return fetchError.value;
  if (hasFetched.value) {
    return fetchedModels.value.length
      ? `已获取 ${fetchedModels.value.length} 个模型`
      : '未获取到可用模型';
  }
  if (!canManageList.value) {
    return '配置 Key 与地址后可拉取与编辑模型列表';
  }
  return '可点击「刷新」自动获取或手动新增';
});

const emitRows = () => {
  emit(
    'update:modelValue',
    rows.value.map((row) => ({ slug: row.slug, display_name: row.display_name }))
  );
};

// 切换站点或 Key 时清空残留拉取状态，防止显示上一个站点的报错或候选列表
watch(
  () => [props.apiKey, props.providerUrl],
  () => {
    fetchSeq += 1;
    isLoading.value = false;
    fetchError.value = '';
    fetchedModels.value = [];
    hasFetched.value = false;
    autoFilled.value = false;
  }
);

watch(
  () => props.modelValue,
  (value) => {
    const incoming = cloneModelAliases(value);
    const current = rows.value.map((row) => ({
      slug: row.slug,
      display_name: row.display_name,
    }));
    if (modelAliasesEqual(incoming, current)) return;
    rows.value = toRows(incoming);
  },
  { deep: true }
);

const handleSlugInput = (row: AliasRow, value: string) => {
  const previous = row.slug;
  row.slug = value;
  if (!row.display_name.trim() || row.display_name === previous) {
    row.display_name = value;
  }
  emitRows();
};

const handleAliasInput = (row: AliasRow, value: string) => {
  row.display_name = value;
  emitRows();
};

const addRow = (slug = '', displayName = '') => {
  rows.value.push({
    id: nextRowId(),
    slug,
    display_name: displayName || slug,
  });
  emitRows();
};

const removeRow = (id: string) => {
  rows.value = rows.value.filter((row) => row.id !== id);
  emitRows();
};

const applyFetchedModels = (models: string[], merge: boolean) => {
  fetchedModels.value = models;
  hasFetched.value = true;
  emit('fetched', models);

  const current = rows.value.map((row) => ({
    slug: row.slug,
    display_name: row.display_name,
  }));
  const normalized = normalizeModelAliases(current);

  if (!merge && (normalized.length > 0 || autoFilled.value)) {
    return;
  }

  const next = mergeFetchedModels(current, models);
  if (modelAliasesEqual(current, next)) {
    if (next.length > 0) autoFilled.value = true;
    return;
  }
  rows.value = toRows(next);
  autoFilled.value = true;
  emitRows();
};

const performFetch = async (isManual = false) => {
  const key = props.apiKey.trim();
  const url = props.providerUrl.trim();
  if (!key || !url || isLoading.value) return;

  const currentSeq = ++fetchSeq;
  isLoading.value = true;
  fetchError.value = '';
  try {
    const models = await fetchProviderModels(url, key, { forceRefresh: isManual });
    if (currentSeq !== fetchSeq) return;
    applyFetchedModels(models, isManual);
  } catch (err: any) {
    if (currentSeq !== fetchSeq) return;
    fetchError.value = err?.message || '获取模型列表失败';
    hasFetched.value = true;
  } finally {
    if (currentSeq === fetchSeq) {
      isLoading.value = false;
    }
  }
};

onMounted(() => {
  if (props.autoFetch && canManageList.value) {
    void performFetch(false);
  }
});
</script>

<template>
  <div class="model-alias-list" :class="{ 'is-inactive-override': !overrideEnabled }">
    <div class="list-toolbar">
      <span class="list-status" :class="{ error: Boolean(fetchError), loading: isLoading }">
        {{ statusText }}
      </span>
      <div class="toolbar-actions">
        <button
          type="button"
          class="btn-text"
          title="重新获取并补充尚未加入的模型"
          aria-label="刷新模型列表"
          :disabled="isLoading || !canManageList"
          @click="performFetch(true)"
        >
          <RefreshCw :size="11" :stroke-width="2" :class="{ spin: isLoading }" />
          <span>刷新</span>
        </button>
        <button
          type="button"
          class="btn-text"
          title="向列表新增一个模型"
          aria-label="新增模型"
          :disabled="!canManageList"
          @click="addRow()"
        >
          <Plus :size="12" :stroke-width="2" />
          <span>新增</span>
        </button>
      </div>
    </div>

    <template v-if="canManageList">
      <div class="list-head">
        <span>模型 ID</span>
        <span>显示别名</span>
        <span class="head-action" aria-hidden="true"></span>
      </div>

      <div v-if="rows.length === 0" class="list-empty">
        暂无模型，获取成功后将自动填入，也可手动新增
      </div>

      <div v-else class="list-body">
        <div v-for="row in rows" :key="row.id" class="alias-row">
          <input
            :id="`${row.id}-slug`"
            class="alias-input"
            :class="{ 'is-duplicate': duplicateSlugs.has(row.slug.trim()) }"
            type="text"
            :value="row.slug"
            :title="duplicateSlugs.has(row.slug.trim()) ? '存在重复的模型 ID' : '模型 ID'"
            aria-label="模型 ID"
            placeholder="模型 ID"
            autocomplete="off"
            @input="handleSlugInput(row, ($event.target as HTMLInputElement).value)"
          />
          <input
            :id="`${row.id}-alias`"
            class="alias-input"
            type="text"
            :value="row.display_name"
            aria-label="显示别名"
            placeholder="显示别名"
            autocomplete="off"
            @input="handleAliasInput(row, ($event.target as HTMLInputElement).value)"
          />
          <button
            type="button"
            class="btn-remove"
            title="删除此项"
            aria-label="删除此模型项"
            @click="removeRow(row.id)"
          >
            <Trash2 :size="13" :stroke-width="1.75" />
          </button>
        </div>
      </div>
    </template>
  </div>
</template>

<style lang="scss" scoped>
@use '../../styles/variables' as *;
@use '../../styles/mixins' as *;
@use '../../styles/animations' as *;

.model-alias-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 100%;
  min-width: 0;

  &.is-inactive-override {
    .list-head,
    .list-body {
      opacity: 0.78;
    }
  }
}

.list-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: $space-2;
  min-width: 0;
}

.list-status {
  font-size: $font-size-xs;
  color: $ink-tertiary;
  line-height: 1.3;
  min-width: 0;
  @include text-ellipsis;

  &.loading {
    color: $accent;
  }

  &.error {
    color: $status-danger;
  }
}

.toolbar-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.btn-text {
  @include button-ghost;
  height: 22px;
  padding: 0 6px;
  gap: 3px;
  font-size: $font-size-xs;
  color: $accent;

  &:hover:not(:disabled) {
    background-color: $accent-soft;
    color: $accent-hover;
  }
}

.spin {
  animation: spin 0.8s linear infinite;
}

.list-head {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 26px;
  gap: 6px;
  padding: 0 2px 3px;
  border-bottom: 1px solid $line-subtle;
  font-size: $font-size-xs;
  color: $ink-tertiary;
  user-select: none;
}

.list-body {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 138px;
  overflow-y: auto;
  padding-top: 1px;
  padding-right: 2px;
  @include custom-scrollbar;
}

.alias-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 26px;
  gap: 6px;
  align-items: center;
}

.alias-input {
  @include input-base;
  height: 27px;
  padding: 0 8px;
  font-size: $font-size-sm;
  font-family: $font-family-mono;
  min-width: 0;

  &::placeholder {
    font-family: $font-family-base;
    font-size: $font-size-xs;
  }

  &.is-duplicate {
    border-color: $status-warning-border;
  }
}

.btn-remove {
  @include button-ghost;
  width: 26px;
  height: 26px;
  padding: 0;
  border-radius: $radius-xs;
  color: $ink-tertiary;

  &:hover:not(:disabled) {
    color: $status-danger;
    background-color: $status-danger-soft;
  }
}

.list-empty {
  padding: 10px 8px;
  text-align: center;
  font-size: $font-size-xs;
  color: $ink-tertiary;
  line-height: 1.4;
}
</style>
