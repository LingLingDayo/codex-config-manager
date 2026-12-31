import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, enableAutoUnmount } from '@vue/test-utils';
import PresetModal from '../PresetModal.vue';
import { useSettings, resetSettingsState } from '../../composables/useSettings';

enableAutoUnmount(afterEach);

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));

vi.mock('../../utils/modelFetcher', () => ({
  fetchProviderModels: vi.fn().mockResolvedValue([]),
  clearModelFetchCache: vi.fn(),
  buildModelsUrl: vi.fn(),
  parseModelList: vi.fn(),
}));

describe('PresetModal.vue component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    resetSettingsState();
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('visible 为 false 时不应渲染模态框', () => {
    const wrapper = mount(PresetModal, {
      props: {
        visible: false,
        title: '编辑中转站配置',
        initialData: null,
      },
    });

    expect(wrapper.find('.modal-backdrop').exists()).toBe(false);
  });

  it('show_provider_presets 为 true 时应渲染可键盘聚焦的快捷按钮标签且表单标题不含英文括号后缀', () => {
    const { settings } = useSettings();
    settings.value.show_provider_presets = true;

    const wrapper = mount(PresetModal, {
      props: {
        visible: true,
        title: '编辑中转站配置',
        initialData: null,
      },
    });

    expect(wrapper.find('.modal-dialog').attributes('role')).toBe('dialog');
    expect(wrapper.find('.modal-dialog').attributes('aria-modal')).toBe('true');
    expect(wrapper.find('label[for="modal-preset-url"]').text()).not.toContain('Base URL');

    expect(wrapper.find('.preset-chips').exists()).toBe(true);
    const chips = wrapper.findAll('button.chip');
    expect(chips.length).toBeGreaterThan(0);
    expect(chips[0].attributes('type')).toBe('button');
  });

  it('show_provider_presets 为 false 时不应渲染快捷标签', () => {
    const { settings } = useSettings();
    settings.value.show_provider_presets = false;

    const wrapper = mount(PresetModal, {
      props: {
        visible: true,
        title: '编辑中转站配置',
        initialData: null,
      },
    });

    expect(wrapper.find('.preset-chips').exists()).toBe(false);
  });

  it('点击关闭按钮触发 close，且存在确认弹窗时 Esc 不穿透关闭', async () => {
    const wrapper = mount(PresetModal, {
      props: {
        visible: true,
        title: '编辑中转站配置',
        initialData: null,
      },
      attachTo: document.body,
    });

    const confirmBackdrop = document.createElement('div');
    confirmBackdrop.className = 'confirm-backdrop';
    document.body.appendChild(confirmBackdrop);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(wrapper.emitted('close')).toBeUndefined();

    confirmBackdrop.remove();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(wrapper.emitted('close')).toHaveLength(1);

    await wrapper.find('.modal-close-btn').trigger('click');
    expect(wrapper.emitted('close')).toHaveLength(2);

    wrapper.unmount();
  });

  it('点击预设标签时应填充 URL 并同步 aria-pressed', async () => {
    const { settings } = useSettings();
    settings.value.show_provider_presets = true;

    const wrapper = mount(PresetModal, {
      props: {
        visible: true,
        title: '编辑中转站配置',
        initialData: null,
      },
    });

    const chips = wrapper.findAll('button.chip');
    const openaiChip = chips.find((c) => c.text().includes('OpenAI'));
    expect(openaiChip).toBeDefined();
    await openaiChip!.trigger('click');

    const urlInput = wrapper.find<HTMLInputElement>('#modal-preset-url');
    expect(urlInput.element.value).toBe('https://api.openai.com/v1');
    expect(openaiChip!.attributes('aria-pressed')).toBe('true');
  });

  it('纯空格必填项应被拦截并显示错误提示', async () => {
    const wrapper = mount(PresetModal, {
      props: {
        visible: true,
        title: '新增中转站配置',
        initialData: null,
      },
    });

    await wrapper.find('#modal-preset-name').setValue('   ');
    await wrapper.find('#modal-preset-url').setValue('https://api.example.com/v1');
    await wrapper.find('#modal-preset-key').setValue('sk-abc123');
    await wrapper.find('form.modal-form').trigger('submit.prevent');

    expect(wrapper.emitted('save')).toBeUndefined();
    expect(wrapper.find('[role="alert"]').text()).toBe('请输入配置名称');
  });

  it('切换 API Key 显隐应更新 input type 与 aria-pressed', async () => {
    const wrapper = mount(PresetModal, {
      props: {
        visible: true,
        title: '编辑中转站配置',
        initialData: null,
      },
    });

    const toggleBtn = wrapper.find('.password-wrapper .icon-button');
    const keyInput = wrapper.find('#modal-preset-key');
    expect(keyInput.attributes('type')).toBe('password');
    expect(toggleBtn.attributes('aria-pressed')).toBe('false');

    await toggleBtn.trigger('click');
    expect(keyInput.attributes('type')).toBe('text');
    expect(toggleBtn.attributes('aria-pressed')).toBe('true');
  });

  it('默认情况下不显示更多配置，点击切换按钮后展开显示', async () => {
    const wrapper = mount(PresetModal, {
      props: {
        visible: true,
        title: '编辑中转站配置',
        initialData: null,
      },
    });

    const toggleBtn = wrapper.find('.more-config-toggle');
    expect(toggleBtn.exists()).toBe(true);
    expect(toggleBtn.attributes('aria-expanded')).toBe('false');
    expect(wrapper.find('.more-config-fields').exists()).toBe(false);

    await toggleBtn.trigger('click');
    expect(toggleBtn.attributes('aria-expanded')).toBe('true');
    expect(wrapper.find('.more-config-fields').exists()).toBe(true);
    expect(wrapper.find('#modal-preset-model').exists()).toBe(true);
    expect(wrapper.find('#modal-preset-reasoning').exists()).toBe(true);
    expect(wrapper.find('#modal-preset-context-window').exists()).toBe(true);
    expect(wrapper.find('#modal-preset-auto-compact').exists()).toBe(true);
    expect(wrapper.find('.model-alias-list').exists()).toBe(true);

    await toggleBtn.trigger('click');
    expect(wrapper.find('.more-config-fields').exists()).toBe(false);
  });

  it('当 initialData 包含更多配置时应显示已配置徽章并在展开后正确回填', async () => {
    const wrapper = mount(PresetModal, {
      props: {
        visible: true,
        title: '编辑中转站配置',
        initialData: {
          id: 'p1',
          name: '高强度推理配置',
          provider_url: 'https://api.openai.com/v1',
          key: 'sk-test',
          model: 'gpt-6.3-astra',
          model_reasoning_effort: 'high',
          model_aliases: [{ slug: 'gpt-6.3-astra', display_name: '6.3 Astra' }],
        },
      },
    });

    expect(wrapper.find('.configured-badge').exists()).toBe(true);
    expect(wrapper.find('.configured-badge').text()).toBe('已配置');

    await wrapper.find('.more-config-toggle').trigger('click');
    const modelInput = wrapper.find<HTMLInputElement>('#modal-preset-model');
    const aliasInput = wrapper.find<HTMLInputElement>('input[id$="-alias"]');

    expect(modelInput.element.value).toBe('gpt-6.3-astra');
    expect(aliasInput.element.value).toBe('6.3 Astra');
  });

  it('提交表单时应完整保存包含更多配置且已 trim 的预设数据', async () => {
    const wrapper = mount(PresetModal, {
      props: {
        visible: true,
        title: '新增中转站配置',
        initialData: null,
      },
    });

    await wrapper.find('#modal-preset-name').setValue('  主力模型  ');
    await wrapper.find('#modal-preset-url').setValue('  https://api.example.com/v1  ');
    await wrapper.find('#modal-preset-key').setValue('  sk-abc123456  ');

    await wrapper.find('.more-config-toggle').trigger('click');
    await wrapper.find('#modal-preset-model').setValue('gpt-6.3-astra');
    await wrapper.find('#modal-preset-context-window').setValue('272000');
    await wrapper.find('#modal-preset-auto-compact').setValue('244800');
    await wrapper.find('#modal-preset-catalog-override').trigger('click');
    await wrapper.find('.model-alias-list .btn-text:last-child').trigger('click');
    const slugInput = wrapper.find<HTMLInputElement>('input[id$="-slug"]');
    const aliasInput = wrapper.find<HTMLInputElement>('input[id$="-alias"]');
    await slugInput.setValue('gpt-6.3-astra');
    await aliasInput.setValue('6.3 Astra');

    await wrapper.find('form.modal-form').trigger('submit.prevent');

    const emitted = wrapper.emitted('save');
    expect(emitted).toBeTruthy();
    expect(emitted![0][0]).toEqual({
      id: undefined,
      name: '主力模型',
      provider_url: 'https://api.example.com/v1',
      key: 'sk-abc123456',
      model: 'gpt-6.3-astra',
      model_reasoning_effort: '',
      model_aliases: [{ slug: 'gpt-6.3-astra', display_name: '6.3 Astra' }],
      model_catalog_override: true,
      model_context_window: 272000,
      model_auto_compact_token_limit: 244800,
    });
  });

  it('仅配置上下文长度时应显示已配置徽章，且非法值 0 应拦截提交', async () => {
    const wrapper = mount(PresetModal, {
      props: {
        visible: true,
        title: '编辑中转站配置',
        initialData: {
          id: 'p_ctx',
          name: '大上下文站',
          provider_url: 'https://api.example.com/v1',
          key: 'sk-ctx',
          model_context_window: 272000,
          model_auto_compact_token_limit: 244800,
        },
      },
    });

    expect(wrapper.find('.configured-badge').exists()).toBe(true);
    await wrapper.find('.more-config-toggle').trigger('click');
    expect(
      wrapper.find<HTMLInputElement>('#modal-preset-context-window').element.value
    ).toBe('272000');
    expect(
      wrapper.find<HTMLInputElement>('#modal-preset-auto-compact').element.value
    ).toBe('244800');

    await wrapper.find('#modal-preset-context-window').setValue('0');
    await wrapper.find('form.modal-form').trigger('submit.prevent');
    expect(wrapper.emitted('save')).toBeUndefined();
  });

  it('预设弹窗中上下文窗口支持常用值选择、0.9 倍联动及上限钳制', async () => {
    const wrapper = mount(PresetModal, {
      props: {
        visible: true,
        title: '新增中转站配置',
        initialData: null,
      },
    });

    await wrapper.find('#modal-preset-name').setValue('百万上下文站');
    await wrapper.find('#modal-preset-url').setValue('https://api.example.com/v1');
    await wrapper.find('#modal-preset-key').setValue('sk-1m-key');
    await wrapper.find('.more-config-toggle').trigger('click');

    const contextField = wrapper.find('.field-context-window');
    await contextField.find('.btn-arrow').trigger('click');
    const opt1M = contextField
      .findAll('.dropdown-item')
      .find((opt) => opt.find('.item-label').text() === '1M');
    expect(opt1M).toBeDefined();
    await opt1M!.trigger('click');

    const compactInput = wrapper.find<HTMLInputElement>('#modal-preset-auto-compact');
    expect(compactInput.element.value).toBe('900000');

    await compactInput.setValue('1200000');
    expect(compactInput.element.value).toBe('1000000');

    await wrapper.find('form.modal-form').trigger('submit.prevent');
    expect(wrapper.emitted('save')?.[0]?.[0]).toEqual(
      expect.objectContaining({
        model_catalog_override: false,
        model_context_window: 1000000,
        model_auto_compact_token_limit: 1000000,
      })
    );
  });

  it('仅开启模型列表覆盖开关时应显示已配置徽章并在展开后正确回填开关状态', async () => {
    const wrapper = mount(PresetModal, {
      props: {
        visible: true,
        title: '编辑中转站配置',
        initialData: {
          id: 'p_override',
          name: '覆盖模型列表站',
          provider_url: 'https://api.example.com/v1',
          key: 'sk-override',
          model_catalog_override: true,
        },
      },
    });

    expect(wrapper.find('.configured-badge').exists()).toBe(true);
    await wrapper.find('.more-config-toggle').trigger('click');
    const overrideSwitch = wrapper.find('#modal-preset-catalog-override');
    expect(overrideSwitch.attributes('aria-checked')).toBe('true');
  });
});
