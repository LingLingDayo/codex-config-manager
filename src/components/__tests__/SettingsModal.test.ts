import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils';
import { invoke } from '@tauri-apps/api/core';
import SettingsModal from '../settings/SettingsModal.vue';
import { DEFAULT_APP_SETTINGS, resetSettingsState } from '../../composables/useSettings';

enableAutoUnmount(afterEach);

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

describe('SettingsModal.vue component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    document.body.innerHTML = '';
    resetSettingsState();
    (window as any).__TAURI_INTERNALS__ = {};
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === 'get_app_settings') {
        return { ...DEFAULT_APP_SETTINGS };
      }
      if (cmd === 'detect_codex_path') {
        return 'C:\\Program Files\\ChatGPT\\ChatGPT.exe';
      }
      return undefined;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (window as any).__TAURI_INTERNALS__;
    document.body.innerHTML = '';
  });

  it('visible 为 false 时不应渲染弹窗主体', () => {
    const wrapper = mount(SettingsModal, {
      props: {
        visible: false,
      },
    });

    expect(wrapper.find('.settings-fullscreen-overlay').exists()).toBe(false);
  });

  it('visible 为 true 时应正确渲染全屏弹窗、标题、路径选择器及两个切换开关', async () => {
    const wrapper = mount(SettingsModal, {
      props: {
        visible: true,
      },
      attachTo: document.body,
    });
    await flushPromises();

    const overlay = document.querySelector('.settings-fullscreen-overlay');
    expect(overlay).not.toBeNull();
    expect(overlay?.getAttribute('role')).toBe('dialog');
    expect(overlay?.getAttribute('aria-modal')).toBe('true');
    expect(document.querySelector('.settings-title')?.textContent).toBe('系统设置');
    expect(document.body.innerHTML).toContain('Codex 安装路径');
    expect(document.body.innerHTML).toContain('显示模型提供商预设');
    expect(document.body.innerHTML).toContain('使用软件模型列表覆盖');
    expect(document.body.innerHTML).toContain('C:\\Program Files\\ChatGPT\\ChatGPT.exe');
    expect(document.body.innerHTML).toContain('默认关闭以保留 Codex 原生模型列表');
    expect(document.body.innerHTML).toContain('不影响当前已选中模型');

    const presetSwitch = document.querySelector(
      '[aria-label="切换显示模型提供商预设"]'
    ) as HTMLButtonElement;
    expect(presetSwitch).not.toBeNull();
    expect(presetSwitch.getAttribute('aria-checked')).toBe('true');

    const catalogSwitch = document.querySelector(
      '[aria-label="切换使用软件模型列表覆盖"]'
    ) as HTMLButtonElement;
    expect(catalogSwitch).not.toBeNull();
    expect(catalogSwitch.getAttribute('aria-checked')).toBe('false');

    wrapper.unmount();
  });

  it('点击模型提供商预设开关时应触发保存', async () => {
    const wrapper = mount(SettingsModal, {
      props: {
        visible: true,
      },
      attachTo: document.body,
    });
    await flushPromises();

    const switchBtn = document.querySelector(
      '[aria-label="切换显示模型提供商预设"]'
    ) as HTMLButtonElement;
    switchBtn.click();
    await flushPromises();

    expect(vi.mocked(invoke)).toHaveBeenCalledWith('save_app_settings', {
      settings: expect.objectContaining({
        show_provider_presets: false,
      }),
    });

    wrapper.unmount();
  });

  it('点击使用软件模型列表覆盖开关时应触发保存并更新状态', async () => {
    const wrapper = mount(SettingsModal, {
      props: {
        visible: true,
      },
      attachTo: document.body,
    });
    await flushPromises();

    const catalogSwitch = document.querySelector(
      '[aria-label="切换使用软件模型列表覆盖"]'
    ) as HTMLButtonElement;
    expect(catalogSwitch.getAttribute('aria-checked')).toBe('false');

    catalogSwitch.click();
    await flushPromises();

    expect(vi.mocked(invoke)).toHaveBeenCalledWith('save_app_settings', {
      settings: expect.objectContaining({
        use_model_catalog_override: true,
      }),
    });
    expect(catalogSwitch.getAttribute('aria-checked')).toBe('true');

    wrapper.unmount();
  });

  it('手动输入路径时应防抖保存，清空路径时立即保存', async () => {
    vi.useFakeTimers();
    const wrapper = mount(SettingsModal, {
      props: {
        visible: true,
      },
      attachTo: document.body,
    });
    await flushPromises();

    const pathInput = document.querySelector('#settings-codex-path') as HTMLInputElement;
    expect(pathInput).not.toBeNull();

    pathInput.value = 'D:\\Apps\\Codex.exe';
    pathInput.dispatchEvent(new Event('input'));
    await flushPromises();

    expect(
      vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === 'save_app_settings').length
    ).toBe(0);

    vi.advanceTimersByTime(350);
    await flushPromises();

    expect(vi.mocked(invoke)).toHaveBeenCalledWith('save_app_settings', {
      settings: expect.objectContaining({
        codex_path: 'D:\\Apps\\Codex.exe',
      }),
    });

    const clearBtn = document.querySelector('.btn-clear-path') as HTMLButtonElement;
    clearBtn.click();
    await flushPromises();

    expect(vi.mocked(invoke)).toHaveBeenLastCalledWith('save_app_settings', {
      settings: expect.objectContaining({
        codex_path: '',
      }),
    });

    wrapper.unmount();
  });

  it('点击关闭按钮或按 Esc 触发 close 事件，存在确认弹窗时不穿透关闭', async () => {
    const wrapper = mount(SettingsModal, {
      props: {
        visible: true,
      },
      attachTo: document.body,
    });
    await flushPromises();

    const confirmBackdrop = document.createElement('div');
    confirmBackdrop.className = 'confirm-backdrop';
    document.body.appendChild(confirmBackdrop);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(wrapper.emitted('close')).toBeUndefined();

    confirmBackdrop.remove();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(wrapper.emitted('close')).toHaveLength(1);

    const closeBtn = document.querySelector('.btn-close-fullscreen') as HTMLButtonElement;
    closeBtn.click();
    expect(wrapper.emitted('close')).toHaveLength(2);

    wrapper.unmount();
  });
});
