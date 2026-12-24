<script setup lang="ts">
import { computed, ref, watch, onMounted, onUnmounted, nextTick } from 'vue';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from '@lucide/vue';
import type { ConfirmType } from '../types/config';
import { useConfirm, getDefaultTitle, getDefaultConfirmText } from '../composables/useConfirm';

const props = withDefaults(
  defineProps<{
    teleport?: boolean;
  }>(),
  {
    teleport: true,
  }
);

const { confirmState, handleConfirm, handleCancel } = useConfirm();

const confirmBtnRef = ref<HTMLButtonElement | null>(null);
const cancelBtnRef = ref<HTMLButtonElement | null>(null);

const isVisible = computed(() => confirmState.value.visible);
const resolvedType = computed<ConfirmType>(() => confirmState.value.type || 'warning');
const resolvedTitle = computed(
  () => confirmState.value.title || getDefaultTitle(resolvedType.value)
);
const resolvedMessage = computed(() => confirmState.value.message);
const resolvedDetail = computed(() => confirmState.value.detail);
const resolvedConfirmText = computed(
  () => confirmState.value.confirmText || getDefaultConfirmText(resolvedType.value)
);
const resolvedCancelText = computed(() => confirmState.value.cancelText || '取消');
const resolvedShowCancel = computed(() => confirmState.value.showCancel !== false);

const dialogRole = computed(() =>
  resolvedType.value === 'danger' || resolvedType.value === 'warning'
    ? 'alertdialog'
    : 'dialog'
);

watch(
  isVisible,
  async (visible) => {
    if (!visible) return;
    await nextTick();
    if (!isVisible.value) return;
    if (resolvedType.value === 'danger' && resolvedShowCancel.value) {
      cancelBtnRef.value?.focus();
    } else {
      confirmBtnRef.value?.focus();
    }
  },
  { immediate: true }
);

const onConfirm = () => {
  handleConfirm();
};

const onCancel = () => {
  handleCancel();
};

const handleKeyDown = (e: KeyboardEvent) => {
  if (!isVisible.value) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    onCancel();
  } else if (e.key === 'Enter') {
    // 焦点在任意按钮上时交由浏览器原生按钮点击处理，避免取消/关闭误确认或重复触发
    if (document.activeElement instanceof HTMLButtonElement) {
      return;
    }
    e.preventDefault();
    onConfirm();
  }
};

onMounted(() => {
  window.addEventListener('keydown', handleKeyDown);
});

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeyDown);
});
</script>

<template>
  <Teleport to="body" :disabled="!props.teleport">
    <div
      v-if="isVisible"
      class="confirm-backdrop"
      :role="dialogRole"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      aria-describedby="confirm-modal-desc"
      @click.self="onCancel"
    >
      <div class="confirm-dialog" :class="[`type-${resolvedType}`]">
        <header class="dialog-header">
          <div class="icon-and-title">
            <div class="icon-badge" :class="resolvedType" aria-hidden="true">
              <AlertTriangle
                v-if="resolvedType === 'danger'"
                :size="15"
                :stroke-width="2"
              />
              <AlertCircle
                v-else-if="resolvedType === 'warning'"
                :size="15"
                :stroke-width="2"
              />
              <CheckCircle2
                v-else-if="resolvedType === 'success'"
                :size="15"
                :stroke-width="2"
              />
              <Info v-else :size="15" :stroke-width="2" />
            </div>

            <h3 id="confirm-modal-title" class="confirm-title">{{ resolvedTitle }}</h3>
          </div>

          <button
            type="button"
            class="btn-close"
            title="关闭 (Esc)"
            aria-label="关闭"
            @click="onCancel"
          >
            <X :size="14" :stroke-width="1.75" />
          </button>
        </header>

        <div id="confirm-modal-desc" class="dialog-body">
          <slot>
            <p class="confirm-message">{{ resolvedMessage }}</p>
            <p v-if="resolvedDetail" class="confirm-detail">
              {{ resolvedDetail }}
            </p>
          </slot>
        </div>

        <footer class="dialog-footer">
          <button
            v-if="resolvedShowCancel"
            ref="cancelBtnRef"
            type="button"
            class="btn btn-cancel"
            @click="onCancel"
          >
            {{ resolvedCancelText }}
          </button>

          <button
            ref="confirmBtnRef"
            type="button"
            class="btn btn-confirm"
            :class="[resolvedType]"
            @click="onConfirm"
          >
            {{ resolvedConfirmText }}
          </button>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style lang="scss" scoped>
@use '../styles/variables' as *;
@use '../styles/mixins' as *;
@use '../styles/animations' as *;

.confirm-backdrop {
  position: fixed;
  inset: 0;
  background-color: $backdrop-scrim;
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: $z-confirm;
  padding: $space-4;
  animation: fadeIn $duration-fast $ease-out forwards;
}

.confirm-dialog {
  position: relative;
  width: 100%;
  max-width: 360px;
  max-height: calc(100vh - 24px);
  background-color: $surface-modal;
  border-radius: $radius-lg;
  box-shadow: $shadow-modal;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  animation: scaleIn $duration-base $ease-out forwards;
}

.dialog-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 14px $space-4 8px;
  flex-shrink: 0;
}

.icon-and-title {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.icon-badge {
  width: 28px;
  height: 28px;
  border-radius: $radius-sm;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;

  &.danger {
    background-color: $status-danger-soft;
    color: $status-danger;
  }

  &.warning {
    background-color: $status-warning-soft;
    color: $status-warning;
  }

  &.info {
    background-color: $accent-soft;
    color: $accent;
  }

  &.success {
    background-color: $status-success-soft;
    color: $status-success;
  }
}

.confirm-title {
  margin: 0;
  font-size: $font-size-lg;
  font-weight: 600;
  color: $ink-primary;
  letter-spacing: -0.01em;
  line-height: 1.3;
  @include text-ellipsis;
}

.btn-close {
  @include button-ghost;
  width: 26px;
  height: 26px;
  padding: 0;
  flex-shrink: 0;
}

.dialog-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 2px $space-4 14px;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  @include custom-scrollbar;
}

.confirm-message {
  margin: 0;
  font-size: $font-size-md;
  color: $ink-primary;
  line-height: 1.5;
  word-break: break-word;
}

.confirm-detail {
  margin: 0;
  font-size: $font-size-sm;
  color: $ink-secondary;
  line-height: 1.5;
  word-break: break-word;
}

.dialog-footer {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: $space-2;
  padding: 10px $space-4;
  border-top: 1px solid $line-subtle;
  flex-shrink: 0;
}

.btn {
  height: 30px;
  padding: 0 14px;
  font-size: $font-size-sm;
  box-sizing: border-box;
}

.btn-cancel {
  @include button-secondary;
}

.btn-confirm {
  @include button-base;
  font-weight: 600;

  &.warning {
    background-color: $status-warning-solid;
    color: $status-warning-ink;

    &:hover:not(:disabled) {
      filter: brightness(1.08);
    }
  }

  &.danger {
    background-color: $status-danger-solid;
    color: #ffffff;

    &:hover:not(:disabled) {
      background-color: $status-danger-solid-hover;
    }
  }

  &.info {
    background-color: $cta-bg;
    color: $cta-ink;

    &:hover:not(:disabled) {
      background-color: $cta-bg-hover;
    }

    &:active:not(:disabled) {
      background-color: $cta-bg-active;
    }
  }

  &.success {
    background-color: $status-success-solid;
    color: #ffffff;

    &:hover:not(:disabled) {
      filter: brightness(1.1);
    }
  }
}
</style>
