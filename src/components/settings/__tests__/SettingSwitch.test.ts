import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import SettingSwitch from '../SettingSwitch.vue';

describe('SettingSwitch.vue component', () => {
  it('正确绑定 id、switch 角色与 aria-checked，并在点击时切换值', async () => {
    const wrapper = mount(SettingSwitch, {
      props: {
        id: 'override-switch',
        modelValue: false,
        ariaLabel: '切换测试开关',
      },
    });

    const btn = wrapper.find('#override-switch');
    expect(btn.exists()).toBe(true);
    expect(btn.attributes('role')).toBe('switch');
    expect(btn.attributes('aria-checked')).toBe('false');
    expect(btn.attributes('aria-label')).toBe('切换测试开关');

    await btn.trigger('click');
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([true]);
    expect(wrapper.emitted('change')?.[0]).toEqual([true]);
  });

  it('禁用态下点击不应触发变更事件', async () => {
    const wrapper = mount(SettingSwitch, {
      props: {
        modelValue: true,
        disabled: true,
      },
    });

    const btn = wrapper.find('button.setting-switch');
    expect(btn.classes()).toContain('active');
    expect(btn.classes()).toContain('disabled');

    await btn.trigger('click');
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
    expect(wrapper.emitted('change')).toBeUndefined();
  });
});
