import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import PresetListItem from '../PresetListItem.vue';
import type { PresetConfig } from '../../../types/config';

describe('PresetListItem.vue component', () => {
  const mockPreset: PresetConfig = {
    id: 'preset-1',
    name: '测试中转站',
    provider_url: 'https://api.example.com/v1',
    key: 'sk-test-abc',
  };

  it('正确渲染预设名称、URL 与列表项可访问属性', () => {
    const wrapper = mount(PresetListItem, {
      props: {
        preset: mockPreset,
        isActive: false,
      },
    });

    expect(wrapper.attributes('role')).toBe('listitem');
    expect(wrapper.attributes('tabindex')).toBe('0');
    expect(wrapper.attributes('aria-current')).toBeUndefined();
    expect(wrapper.find('.preset-name').text()).toBe('测试中转站');
    expect(wrapper.find('.preset-url').text()).toBe('https://api.example.com/v1');
  });

  it('当处于激活状态时，包含 is-active 与 aria-current 且不渲染生效中标签和切换按钮', () => {
    const wrapper = mount(PresetListItem, {
      props: {
        preset: mockPreset,
        isActive: true,
      },
    });

    expect(wrapper.classes()).toContain('is-active');
    expect(wrapper.attributes('aria-current')).toBe('true');
    expect(wrapper.find('.active-pill').exists()).toBe(false);
    expect(wrapper.find('.btn-use').exists()).toBe(false);
  });

  it('当处于非激活状态时，同样不渲染切换按钮', () => {
    const wrapper = mount(PresetListItem, {
      props: {
        preset: mockPreset,
        isActive: false,
      },
    });

    expect(wrapper.find('.btn-use').exists()).toBe(false);
    expect(wrapper.find('.active-pill').exists()).toBe(false);
  });

  it('单击整行或按回车/空格键应触发 select 事件，双击整行应触发 apply 事件', async () => {
    const wrapper = mount(PresetListItem, {
      props: {
        preset: mockPreset,
        isActive: false,
      },
    });

    await wrapper.trigger('click');
    expect(wrapper.emitted('select')).toHaveLength(1);
    expect(wrapper.emitted('select')?.[0]).toEqual([mockPreset]);
    expect(wrapper.emitted('apply')).toBeFalsy();

    await wrapper.trigger('keydown.enter');
    expect(wrapper.emitted('select')).toHaveLength(2);

    await wrapper.trigger('dblclick');
    expect(wrapper.emitted('apply')).toBeTruthy();
    expect(wrapper.emitted('apply')?.[0]).toEqual([mockPreset]);
  });

  it('当处于激活状态时，双击整行同样应触发 apply 事件', async () => {
    const wrapper = mount(PresetListItem, {
      props: {
        preset: mockPreset,
        isActive: true,
      },
    });

    await wrapper.trigger('dblclick');
    expect(wrapper.emitted('apply')).toBeTruthy();
    expect(wrapper.emitted('apply')?.[0]).toEqual([mockPreset]);
  });

  it('拖拽中双击整行不应触发 apply 事件', async () => {
    const wrapper = mount(PresetListItem, {
      props: {
        preset: mockPreset,
        isActive: false,
        isDragging: true,
      },
    });

    await wrapper.trigger('dblclick');
    expect(wrapper.emitted('apply')).toBeFalsy();
  });

  it('处于全局拖拽中 (isAnyDragging 为 true) 双击整行不应触发 apply 事件', async () => {
    const wrapper = mount(PresetListItem, {
      props: {
        preset: mockPreset,
        isActive: false,
        isDragging: false,
        isAnyDragging: true,
      },
    });

    await wrapper.trigger('dblclick');
    expect(wrapper.emitted('apply')).toBeFalsy();
  });

  it('点击编辑按钮应触发 edit 事件并具备无障碍标签', async () => {
    const wrapper = mount(PresetListItem, {
      props: {
        preset: mockPreset,
        isActive: false,
      },
    });

    const editBtn = wrapper.find('[aria-label="编辑配置 测试中转站"]');
    expect(editBtn.exists()).toBe(true);
    await editBtn.trigger('click');

    expect(wrapper.emitted('edit')).toBeTruthy();
    expect(wrapper.emitted('edit')?.[0]).toEqual([mockPreset]);
  });

  it('点击删除按钮应触发 delete 事件并具备无障碍标签', async () => {
    const wrapper = mount(PresetListItem, {
      props: {
        preset: mockPreset,
        isActive: false,
      },
    });

    const deleteBtn = wrapper.find('[aria-label="删除配置 测试中转站"]');
    expect(deleteBtn.exists()).toBe(true);
    await deleteBtn.trigger('click');

    expect(wrapper.emitted('delete')).toBeTruthy();
    expect(wrapper.emitted('delete')?.[0]).toEqual([mockPreset]);
  });

  it('draggable 为 true 时应标记 data-draggable="true" 与 is-draggable 类且禁用原生 draggable', () => {
    const wrapper = mount(PresetListItem, {
      props: {
        preset: mockPreset,
        isActive: false,
        draggable: true,
      },
    });

    expect(wrapper.attributes('data-draggable')).toBe('true');
    expect(wrapper.classes()).toContain('is-draggable');
    expect(wrapper.attributes('draggable')).toBe('false');
  });
});
