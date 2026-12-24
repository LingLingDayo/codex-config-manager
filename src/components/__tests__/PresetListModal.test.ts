import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mount, enableAutoUnmount } from '@vue/test-utils';
import PresetListModal from '../PresetListModal.vue';
import { useSettings, resetSettingsState } from '../../composables/useSettings';
import type { CodexConfig } from '../../types/config';

enableAutoUnmount(afterEach);

const mockCurrentConfig: CodexConfig = {
  key: 'sk-test-123',
  provider_url: 'https://api.openai.com/v1',
  is_enabled: true,
};

function mockItemRect(el: Element, top: number, height = 50) {
  (el as HTMLElement).getBoundingClientRect = () =>
    ({
      top,
      bottom: top + height,
      height,
      left: 0,
      right: 400,
      width: 400,
      x: 0,
      y: top,
      toJSON: () => ({}),
    }) as DOMRect;
}

describe('PresetListModal.vue component', () => {
  beforeEach(() => {
    resetSettingsState();
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('弹窗标题应正确显示为「配置列表」，空态文案与无障碍属性统一', () => {
    const wrapper = mount(PresetListModal, {
      props: {
        visible: true,
        presets: [],
        currentConfig: mockCurrentConfig,
      },
    });

    const title = wrapper.find('.modal-header h3');
    expect(title.exists()).toBe(true);
    expect(title.text()).toBe('配置列表');
    expect(wrapper.find('.empty-title').text()).toBe('暂无保存的配置');
    expect(wrapper.find('.modal-dialog').attributes('role')).toBe('dialog');
    expect(wrapper.find('.modal-dialog').attributes('aria-modal')).toBe('true');
  });

  it('点击头部关闭按钮或按 ESC 键触发 close 事件，且上层有表单弹窗时不穿透关闭', async () => {
    const wrapper = mount(PresetListModal, {
      props: {
        visible: true,
        presets: [],
        currentConfig: mockCurrentConfig,
      },
      attachTo: document.body,
    });

    const formBackdrop = document.createElement('div');
    formBackdrop.className = 'preset-form-backdrop';
    document.body.appendChild(formBackdrop);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(wrapper.emitted('close')).toBeUndefined();

    formBackdrop.remove();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(wrapper.emitted('close')).toHaveLength(1);

    const closeBtn = wrapper.find('.modal-close-btn');
    expect(closeBtn.exists()).toBe(true);
    await closeBtn.trigger('click');
    expect(wrapper.emitted('close')).toHaveLength(2);
  });

  it('不应渲染底部 footer 区域，非空时在头部展示配置数量', () => {
    const wrapper = mount(PresetListModal, {
      props: {
        visible: true,
        presets: [
          { id: 'p1', name: '预设 1', provider_url: 'https://p1.com', key: 'k1' },
        ],
        currentConfig: mockCurrentConfig,
      },
    });

    expect(wrapper.find('.preset-count').text()).toBe('1');
    expect(wrapper.find('.modal-footer').exists()).toBe(false);
    expect(wrapper.find('.footer-tip').exists()).toBe(false);
    expect(wrapper.find('.btn-close').exists()).toBe(false);
  });

  it('单击任意项应触发 select-preset 事件，双击任意项均应触发 apply-preset 事件，并支持编辑与删除', async () => {
    const mockPresets = [
      { id: 'p1', name: '预设 1', provider_url: 'https://p1.com', key: 'k1' },
      {
        id: 'p2',
        name: '已激活预设',
        provider_url: mockCurrentConfig.provider_url,
        key: mockCurrentConfig.key,
      },
    ];

    const wrapper = mount(PresetListModal, {
      props: {
        visible: true,
        presets: mockPresets,
        currentConfig: mockCurrentConfig,
      },
    });

    const items = wrapper.findAll('.preset-item');
    expect(items[0].attributes('aria-current')).toBeUndefined();
    expect(items[1].attributes('aria-current')).toBe('true');

    await items[0].trigger('click');
    expect(wrapper.emitted('select-preset')).toHaveLength(1);
    expect(wrapper.emitted('select-preset')?.[0]).toEqual([mockPresets[0]]);
    expect(wrapper.emitted('apply-preset')).toBeFalsy();

    await items[0].trigger('dblclick');
    await items[1].trigger('dblclick');
    expect(wrapper.emitted('apply-preset')).toHaveLength(2);
    expect(wrapper.emitted('apply-preset')?.[0]).toEqual([mockPresets[0]]);
    expect(wrapper.emitted('apply-preset')?.[1]).toEqual([mockPresets[1]]);

    await wrapper.find('[aria-label="编辑配置 预设 1"]').trigger('click');
    expect(wrapper.emitted('edit-preset')?.[0]).toEqual([mockPresets[0]]);

    await wrapper.find('[aria-label="删除配置 预设 1"]').trigger('click');
    expect(wrapper.emitted('delete-preset')?.[0]).toEqual([mockPresets[0]]);
  });

  it('开启模型列表覆盖时应比对模型别名以对齐生效态口径', () => {
    const { settings } = useSettings();
    settings.value.use_model_catalog_override = true;

    const wrapper = mount(PresetListModal, {
      props: {
        visible: true,
        presets: [
          {
            id: 'p-alias',
            name: '带别名配置',
            key: 'sk-test-123',
            provider_url: 'https://api.openai.com/v1',
            model_aliases: [{ slug: 'gpt-6.3-astra', display_name: '6.3 Astra' }],
          },
        ],
        currentConfig: {
          ...mockCurrentConfig,
          model_aliases: [{ slug: 'gpt-6.3-astra', display_name: '不同别名' }],
        },
      },
    });

    expect(wrapper.find('.preset-item').attributes('aria-current')).toBeUndefined();
    expect(wrapper.find('.preset-item').classes()).not.toContain('is-active');
  });

  it('存在多个预设时整项支持指针拖拽重排且松手后不误触切换', async () => {
    const mockPresets = [
      { id: 'p1', name: '预设 1', provider_url: 'https://p1.com', key: 'k1' },
      { id: 'p2', name: '预设 2', provider_url: 'https://p2.com', key: 'k2' },
    ];

    const wrapper = mount(PresetListModal, {
      props: {
        visible: true,
        presets: mockPresets,
        currentConfig: mockCurrentConfig,
      },
    });

    const items = wrapper.findAll('.preset-item');
    expect(items).toHaveLength(2);
    expect(items[0].attributes('data-draggable')).toBe('true');
    expect(items[1].attributes('data-draggable')).toBe('true');
    expect(items[0].attributes('draggable')).toBe('false');

    mockItemRect(items[0].element, 100, 50);
    mockItemRect(items[1].element, 156, 50);

    items[0].element.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        clientX: 100,
        clientY: 125,
        button: 0,
        pointerId: 1,
      })
    );

    window.dispatchEvent(
      new PointerEvent('pointermove', {
        bubbles: true,
        clientX: 100,
        clientY: 180,
        pointerId: 1,
      })
    );
    await wrapper.vm.$nextTick();

    expect(items[0].classes()).toContain('is-dragging');
    expect(items[1].classes()).toContain('is-drag-over');

    window.dispatchEvent(
      new PointerEvent('pointerup', {
        bubbles: true,
        clientX: 100,
        clientY: 180,
        pointerId: 1,
      })
    );
    await wrapper.vm.$nextTick();

    expect(wrapper.emitted('reorder-presets')).toBeTruthy();
    expect(wrapper.emitted('reorder-presets')?.[0]).toEqual([0, 1]);

    await items[1].trigger('click');
    await items[1].trigger('dblclick');
    expect(wrapper.emitted('apply-preset')).toBeFalsy();
  });

  it('拖拽过程中按 ESC 仅取消拖拽而不关闭弹窗', async () => {
    const mockPresets = [
      { id: 'p1', name: '预设 1', provider_url: 'https://p1.com', key: 'k1' },
      { id: 'p2', name: '预设 2', provider_url: 'https://p2.com', key: 'k2' },
    ];

    const wrapper = mount(PresetListModal, {
      props: {
        visible: true,
        presets: mockPresets,
        currentConfig: mockCurrentConfig,
      },
    });

    const items = wrapper.findAll('.preset-item');
    mockItemRect(items[0].element, 100, 50);
    mockItemRect(items[1].element, 156, 50);

    items[0].element.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        clientX: 100,
        clientY: 125,
        button: 0,
        pointerId: 1,
      })
    );
    window.dispatchEvent(
      new PointerEvent('pointermove', {
        bubbles: true,
        clientX: 100,
        clientY: 180,
        pointerId: 1,
      })
    );
    await wrapper.vm.$nextTick();
    expect(items[0].classes()).toContain('is-dragging');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    await wrapper.vm.$nextTick();

    expect(items[0].classes()).not.toContain('is-dragging');
    expect(wrapper.emitted('reorder-presets')).toBeFalsy();
    expect(wrapper.emitted('close')).toBeFalsy();
  });

  it('仅有 1 个预设时卡片不可拖拽', () => {
    const singlePreset = [
      { id: 'p1', name: '单个预设', provider_url: 'https://p1.com', key: 'k1' },
    ];

    const wrapper = mount(PresetListModal, {
      props: {
        visible: true,
        presets: singlePreset,
        currentConfig: mockCurrentConfig,
      },
    });

    const items = wrapper.findAll('.preset-item');
    expect(items).toHaveLength(1);
    expect(items[0].attributes('data-draggable')).toBe('false');
    expect(items[0].attributes('draggable')).toBe('false');
  });
});
