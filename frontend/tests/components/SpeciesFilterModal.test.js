import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import SpeciesFilterModal from '@/components/SpeciesFilterModal.vue'

const mockApi = vi.hoisted(() => ({
  get: vi.fn()
}))

vi.mock('@/services/api', () => ({
  default: mockApi
}))

const mockSpecies = [
  { common_name: 'American Robin', display_common_name: 'Amsel', scientific_name: 'Turdus migratorius' },
  { common_name: 'Blue Jay', display_common_name: 'Blauhaeher', scientific_name: 'Cyanocitta cristata' }
]

const mountModal = (props = {}) => mount(SpeciesFilterModal, {
  props: {
    title: 'Allowed Species',
    description: 'Pick species',
    modelValue: [],
    speciesList: mockSpecies,
    ...props
  }
})

enableAutoUnmount(afterEach)
afterEach(() => { document.body.style.overflow = '' })

describe('SpeciesFilterModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('closes after successful save and clears saving state', async () => {
    let resolveSave
    const onSave = vi.fn(() => new Promise((resolve) => {
      resolveSave = resolve
    }))
    const wrapper = mountModal({
      modelValue: ['Turdus migratorius'],
      onSave
    })

    await flushPromises()

    const saveButton = wrapper.findAll('button').find(btn => btn.text() === 'Save')
    await saveButton.trigger('click')
    await wrapper.vm.$nextTick()

    expect(onSave).toHaveBeenCalledWith(['Turdus migratorius'])
    expect(wrapper.text()).toContain('Saving...')

    resolveSave()
    await flushPromises()

    expect(wrapper.vm.saving).toBe(false)
    expect(wrapper.emitted('close')).toBeTruthy()
  })

  it('shows error and keeps modal open when save fails', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('save failed'))
    const wrapper = mountModal({
      modelValue: ['Turdus migratorius'],
      onSave
    })

    await flushPromises()

    const saveButton = wrapper.findAll('button').find(btn => btn.text() === 'Save')
    await saveButton.trigger('click')
    await flushPromises()

    expect(wrapper.vm.saving).toBe(false)
    expect(wrapper.text()).toContain('Failed to save. Please try again.')
    expect(wrapper.emitted('close')).toBeFalsy()
  })

  it('shows and removes an entry saved under a renamed species\' old name', async () => {
    const onSave = vi.fn().mockResolvedValue()
    const wrapper = mountModal({
      modelValue: ['Dryobates villosus', 'Turdus migratorius'],
      speciesList: [...mockSpecies, {
        common_name: 'Hairy Woodpecker',
        scientific_name: 'Leuconotopicus villosus',
        other_names: ['Dryobates villosus']
      }],
      onSave
    })
    await flushPromises()

    const row = wrapper.findAll('.cursor-pointer').find(r => r.text().includes('Hairy Woodpecker'))
    expect(row.classes()).toContain('bg-blue-50')
    await row.trigger('click')
    expect(row.classes()).not.toContain('bg-blue-50')

    await wrapper.findAll('button').find(btn => btn.text() === 'Save').trigger('click')
    expect(onSave).toHaveBeenCalledWith(['Turdus migratorius'])
  })

  it('lists and removes a saved entry the current model does not have', async () => {
    const onSave = vi.fn().mockResolvedValue()
    const wrapper = mountModal({ modelValue: ['Moho braccatus'], onSave })
    await flushPromises()

    const row = wrapper.findAll('.cursor-pointer')[0]
    expect(row.text()).toContain('Moho braccatus')
    expect(row.text()).toContain('Not in the current model')
    await row.trigger('click')

    await wrapper.findAll('button').find(btn => btn.text() === 'Save').trigger('click')
    expect(onSave).toHaveBeenCalledWith([])
  })

  it('renders and searches localized display names', async () => {
    const wrapper = mountModal()
    await flushPromises()

    expect(wrapper.text()).toContain('Amsel')

    await wrapper.find('input[type="text"]').setValue('Blau')
    await wrapper.vm.$nextTick()

    expect(wrapper.vm.filteredSpecies).toHaveLength(1)
    expect(wrapper.vm.filteredSpecies[0].common_name).toBe('Blue Jay')
  })

  it('closes on Escape unless saving or restarting', async () => {
    const wrapper = mountModal()
    await flushPromises()

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await wrapper.vm.$nextTick()
    expect(wrapper.emitted('close')).toBeTruthy()

    const savingWrapper = mountModal()
    await flushPromises()
    savingWrapper.vm.saving = true
    await savingWrapper.vm.$nextTick()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await savingWrapper.vm.$nextTick()
    expect(savingWrapper.emitted('close')).toBeFalsy()

    const restartingWrapper = mountModal({ isRestarting: true })
    await flushPromises()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await restartingWrapper.vm.$nextTick()
    expect(restartingWrapper.emitted('close')).toBeFalsy()
  })
})
