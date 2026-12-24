<script setup lang="ts">
import { ref, watch, onMounted, onUnmounted, nextTick } from 'vue';
import { X } from '@lucide/vue';
import SettingItem from './SettingItem.vue';
import SettingSwitch from './SettingSwitch.vue';
import SettingPathPicker from './SettingPathPicker.vue';
import { useSettings } from '../../composables/useSettings';

const PATH_SAVE_DEBOUNCE_MS = 350;

const props = defineProps<{
  visible: boolean;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
}>();

const { settings, detectedPath, loadSettings, saveSettings, pickPath } = useSettings();

const localPath = ref<string>('');
const isPicking = ref<boolean>(false);
const closeBtnRef = ref<HTMLButtonElement | null>(null);

let pathSaveTimer: ReturnType<typeof setTimeout> | null = null;
let isHydrating = false;
let openSessionId = 0;

const clearPathSaveTimer = () => {
  if (pathSaveTimer) {
    clearTimeout(pathSaveTimer);
    pathSaveTimer = null;
  }
};

const flushPendingPathSave = () => {
  if (!pathSaveTimer) return;
  clearPathSaveTimer();
  if (localPath.value !== settings.value.codex_path) {
    void saveSettings({ codex_path: localPath.value });
  }
};

// 打开弹窗时拉取最新设置并防止异步竞态误写入
watch(
  () => props.visible,
  async (isVisible) => {
    if (isVisible) {
      const sessionId = ++openSessionId;
      clearPathSaveTimer();
      isHydrating = true;
      try {
        await loadSettings();
        if (sessionId !== openSessionId || !props.visible) return;
        localPath.value = settings.value.codex_path || '';
        await nextTick();
        closeBtnRef.value?.focus();
      } finally {
        if (sessionId === openSessionId) {
          isHydrating = false;
        }
      }
    } else {
      openSessionId++;
      isHydrating = false;
      flushPendingPathSave();
    }
  },
  { immediate: true }
);

const handlePathInput = (value: string) => {
  localPath.value = value;
  clearPathSaveTimer();
  if (isHydrating) return;

  if (value === '') {
    if (value !== settings.value.codex_path) {
      void saveSettings({ codex_path: '' });
    }
    return;
  }

  pathSaveTimer = setTimeout(() => {
    pathSaveTimer = null;
    if (localPath.value !== settings.value.codex_path) {
      void saveSettings({ codex_path: localPath.value });
    }
  }, PATH_SAVE_DEBOUNCE_MS);
};

const handlePickPath = async () => {
  clearPathSaveTimer();
  isPicking.value = true;
  try {
    // pickPath 成功后已持久化到 settings，无需再次调用 saveSettings
    const selected = await pickPath();
    if (selected) {
      localPath.value = selected;
    }
  } finally {
    isPicking.value = false;
  }
};

const handleToggleProviderPresets = async (val: boolean) => {
  await saveSettings({ show_provider_presets: val });
};

const handleToggleModelCatalogOverride = async (val: boolean) => {
  await saveSettings({ use_model_catalog_override: val });
};

const handleClose = () => {
  flushPendingPathSave();
  emit('close');
};

const handleKeyDown = (e: KeyboardEvent) => {
  if (e.key !== 'Escape' || !props.visible || e.defaultPrevented) return;
  if (document.querySelector('.confirm-backdrop')) return;
  e.preventDefault();
  handleClose();
};

onMounted(() => {
  window.addEventListener('keydown', handleKeyDown);
});

onUnmounted(() => {
  flushPendingPathSave();
  window.removeEventListener('keydown', handleKeyDown);
});
</script>

<template>
  <Teleport to="body">
    <Transition name="fullscreen-modal">
      <div
        v-if="visible"
        class="settings-fullscreen-overlay"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
      >
        <div class="settings-fullscreen-container">
          <header class="settings-header">
            <h2 id="settings-modal-title" class="settings-title">系统设置</h2>

            <button
              ref="closeBtnRef"
              type="button"
              class="btn-close-fullscreen"
              title="关闭 (Esc)"
              aria-label="关闭系统设置"
              @click="handleClose"
            >
              <X :size="15" :stroke-width="1.75" />
            </button>
          </header>

          <main class="settings-body">
            <section class="settings-group" aria-label="应用与启动">
              <div class="group-heading">应用与启动</div>
              <div class="settings-row">
                <SettingItem
                  label="Codex 安装路径"
                  label-for="settings-codex-path"
                  direction="vertical"
                  title="选择 ChatGPT / Codex 可执行文件路径，留空则自动识别系统默认安装位置"
                >
                  <SettingPathPicker
                    id="settings-codex-path"
                    :model-value="localPath"
                    :detected-path="detectedPath"
                    :is-picking="isPicking"
                    aria-label="Codex 安装路径"
                    @update:model-value="handlePathInput"
                    @pick="handlePickPath"
                  />
                </SettingItem>
              </div>
            </section>

            <section class="settings-group" aria-label="界面与模型目录">
              <div class="group-heading">界面与模型目录</div>

              <div class="settings-row">
                <SettingItem
                  label="显示模型提供商预设"
                  label-for="settings-show-provider-presets"
                  description="新增或编辑中转站预设时，显示常用服务商快捷标签"
                  direction="horizontal"
                >
                  <SettingSwitch
                    id="settings-show-provider-presets"
                    :model-value="settings.show_provider_presets"
                    aria-label="切换显示模型提供商预设"
                    @change="handleToggleProviderPresets"
                  />
                </SettingItem>
              </div>

              <div class="settings-row">
                <SettingItem
                  label="使用软件模型列表覆盖"
                  label-for="settings-use-model-catalog-override"
                  description="默认关闭以保留 Codex 原生模型列表；开启后同步本工具维护的模型列表（含 6.3-astra 持续 / ultra 模式），切换不影响当前已选中模型"
                  direction="horizontal"
                >
                  <SettingSwitch
                    id="settings-use-model-catalog-override"
                    :model-value="settings.use_model_catalog_override"
                    aria-label="切换使用软件模型列表覆盖"
                    @change="handleToggleModelCatalogOverride"
                  />
                </SettingItem>
              </div>
            </section>
          </main>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style lang="scss" scoped>
@use '../../styles/variables' as *;
@use '../../styles/mixins' as *;

.fullscreen-modal-enter-active,
.fullscreen-modal-leave-active {
  transition: opacity $duration-base $ease-out;

  .settings-fullscreen-container {
    transition:
      transform $duration-base $ease-out,
      opacity $duration-base $ease-out;
  }
}

.fullscreen-modal-enter-from,
.fullscreen-modal-leave-to {
  opacity: 0;

  .settings-fullscreen-container {
    transform: translateY(4px);
    opacity: 0;
  }
}

.settings-fullscreen-overlay {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  z-index: $z-settings;
  background-color: $surface-canvas;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.settings-fullscreen-container {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  background-color: $surface-canvas;
  overflow: hidden;
}

.settings-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  height: 40px;
  padding: 0 $space-5;
  border-bottom: 1px solid $line-subtle;
  flex-shrink: 0;
}

.settings-title {
  margin: 0;
  font-size: $font-size-lg;
  font-weight: 600;
  color: $ink-primary;
  letter-spacing: -0.01em;
}

.btn-close-fullscreen {
  @include button-ghost;
  width: 28px;
  height: 28px;
  padding: 0;
}

.settings-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px $space-5 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  @include custom-scrollbar;
}

.settings-group {
  display: flex;
  flex-direction: column;
}

.group-heading {
  font-size: $font-size-xs;
  font-weight: 500;
  color: $ink-tertiary;
  letter-spacing: 0.02em;
  padding-bottom: 2px;
}

.settings-row {
  padding: 8px 0;
  @include hairline-row;

  :deep(.item-label) {
    font-size: $font-size-md;
  }
}
</style>
