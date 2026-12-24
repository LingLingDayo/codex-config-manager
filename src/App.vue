<script setup lang="ts">
import { onMounted } from 'vue';
import AppHeader from './components/AppHeader.vue';
import CurrentConfigCard from './components/CurrentConfigCard.vue';
import PresetListModal from './components/PresetListModal.vue';
import PresetModal from './components/PresetModal.vue';
import ToastMessage from './components/ToastMessage.vue';
import ConfirmModal from './components/ConfirmModal.vue';
import SettingsModal from './components/settings/SettingsModal.vue';

import { useAppWorkflow } from './composables/useAppWorkflow';
import { APP_VERSION, GITHUB_REPO_URL } from './constants/version';
import { openExternalUrl } from './utils/browser';

const {
  currentConfig,
  isLoading,
  presets,
  useModelCatalogOverride,
  isLaunching,
  activePreset,
  isSettingsModalVisible,
  isPresetListModalVisible,
  isModalVisible,
  modalTitle,
  modalInitialData,
  handleSaveCurrentConfig,
  handleSelectPreset,
  handleApplyPreset,
  handleRestoreDefault,
  handleLaunchApp,
  handleSaveAsPreset,
  handleAddPreset,
  handleEditPreset,
  handleModalSave,
  handleReorderPresets,
  deletePreset,
  bootstrap,
} = useAppWorkflow();

function handleOpenGithub(): void {
  void openExternalUrl(GITHUB_REPO_URL);
}

onMounted(bootstrap);
</script>

<template>
  <div class="app-container">
    <!-- 头部区域 -->
    <AppHeader
      :is-enabled="currentConfig.is_enabled"
      :version="APP_VERSION"
      @open-settings="isSettingsModalVisible = true"
      @open-github="handleOpenGithub"
    />

    <!-- 主体区域 -->
    <main class="app-main">
      <!-- 当前生效配置面板 -->
      <CurrentConfigCard
        :config="currentConfig"
        :presets="presets"
        :is-loading="isLoading"
        :is-launching="isLaunching"
        :presets-count="presets.length"
        :active-preset-name="activePreset?.name"
        :model-catalog-override="useModelCatalogOverride"
        @save-config="handleSaveCurrentConfig"
        @restore-default="handleRestoreDefault"
        @save-as-preset="handleSaveAsPreset"
        @open-presets="isPresetListModalVisible = true"
        @launch-app="handleLaunchApp"
      />
    </main>

    <!-- 顶部 Toast 提示 -->
    <ToastMessage />

    <!-- 通用操作确认弹窗 -->
    <ConfirmModal />

    <!-- 全屏系统设置弹窗 -->
    <SettingsModal
      :visible="isSettingsModalVisible"
      @close="isSettingsModalVisible = false"
    />

    <!-- 中转站预设配置列表轻量弹窗 -->
    <PresetListModal
      :visible="isPresetListModalVisible"
      :presets="presets"
      :current-config="currentConfig"
      @close="isPresetListModalVisible = false"
      @add-preset="handleAddPreset"
      @edit-preset="handleEditPreset"
      @delete-preset="deletePreset"
      @select-preset="handleSelectPreset"
      @apply-preset="handleApplyPreset"
      @reorder-presets="handleReorderPresets"
    />

    <!-- 新增 / 编辑预设表单模态框 -->
    <PresetModal
      :visible="isModalVisible"
      :title="modalTitle"
      :initial-data="modalInitialData"
      @close="isModalVisible = false"
      @save="handleModalSave"
    />
  </div>
</template>

<style lang="scss" scoped>
@use './styles/variables' as *;

.app-container {
  position: relative;
  width: 100%;
  height: 100%;
  padding: $space-3 $space-4;
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow: hidden;
  background-color: $surface-canvas;
}

.app-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}
</style>
