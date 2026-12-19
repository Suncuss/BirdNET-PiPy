/**
 * Tests for StarButton.vue — the owner's "keep this" toggle. It saves through
 * the API and reports the new state only once the server confirmed it.
 */
import { mount, flushPromises } from '@vue/test-utils'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import StarButton from '@/components/StarButton.vue'
import api from '@/services/api'
import { deferred } from '../helpers/deferred'

vi.mock('@/services/api', () => ({
  default: { put: vi.fn() }
}))

const mountButton = (props = {}) =>
  mount(StarButton, {
    props: { detectionId: 42, starred: false, ...props },
    global: { stubs: { 'font-awesome-icon': true } }
  })

describe('StarButton', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.put.mockResolvedValue({ data: {} })
  })

  it('stars an unstarred detection and reports it once saved', async () => {
    const wrapper = mountButton()
    await wrapper.trigger('click')
    await flushPromises()

    expect(api.put).toHaveBeenCalledWith('/detections/42/star', { starred: true })
    expect(wrapper.emitted('update:starred')).toEqual([[true]])
  })

  it('unstars a starred detection', async () => {
    const wrapper = mountButton({ starred: true })
    expect(wrapper.attributes('aria-pressed')).toBe('true')
    await wrapper.trigger('click')
    await flushPromises()

    expect(api.put).toHaveBeenCalledWith('/detections/42/star', { starred: false })
    expect(wrapper.emitted('update:starred')).toEqual([[false]])
  })

  it('does not report a change the server refused, and shows the failure', async () => {
    api.put.mockRejectedValue(new Error('offline'))
    const wrapper = mountButton()
    await wrapper.trigger('click')
    await flushPromises()

    expect(wrapper.emitted('update:starred')).toBeFalsy()
    expect(wrapper.attributes('title')).toContain('try again')
    expect(wrapper.classes()).toContain('text-red-500')
  })

  it('ignores clicks while a save is in flight', async () => {
    const pending = deferred()
    api.put.mockReturnValue(pending.promise)
    const wrapper = mountButton()

    await wrapper.trigger('click')
    expect(wrapper.attributes('disabled')).toBeDefined()
    await wrapper.trigger('click')
    expect(api.put).toHaveBeenCalledTimes(1)

    pending.resolve({ data: {} })
    await flushPromises()
    expect(wrapper.emitted('update:starred')).toEqual([[true]])
  })

  it('renders nothing when the payload carries no star (visitor or older backend)', () => {
    const wrapper = mountButton({ starred: undefined })
    expect(wrapper.find('button').exists()).toBe(false)
  })

  it('applies the classes its host passes (single-element root)', () => {
    const wrapper = mount(StarButton, {
      props: { detectionId: 1, starred: false },
      attrs: { class: 'host-spacing' },
      global: { stubs: { 'font-awesome-icon': true } }
    })
    expect(wrapper.element.tagName).toBe('BUTTON')
    expect(wrapper.classes()).toContain('host-spacing')
  })

  it('does not trigger the click handlers of what it sits in', async () => {
    const parentClick = vi.fn()
    const Host = {
      components: { StarButton },
      template: '<div @click="parentClick"><StarButton :detection-id="1" :starred="false" /></div>',
      setup: () => ({ parentClick })
    }
    const wrapper = mount(Host, { global: { stubs: { 'font-awesome-icon': true } } })
    await wrapper.find('button').trigger('click')
    expect(parentClick).not.toHaveBeenCalled()
  })

  it('uses the host idle colour when unstarred, amber once starred', async () => {
    const wrapper = mountButton({ idleClass: 'text-gray-500' })
    expect(wrapper.classes()).toContain('text-gray-500')
    await wrapper.setProps({ starred: true })
    expect(wrapper.classes()).not.toContain('text-gray-500')
    expect(wrapper.classes()).toContain('text-amber-400')
  })
})
