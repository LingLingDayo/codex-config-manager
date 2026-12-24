import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import SettingInput from '../SettingInput.vue';

describe('SettingInput.vue component', () => {
  it('支持透传 id、title、ariaLabel 与 inputmode 属性', () => {
    const wrapper = mount(SettingInput, {
      props: {
        id: 'compact-limit',
        modelValue: '128000',
        title: '自动压缩阈值',
        ariaLabel: '自动压缩阈值',
        inputmode: 'numeric',
      },
    });

    const input = wrapper.find('input.setting-input');
    expect(input.attributes('id')).toBe('compact-limit');
    expect(input.attributes('title')).toBe('自动压缩阈值');
    expect(input.attributes('aria-label')).toBe('自动压缩阈值');
    expect(input.attributes('inputmode')).toBe('numeric');
  });

  it('在 digitsOnly 模式下过滤非数字并在超出 max 时钳制上限', async () => {
    const wrapper = mount(SettingInput, {
      props: {
        modelValue: '',
        digitsOnly: true,
        max: 272000,
      },
    });

    const input = wrapper.find<HTMLInputElement>('input.setting-input');
    await input.setValue('12a34');
    expect(input.element.value).toBe('1234');
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['1234']);

    await input.setValue('999999');
    expect(input.element.value).toBe('272000');
    expect(wrapper.emitted('update:modelValue')?.[1]).toEqual(['272000']);
    expect(wrapper.emitted('change')?.[1]).toEqual(['272000']);
  });

  it('点击清空按钮应触发清空事件并具备无障碍标签', async () => {
    const wrapper = mount(SettingInput, {
      props: {
        modelValue: 'hello',
        clearable: true,
      },
    });

    const clearBtn = wrapper.find('.btn-clear');
    expect(clearBtn.exists()).toBe(true);
    expect(clearBtn.attributes('aria-label')).toBe('清空');

    await clearBtn.trigger('click');
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['']);
    expect(wrapper.emitted('change')?.[0]).toEqual(['']);
  });
});
