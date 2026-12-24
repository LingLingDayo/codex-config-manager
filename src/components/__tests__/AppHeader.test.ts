import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import AppHeader from '../AppHeader.vue';

describe('AppHeader.vue component', () => {
  it('当 isEnabled 为 true 时展示已启用状态标记', () => {
    const wrapper = mount(AppHeader, {
      props: {
        isEnabled: true,
      },
    });

    const indicator = wrapper.find('.status-indicator');
    expect(indicator.classes()).toContain('active');
    expect(indicator.classes()).not.toContain('inactive');
    expect(indicator.text()).toContain('API 已启用');
  });

  it('当 isEnabled 为 false 时展示未启用状态标记', () => {
    const wrapper = mount(AppHeader, {
      props: {
        isEnabled: false,
      },
    });

    const indicator = wrapper.find('.status-indicator');
    expect(indicator.classes()).toContain('inactive');
    expect(indicator.classes()).not.toContain('active');
    expect(indicator.text()).toContain('未启用');
  });

  it('应正确渲染标题、副标题与可选版本号角标，且支持点击或回车触发 open-github', async () => {
    const wrapper = mount(AppHeader, {
      props: {
        isEnabled: false,
        version: 'v1.4.0',
      },
    });

    expect(wrapper.find('h1').text()).toBe('Codex 配置助手');
    expect(wrapper.find('.subtitle').text()).toContain('多模型与中转预设，即时切换');

    const versionEl = wrapper.find('.app-version');
    expect(versionEl.exists()).toBe(true);
    expect(versionEl.text()).toBe('v1.4.0');
    expect(versionEl.attributes('title')).toContain('v1.4.0');
    expect(versionEl.attributes('title')).toContain('GitHub');

    await versionEl.trigger('click');
    await versionEl.trigger('keydown.enter');
    expect(wrapper.emitted('open-github')).toHaveLength(2);
  });

  it('点击系统设置按钮应触发 open-settings 事件且具备准确无障碍标签', async () => {
    const wrapper = mount(AppHeader, {
      props: {
        isEnabled: true,
      },
    });

    const settingsBtn = wrapper.find('.btn-header-settings');
    expect(settingsBtn.exists()).toBe(true);
    expect(settingsBtn.attributes('title')).toBe('系统设置');
    expect(settingsBtn.attributes('aria-label')).toBe('系统设置');

    await settingsBtn.trigger('click');
    expect(wrapper.emitted('open-settings')).toBeTruthy();
  });
});
