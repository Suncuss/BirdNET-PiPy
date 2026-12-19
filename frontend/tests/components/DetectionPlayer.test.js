/**
 * Tests for DetectionPlayer.vue — the shared detection detail player used by the
 * standalone permalink page and the in-table modal. Covers the Share button
 * (owner mints a scoped token; anonymous re-shares a detection permalink; mint
 * failure surfaces instead of faking success) and that a share-link viewer
 * requests media with the token plus the payload signature as a fallback.
 */
import { mount, flushPromises, RouterLinkStub } from '@vue/test-utils'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import DetectionPlayer from '@/components/DetectionPlayer.vue'
import api from '@/services/api'
import { copyText } from '@/utils/clipboard'

// Controllable auth state for the share branches (owner vs anonymous).
// authStatus.authEnabled distinguishes a logged-in owner (auth on) from an
// auth-off station, where isAuthenticated is always true.
const { authState, authStatus } = vi.hoisted(() => ({
  authState: { value: true },
  authStatus: { value: { authEnabled: false } }
}))

vi.mock('@/services/api', () => ({
  default: { get: vi.fn(), post: vi.fn(), delete: vi.fn(), put: vi.fn() },
  SLOW_QUERY_TIMEOUT: 45000
}))

vi.mock('@/utils/clipboard', () => ({
  copyText: vi.fn().mockResolvedValue(true)
}))

vi.mock('@/composables/useAuth', () => ({
  useAuth: () => ({ isAuthenticated: authState, authStatus })
}))

const recording = {
  id: 42,
  common_name: 'American Robin',
  display_common_name: 'American Robin',
  scientific_name: 'Turdus migratorius',
  confidence: 0.91,
  timestamp: '2026-06-01T08:15:00',
  audio_filename: 'robin.mp3',
  audio_sig: 'exp=999&sig=abc',
  has_media: true,
  extra: {}
}

const mountPlayer = (props = {}) =>
  mount(DetectionPlayer, {
    props: { name: 'American Robin', id: 42, ...props },
    global: {
      // Teleport renders inline so the delete confirm can be queried from the wrapper.
      stubs: { 'font-awesome-icon': true, 'router-link': RouterLinkStub, Spinner: true, Teleport: true }
    }
  })

const clickShare = async (wrapper) => {
  await wrapper.find('button[title="Copy share link"]').trigger('click')
  await flushPromises()
}

describe('DetectionPlayer share button', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    authState.value = true
    copyText.mockResolvedValue(true)
    api.post.mockResolvedValue({ data: { token: 'sharetok123' } })
    api.get.mockImplementation((url) =>
      url.includes('/recording/')
        ? Promise.resolve({ data: recording })
        : Promise.resolve({ data: {} })
    )
    // Web Audio isn't available in the test DOM; keep loadAudio's fetch off the
    // network — the Share button renders off has_media, not the audio state.
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('no audio in tests')))
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('owner: mints a scoped token and copies the tokenized permalink', async () => {
    const wrapper = mountPlayer()
    await flushPromises()
    await clickShare(wrapper)

    expect(api.post).toHaveBeenCalledWith('/detections/42/share')
    expect(copyText).toHaveBeenCalledTimes(1)
    expect(copyText.mock.calls[0][0]).toContain('/bird/American%20Robin/recording/42')
    expect(copyText.mock.calls[0][0]).toContain('?s=sharetok123')
    expect(wrapper.find('button[title="Link copied"]').exists()).toBe(true)
  })

  it('owner: surfaces failure (no fake "Copied") when minting fails', async () => {
    api.post.mockRejectedValue(new Error('mint failed'))
    const wrapper = mountPlayer()
    await flushPromises()
    await clickShare(wrapper)

    expect(copyText).not.toHaveBeenCalled()
    expect(wrapper.find('button[title="Link copied"]').exists()).toBe(false)
    expect(wrapper.find('button[title="Couldn’t create share link — try again"]').exists()).toBe(true)
  })

  it('anonymous in-table modal (no token): copies a detection permalink, not the page URL, and does not mint', async () => {
    authState.value = false
    const wrapper = mountPlayer()  // no shareToken -> the in-table-modal case
    await flushPromises()
    await clickShare(wrapper)

    expect(api.post).not.toHaveBeenCalled()
    expect(copyText).toHaveBeenCalledTimes(1)
    expect(copyText.mock.calls[0][0]).toContain('/bird/American%20Robin/recording/42')
    expect(copyText.mock.calls[0][0]).not.toContain('?s=')
  })

  it('anonymous with a share token: re-shares the tokenized permalink', async () => {
    authState.value = false
    const wrapper = mountPlayer({ shareToken: 'tok-xyz' })
    await flushPromises()
    await clickShare(wrapper)

    expect(api.post).not.toHaveBeenCalled()
    expect(copyText.mock.calls[0][0]).toContain('?s=tok-xyz')
  })

  it('share-link viewer requests audio with the token AND the payload signature (fallback)', async () => {
    const wrapper = mountPlayer({ shareToken: 'tok-xyz' })
    await flushPromises()

    const href = wrapper.find('a[title="Download original audio"]').attributes('href')
    expect(href).toContain('s=tok-xyz')
    expect(href).toContain('sig=abc')
  })
})

describe('DetectionPlayer audio session (iOS mute switch)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    authState.value = true
    api.get.mockImplementation((url) =>
      url.includes('/recording/')
        ? Promise.resolve({ data: recording })
        : Promise.resolve({ data: {} })
    )
    // Real Web Audio doesn't exist in happy-dom. A minimal context whose
    // decode rejects is enough here: the 'playback' session must be declared
    // when the context is CREATED — before decoding succeeds or fails —
    // because pure Web Audio output is otherwise muted by the iPhone ringer
    // switch (see utils/audioSession.js).
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(8)
    }))
    vi.stubGlobal('AudioContext', class {
      constructor() { this.state = 'suspended' }
      async decodeAudioData() { throw new Error('decode stubbed out') }
      close() {}
    })
    Object.defineProperty(navigator, 'audioSession', {
      value: { type: 'auto' }, configurable: true, writable: true
    })
    // The stubbed decode failure logs through the component's catch — keep
    // the test output clean.
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    delete navigator.audioSession
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it("declares a 'playback' session so the iPhone ringer switch can't mute playback", async () => {
    const wrapper = mountPlayer()
    await flushPromises()
    expect(navigator.audioSession.type).toBe('playback')
    wrapper.unmount()
  })
})

describe('DetectionPlayer header links', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    authState.value = true
    api.get.mockImplementation((url) =>
      url.includes('/recording/')
        ? Promise.resolve({ data: recording })
        : Promise.resolve({ data: {} })
    )
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('no audio in tests')))
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('common and scientific names both link to the BirdDetails page', async () => {
    const wrapper = mountPlayer()
    await flushPromises()

    const links = wrapper.findAllComponents(RouterLinkStub)
    const commonLink = links.find(l => l.text() === 'American Robin')
    const sciLink = links.find(l => l.text() === 'Turdus migratorius')
    expect(commonLink).toBeTruthy()
    expect(sciLink).toBeTruthy()
    for (const link of [commonLink, sciLink]) {
      expect(link.props('to')).toEqual({ name: 'BirdDetails', params: { name: 'American Robin' } })
    }
  })
})

describe('DetectionPlayer delete button', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    authState.value = true
    authStatus.value = { authEnabled: false }
    api.get.mockImplementation((url) =>
      url.includes('/recording/')
        ? Promise.resolve({ data: recording })
        : Promise.resolve({ data: {} })
    )
    api.delete.mockResolvedValue({ data: { status: 'deleted', id: 42 } })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('no audio in tests')))
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  const deleteButton = (wrapper) => wrapper.find('button[title="Delete detection"]')

  const confirmDelete = async (wrapper) => {
    await deleteButton(wrapper).trigger('click')
    const confirm = wrapper.findComponent({ name: 'ConfirmModal' })
    expect(confirm.exists()).toBe(true)
    confirm.vm.$emit('confirm')
    await flushPromises()
  }

  it('is hidden from anonymous viewers, with or without a share token', async () => {
    authStatus.value = { authEnabled: true }
    authState.value = false
    const tokenized = mountPlayer({ shareToken: 'tok-xyz' })
    await flushPromises()
    expect(deleteButton(tokenized).exists()).toBe(false)

    const wrapper = mountPlayer()
    await flushPromises()
    expect(deleteButton(wrapper).exists()).toBe(false)
  })

  it('is shown on an auth-off station without a share token', async () => {
    const wrapper = mountPlayer()
    await flushPromises()
    expect(deleteButton(wrapper).exists()).toBe(true)
  })

  it('is hidden from a share-link recipient on an auth-off station', async () => {
    const wrapper = mountPlayer({ shareToken: 'tok-xyz' })
    await flushPromises()
    expect(deleteButton(wrapper).exists()).toBe(false)
  })

  it('is shown to the logged-in owner arriving through a tokenized (notification) link', async () => {
    authStatus.value = { authEnabled: true }
    const wrapper = mountPlayer({ shareToken: 'tok-xyz' })
    await flushPromises()
    expect(deleteButton(wrapper).exists()).toBe(true)
  })

  it('asks for confirmation and does not delete on cancel', async () => {
    const wrapper = mountPlayer()
    await flushPromises()
    await deleteButton(wrapper).trigger('click')
    const confirm = wrapper.findComponent({ name: 'ConfirmModal' })
    expect(confirm.props('message')).toContain('American Robin')

    confirm.vm.$emit('cancel')
    await flushPromises()

    expect(wrapper.findComponent({ name: 'ConfirmModal' }).exists()).toBe(false)
    expect(api.delete).not.toHaveBeenCalled()
    expect(wrapper.emitted('deleted')).toBeFalsy()
  })

  it('deletes with the slow timeout and emits deleted on success', async () => {
    const wrapper = mountPlayer()
    await flushPromises()
    await confirmDelete(wrapper)

    expect(api.delete).toHaveBeenCalledWith('/detections/42', { timeout: 45000 })
    expect(wrapper.emitted('deleted')[0][0]).toMatchObject({ id: 42 })
  })

  it('treats a 404 as already deleted', async () => {
    api.delete.mockRejectedValue({ response: { status: 404 } })
    const wrapper = mountPlayer()
    await flushPromises()
    await confirmDelete(wrapper)

    expect(wrapper.emitted('deleted')).toBeTruthy()
  })

  it('surfaces a failure and does not emit deleted', async () => {
    api.delete.mockRejectedValue({ response: { status: 503 } })
    const wrapper = mountPlayer()
    await flushPromises()
    await confirmDelete(wrapper)

    expect(wrapper.emitted('deleted')).toBeFalsy()
    expect(wrapper.find('button[title="Couldn’t delete this detection — try again"]').exists()).toBe(true)
  })
})

describe('DetectionPlayer star', () => {
  const mountWith = (payload, props = {}) => {
    api.get.mockImplementation((url) =>
      url.includes('/recording/')
        ? Promise.resolve({ data: payload })
        : Promise.resolve({ data: {} })
    )
    return mountPlayer(props)
  }
  const star = (wrapper) => wrapper.findComponent({ name: 'StarButton' })
  const starShown = (wrapper) => wrapper.find('button[aria-label="Star"], button[aria-label="Unstar"]').exists()

  beforeEach(() => {
    vi.clearAllMocks()
    authState.value = true
    authStatus.value = { authEnabled: false }
    api.put.mockResolvedValue({ data: {} })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('no audio in tests')))
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('shows the owner the saved state and toggles it', async () => {
    const wrapper = mountWith({ ...recording, starred: true })
    await flushPromises()
    expect(star(wrapper).props('starred')).toBe(true)

    await star(wrapper).trigger('click')
    await flushPromises()
    expect(api.put).toHaveBeenCalledWith('/detections/42/star', { starred: false })
    expect(star(wrapper).props('starred')).toBe(false)
  })

  it('is hidden when the payload has no starred field (visitor payload or older backend)', async () => {
    const wrapper = mountWith({ ...recording })
    await flushPromises()
    expect(starShown(wrapper)).toBe(false)
  })

  it('is hidden from a share-link recipient on an auth-off station', async () => {
    const wrapper = mountWith({ ...recording, starred: false }, { shareToken: 'tok' })
    await flushPromises()
    expect(starShown(wrapper)).toBe(false)
  })

  it('is shown to the logged-in owner arriving through a tokenized link', async () => {
    authStatus.value = { authEnabled: true }
    const wrapper = mountWith({ ...recording, starred: false }, { shareToken: 'tok' })
    await flushPromises()
    expect(starShown(wrapper)).toBe(true)
  })
})
