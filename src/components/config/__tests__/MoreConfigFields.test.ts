import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount } from '@vue/test-utils';
import MoreConfigFields, { MORE_CONFIG_META } from '../MoreConfigFields.vue';

vi.mock('../../../utils/modelFetcher', () => ({
  fetchProviderModels: vi.fn().mockResolvedValue([]),
  clearModelFetchCache: vi.fn(),
  buildModelsUrl: vi.fn(),
  parseModelList: vi.fn(),
}));

describe('MoreConfigFields.vue component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('正确渲染 5 个无嵌套卡片的核心配置项及其单一事实来源的标题与说明文本', () => {
    const wrapper = mount(MoreConfigFields, {
      props: {
        model: 'gpt-6.3-astra',
        reasoningEffort: 'medium',
        modelContextWindow: '272000',
        modelAutoCompactTokenLimit: '244800',
        modelAliases: [{ slug: 'gpt-6.3-astra', display_name: '6.3 Astra' }],
      },
    });

    const items = wrapper.findAll('.config-field');
    expect(items.length).toBe(5);

    // 标题不含英文括号后缀，且严格等于 MORE_CONFIG_META
    expect(items[0].find('.field-label').text()).toBe(MORE_CONFIG_META.model.label);
    expect(items[0].find('.field-label').text()).not.toContain('(');
    expect(items[0].find('.field-label').attributes('title')).toBe(MORE_CONFIG_META.model.title);

    expect(items[1].find('.field-label').text()).toBe(MORE_CONFIG_META.reasoningEffort.label);
    expect(items[1].find('.field-label').text()).not.toContain('(');
    expect(items[1].find('.field-label').attributes('title')).toBe(
      MORE_CONFIG_META.reasoningEffort.title
    );

    expect(items[2].find('.field-label').text()).toBe(MORE_CONFIG_META.contextWindow.label);
    expect(items[2].find('.field-label').text()).not.toContain('(');
    expect(items[2].find('.field-label').attributes('title')).toBe(
      MORE_CONFIG_META.contextWindow.title
    );

    expect(items[3].find('.field-label').text()).toBe(
      MORE_CONFIG_META.autoCompactTokenLimit.label
    );
    expect(items[3].find('.field-label').text()).not.toContain('(');
    expect(items[3].find('.field-label').attributes('title')).toBe(
      MORE_CONFIG_META.autoCompactTokenLimit.title
    );

    expect(items[4].find('.field-label').text()).toBe(MORE_CONFIG_META.aliases.label);
    expect(items[4].find('.field-label').text()).not.toContain('(');
    expect(items[4].find('.field-label').attributes('title')).toBe(
      MORE_CONFIG_META.aliases.title
    );
  });

  it('网格容器包含前四项 1fr 并排类名设置', () => {
    const wrapper = mount(MoreConfigFields, {
      props: {
        model: '',
        reasoningEffort: '',
      },
    });

    const grid = wrapper.find('.more-config-fields-grid');
    expect(grid.exists()).toBe(true);

    expect(wrapper.find('.field-model').exists()).toBe(true);
    expect(wrapper.find('.field-reasoning').exists()).toBe(true);
    expect(wrapper.find('.field-context-window').exists()).toBe(true);
    expect(wrapper.find('.field-auto-compact').exists()).toBe(true);
  });

  it('在模型列表标题行直接提供覆盖开关并触发 update:modelCatalogOverride 事件', async () => {
    const wrapper = mount(MoreConfigFields, {
      props: {
        model: '',
        modelCatalogOverride: false,
      },
    });

    const toggleSwitch = wrapper.find('[aria-label="切换使用软件模型列表覆盖"]');
    expect(toggleSwitch.exists()).toBe(true);
    expect(toggleSwitch.attributes('aria-checked')).toBe('false');
    expect(wrapper.find('.override-notice').text()).toContain('Codex 保持原生模型列表');
    expect(wrapper.find('.override-notice').text()).not.toContain('系统设置');
    expect(wrapper.find('.model-alias-list').classes()).toContain('is-inactive-override');

    await toggleSwitch.trigger('click');
    expect(wrapper.emitted('update:modelCatalogOverride')?.[0]).toEqual([true]);

    await wrapper.setProps({ modelCatalogOverride: true });
    expect(toggleSwitch.attributes('aria-checked')).toBe('true');
    expect(wrapper.find('.override-notice').text()).toContain('替换原生模型');
    expect(wrapper.find('.override-notice').text()).not.toContain('6.3-astra');
    expect(wrapper.find('.model-alias-list').classes()).not.toContain('is-inactive-override');
  });

  it('输入自定义模型触发 update:model 与 update:modelValue 事件', async () => {
    const wrapper = mount(MoreConfigFields, {
      props: {
        model: 'gpt-4o',
      },
    });

    const input = wrapper.find<HTMLInputElement>('#custom-model-input');
    await input.setValue('gpt-6.3-astra');

    expect(wrapper.emitted('update:model')?.[0]).toEqual(['gpt-6.3-astra']);
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['gpt-6.3-astra']);
  });

  it('修改思考强度触发 update:reasoningEffort 事件', async () => {
    const wrapper = mount(MoreConfigFields, {
      props: {
        reasoningEffort: 'low',
      },
    });

    const arrow = wrapper.find('.field-reasoning .btn-arrow');
    await arrow.trigger('click');

    const options = wrapper.findAll('.field-reasoning .dropdown-item');
    const highOption = options.find((opt) => opt.text().includes('high'));
    expect(highOption).toBeDefined();
    await highOption!.trigger('click');

    expect(wrapper.emitted('update:reasoningEffort')?.[0]).toEqual(['high']);
  });

  it('编辑模型别名触发 update:modelAliases 事件', async () => {
    const wrapper = mount(MoreConfigFields, {
      props: {
        modelAliases: [{ slug: 'gpt-6.3-astra', display_name: 'Old Name' }],
        apiKey: 'sk-test',
        providerUrl: 'https://api.example.com/v1',
      },
    });

    const aliasInput = wrapper.find<HTMLInputElement>('input[id$="-alias"]');
    await aliasInput.setValue('New Alias');

    expect(wrapper.emitted('update:modelAliases')?.[0]).toEqual([
      [{ slug: 'gpt-6.3-astra', display_name: 'New Alias' }],
    ]);
  });

  it('支持传入 idPrefix 适配弹窗场景', () => {
    const wrapper = mount(MoreConfigFields, {
      props: {
        idPrefix: 'modal-preset',
      },
    });

    expect(wrapper.find('#modal-preset-model').exists()).toBe(true);
    expect(wrapper.find('#modal-preset-reasoning').exists()).toBe(true);
    expect(wrapper.find('#modal-preset-context-window').exists()).toBe(true);
    expect(wrapper.find('#modal-preset-auto-compact').exists()).toBe(true);
    expect(wrapper.find('#modal-preset-catalog-override').exists()).toBe(true);
    expect(wrapper.find('.model-alias-list').exists()).toBe(true);
  });

  it('输入上下文窗口与自动压缩阈值应过滤非数字并触发 update 事件', async () => {
    const wrapper = mount(MoreConfigFields, {
      props: {
        modelContextWindow: '',
        modelAutoCompactTokenLimit: '',
      },
    });

    const contextInput = wrapper.find<HTMLInputElement>('#context-window-input');
    await contextInput.setValue('272abc000');
    expect(contextInput.element.value).toBe('272000');
    expect(wrapper.emitted('update:modelContextWindow')?.[0]).toEqual(['272000']);
    expect(wrapper.emitted('update:modelAutoCompactTokenLimit')?.[0]).toEqual(['244800']);

    const compactInput = wrapper.find<HTMLInputElement>('#auto-compact-token-limit-input');
    await compactInput.setValue('200000');
    expect(wrapper.emitted('update:modelAutoCompactTokenLimit')?.[1]).toEqual(['200000']);
  });

  it('上下文窗口支持常用值下拉选择（272k/500k/1M）并自动联动 0.9 倍压缩阈值', async () => {
    const wrapper = mount(MoreConfigFields, {
      props: {
        modelContextWindow: '',
        modelAutoCompactTokenLimit: '',
      },
    });

    const contextField = wrapper.find('.field-context-window');
    await contextField.find('.btn-arrow').trigger('click');

    const options = contextField.findAll('.dropdown-item');
    const labels = options.map((opt) => opt.find('.item-label').text());
    expect(labels).toContain('272k');
    expect(labels).toContain('500k');
    expect(labels).toContain('1M');

    const opt500k = options.find((opt) => opt.find('.item-label').text() === '500k');
    expect(opt500k).toBeDefined();
    await opt500k!.trigger('click');

    expect(wrapper.emitted('update:modelContextWindow')?.[0]).toEqual(['500000']);
    expect(wrapper.emitted('update:modelAutoCompactTokenLimit')?.[0]).toEqual(['450000']);
  });

  it('手动调整压缩阈值时不能超过当前上下文窗口', async () => {
    const wrapper = mount(MoreConfigFields, {
      props: {
        modelContextWindow: '272000',
        modelAutoCompactTokenLimit: '244800',
      },
    });

    const compactInput = wrapper.find<HTMLInputElement>('#auto-compact-token-limit-input');
    await compactInput.setValue('300000');
    expect(compactInput.element.value).toBe('272000');
    expect(wrapper.emitted('update:modelAutoCompactTokenLimit')?.[0]).toEqual(['272000']);
  });

  it('模型别名列表始终占据两列宽度', () => {
    const wrapper = mount(MoreConfigFields, {
      props: {
        modelAliases: [],
      },
    });

    const aliasesField = wrapper.find('.field-aliases');
    expect(aliasesField.classes()).toContain('col-span-2');
  });
});
