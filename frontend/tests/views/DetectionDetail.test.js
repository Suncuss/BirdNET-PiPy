/**
 * Tests for the standalone DetectionDetail page: after the player reports the
 * detection deleted, the page leaves the dead permalink for the species page.
 */
import { mount } from '@vue/test-utils'
import { describe, it, expect, vi } from 'vitest'
import DetectionDetail from '@/views/DetectionDetail.vue'

const { replace } = vi.hoisted(() => ({ replace: vi.fn() }))

vi.mock('vue-router', () => ({
  useRoute: () => ({ params: { name: 'American Robin', id: '42' }, query: {} }),
  useRouter: () => ({ replace })
}))

describe('DetectionDetail', () => {
  it('replaces the route with the species page after a delete', async () => {
    const wrapper = mount(DetectionDetail, {
      global: { stubs: { DetectionPlayer: true, 'router-link': true } }
    })
    wrapper.findComponent({ name: 'DetectionPlayer' }).vm.$emit('deleted', { id: 42 })
    await wrapper.vm.$nextTick()

    expect(replace).toHaveBeenCalledWith({ name: 'BirdDetails', params: { name: 'American Robin' } })
  })
})
