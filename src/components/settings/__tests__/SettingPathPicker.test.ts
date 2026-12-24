import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import SettingPathPicker from '../SettingPathPicker.vue';

describe('SettingPathPicker.vue component', () => {
  it('留空时展示自动识别状态及检测到的真实物理路径', () => {
    const wrapper = mount(SettingPathPicker, {
      props: {
        id: 'codex-path-input',
        modelValue: '',
        detectedPath: 'C:\\Program Files\\ChatGPT\\ChatGPT.exe',
      },
    });

    const input = wrapper.find('#codex-path-input');
    expect(input.exists()).toBe(true);
    expect(input.attributes('aria-label')).toBe('Codex 安装路径');
    expect(wrapper.find('.status-mode').text()).toBe('自动识别');
    expect(wrapper.find('.status-dot').classes()).toContain('found');
    expect(wrapper.find('.status-detected').text()).toBe(
      'C:\\Program Files\\ChatGPT\\ChatGPT.exe'
    );
    expect(wrapper.find('.btn-clear-path').exists()).toBe(false);
  });

  it('存在自定义路径时展示自定义状态并支持一键清空与浏览', async () => {
    const wrapper = mount(SettingPathPicker, {
      props: {
        modelValue: 'D:\\Tools\\Codex.exe',
      },
    });

    expect(wrapper.find('.status-mode').text()).toBe('自定义路径');
    expect(wrapper.find('.status-dot').classes()).toContain('custom');

    await wrapper.find('.btn-clear-path').trigger('click');
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['']);

    await wrapper.find('.btn-browse').trigger('click');
    expect(wrapper.emitted('pick')).toHaveLength(1);
  });

  it('选择中状态时禁用浏览按钮并更新文案', () => {
    const wrapper = mount(SettingPathPicker, {
      props: {
        modelValue: '',
        isPicking: true,
      },
    });

    const browseBtn = wrapper.find('.btn-browse');
    expect(browseBtn.attributes('disabled')).toBeDefined();
    expect(browseBtn.text()).toContain('选择中...');
  });
});
