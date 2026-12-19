import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import SettingsSearchBar from '@/components/SettingsSearchBar.vue'
import CollapsibleSection from '@/components/CollapsibleSection.vue'

describe('SettingsSearchBar', () => {
  let wrapper

  const input = () => wrapper.get('[data-testid="settings-search"]')
  const type = async (value) => {
    await input().trigger('focus')
    await input().setValue(value)
    return input()
  }

  beforeEach(() => {
    wrapper = mount(SettingsSearchBar, { attachTo: document.body })
  })

  afterEach(() => {
    wrapper.unmount()
    document.body.innerHTML = ''
  })

  it('focuses itself when mounted', () => {
    expect(document.activeElement).toBe(input().element)
  })

  it('shows no list until something is typed', async () => {
    await input().trigger('focus')
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)
  })

  it('lists matching settings with their section', async () => {
    await type('telegram')
    const options = wrapper.findAll('[role="option"]')
    expect(options).toHaveLength(1)
    expect(options[0].text()).toContain('Notification Services')
    expect(options[0].text()).toContain('Notifications')
  })

  it('says when a result needs another setting first', async () => {
    await type('public access')
    expect(wrapper.text()).toContain('Turn on Require Authentication first')
  })

  it('shows suggestions when nothing matches, and a suggestion searches for it', async () => {
    await type('zzzz')
    const empty = wrapper.get('[data-testid="settings-search-empty"]')
    expect(empty.text()).toContain('No settings match “zzzz”')
    await empty.findAll('button').find((b) => b.text() === 'units').trigger('click')
    expect(input().element.value).toBe('units')
  })

  it('moves through results with the arrow keys and selects on Enter', async () => {
    const field = await type('rare')
    expect(wrapper.findAll('[role="option"]')[0].attributes('aria-selected')).toBe('true')
    await field.trigger('keydown', { key: 'ArrowDown' })
    const second = wrapper.findAll('[role="option"]')[1]
    expect(second.attributes('aria-selected')).toBe('true')
    expect(field.attributes('aria-activedescendant')).toBe(second.attributes('id'))

    await field.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('select')[0][0].id).toBe('rare_options')
  })

  it('selects on click', async () => {
    await type('telegram')
    await wrapper.get('[role="option"]').trigger('click')
    expect(wrapper.emitted('select')[0][0].id).toBe('notification_services')
  })

  it('clears on Escape', async () => {
    const field = await type('rare')
    await field.trigger('keydown', { key: 'Escape' })
    expect(field.element.value).toBe('')
  })

  it('asks to be folded away only when empty and unfocused', async () => {
    const field = await type('rare')
    await field.trigger('blur')
    expect(wrapper.emitted('dismiss')).toBeUndefined()
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)

    await field.setValue('')
    await field.trigger('blur')
    expect(wrapper.emitted('dismiss')).toHaveLength(1)
  })
})

describe('CollapsibleSection v-model:open', () => {
  it('shows its body when open and asks to toggle on header click', async () => {
    const w = mount(CollapsibleSection, {
      props: { title: 'T', subtitle: 'S', open: false },
      slots: { default: '<span class="body">body</span>' }
    })
    const body = () => w.get('.body').element.parentElement
    expect(body().style.display).toBe('none')

    await w.get('button').trigger('click')
    expect(w.emitted('update:open')[0]).toEqual([true])

    await w.setProps({ open: true })
    expect(body().style.display).toBe('')
    expect(w.get('button').attributes('aria-expanded')).toBe('true')
  })
})
