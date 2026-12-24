import { ref } from 'vue';
import type { ToastType } from '../types/config';

const DEFAULT_TOAST_DURATION: Record<ToastType, number> = {
  success: 2500,
  info: 2800,
  warning: 4000,
  error: 4500,
};

const message = ref<string>('');
const type = ref<ToastType>('success');
const visible = ref<boolean>(false);
let timer: ReturnType<typeof setTimeout> | null = null;

export function resetToastState() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  message.value = '';
  type.value = 'success';
  visible.value = false;
}

export function useToast() {
  const showToast = (msg: string, toastType: ToastType = 'success', duration?: number) => {
    if (timer) {
      clearTimeout(timer);
    }
    message.value = msg;
    type.value = toastType;
    visible.value = true;

    const resolvedDuration = duration ?? DEFAULT_TOAST_DURATION[toastType];
    timer = setTimeout(() => {
      visible.value = false;
    }, resolvedDuration);
  };

  const hideToast = () => {
    if (timer) {
      clearTimeout(timer);
    }
    visible.value = false;
  };

  return {
    message,
    type,
    visible,
    showToast,
    hideToast,
  };
}
