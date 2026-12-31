import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import ConfigDrawer from '../ConfigDrawer.vue';

enableAutoUnmount(afterEach);

vi.mock('../../utils/modelFetcher', () => ({
  fetchProviderModels: vi.fn().mockResolvedValue([]),
  clearModelFetchCache: vi.fn(),
  buildModelsUrl: vi.fn(),
  parseModelList: vi.fn(),
}));

describe('ConfigDrawer.vue component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('visible 为 false 时不显示抽屉', () => {
    const wrapper = mount(ConfigDrawer, {
      props: {
        visible: false,
        modelValue: '',
        reasoningEffort: '',
      },
    });

    expect(wrapper.find('.drawer-panel').exists()).toBe(false);
  });

  it('visible 为 true 时渲染无嵌套卡片的两列配置网格且模型列表占满整行', () => {
    const wrapper = mount(ConfigDrawer, {
      props: {
        visible: true,
        modelValue: 'gpt-6.3-astra',
        reasoningEffort: 'persistent',
        modelContextWindow: '272000',
        modelAutoCompactTokenLimit: '244800',
        modelAliases: [{ slug: 'gpt-6.3-astra', display_name: '6.3 Astra' }],
        apiKey: 'sk-test',
        providerUrl: 'https://api.example.com/v1',
        modelCatalogOverride: false,
      },
      attachTo: document.body,
    });

    const panel = document.body.querySelector('.drawer-panel');
    expect(panel).not.toBeNull();
    expect(panel?.getAttribute('role')).toBe('dialog');
    expect(panel?.getAttribute('aria-modal')).toBe('true');

    const drawerContent = document.body.querySelector('.drawer-content');
    expect(drawerContent).not.toBeNull();

    const items = document.body.querySelectorAll('.config-field');
    expect(items.length).toBe(5);
    expect(items[0].classList.contains('col-span-1')).toBe(true);
    expect(items[1].classList.contains('col-span-1')).toBe(true);
    expect(items[2].classList.contains('col-span-1')).toBe(true);
    expect(items[3].classList.contains('col-span-1')).toBe(true);
    expect(items[4].classList.contains('col-span-2')).toBe(true);

    const aliasInput = document.body.querySelector(
      'input[id$="-alias"]'
    ) as HTMLInputElement;
    expect(aliasInput).not.toBeNull();
    expect(aliasInput.value).toBe('6.3 Astra');

    wrapper.unmount();
  });

  it('支持在抽屉内直接切换模型列表覆盖开关并触发 update:modelCatalogOverride 事件', async () => {
    const offWrapper = mount(ConfigDrawer, {
      props: {
        visible: true,
        modelValue: '',
        modelCatalogOverride: false,
      },
      attachTo: document.body,
    });

    const offSwitch = document.body.querySelector(
      '[aria-label="切换使用软件模型列表覆盖"]'
    ) as HTMLButtonElement;
    expect(offSwitch).not.toBeNull();
    expect(offSwitch.getAttribute('aria-checked')).toBe('false');
    expect(document.body.querySelector('.override-notice')?.textContent).toContain(
      'Codex 保持原生模型列表'
    );

    offSwitch.click();
    await offWrapper.vm.$nextTick();
    expect(offWrapper.emitted('update:modelCatalogOverride')?.[0]).toEqual([true]);
    offWrapper.unmount();

    const onWrapper = mount(ConfigDrawer, {
      props: {
        visible: true,
        modelValue: '',
        modelCatalogOverride: true,
      },
      attachTo: document.body,
    });

    const onSwitch = document.body.querySelector(
      '[aria-label="切换使用软件模型列表覆盖"]'
    ) as HTMLButtonElement;
    expect(onSwitch.getAttribute('aria-checked')).toBe('true');
    expect(document.body.querySelector('.override-notice')?.textContent).toContain('替换原生模型');
    onWrapper.unmount();
  });

  it('isDirty 为 true 时在抽屉头部显示未保存提示', () => {
    const wrapper = mount(ConfigDrawer, {
      props: {
        visible: true,
        modelValue: '',
        isDirty: true,
      },
      attachTo: document.body,
    });

    expect(document.body.querySelector('.drawer-dirty-hint')?.textContent).toContain('未保存');
    wrapper.unmount();
  });

  it('点击关闭按钮或按 Esc 键应触发 close 事件', async () => {
    const wrapper = mount(ConfigDrawer, {
      props: {
        visible: true,
        modelValue: '',
      },
      attachTo: document.body,
    });

    const closeBtn = document.body.querySelector('.btn-drawer-close') as HTMLButtonElement;
    expect(closeBtn).not.toBeNull();
    expect(closeBtn.getAttribute('aria-label')).toBe('关闭更多配置抽屉');

    closeBtn.click();
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('close')?.length).toBe(1);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('close')?.length).toBe(2);

    wrapper.unmount();
  });

  it('抽屉内存在展开的下拉浮层时，按 Esc 不应直接关闭抽屉', async () => {
    const wrapper = mount(ConfigDrawer, {
      props: {
        visible: true,
        modelValue: 'gpt-6.3-astra',
      },
      attachTo: document.body,
    });

    const input = document.body.querySelector('#custom-model-input') as HTMLInputElement;
    input.setAttribute('aria-expanded', 'true');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await wrapper.vm.$nextTick();
    expect(wrapper.emitted('close')).toBeFalsy();

    wrapper.unmount();
  });

  it('输入自定义模型与修改思考强度时触发对应的 update 事件', async () => {
    const wrapper = mount(ConfigDrawer, {
      props: {
        visible: true,
        modelValue: 'gpt-4o',
        reasoningEffort: 'low',
      },
      attachTo: document.body,
    });

    const modelInput = document.body.querySelector('#custom-model-input') as HTMLInputElement;
    expect(modelInput).not.toBeNull();
    modelInput.value = 'gpt-6.3-astra';
    modelInput.dispatchEvent(new Event('input'));
    await wrapper.vm.$nextTick();

    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['gpt-6.3-astra']);

    const effortInput = document.body.querySelector('.select-input') as HTMLInputElement;
    expect(effortInput).not.toBeNull();
    effortInput.value = 'persistent';
    effortInput.dispatchEvent(new Event('input'));
    await wrapper.vm.$nextTick();

    expect(wrapper.emitted('update:reasoningEffort')?.[0]).toEqual(['persistent']);

    wrapper.unmount();
  });

  it('编辑模型别名时触发 update:modelAliases 事件', async () => {
    const wrapper = mount(ConfigDrawer, {
      props: {
        visible: true,
        modelValue: 'gpt-6.3-astra',
        modelAliases: [{ slug: 'gpt-6.3-astra', display_name: '' }],
        apiKey: 'sk-test',
        providerUrl: 'https://api.example.com/v1',
      },
      attachTo: document.body,
    });

    const aliasInput = document.body.querySelector(
      'input[id$="-alias"]'
    ) as HTMLInputElement;
    expect(aliasInput).not.toBeNull();
    aliasInput.value = '6.3 Astra';
    aliasInput.dispatchEvent(new Event('input'));
    await wrapper.vm.$nextTick();

    expect(wrapper.emitted('update:modelAliases')?.[0]).toEqual([
      [{ slug: 'gpt-6.3-astra', display_name: '6.3 Astra' }],
    ]);

    wrapper.unmount();
  });

  it('修改上下文窗口与自动压缩阈值时触发对应的 update 事件', async () => {
    const wrapper = mount(ConfigDrawer, {
      props: {
        visible: true,
        modelValue: 'gpt-6.3-astra',
        modelContextWindow: '',
        modelAutoCompactTokenLimit: '',
      },
      attachTo: document.body,
    });

    const contextInput = document.body.querySelector('#context-window-input') as HTMLInputElement;
    expect(contextInput).not.toBeNull();
    contextInput.value = '272000';
    contextInput.dispatchEvent(new Event('input'));
    await wrapper.vm.$nextTick();

    expect(wrapper.emitted('update:modelContextWindow')?.[0]).toEqual(['272000']);

    const compactInput = document.body.querySelector(
      '#auto-compact-token-limit-input'
    ) as HTMLInputElement;
    expect(compactInput).not.toBeNull();
    compactInput.value = '244800';
    compactInput.dispatchEvent(new Event('input'));
    await wrapper.vm.$nextTick();

    expect(wrapper.emitted('update:modelAutoCompactTokenLimit')?.[0]).toEqual(['244800']);

    wrapper.unmount();
  });
});
