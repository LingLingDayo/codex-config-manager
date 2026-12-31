import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount } from '@vue/test-utils';
import CurrentConfigCard from '../CurrentConfigCard.vue';
import type { CodexConfig } from '../../types/config';
import { copyToClipboard } from '../../utils/clipboard';

vi.mock('../../utils/clipboard', () => ({
  copyToClipboard: vi.fn(),
}));

const mockConfig: CodexConfig = {
  key: 'sk-test-key-123456',
  provider_url: 'https://api.openai.com/v1',
  model: 'gpt-4o',
  model_reasoning_effort: 'high',
  model_display_name: '4o 别名',
  model_aliases: [{ slug: 'gpt-4o', display_name: '4o 别名' }],
  is_enabled: true,
};

describe('CurrentConfigCard.vue component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(copyToClipboard).mockResolvedValue(true);
  });

  it('API Key 右侧提供复制按钮并复制当前 Key', async () => {
    const wrapper = mount(CurrentConfigCard, {
      props: {
        config: mockConfig,
        isLoading: false,
      },
    });

    const copyBtn = wrapper.find('.btn-copy-key');
    expect(copyBtn.exists()).toBe(true);
    expect(copyBtn.attributes('title')).toBe('复制 API Key');
    expect(copyBtn.attributes('aria-label')).toBe('复制 API Key');

    await copyBtn.trigger('click');
    expect(copyToClipboard).toHaveBeenCalledWith(mockConfig.key);
  });

  it('Key 为空时点击复制不调用剪贴板', async () => {
    const wrapper = mount(CurrentConfigCard, {
      props: {
        config: { ...mockConfig, key: '' },
        isLoading: false,
      },
    });

    await wrapper.find('.btn-copy-key').trigger('click');
    expect(copyToClipboard).not.toHaveBeenCalled();
  });

  it('支持切换 API Key 明暗显隐并更新 aria-pressed 与输入类型', async () => {
    const wrapper = mount(CurrentConfigCard, {
      props: {
        config: mockConfig,
        isLoading: false,
      },
    });

    const keyInput = wrapper.find('#api-key');
    const toggleBtn = wrapper.find('.btn-toggle-key');

    expect(keyInput.attributes('type')).toBe('password');
    expect(toggleBtn.attributes('aria-pressed')).toBe('false');

    await toggleBtn.trigger('click');
    expect(keyInput.attributes('type')).toBe('text');
    expect(toggleBtn.attributes('aria-pressed')).toBe('true');
  });

  it('修改表单字段后保存按钮呈现未保存圆点提示', async () => {
    const wrapper = mount(CurrentConfigCard, {
      props: {
        config: mockConfig,
        isLoading: false,
      },
    });

    const saveBtn = wrapper.find('button[type="submit"].btn-primary');
    expect(saveBtn.classes()).not.toContain('is-dirty');
    expect(wrapper.find('.dirty-dot').exists()).toBe(false);

    await wrapper.find('#api-key').setValue('sk-modified-key');
    expect(saveBtn.classes()).toContain('is-dirty');
    expect(wrapper.find('.dirty-dot').exists()).toBe(true);
  });

  it('正确渲染保存配置按钮及其文案', () => {
    const wrapper = mount(CurrentConfigCard, {
      props: {
        config: mockConfig,
        isLoading: false,
        isLaunching: false,
      },
    });

    const saveBtn = wrapper.find('button[type="submit"].btn-primary');
    expect(saveBtn.exists()).toBe(true);
    expect(saveBtn.text()).toContain('保存配置');
  });

  it('isLoading 为 true 时保存配置按钮显示保存中且处于禁用状态', () => {
    const wrapper = mount(CurrentConfigCard, {
      props: {
        config: mockConfig,
        isLoading: true,
        isLaunching: false,
      },
    });

    const saveBtn = wrapper.find('button[type="submit"].btn-primary');
    expect(saveBtn.attributes('disabled')).toBeDefined();
    expect(saveBtn.text()).toContain('保存中...');
  });

  it('点击启动按钮应触发 launch-app 事件，且具备指定 hover 提示', async () => {
    const wrapper = mount(CurrentConfigCard, {
      props: {
        config: mockConfig,
        isLoading: false,
        isLaunching: false,
      },
    });

    const launchBtn = wrapper.find('.btn-launch');
    expect(launchBtn.exists()).toBe(true);
    expect(launchBtn.text()).toContain('启动 Codex');
    expect(launchBtn.attributes('title')).toBe('保存当前配置并启动 Codex/ChatGPT');

    await launchBtn.trigger('click');
    expect(wrapper.emitted('launch-app')).toBeTruthy();
    expect(wrapper.emitted('launch-app')?.[0]?.[0]).toEqual({
      key: mockConfig.key,
      providerUrl: mockConfig.provider_url,
      model: mockConfig.model,
      modelReasoningEffort: mockConfig.model_reasoning_effort,
      modelAliases: mockConfig.model_aliases,
      modelCatalogOverride: false,
      modelContextWindow: null,
      modelAutoCompactTokenLimit: null,
    });
  });

  it('isLaunching 为 true 时启动按钮处于禁用状态且文案变为重启中', () => {
    const wrapper = mount(CurrentConfigCard, {
      props: {
        config: mockConfig,
        isLoading: false,
        isLaunching: true,
      },
    });

    const launchBtn = wrapper.find('.btn-launch');
    expect(launchBtn.attributes('disabled')).toBeDefined();
    expect(launchBtn.text()).toContain('重启中...');
  });

  it('更多配置按钮仅为图标，且具备更多配置 hover 提示与 aria-label', async () => {
    const wrapper = mount(CurrentConfigCard, {
      props: {
        config: mockConfig,
        isLoading: false,
      },
    });

    const moreBtn = wrapper.find('.btn-more');
    expect(moreBtn.exists()).toBe(true);
    expect(moreBtn.text()).toBe('');
    expect(moreBtn.attributes('title')).toBe('更多配置');
    expect(moreBtn.attributes('aria-label')).toBe('更多配置');
  });

  it('恢复默认按钮仅为图标，且具备恢复默认配置 hover 提示与触发 restore-default', async () => {
    const wrapper = mount(CurrentConfigCard, {
      props: {
        config: mockConfig,
        isLoading: false,
      },
    });

    const restoreBtn = wrapper.find('.btn-restore');
    expect(restoreBtn.exists()).toBe(true);
    expect(restoreBtn.text()).toBe('');
    expect(restoreBtn.attributes('title')).toBe('恢复默认配置（清除中转配置，恢复后将变成使用账号登录）');

    await restoreBtn.trigger('click');
    expect(wrapper.emitted('restore-default')).toBeTruthy();

    // 模拟恢复默认后父组件传入空配置：覆盖开关、模型列表及表单应全部复位
    const activeWrapper = mount(CurrentConfigCard, {
      props: {
        config: {
          ...mockConfig,
          model_catalog_override: true,
        },
        isLoading: false,
      },
    });
    const drawer = activeWrapper.findComponent({ name: 'ConfigDrawer' });
    expect(drawer.props('modelCatalogOverride')).toBe(true);

    await activeWrapper.setProps({
      config: {
        key: '',
        provider_url: '',
        is_enabled: false,
        model: '',
        model_reasoning_effort: '',
        model_display_name: '',
        model_aliases: [],
        model_catalog_override: false,
        model_context_window: null,
        model_auto_compact_token_limit: null,
      },
    });
    expect(drawer.props('modelCatalogOverride')).toBe(false);
    expect(drawer.props('modelAliases')).toEqual([]);
  });

  it('当输入配置匹配已保存的预设时，卡片头部的收藏按钮呈现已保存状态', async () => {
    const wrapper = mount(CurrentConfigCard, {
      props: {
        config: mockConfig,
        isLoading: false,
        presets: [
          {
            id: 'preset_1',
            name: '现有预设',
            provider_url: mockConfig.provider_url,
            key: mockConfig.key,
            updated_at: Date.now(),
          },
        ],
      },
    });

    const headerSaveBtn = wrapper.find('.card-header .btn-text-action');
    expect(headerSaveBtn.exists()).toBe(true);
    expect(headerSaveBtn.classes()).toContain('is-saved');

    const keyInput = wrapper.find('#api-key');
    await keyInput.setValue('sk-different-key');

    expect(headerSaveBtn.classes()).not.toContain('is-saved');
  });

  it('当当前配置与匹配预设内容完全一致时按钮不显示，修改内容后展示为更新配置，恢复后重新隐藏', async () => {
    const matchingFullPreset = {
      id: 'preset_full',
      name: '完全匹配预设',
      provider_url: mockConfig.provider_url,
      key: mockConfig.key,
      model: mockConfig.model,
      model_reasoning_effort: mockConfig.model_reasoning_effort,
      model_aliases: mockConfig.model_aliases,
    };

    const wrapper = mount(CurrentConfigCard, {
      props: {
        config: mockConfig,
        isLoading: false,
        presets: [matchingFullPreset],
      },
    });

    expect(wrapper.find('.card-header .btn-text-action').exists()).toBe(false);

    const drawer = wrapper.findComponent({ name: 'ConfigDrawer' });
    expect(drawer.exists()).toBe(true);

    drawer.vm.$emit('update:modelValue', 'o3-mini');
    await wrapper.vm.$nextTick();

    const headerSaveBtn = wrapper.find('.card-header .btn-text-action');
    expect(headerSaveBtn.exists()).toBe(true);
    expect(headerSaveBtn.text()).toContain('更新配置');

    drawer.vm.$emit('update:modelValue', mockConfig.model);
    await wrapper.vm.$nextTick();

    expect(wrapper.find('.card-header .btn-text-action').exists()).toBe(false);

    drawer.vm.$emit('update:modelContextWindow', '272000');
    drawer.vm.$emit('update:modelAutoCompactTokenLimit', '244800');
    await wrapper.vm.$nextTick();

    expect(wrapper.find('.card-header .btn-text-action').text()).toContain('更新配置');

    await wrapper.find('form.config-form').trigger('submit.prevent');
    expect(wrapper.emitted('save-config')?.[0]?.[0]).toEqual(
      expect.objectContaining({
        modelContextWindow: 272000,
        modelAutoCompactTokenLimit: 244800,
      })
    );
  });

  it('在抽屉中切换模型列表覆盖开关仅修改未保存表单态，点击保存后才随配置提交', async () => {
    const basePreset = {
      id: 'preset_override',
      name: '覆盖测试预设',
      provider_url: mockConfig.provider_url,
      key: mockConfig.key,
      model: mockConfig.model,
      model_reasoning_effort: mockConfig.model_reasoning_effort,
      model_aliases: [{ slug: 'gpt-4o', display_name: '4o 预设别名' }],
      model_catalog_override: false,
    };

    const offWrapper = mount(CurrentConfigCard, {
      props: {
        config: {
          ...mockConfig,
          model_aliases: [],
          model_display_name: '',
          model_catalog_override: false,
        },
        isLoading: false,
        presets: [basePreset],
      },
    });

    expect(offWrapper.find('.dirty-dot').exists()).toBe(false);
    expect(offWrapper.find('.card-header .btn-text-action').exists()).toBe(false);

    // 覆盖关闭时修改别名不触发未保存状态
    const offDrawer = offWrapper.findComponent({ name: 'ConfigDrawer' });
    offDrawer.vm.$emit('update:modelAliases', [{ slug: 'gpt-4o', display_name: '新别名' }]);
    await offWrapper.vm.$nextTick();
    expect(offWrapper.find('.dirty-dot').exists()).toBe(false);
    expect(offWrapper.find('.card-header .btn-text-action').exists()).toBe(false);

    // 仅开启覆盖开关不会立即提交 save-config，但会进入未保存与待更新状态
    offDrawer.vm.$emit('update:modelCatalogOverride', true);
    await offWrapper.vm.$nextTick();
    expect(offWrapper.emitted('save-config')).toBeUndefined();
    expect(offWrapper.find('.dirty-dot').exists()).toBe(true);
    expect(offWrapper.find('.card-header .btn-text-action').text()).toContain('更新配置');

    await offWrapper.find('form.config-form').trigger('submit.prevent');
    expect(offWrapper.emitted('save-config')?.[0]?.[0]).toEqual(
      expect.objectContaining({
        modelCatalogOverride: true,
        modelAliases: [{ slug: 'gpt-4o', display_name: '新别名' }],
      })
    );

    const onWrapper = mount(CurrentConfigCard, {
      props: {
        config: {
          ...mockConfig,
          model_aliases: [{ slug: 'gpt-4o', display_name: '4o 预设别名' }],
          model_catalog_override: true,
        },
        isLoading: false,
        presets: [{ ...basePreset, model_catalog_override: true }],
      },
    });

    expect(onWrapper.find('.dirty-dot').exists()).toBe(false);
    const onDrawer = onWrapper.findComponent({ name: 'ConfigDrawer' });
    onDrawer.vm.$emit('update:modelAliases', [{ slug: 'gpt-4o', display_name: '新别名' }]);
    await onWrapper.vm.$nextTick();
    expect(onWrapper.find('.dirty-dot').exists()).toBe(true);
    expect(onWrapper.find('.card-header .btn-text-action').text()).toContain('更新配置');
  });

  it('上下文窗口为 0 或自动压缩阈值大于上下文窗口时应阻止提交', async () => {
    const wrapper = mount(CurrentConfigCard, {
      props: {
        config: mockConfig,
        isLoading: false,
      },
    });

    const drawer = wrapper.findComponent({ name: 'ConfigDrawer' });
    drawer.vm.$emit('update:modelContextWindow', '0');
    await wrapper.vm.$nextTick();

    await wrapper.find('form.config-form').trigger('submit.prevent');
    expect(wrapper.emitted('save-config')).toBeUndefined();

    drawer.vm.$emit('update:modelContextWindow', '200000');
    drawer.vm.$emit('update:modelAutoCompactTokenLimit', '250000');
    await wrapper.vm.$nextTick();

    await wrapper.find('form.config-form').trigger('submit.prevent');
    expect(wrapper.emitted('save-config')).toBeUndefined();
  });
});
