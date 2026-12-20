/**
 * Tests for BirdImageModal.vue: candidate grid, selection, apply flows.
 */

import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import BirdImageModal from '@/components/BirdImageModal.vue'

const mockApi = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
  post: vi.fn(),
  delete: vi.fn()
}))

vi.mock('@/services/api', () => ({
  default: mockApi
}))

// useAuth — default to "no login required" so the apply path runs end-to-end.
vi.mock('@/composables/useAuth', () => ({
  useAuth: () => ({
    needsLogin: { value: false }
  })
}))

const mockCandidates = [
  {
    fileTitle: 'File:A.jpg',
    imageUrl: 'https://upload.wikimedia.org/A.jpg',
    thumbUrl: 'https://upload.wikimedia.org/thumb/A_400.jpg',
    pageUrl: 'https://commons.wikimedia.org/wiki/File:A.jpg',
    authorName: 'Alice',
    authorUrl: 'https://example.com/a',
    licenseType: 'CC BY 2.0'
  },
  {
    fileTitle: 'File:B.jpg',
    imageUrl: 'https://upload.wikimedia.org/B.jpg',
    thumbUrl: 'https://upload.wikimedia.org/thumb/B_400.jpg',
    pageUrl: 'https://commons.wikimedia.org/wiki/File:B.jpg',
    authorName: 'Bob',
    authorUrl: null,
    licenseType: 'CC0'
  }
]

const mountOpen = (overrides = {}) =>
  mount(BirdImageModal, {
    props: {
      isVisible: true,
      speciesName: 'American Robin',
      hasCustomImage: false,
      selectedFileTitle: null,
      ...overrides
    }
  })

enableAutoUnmount(afterEach)

describe('BirdImageModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockApi.get.mockResolvedValue({ data: { candidates: mockCandidates } })
    mockApi.put.mockResolvedValue({ data: {} })
    mockApi.post.mockResolvedValue({ data: { hasCustomImage: true } })
    mockApi.delete.mockResolvedValue({ data: { hasChoice: false } })
    // Avoid jsdom complaining about missing URL.createObjectURL
    if (!global.URL.createObjectURL) {
      global.URL.createObjectURL = vi.fn(() => 'blob:mock')
      global.URL.revokeObjectURL = vi.fn()
    }
  })

  afterEach(() => {
    vi.restoreAllMocks()
    document.body.style.overflow = ''
  })

  it('fetches candidates when opened and renders one tile per candidate plus an upload tile', async () => {
    const wrapper = mountOpen()
    await flushPromises()

    expect(mockApi.get).toHaveBeenCalledWith('/wikimedia_image/candidates', {
      params: { species: 'American Robin', limit: 8 }
    })

    const candidateImgs = wrapper.findAll('img').filter(img =>
      img.attributes('src')?.startsWith('https://upload.wikimedia.org/')
    )
    expect(candidateImgs.length).toBe(2)
    // Apply button starts disabled (selection unchanged).
    const applyBtn = wrapper.findAll('button').find(b => b.text().trim() === 'Apply')
    expect(applyBtn.attributes('disabled')).toBeDefined()
  })

  it('closes on Escape unless an apply is in progress', async () => {
    const wrapper = mountOpen()
    await flushPromises()

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await wrapper.vm.$nextTick()
    expect(wrapper.emitted('close')).toBeTruthy()

    const busyWrapper = mountOpen()
    await flushPromises()
    busyWrapper.vm.isApplying = true
    await busyWrapper.vm.$nextTick()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await busyWrapper.vm.$nextTick()
    expect(busyWrapper.emitted('close')).toBeFalsy()
  })

  it('highlights the saved choice when selectedFileTitle matches a candidate', async () => {
    const wrapper = mountOpen({ selectedFileTitle: 'File:B.jpg' })
    await flushPromises()
    // Selected tile carries the green ring class.
    const selected = wrapper.findAll('button').filter(b => b.classes().includes('ring-green-600'))
    expect(selected.length).toBe(1)
  })

  it('selecting a different Wikimedia tile and clicking Apply PUTs the choice and emits applied', async () => {
    const wrapper = mountOpen({ selectedFileTitle: 'File:A.jpg' })
    await flushPromises()

    // Click the second candidate (File:B.jpg).
    const candidateButtons = wrapper.findAll('button').filter(b =>
      b.find('img[src^="https://upload.wikimedia.org/"]').exists()
    )
    await candidateButtons[1].trigger('click')
    await flushPromises()

    const applyBtn = wrapper.findAll('button').find(b => b.text().trim() === 'Apply')
    expect(applyBtn.attributes('disabled')).toBeUndefined()
    await applyBtn.trigger('click')
    await flushPromises()

    expect(mockApi.put).toHaveBeenCalledWith(
      '/bird/American%20Robin/wikimedia_choice',
      expect.objectContaining({
        fileTitle: 'File:B.jpg',
        thumbUrl: 'https://upload.wikimedia.org/thumb/B_400.jpg'
      })
    )
    // No custom image existed → no DELETE /image call.
    expect(mockApi.delete).not.toHaveBeenCalled()
    expect(wrapper.emitted('applied')).toHaveLength(1)
  })

  it('also DELETEs the existing custom upload when applying a Wikimedia choice', async () => {
    const wrapper = mountOpen({ hasCustomImage: true })
    await flushPromises()

    const candidateButtons = wrapper.findAll('button').filter(b =>
      b.find('img[src^="https://upload.wikimedia.org/"]').exists()
    )
    await candidateButtons[0].trigger('click')
    await flushPromises()

    const applyBtn = wrapper.findAll('button').find(b => b.text().trim() === 'Apply')
    await applyBtn.trigger('click')
    await flushPromises()

    expect(mockApi.put).toHaveBeenCalled()
    expect(mockApi.delete).toHaveBeenCalledWith('/bird/American%20Robin/image')
  })

  it('uploading a file POSTs to /image and emits applied with kind=upload', async () => {
    const wrapper = mountOpen()
    await flushPromises()

    const file = new File(['x'], 'bird.jpg', { type: 'image/jpeg' })
    const fileInput = wrapper.find('input[type="file"]')
    Object.defineProperty(fileInput.element, 'files', { value: [file] })
    await fileInput.trigger('change')
    await flushPromises()

    const applyBtn = wrapper.findAll('button').find(b => b.text().trim() === 'Apply')
    expect(applyBtn.attributes('disabled')).toBeUndefined()
    await applyBtn.trigger('click')
    await flushPromises()

    expect(mockApi.post).toHaveBeenCalledWith(
      '/bird/American%20Robin/image',
      expect.any(FormData),
      expect.objectContaining({
        headers: { 'Content-Type': 'multipart/form-data' }
      })
    )
    expect(wrapper.emitted('applied')).toHaveLength(1)
  })

  it('reset flow DELETEs both /image and /wikimedia_choice', async () => {
    const wrapper = mountOpen({
      hasCustomImage: true,
      selectedFileTitle: 'File:A.jpg'
    })
    await flushPromises()

    // Click the small X badge on the upload tile to mark reset.
    const removeBtn = wrapper.find('button[title="Remove custom image"]')
    expect(removeBtn.exists()).toBe(true)
    await removeBtn.trigger('click')
    await flushPromises()

    const applyBtn = wrapper.findAll('button').find(b => b.text().trim() === 'Apply')
    await applyBtn.trigger('click')
    await flushPromises()

    expect(mockApi.delete).toHaveBeenCalledWith('/bird/American%20Robin/image')
    expect(mockApi.delete).toHaveBeenCalledWith('/bird/American%20Robin/wikimedia_choice')
    expect(wrapper.emitted('applied')).toHaveLength(1)
  })

  it('tiles render the thumbnail URL, not the full-resolution original', async () => {
    const wrapper = mountOpen()
    await flushPromises()

    const tileImgs = wrapper.findAll('img').filter(img =>
      img.attributes('src')?.startsWith('https://upload.wikimedia.org/thumb/')
    )
    expect(tileImgs.length).toBe(2)
    // No tile <img> should be loading the full-res original.
    const fullResTiles = wrapper.findAll('img').filter(img => {
      const src = img.attributes('src') || ''
      return src === 'https://upload.wikimedia.org/A.jpg' ||
             src === 'https://upload.wikimedia.org/B.jpg'
    })
    expect(fullResTiles.length).toBe(0)
  })

  it('apply announces the change with only the species (views re-resolve it)', async () => {
    const listener = vi.fn()
    window.addEventListener('bird-image:changed', listener)
    try {
      const wrapper = mountOpen({ selectedFileTitle: 'File:A.jpg' })
      await flushPromises()

      const candidateButtons = wrapper.findAll('button').filter(b =>
        b.find('img[src^="https://upload.wikimedia.org/thumb/"]').exists()
      )
      await candidateButtons[1].trigger('click')
      await flushPromises()

      const applyBtn = wrapper.findAll('button').find(b => b.text().trim() === 'Apply')
      await applyBtn.trigger('click')
      await flushPromises()

      expect(listener).toHaveBeenCalledTimes(1)
      expect(listener.mock.calls[0][0].detail).toEqual({ species: 'American Robin' })
    } finally {
      window.removeEventListener('bird-image:changed', listener)
    }
  })

  it('also announces the change after an upload or a reset', async () => {
    const listener = vi.fn()
    window.addEventListener('bird-image:changed', listener)
    try {
      const uploader = mountOpen()
      await flushPromises()
      const file = new File(['x'], 'bird.jpg', { type: 'image/jpeg' })
      const fileInput = uploader.find('input[type="file"]')
      Object.defineProperty(fileInput.element, 'files', { value: [file] })
      await fileInput.trigger('change')
      await uploader.findAll('button').find(b => b.text().trim() === 'Apply').trigger('click')
      await flushPromises()

      const resetter = mountOpen({ hasCustomImage: true })
      await flushPromises()
      await resetter.find('button[title="Remove custom image"]').trigger('click')
      await resetter.findAll('button').find(b => b.text().trim() === 'Apply').trigger('click')
      await flushPromises()

      expect(listener.mock.calls.map(c => c[0].detail)).toEqual([
        { species: 'American Robin' },
        { species: 'American Robin' }
      ])
    } finally {
      window.removeEventListener('bird-image:changed', listener)
    }
  })

  it('does not announce a change when the apply fails', async () => {
    const listener = vi.fn()
    window.addEventListener('bird-image:changed', listener)
    mockApi.put.mockRejectedValueOnce({ response: { status: 500, data: { error: 'Disk full' } } })
    try {
      const wrapper = mountOpen()
      await flushPromises()
      const candidateButtons = wrapper.findAll('button').filter(b =>
        b.find('img[src^="https://upload.wikimedia.org/thumb/"]').exists()
      )
      await candidateButtons[0].trigger('click')
      await wrapper.findAll('button').find(b => b.text().trim() === 'Apply').trigger('click')
      await flushPromises()

      expect(listener).not.toHaveBeenCalled()
      expect(wrapper.emitted('close')).toBeFalsy()
      expect(wrapper.text()).toContain('Disk full')
    } finally {
      window.removeEventListener('bird-image:changed', listener)
    }
  })

  describe('reset applicability', () => {
    const applyDisabled = (wrapper) =>
      wrapper.findAll('button').find(b => b.text().trim() === 'Apply').attributes('disabled') !== undefined

    it('is not applicable when there is neither a custom image nor a saved choice', async () => {
      // The default Wikimedia photo still has a fileTitle, but there is
      // nothing for a reset to clear.
      const wrapper = mountOpen({ selectedFileTitle: 'File:A.jpg', hasSavedChoice: false })
      await flushPromises()

      wrapper.vm.markReset()
      await flushPromises()

      expect(wrapper.vm.canApply).toBe(false)
      expect(applyDisabled(wrapper)).toBe(true)
    })

    it('is applicable with only a saved Wikimedia choice', async () => {
      const wrapper = mountOpen({ selectedFileTitle: 'File:A.jpg', hasSavedChoice: true })
      await flushPromises()

      wrapper.vm.markReset()
      await flushPromises()

      expect(wrapper.vm.canApply).toBe(true)
      expect(applyDisabled(wrapper)).toBe(false)
    })
  })

  it.each([503, 429])('shows a friendly retry message when Wikimedia is busy (%i)', async (status) => {
    mockApi.get.mockRejectedValueOnce({
      response: { status, data: { error: 'Wikimedia is busy' } }
    })
    const wrapper = mountOpen()
    await flushPromises()

    expect(wrapper.text()).toContain('Wikimedia is busy right now. Please wait a moment and try again.')
    const retryBtn = wrapper.findAll('button').find(b => b.text().trim() === 'Retry')
    expect(retryBtn).toBeTruthy()

    // Retry on the next click should re-issue the candidates fetch.
    mockApi.get.mockResolvedValueOnce({ data: { candidates: mockCandidates } })
    await retryBtn.trigger('click')
    await flushPromises()
    expect(mockApi.get).toHaveBeenCalledTimes(2)
  })

  it('keeps the current photo when search is busy, offers a retry, and searches again on reopen', async () => {
    mockApi.get.mockResolvedValueOnce({
      data: { candidates: [mockCandidates[0]], error: 'Wikimedia search is busy', errorStatus: 503 }
    })
    const wrapper = mountOpen()
    await flushPromises()

    expect(wrapper.findAll('img').filter(i => i.attributes('src')?.includes('wikimedia'))).toHaveLength(1)
    expect(wrapper.text()).toContain('Wikimedia is busy right now')
    const retryBtn = wrapper.findAll('button').find(b => b.text().trim() === 'Retry')
    expect(retryBtn).toBeTruthy()

    // Closing and reopening searches again (the partial result wasn't kept as final).
    await wrapper.setProps({ isVisible: false })
    await wrapper.setProps({ isVisible: true })
    await flushPromises()
    expect(mockApi.get).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).not.toContain('Wikimedia is busy right now')
  })

  describe('use the default photo', () => {
    const useDefaultBtn = (wrapper) =>
      wrapper.findAll('button').find(b => b.text().trim() === 'Use the default photo')

    it('is offered for a saved choice without an upload, and resets it', async () => {
      const wrapper = mountOpen({ selectedFileTitle: 'File:A.jpg', hasSavedChoice: true })
      await flushPromises()

      await useDefaultBtn(wrapper).trigger('click')
      expect(wrapper.text()).toContain('Will clear your saved choice and show the default Wikimedia photo.')
      expect(useDefaultBtn(wrapper)).toBeUndefined()

      await wrapper.findAll('button').find(b => b.text().trim() === 'Apply').trigger('click')
      await flushPromises()
      expect(mockApi.delete).toHaveBeenCalledWith('/bird/American%20Robin/wikimedia_choice')
      expect(wrapper.emitted('applied')).toHaveLength(1)
    })

    it('is not offered without a saved choice, or when an upload exists', async () => {
      const none = mountOpen({ selectedFileTitle: 'File:A.jpg', hasSavedChoice: false })
      const withUpload = mountOpen({ hasCustomImage: true, hasSavedChoice: true })
      await flushPromises()

      expect(useDefaultBtn(none)).toBeUndefined()
      expect(useDefaultBtn(withUpload)).toBeUndefined()
    })
  })

  it('shows the backend error for other candidate failures, or a generic message', async () => {
    mockApi.get.mockRejectedValueOnce({
      response: { status: 502, data: { error: 'Could not reach Wikimedia' } }
    })
    const withMessage = mountOpen()
    await flushPromises()
    expect(withMessage.text()).toContain('Could not reach Wikimedia')
    expect(withMessage.text()).not.toContain('busy right now')

    mockApi.get.mockRejectedValueOnce(new Error('Network Error'))
    const bare = mountOpen()
    await flushPromises()
    expect(bare.text()).toContain('Could not load candidates from Wikimedia.')
  })

  it('rejects an oversize file with an inline error and disables Apply', async () => {
    const wrapper = mountOpen()
    await flushPromises()

    const big = new File([new Uint8Array(11 * 1024 * 1024)], 'big.jpg', { type: 'image/jpeg' })
    const fileInput = wrapper.find('input[type="file"]')
    Object.defineProperty(fileInput.element, 'files', { value: [big] })
    await fileInput.trigger('change')
    await flushPromises()

    expect(wrapper.text()).toMatch(/too large/i)
    const applyBtn = wrapper.findAll('button').find(b => b.text().trim() === 'Apply')
    expect(applyBtn.attributes('disabled')).toBeDefined()
  })
})
