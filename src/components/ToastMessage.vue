<script setup lang="ts">
import { computed } from 'vue';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from '@lucide/vue';
import { useToast } from '../composables/useToast';

const { message, type, visible } = useToast();

const liveRole = computed(() => (type.value === 'error' ? 'alert' : 'status'));
const ariaLive = computed(() => (type.value === 'error' ? 'assertive' : 'polite'));
</script>

<template>
  <div class="toast-container">
    <div
      class="toast"
      :class="[type, { hidden: !visible }]"
      :role="liveRole"
      :aria-live="ariaLive"
      aria-atomic="true"
    >
      <CheckCircle2
        v-if="type === 'success'"
        :size="14"
        :stroke-width="2"
        class="toast-icon"
        aria-hidden="true"
      />
      <AlertCircle
        v-else-if="type === 'error'"
        :size="14"
        :stroke-width="2"
        class="toast-icon"
        aria-hidden="true"
      />
      <AlertTriangle
        v-else-if="type === 'warning'"
        :size="14"
        :stroke-width="2"
        class="toast-icon"
        aria-hidden="true"
      />
      <Info
        v-else
        :size="14"
        :stroke-width="2"
        class="toast-icon"
        aria-hidden="true"
      />
      <span class="toast-text">{{ message }}</span>
    </div>
  </div>
</template>

<style lang="scss" scoped>
@use '../styles/variables' as *;

.toast-container {
  position: fixed;
  top: 12px;
  left: 0;
  right: 0;
  display: flex;
  justify-content: center;
  align-items: center;
  pointer-events: none;
  z-index: $z-toast;
  padding: 0 $space-4;
}

.toast {
  pointer-events: auto;
  background-color: $surface-overlay;
  color: $ink-primary;
  padding: 7px 12px;
  border-radius: $radius-md;
  font-size: $font-size-sm;
  font-weight: 500;
  line-height: 1.4;
  max-width: min(440px, calc(100vw - 32px));
  box-shadow: $shadow-toast;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  opacity: 1;
  transform: translateY(0);
  transition:
    opacity $duration-base $ease-out,
    transform $duration-base $ease-out;

  &.hidden {
    opacity: 0;
    transform: translateY(-6px);
    pointer-events: none;
  }

  &.success .toast-icon {
    color: $status-success;
  }

  &.error .toast-icon {
    color: $status-danger;
  }

  &.warning .toast-icon {
    color: $status-warning;
  }

  &.info .toast-icon {
    color: $accent;
  }
}

.toast-icon {
  flex-shrink: 0;
}

.toast-text {
  word-break: break-word;
}
</style>
