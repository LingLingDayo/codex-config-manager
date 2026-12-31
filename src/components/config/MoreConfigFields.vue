<script lang="ts">
/**
 * 更多配置字段的统一元数据定义（单一事实来源）
 */
export const MORE_CONFIG_META = {
  model: {
    label: '默认模型',
    title:
      '对应 config.toml 中的 model 字段。用于指定目标模型，留空则沿用 Codex 默认值。',
    placeholder: '例如: gpt-6.3-astra',
  },
  reasoningEffort: {
    label: '默认思考强度',
    title:
      '对应 config.toml 中的 model_reasoning_effort 字段。请选择目标模型支持的档位（如 persistent / ultra / high / medium）。',
    placeholder: '例如: medium / high / persistent',
  },
  contextWindow: {
    label: '上下文窗口',
    title:
      '对应 config.toml 中的 model_context_window 字段。用于指定模型上下文窗口总长度（单位：tokens），留空则不写入该项。',
    placeholder: '例如: 272000',
  },
  autoCompactTokenLimit: {
    label: '自动压缩阈值',
    title:
      '对应 config.toml 中的 model_auto_compact_token_limit 字段。当上下文 token 数达到该阈值时触发自动压缩，留空则不写入该项。',
    placeholder: '例如: 244800',
  },
  aliases: {
    label: '模型列表',
    title:
      '左侧为模型 ID，右侧为显示别名。开启覆盖后，应用或保存当前配置时将生成软件自管模型列表文件（支持 6.3-astra 持续/ultra）并覆盖 Codex 原生模型；仅切换开关不会立即生效。',
  },
} as const;
</script>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import SettingInput from '../settings/SettingInput.vue';
import SettingSelect from '../settings/SettingSelect.vue';
import SettingSwitch from '../settings/SettingSwitch.vue';
import ModelSelect from './ModelSelect.vue';
import ModelAliasList from './ModelAliasList.vue';
import {
  fetchModelReasoningSpec,
  mapReasoningLevelsToOptions,
} from '../../utils/modelReasoning';
import {
  calcDefaultAutoCompactTokenLimit,
  normalizePositiveInt,
} from '../../utils/format';
import { CONTEXT_WINDOW_OPTIONS, REASONING_EFFORT_OPTIONS } from '../../types/config';
import type { ModelAlias } from '../../types/config';

const props = withDefaults(
  defineProps<{
    modelValue?: string;
    model?: string;
    reasoningEffort?: string;
    modelAliases?: ModelAlias[];
    modelContextWindow?: string;
    modelAutoCompactTokenLimit?: string;
    idPrefix?: string;
    apiKey?: string;
    providerUrl?: string;
    modelCatalogOverride?: boolean;
  }>(),
  {
    modelValue: '',
    model: '',
    reasoningEffort: '',
    modelAliases: () => [],
    modelContextWindow: '',
    modelAutoCompactTokenLimit: '',
    idPrefix: '',
    apiKey: '',
    providerUrl: '',
    modelCatalogOverride: false,
  }
);

const emit = defineEmits<{
  (e: 'update:model', value: string): void;
  (e: 'update:modelValue', value: string): void;
  (e: 'update:reasoningEffort', value: string): void;
  (e: 'update:modelAliases', value: ModelAlias[]): void;
  (e: 'update:modelCatalogOverride', value: boolean): void;
  (e: 'update:modelContextWindow', value: string): void;
  (e: 'update:modelAutoCompactTokenLimit', value: string): void;
  (e: 'enter'): void;
}>();

const fetchedModels = ref<string[]>([]);

const resolvedModel = computed(() => props.model || props.modelValue || '');

const overrideNoticeText = computed(() =>
  props.modelCatalogOverride
    ? '已开启覆盖，保存或应用此配置时将生成模型列表文件（支持 6.3-astra 持续/ultra，直接切换开关不会立即生效）。'
    : '未开启覆盖，此列表仅随配置保存，应用时不覆盖 Codex 原生模型。'
);

const availableReasoningOptions = ref(REASONING_EFFORT_OPTIONS);
let reasoningSpecSeq = 0;

watch(
  resolvedModel,
  async (newModel) => {
    const currentSeq = ++reasoningSpecSeq;
    if (!newModel.trim()) {
      availableReasoningOptions.value = REASONING_EFFORT_OPTIONS;
      return;
    }
    const spec = await fetchModelReasoningSpec(newModel);
    if (currentSeq !== reasoningSpecSeq) return;
    availableReasoningOptions.value = mapReasoningLevelsToOptions(spec.supported_levels);
  },
  { immediate: true }
);

const modelInputId = computed(() =>
  props.idPrefix ? `${props.idPrefix}-model` : 'custom-model-input'
);
const reasoningSelectId = computed(() =>
  props.idPrefix ? `${props.idPrefix}-reasoning` : 'reasoning-effort-select'
);
const contextWindowInputId = computed(() =>
  props.idPrefix ? `${props.idPrefix}-context-window` : 'context-window-input'
);
const autoCompactInputId = computed(() =>
  props.idPrefix ? `${props.idPrefix}-auto-compact` : 'auto-compact-token-limit-input'
);
const aliasesListId = computed(() =>
  props.idPrefix ? `${props.idPrefix}-aliases` : 'model-aliases'
);
const catalogOverrideSwitchId = computed(() =>
  props.idPrefix ? `${props.idPrefix}-catalog-override` : 'model-catalog-override-switch'
);

const handleModelUpdate = (val: string) => {
  emit('update:model', val);
  emit('update:modelValue', val);
};

const parsedContextWindow = computed(() => normalizePositiveInt(props.modelContextWindow));

const handleContextWindowUpdate = (val: string) => {
  emit('update:modelContextWindow', val);
  const parsed = normalizePositiveInt(val);
  if (parsed !== null) {
    emit('update:modelAutoCompactTokenLimit', String(calcDefaultAutoCompactTokenLimit(parsed)));
  }
};

const handleAutoCompactUpdate = (val: string) => {
  const maxVal = parsedContextWindow.value;
  const parsed = normalizePositiveInt(val);
  if (maxVal !== null && parsed !== null && parsed > maxVal) {
    emit('update:modelAutoCompactTokenLimit', String(maxVal));
    return;
  }
  emit('update:modelAutoCompactTokenLimit', val);
};
</script>

<template>
  <div class="more-config-fields-grid">
    <!-- 默认模型 -->
    <div class="config-field col-span-1 field-model">
      <label class="field-label" :for="modelInputId" :title="MORE_CONFIG_META.model.title">
        {{ MORE_CONFIG_META.model.label }}
      </label>
      <ModelSelect
        :id="modelInputId"
        :model-value="resolvedModel"
        :api-key="apiKey"
        :provider-url="providerUrl"
        :placeholder="MORE_CONFIG_META.model.placeholder"
        :title="MORE_CONFIG_META.model.title"
        :seed-models="fetchedModels"
        @update:model-value="handleModelUpdate"
        @enter="emit('enter')"
      />
    </div>

    <!-- 默认思考强度 -->
    <div class="config-field col-span-1 field-reasoning">
      <label
        class="field-label"
        :for="reasoningSelectId"
        :title="MORE_CONFIG_META.reasoningEffort.title"
      >
        {{ MORE_CONFIG_META.reasoningEffort.label }}
      </label>
      <SettingSelect
        :id="reasoningSelectId"
        :model-value="reasoningEffort"
        :options="availableReasoningOptions"
        :placeholder="MORE_CONFIG_META.reasoningEffort.placeholder"
        :allow-custom="true"
        :title="MORE_CONFIG_META.reasoningEffort.title"
        @update:model-value="emit('update:reasoningEffort', $event)"
        @keydown.enter="emit('enter')"
      />
    </div>

    <!-- 上下文窗口 -->
    <div class="config-field col-span-1 field-context-window">
      <label
        class="field-label"
        :for="contextWindowInputId"
        :title="MORE_CONFIG_META.contextWindow.title"
      >
        {{ MORE_CONFIG_META.contextWindow.label }}
      </label>
      <SettingSelect
        :id="contextWindowInputId"
        :model-value="modelContextWindow"
        :options="CONTEXT_WINDOW_OPTIONS"
        :placeholder="MORE_CONFIG_META.contextWindow.placeholder"
        :allow-custom="true"
        :title="MORE_CONFIG_META.contextWindow.title"
        inputmode="numeric"
        :digits-only="true"
        @update:model-value="handleContextWindowUpdate"
        @keydown.enter="emit('enter')"
      />
    </div>

    <!-- 自动压缩阈值 -->
    <div class="config-field col-span-1 field-auto-compact">
      <label
        class="field-label"
        :for="autoCompactInputId"
        :title="MORE_CONFIG_META.autoCompactTokenLimit.title"
      >
        {{ MORE_CONFIG_META.autoCompactTokenLimit.label }}
      </label>
      <SettingInput
        :id="autoCompactInputId"
        :model-value="modelAutoCompactTokenLimit"
        :placeholder="MORE_CONFIG_META.autoCompactTokenLimit.placeholder"
        :title="MORE_CONFIG_META.autoCompactTokenLimit.title"
        inputmode="numeric"
        :digits-only="true"
        :max="parsedContextWindow"
        @update:model-value="handleAutoCompactUpdate"
        @keydown.enter="emit('enter')"
      />
    </div>

    <!-- 模型列表（发丝线水平分隔，无嵌套卡片） -->
    <div class="config-field col-span-2 field-aliases">
      <div class="aliases-heading">
        <span class="field-label" :title="MORE_CONFIG_META.aliases.title">
          {{ MORE_CONFIG_META.aliases.label }}
        </span>
        <div class="override-control">
          <label
            class="override-control-label"
            :class="{ active: modelCatalogOverride }"
            :for="catalogOverrideSwitchId"
            :title="MORE_CONFIG_META.aliases.title"
          >
            覆盖原生模型
          </label>
          <SettingSwitch
            :id="catalogOverrideSwitchId"
            :model-value="modelCatalogOverride"
            aria-label="切换使用软件模型列表覆盖"
            @update:model-value="emit('update:modelCatalogOverride', $event)"
          />
        </div>
      </div>
      <p class="override-notice" :class="{ active: modelCatalogOverride }">
        {{ overrideNoticeText }}
      </p>
      <ModelAliasList
        :id="aliasesListId"
        :model-value="modelAliases"
        :api-key="apiKey"
        :provider-url="providerUrl"
        :id-prefix="idPrefix"
        :override-enabled="modelCatalogOverride"
        @update:model-value="emit('update:modelAliases', $event)"
        @fetched="fetchedModels = $event"
      />
    </div>
  </div>
</template>

<style lang="scss" scoped>
@use '../../styles/variables' as *;

.more-config-fields-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 8px $space-3;
  width: 100%;
  box-sizing: border-box;
}

.config-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;

  &.col-span-1 {
    grid-column: span 1;
  }

  &.col-span-2 {
    grid-column: 1 / -1;
  }
}

.field-model {
  grid-column: 1 / 2;
}

.field-reasoning {
  grid-column: 2 / 3;
}

.field-context-window {
  grid-column: 1 / 2;
}

.field-auto-compact {
  grid-column: 2 / 3;
}

.field-aliases {
  grid-column: 1 / -1;
  margin-top: 0;
  padding-top: 8px;
  border-top: 1px solid $line-subtle;
  gap: 4px;
}

.field-label {
  font-size: $font-size-sm;
  font-weight: 500;
  line-height: 1.3;
  color: $ink-secondary;
  width: fit-content;

  &[title]:not([title='']) {
    cursor: help;
  }
}

.aliases-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: $space-2;
}

.override-control {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  flex-shrink: 0;
}

.override-control-label {
  font-size: $font-size-xs;
  font-weight: 500;
  line-height: 1;
  color: $ink-tertiary;
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
  transition: color $duration-fast $ease-out;

  &:hover {
    color: $ink-secondary;
  }

  &.active {
    color: $accent;
  }
}

.override-notice {
  font-size: $font-size-xs;
  line-height: 1.35;
  color: $ink-tertiary;

  &.active {
    color: $ink-secondary;
  }
}
</style>
