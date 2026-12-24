import { describe, it, expect, vi, beforeEach } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import ModelAliasList from '../ModelAliasList.vue';
import * as modelFetcher from '../../../utils/modelFetcher';

describe('ModelAliasList.vue component', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('未配置 key 或 url 时仅展示工具栏且不渲染原生 datalist', () => {
    const wrapper = mount(ModelAliasList, {
      props: {
        modelValue: [{ slug: 'gpt-6.3-astra', display_name: '6.3 Astra' }],
        autoFetch: false,
      },
    });

    expect(wrapper.find('.list-toolbar').exists()).toBe(true);
    expect(wrapper.find('.list-head').exists()).toBe(false);
    expect(wrapper.find('.list-body').exists()).toBe(false);
    expect(wrapper.find('.list-empty').exists()).toBe(false);
    expect(wrapper.find('datalist').exists()).toBe(false);
    expect(wrapper.findAll('.alias-row').length).toBe(0);
  });

  it('渲染已有别名行、支持修改右侧别名且不包含原生 datalist', async () => {
    const wrapper = mount(ModelAliasList, {
      props: {
        modelValue: [{ slug: 'gpt-6.3-astra', display_name: '6.3 Astra' }],
        apiKey: 'sk-test',
        providerUrl: 'https://api.example.com/v1',
        autoFetch: false,
      },
    });

    const slugInput = wrapper.find<HTMLInputElement>('input[id$="-slug"]');
    const aliasInput = wrapper.find<HTMLInputElement>('input[id$="-alias"]');
    expect(slugInput.element.value).toBe('gpt-6.3-astra');
    expect(slugInput.attributes('list')).toBeUndefined();
    expect(wrapper.find('datalist').exists()).toBe(false);
    expect(aliasInput.element.value).toBe('6.3 Astra');

    await aliasInput.setValue('Astra Max');
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([
      [{ slug: 'gpt-6.3-astra', display_name: 'Astra Max' }],
    ]);
  });

  it('overrideEnabled 为 false 时添加弱化样式类，重复模型 ID 时添加告警标记', () => {
    const wrapper = mount(ModelAliasList, {
      props: {
        modelValue: [
          { slug: 'gpt-6.3-astra', display_name: 'A' },
          { slug: 'gpt-6.3-astra', display_name: 'B' },
        ],
        apiKey: 'sk-test',
        providerUrl: 'https://api.example.com/v1',
        autoFetch: false,
        overrideEnabled: false,
      },
    });

    expect(wrapper.find('.model-alias-list').classes()).toContain('is-inactive-override');
    const slugInputs = wrapper.findAll('input[id$="-slug"]');
    expect(slugInputs[0].classes()).toContain('is-duplicate');
    expect(slugInputs[1].classes()).toContain('is-duplicate');
  });

  it('点击新增与删除应增删一行', async () => {
    const wrapper = mount(ModelAliasList, {
      props: {
        modelValue: [],
        apiKey: 'sk-test',
        providerUrl: 'https://api.example.com/v1',
        autoFetch: false,
      },
    });

    const buttons = wrapper.findAll('.btn-text');
    const addBtn = buttons.find((btn) => btn.text().includes('新增'));
    expect(addBtn).toBeDefined();
    await addBtn!.trigger('click');

    expect(wrapper.findAll('.alias-row').length).toBe(1);
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([[{ slug: '', display_name: '' }]]);

    await wrapper.find('.btn-remove').trigger('click');
    expect(wrapper.findAll('.alias-row').length).toBe(0);
  });

  it('展开时若已配置 key 与 url 应自动拉取并填入默认别名', async () => {
    vi.spyOn(modelFetcher, 'fetchProviderModels').mockResolvedValue(['gpt-6.3-astra', 'glm-5.3']);

    const wrapper = mount(ModelAliasList, {
      props: {
        modelValue: [],
        apiKey: 'sk-test',
        providerUrl: 'https://api.example.com/v1',
        autoFetch: true,
      },
    });

    await flushPromises();

    expect(modelFetcher.fetchProviderModels).toHaveBeenCalledWith(
      'https://api.example.com/v1',
      'sk-test',
      { forceRefresh: false }
    );
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([
      [
        { slug: 'gpt-6.3-astra', display_name: 'gpt-6.3-astra' },
        { slug: 'glm-5.3', display_name: 'glm-5.3' },
      ],
    ]);
    expect(wrapper.emitted('fetched')?.[0]).toEqual([['gpt-6.3-astra', 'glm-5.3']]);
  });

  it('已有别名时自动拉取不会覆盖自定义名称', async () => {
    vi.spyOn(modelFetcher, 'fetchProviderModels').mockResolvedValue(['gpt-6.3-astra', 'glm-5.3']);

    const wrapper = mount(ModelAliasList, {
      props: {
        modelValue: [{ slug: 'gpt-6.3-astra', display_name: '6.3 Astra' }],
        apiKey: 'sk-test',
        providerUrl: 'https://api.example.com/v1',
        autoFetch: true,
      },
    });

    await flushPromises();
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
    expect(wrapper.find<HTMLInputElement>('input[id$="-alias"]').element.value).toBe('6.3 Astra');
  });

  it('手动刷新以 forceRefresh: true 拉取并把尚未存在的模型追加进列表', async () => {
    const spy = vi
      .spyOn(modelFetcher, 'fetchProviderModels')
      .mockResolvedValue(['gpt-6.3-astra', 'glm-5.3']);

    const wrapper = mount(ModelAliasList, {
      props: {
        modelValue: [{ slug: 'gpt-6.3-astra', display_name: '6.3 Astra' }],
        apiKey: 'sk-test',
        providerUrl: 'https://api.example.com/v1',
        autoFetch: false,
      },
    });

    const refreshBtn = wrapper.findAll('.btn-text').find((btn) => btn.text().includes('刷新'));
    await refreshBtn!.trigger('click');
    await flushPromises();

    expect(spy).toHaveBeenCalledWith('https://api.example.com/v1', 'sk-test', {
      forceRefresh: true,
    });
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([
      [
        { slug: 'gpt-6.3-astra', display_name: '6.3 Astra' },
        { slug: 'glm-5.3', display_name: 'glm-5.3' },
      ],
    ]);
  });

  it('获取模型列表失败时正确展示错误信息且不包含中转站字样，切换站点后清空旧报错', async () => {
    vi.spyOn(modelFetcher, 'fetchProviderModels').mockRejectedValue(
      new Error('获取模型列表失败: Failed to fetch')
    );

    const wrapper = mount(ModelAliasList, {
      props: {
        modelValue: [],
        apiKey: 'sk-test',
        providerUrl: 'https://api.example.com/v1',
        autoFetch: true,
      },
    });

    await flushPromises();

    const statusEl = wrapper.find('.list-status');
    expect(statusEl.classes()).toContain('error');
    expect(statusEl.text()).toBe('获取模型列表失败: Failed to fetch');
    expect(statusEl.text()).not.toContain('中转站');

    await wrapper.setProps({ providerUrl: 'https://api.other.com/v1' });
    expect(wrapper.find('.list-status').classes()).not.toContain('error');
  });

  it('获取到空模型列表时提示未获取到可用模型且不包含中转站字样', async () => {
    vi.spyOn(modelFetcher, 'fetchProviderModels').mockResolvedValue([]);

    const wrapper = mount(ModelAliasList, {
      props: {
        modelValue: [],
        apiKey: 'sk-test',
        providerUrl: 'https://api.example.com/v1',
        autoFetch: true,
      },
    });

    await flushPromises();

    const statusEl = wrapper.find('.list-status');
    expect(statusEl.text()).toBe('未获取到可用模型');
    expect(statusEl.text()).not.toContain('中转站');
  });
});
