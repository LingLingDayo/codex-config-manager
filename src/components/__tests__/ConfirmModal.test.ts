import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mount, enableAutoUnmount } from '@vue/test-utils';
import ConfirmModal from '../ConfirmModal.vue';
import { useConfirm } from '../../composables/useConfirm';

enableAutoUnmount(afterEach);

describe('ConfirmModal.vue component', () => {
  const { resetConfirmState, showConfirm } = useConfirm();

  beforeEach(() => {
    resetConfirmState();
  });

  afterEach(() => {
    resetConfirmState();
    document.body.innerHTML = '';
  });

  it('未触发 showConfirm 时不应渲染弹窗遮罩', () => {
    const wrapper = mount(ConfirmModal, {
      props: { teleport: false },
    });
    expect(wrapper.find('.confirm-backdrop').exists()).toBe(false);
  });

  it('响应 useConfirm 的 showConfirm 并渲染对应类型、语义角色与文本', async () => {
    const wrapper = mount(ConfirmModal, {
      props: { teleport: false },
    });

    const confirmPromise = showConfirm({
      title: '删除警告',
      message: '确认要删除吗？',
      detail: '删除不可逆',
      type: 'danger',
      confirmText: '删吧',
      cancelText: '算了',
    });
    await wrapper.vm.$nextTick();

    expect(wrapper.find('.confirm-backdrop').exists()).toBe(true);
    expect(wrapper.find('.confirm-backdrop').attributes('role')).toBe('alertdialog');
    expect(wrapper.find('.confirm-backdrop').attributes('aria-labelledby')).toBe(
      'confirm-modal-title'
    );
    expect(wrapper.find('.confirm-dialog').classes()).toContain('type-danger');
    expect(wrapper.find('.confirm-title').text()).toBe('删除警告');
    expect(wrapper.find('.confirm-message').text()).toBe('确认要删除吗？');
    expect(wrapper.find('.confirm-detail').text()).toContain('删除不可逆');
    expect(wrapper.find('.btn-confirm').text()).toContain('删吧');
    expect(wrapper.find('.btn-cancel').text().trim()).toBe('算了');

    await wrapper.find('.btn-cancel').trigger('click');
    expect(await confirmPromise).toBe(false);
  });

  it('点击确认按钮应兑现 showConfirm 为 true', async () => {
    const wrapper = mount(ConfirmModal, {
      props: { teleport: false },
    });

    const confirmPromise = showConfirm({
      title: '信息确认',
      message: '测试全局信息弹窗',
      type: 'info',
    });
    await wrapper.vm.$nextTick();

    expect(wrapper.find('.confirm-backdrop').attributes('role')).toBe('dialog');
    expect(wrapper.find('.confirm-dialog').classes()).toContain('type-info');
    await wrapper.find('.btn-confirm').trigger('click');
    expect(await confirmPromise).toBe(true);
    await wrapper.vm.$nextTick();
    expect(wrapper.find('.confirm-backdrop').exists()).toBe(false);
  });

  it('焦点在关闭或取消按钮上时按 Enter 不应误触发确认', async () => {
    const confirmPromise = showConfirm({
      message: '关闭按钮焦点测试',
      type: 'warning',
    });
    const wrapper = mount(ConfirmModal, {
      props: { teleport: false },
      attachTo: document.body,
    });
    await wrapper.vm.$nextTick();

    const closeBtn = wrapper.find('.btn-close').element as HTMLButtonElement;
    closeBtn.focus();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    await wrapper.vm.$nextTick();
    expect(wrapper.find('.confirm-backdrop').exists()).toBe(true);

    await wrapper.find('.btn-cancel').trigger('click');
    expect(await confirmPromise).toBe(false);
    wrapper.unmount();
  });

  it('按下 Escape 键时应取消并关闭弹窗', async () => {
    const promise = showConfirm({
      message: '按 Esc 取消测试',
      type: 'warning',
    });
    const wrapper = mount(ConfirmModal, {
      props: { teleport: false },
    });
    await wrapper.vm.$nextTick();

    expect(wrapper.find('.confirm-backdrop').exists()).toBe(true);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    const result = await promise;

    expect(result).toBe(false);
    await wrapper.vm.$nextTick();
    expect(wrapper.find('.confirm-backdrop').exists()).toBe(false);
  });

  it('支持挂载 Teleport 到 body', async () => {
    const wrapper = mount(ConfirmModal, {
      props: { teleport: true },
    });
    showConfirm({ message: 'Teleport 模式测试' });
    await wrapper.vm.$nextTick();

    const backdrop = document.body.querySelector('.confirm-backdrop');
    expect(backdrop).not.toBeNull();
    expect(backdrop?.textContent).toContain('Teleport 模式测试');
    wrapper.unmount();
  });
});
