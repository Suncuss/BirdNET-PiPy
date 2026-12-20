import { mount, flushPromises, RouterLinkStub, enableAutoUnmount } from '@vue/test-utils'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ref, defineComponent, nextTick } from 'vue'
import BirdGallery from '@/views/BirdGallery.vue'
import { getDefaultBirdImageUrl } from '@/services/media'
import { API_BASE } from '@/services/baseUrl'
import { deferred } from '../helpers/deferred'
import { httpError } from '../helpers/httpError'

// happy-dom ships a no-op IntersectionObserver (observe() never fires). Replace
// it with one that reports every observed element as immediately intersecting,
// so the gallery's viewport-gated image loading runs eagerly in tests — the
// equivalent of a fully-scrolled viewport. Individual tests can re-stub a
// never-firing variant to assert that off-screen cards are not fetched.
class ImmediateIntersectionObserver {
  constructor(cb) { this.cb = cb }
  observe(el) { this.cb([{ isIntersecting: true, target: el }], this) }
  unobserve() {}
  disconnect() {}
}

// Mock the api service
const mockApi = vi.hoisted(() => ({
  get: vi.fn()
}))

vi.mock('@/services/api', () => ({
  default: mockApi
}))

// Mock useSmartCrop composable
const mockCalculateFocalPoint = vi.hoisted(() => vi.fn(() => Promise.resolve('50% 50%')))
vi.mock('@/composables/useSmartCrop', () => ({
  useSmartCrop: () => ({
    calculateFocalPoint: mockCalculateFocalPoint,
    useFocalPoint: () => ({
      focalPoint: { value: '50% 50%' },
      isReady: { value: true },
      updateFocalPoint: vi.fn()
    })
  })
}))

// GET /bird/<name>/photo/info — the photo lookup behind every card.
const isPhotoInfo = (url) => url.endsWith('/photo/info')
const speciesOf = (url) => decodeURIComponent(url.split('/')[2])
const photoInfo = (overrides = {}) => ({
  data: {
    source: 'default',
    version: '1',
    hasSavedChoice: false,
    fileTitle: 'File:Bird.jpg',
    pageUrl: 'https://commons.wikimedia.org/wiki/File:Bird.jpg',
    authorName: 'Photographer',
    authorUrl: '#',
    licenseType: 'CC',
    ...overrides
  }
})
// The station-served photo URL a card shows for that info.
const photoSrc = (name, version = '1') => `${API_BASE}/bird/${encodeURIComponent(name)}/photo?v=${version}`
const lookupsFor = (name) => mockApi.get.mock.calls.filter(
  ([url]) => isPhotoInfo(url) && speciesOf(url) === name
).length

// The card's visible image: the photo layer once revealed, else the
// illustration underneath it.
const shownImage = (wrapper) => {
  const photo = wrapper.find('.bird-card img.gallery-reveal')
  return photo.exists() ? photo : wrapper.find('.bird-card img')
}

const announcePhotoChange = (species) => {
  window.dispatchEvent(new CustomEvent('bird-image:changed', { detail: { species } }))
}

// Unmount after each test: a gallery left mounted keeps its window listener
// and would answer later tests' bird-image:changed events.
enableAutoUnmount(afterEach)

const mountGallery = () => mount(BirdGallery, {
  global: {
    stubs: {
      'router-link': RouterLinkStub
    }
  }
})

describe('BirdGallery', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('IntersectionObserver', ImmediateIntersectionObserver)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('loads recent unique birds on mount', async () => {
    mockApi.get.mockImplementation((url) => {
      if (url === '/sightings/unique') {
        return Promise.resolve({
          data: [
            { id: 1, common_name: 'Sparrow', scientific_name: 'Passer domesticus', timestamp: '2024-08-01T12:00:00Z' }
          ]
        })
      }
      if (isPhotoInfo(url)) {
        return Promise.resolve(photoInfo({
          authorName: 'Jane Doe',
          authorUrl: 'https://example.com',
          licenseType: 'CC BY-SA 4.0'
        }))
      }
      return Promise.resolve({ data: [] })
    })

    const wrapper = mountGallery()
    await flushPromises()

    expect(mockApi.get).toHaveBeenCalledWith('/sightings/unique', { params: { date: expect.any(String) } })
    expect(mockApi.get).toHaveBeenCalledWith('/bird/Sparrow/photo/info', expect.anything())
    expect(wrapper.text()).toContain('Sparrow')
    expect(wrapper.text()).toContain('Passer domesticus')
    expect(wrapper.text()).toContain('Photo by')
    expect(wrapper.text()).toContain('Jane Doe')
  })

  it('switches tab to fetch frequent sightings', async () => {
    mockApi.get.mockImplementation((url, config) => {
      if (url === '/sightings/unique') {
        return Promise.resolve({
          data: [
            { id: 1, common_name: 'Sparrow', scientific_name: 'Passer domesticus', timestamp: '2024-08-01T12:00:00Z' }
          ]
        })
      }
      if (isPhotoInfo(url)) {
        return Promise.resolve(photoInfo())
      }
      if (url === '/sightings' && config?.params?.type === 'frequent') {
        return Promise.resolve({
          data: [
            { id: 2, common_name: 'Blue Jay', scientific_name: 'Cyanocitta cristata', timestamp: '2024-08-02T10:00:00Z' }
          ]
        })
      }
      return Promise.resolve({ data: [] })
    })

    const wrapper = mountGallery()
    await flushPromises()

    await wrapper.vm.selectTab('frequent')
    await flushPromises()

    expect(mockApi.get).toHaveBeenCalledWith('/sightings', { params: { type: 'frequent' } })
    expect(wrapper.text()).toContain('Blue Jay')
    expect(wrapper.text()).not.toContain('Detection info available in details')
  })

  it('loads species catalog without per-species detail fan-out', async () => {
    mockApi.get.mockImplementation((url) => {
      if (url === '/sightings/unique') {
        return Promise.resolve({ data: [] })
      }
      if (url === '/species/all') {
        return Promise.resolve({
          data: [
            {
              common_name: 'Blue Jay',
              scientific_name: 'Cyanocitta cristata',
              last_detected: '2024-08-02T10:00:00Z'
            }
          ]
        })
      }
      if (isPhotoInfo(url)) {
        return Promise.resolve(photoInfo())
      }
      return Promise.resolve({ data: [] })
    })

    const wrapper = mountGallery()
    await flushPromises()

    await wrapper.vm.selectTab('all')
    await flushPromises()

    expect(mockApi.get).toHaveBeenCalledWith('/species/all')
    // N+1 collapsed: last_detected comes from /species/all, no /bird/<name>
    // detail calls (only the card's photo lookup).
    const birdDetailCalls = mockApi.get.mock.calls.filter(
      ([url]) => url.startsWith('/bird/') && !isPhotoInfo(url)
    )
    expect(birdDetailCalls).toHaveLength(0)
    expect(lookupsFor('Blue Jay')).toBe(1)
    expect(wrapper.text()).toContain('Blue Jay')
    expect(wrapper.text()).not.toContain('Detection info available in details')
  })

  it('ignores a slow tab response when the user switches away mid-load', async () => {
    let resolveAll
    mockApi.get.mockImplementation((url) => {
      if (url === '/species/all') {
        return new Promise(resolve => {
          resolveAll = () => resolve({
            data: [{ common_name: 'Slow Species', scientific_name: 'Tardus', last_detected: null }]
          })
        })
      }
      if (url === '/sightings') {
        return Promise.resolve({
          data: [
            { id: 1, common_name: 'Fast Bird', scientific_name: 'Rapidus', timestamp: '2024-08-02T10:00:00Z' }
          ]
        })
      }
      if (isPhotoInfo(url)) {
        return Promise.resolve(photoInfo({ authorName: 'P' }))
      }
      return Promise.resolve({ data: [] })
    })

    const wrapper = mountGallery()
    await flushPromises()

    // Start the slow 'all' tab, then switch to 'frequent' before it resolves.
    wrapper.vm.selectTab('all')
    await wrapper.vm.selectTab('frequent')
    await flushPromises()

    // The 'all' response arrives late — its stale version must be discarded.
    resolveAll()
    await flushPromises()

    expect(wrapper.text()).toContain('Fast Bird')
    expect(wrapper.text()).not.toContain('Slow Species')
  })

  it('serves a revisited tab from cache without refetching', async () => {
    mockApi.get.mockImplementation((url, config) => {
      if (url === '/sightings/unique') {
        return Promise.resolve({
          data: [{ id: 1, common_name: 'Sparrow', scientific_name: 'Passer domesticus', timestamp: '2024-08-01T12:00:00Z' }]
        })
      }
      if (url === '/sightings' && config?.params?.type === 'frequent') {
        return Promise.resolve({
          data: [{ id: 2, common_name: 'Blue Jay', scientific_name: 'Cyanocitta cristata', timestamp: '2024-08-02T10:00:00Z' }]
        })
      }
      if (isPhotoInfo(url)) {
        return Promise.resolve(photoInfo({ authorName: 'P' }))
      }
      return Promise.resolve({ data: [] })
    })

    const wrapper = mountGallery()
    await flushPromises()

    await wrapper.vm.selectTab('frequent')
    await flushPromises()
    const callsAfterFirstVisit = mockApi.get.mock.calls.filter(c => c[0] === '/sightings').length

    // Switch away and back — the cached 'frequent' tab must not refetch,
    // and its already-shown card must not look its photo up again.
    await wrapper.vm.selectTab('recent')
    await flushPromises()
    await wrapper.vm.selectTab('frequent')
    await flushPromises()

    expect(mockApi.get.mock.calls.filter(c => c[0] === '/sightings').length).toBe(callsAfterFirstVisit)
    expect(lookupsFor('Blue Jay')).toBe(1)
    expect(wrapper.text()).toContain('Blue Jay')
  })

  it('resumes image loading when returning to a tab abandoned mid-load', async () => {
    const photoResolvers = []
    mockApi.get.mockImplementation((url, config) => {
      if (url === '/sightings/unique') {
        return Promise.resolve({ data: [] })
      }
      if (url === '/sightings' && config?.params?.type === 'frequent') {
        return Promise.resolve({
          data: [{ id: 1, common_name: 'Blue Jay', scientific_name: 'Cyanocitta cristata', timestamp: '2024-08-02T10:00:00Z' }]
        })
      }
      if (isPhotoInfo(url)) {
        // Hand the test control over when each photo lookup resolves.
        return new Promise(resolve => { photoResolvers.push(resolve) })
      }
      return Promise.resolve({ data: [] })
    })

    const wrapper = mountGallery()
    await flushPromises()

    // Visit 'frequent' — its photo lookup is now pending.
    await wrapper.vm.selectTab('frequent')
    await flushPromises()
    expect(photoResolvers).toHaveLength(1)

    // Switch away, then let the now-stale lookup resolve — it must be discarded.
    await wrapper.vm.selectTab('recent')
    await flushPromises()
    photoResolvers[0](photoInfo({ authorName: 'StalePhotographer' }))
    await flushPromises()
    expect(wrapper.text()).not.toContain('StalePhotographer')

    // Return to the cached tab — image loading must resume for the placeholder card.
    await wrapper.vm.selectTab('frequent')
    await flushPromises()
    expect(photoResolvers).toHaveLength(2)
    photoResolvers[1](photoInfo({ authorName: 'FreshPhotographer' }))
    await flushPromises()

    expect(wrapper.text()).toContain('FreshPhotographer')
  })

  it('re-observes placeholder cards when re-selecting the same fresh cached tab', async () => {
    // Mirrors keep-alive reactivation: onActivated calls selectTab(currentTab)
    // while birds.value is already === the cached array. The fresh-cached path
    // must still re-render + re-observe, or placeholders never resume loading.
    const photoResolvers = []
    mockApi.get.mockImplementation((url, config) => {
      if (url === '/sightings/unique') return Promise.resolve({ data: [] })
      if (url === '/sightings' && config?.params?.type === 'frequent') {
        return Promise.resolve({
          data: [{ id: 1, common_name: 'Blue Jay', scientific_name: 'Cyanocitta cristata', timestamp: '2024-08-02T10:00:00Z' }]
        })
      }
      if (isPhotoInfo(url)) return new Promise(resolve => { photoResolvers.push(resolve) })
      return Promise.resolve({ data: [] })
    })

    const wrapper = mountGallery()
    await flushPromises()

    // First visit: Blue Jay's lookup is in flight, card on the placeholder.
    await wrapper.vm.selectTab('frequent')
    await flushPromises()
    expect(photoResolvers).toHaveLength(1)

    // Re-select the SAME tab (still fresh in cache) — birds.value is already
    // the cached array. With the fix this re-renders + re-observes the card.
    await wrapper.vm.selectTab('frequent')
    await flushPromises()

    // Unblock the original (now-stale) lookup so the serial queue advances to
    // the re-observed card; without the fix nothing was re-queued.
    photoResolvers[0](photoInfo({ authorName: 'A' }))
    await flushPromises()

    expect(photoResolvers.length).toBe(2)  // the placeholder card was re-fetched
  })

  describe('failed lookups', () => {
    // Two species on 'frequent'; the test sets each one's lookup outcome:
    // an HTTP status to fail with, or 'none' for a species with no photo.
    let outcome

    beforeEach(() => {
      outcome = {}
      mockApi.get.mockImplementation((url) => {
        if (url === '/sightings/unique') return Promise.resolve({ data: [] })
        if (url === '/sightings') {
          return Promise.resolve({
            data: ['Blue Jay', 'Robin'].map((name, i) => ({
              id: i, common_name: name, scientific_name: name, timestamp: '2024-08-02T10:00:00Z'
            }))
          })
        }
        if (isPhotoInfo(url)) {
          const result = outcome[speciesOf(url)]
          if (result === 'none') return Promise.resolve({ data: { source: 'none', hasSavedChoice: false } })
          if (result) return Promise.reject(httpError(result))
          return Promise.resolve(photoInfo({ authorName: 'A' }))
        }
        return Promise.resolve({ data: [] })
      })
    })

    // Any failed lookup is temporary (Wikimedia busy or unreachable, network).
    it.each([503, 429, 502])('retries a card whose lookup failed (%i) on the next visit, not within the same one', async (status) => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      outcome['Blue Jay'] = status
      const wrapper = mountGallery()
      await flushPromises()
      await wrapper.vm.selectTab('frequent')
      await flushPromises()

      // On the illustration, no sheen, and the other card's reveal re-render
      // did not trigger another lookup.
      const card = wrapper.findAll('.bird-card')[0]
      expect(card.find('img.gallery-reveal').exists()).toBe(false)
      expect(card.find('.gallery-sheen').exists()).toBe(false)
      expect(lookupsFor('Blue Jay')).toBe(1)

      delete outcome['Blue Jay']
      await wrapper.vm.selectTab('recent')
      await flushPromises()
      await wrapper.vm.selectTab('frequent')
      await flushPromises()

      expect(lookupsFor('Blue Jay')).toBe(2)
      expect(wrapper.findAll('.bird-card')[0].find('img.gallery-reveal').exists()).toBe(true)
    })

    it('does not retry a species with no photo, within a visit or on the next one', async () => {
      outcome['Blue Jay'] = 'none'
      const wrapper = mountGallery()
      await flushPromises()
      await wrapper.vm.selectTab('frequent')
      await flushPromises()

      // Robin's reveal re-rendered every card; Blue Jay stays settled.
      const card = wrapper.findAll('.bird-card')[0]
      expect(card.find('img.gallery-reveal').exists()).toBe(false)
      expect(card.find('.gallery-sheen').exists()).toBe(false)
      expect(lookupsFor('Blue Jay')).toBe(1)

      await wrapper.vm.selectTab('recent')
      await flushPromises()
      await wrapper.vm.selectTab('frequent')
      await flushPromises()

      expect(lookupsFor('Blue Jay')).toBe(1)
    })
  })

  it('shows empty state when no birds are returned', async () => {
    mockApi.get.mockImplementation((url) => {
      if (url === '/sightings/unique') {
        return Promise.resolve({ data: [] })
      }
      return Promise.resolve({ data: [] })
    })

    const wrapper = mountGallery()
    await flushPromises()

    expect(wrapper.text()).toContain('No birds to display yet.')
  })

  it('shows a custom upload framed as-is, with the custom image label', async () => {
    mockApi.get.mockImplementation((url) => {
      if (url === '/sightings/unique') {
        return Promise.resolve({
          data: [
            { id: 1, common_name: 'Sparrow', scientific_name: 'Passer domesticus', timestamp: '2024-08-01T12:00:00Z' }
          ]
        })
      }
      if (isPhotoInfo(url)) {
        return Promise.resolve({ data: { source: 'custom', version: 'u7', hasSavedChoice: false } })
      }
      return Promise.resolve({ data: [] })
    })

    const wrapper = mountGallery()
    await flushPromises()

    expect(wrapper.text()).toContain('Custom image')
    expect(wrapper.text()).not.toContain('Photo by')
    const img = shownImage(wrapper)
    expect(img.attributes('src')).toBe(photoSrc('Sparrow', 'u7'))
    expect(img.attributes('style')).toContain('object-position: 50% 50%')
    // No smart-crop for an owner's upload.
    expect(mockCalculateFocalPoint).not.toHaveBeenCalled()
  })

  it('shows the station-served Wikimedia photo, smart-cropped, with attribution', async () => {
    mockCalculateFocalPoint.mockResolvedValueOnce('30% 70%')
    mockApi.get.mockImplementation((url) => {
      if (url === '/sightings/unique') {
        return Promise.resolve({
          data: [
            { id: 1, common_name: 'House Sparrow', scientific_name: 'Passer domesticus', timestamp: '2024-08-01T12:00:00Z' }
          ]
        })
      }
      if (isPhotoInfo(url)) {
        return Promise.resolve(photoInfo({
          source: 'chosen',
          version: '3',
          authorName: 'Jane Doe',
          authorUrl: 'https://example.com',
          licenseType: 'CC BY-SA 4.0'
        }))
      }
      return Promise.resolve({ data: [] })
    })

    const wrapper = mountGallery()
    await flushPromises()

    expect(wrapper.text()).toContain('Photo by')
    expect(wrapper.text()).toContain('Jane Doe')
    expect(wrapper.text()).toContain('Licensed under CC BY-SA 4.0')
    const img = shownImage(wrapper)
    expect(img.attributes('src')).toBe(photoSrc('House Sparrow', '3'))
    expect(mockCalculateFocalPoint).toHaveBeenCalledWith(photoSrc('House Sparrow', '3'))
    expect(img.attributes('style')).toContain('object-position: 30% 70%')
  })

  it('does not fetch images for cards that never intersect the viewport', async () => {
    // Observer that never reports intersection — every card stays off-screen.
    vi.stubGlobal('IntersectionObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
    })
    mockApi.get.mockImplementation((url) => {
      if (url === '/sightings/unique') {
        return Promise.resolve({
          data: [{ id: 1, common_name: 'Sparrow', scientific_name: 'Passer domesticus', timestamp: '2024-08-01T12:00:00Z' }]
        })
      }
      if (isPhotoInfo(url)) {
        return Promise.resolve(photoInfo({ authorName: 'J' }))
      }
      return Promise.resolve({ data: [] })
    })

    const wrapper = mountGallery()
    await flushPromises()

    const photoCalls = mockApi.get.mock.calls.filter(([url]) => isPhotoInfo(url))
    expect(photoCalls).toHaveLength(0)
    // The card still renders — just on the placeholder until it scrolls in.
    expect(wrapper.text()).toContain('Sparrow')
    const img = shownImage(wrapper)
    expect(img.attributes('src')).toBe(getDefaultBirdImageUrl())
  })

  it('falls back to the default image when a card image fails to load', async () => {
    mockApi.get.mockImplementation((url) => {
      if (url === '/sightings/unique') {
        return Promise.resolve({
          data: [{ id: 1, common_name: 'Sparrow', scientific_name: 'Passer domesticus', timestamp: '2024-08-01T12:00:00Z' }]
        })
      }
      if (isPhotoInfo(url)) {
        return Promise.resolve(photoInfo({ authorName: 'J' }))
      }
      return Promise.resolve({ data: [] })
    })

    const wrapper = mountGallery()
    await flushPromises()

    const img = shownImage(wrapper)
    expect(img.attributes('src')).toBe(photoSrc('Sparrow'))

    await img.trigger('error')
    await flushPromises()

    expect(shownImage(wrapper).attributes('src')).toBe(getDefaultBirdImageUrl())
    // A broken image is never retried within the visit.
    expect(lookupsFor('Sparrow')).toBe(1)
  })

  it('does not re-fetch outgoing-tab cards when switching away mid-load', async () => {
    let resolveCardinal, resolveAll
    mockApi.get.mockImplementation((url, config) => {
      if (url === '/sightings/unique') return Promise.resolve({ data: [] })
      if (url === '/sightings' && config?.params?.type === 'frequent') {
        return Promise.resolve({
          data: [{ id: 'card', common_name: 'Northern Cardinal', scientific_name: 'Cardinalis cardinalis', timestamp: '2024-08-02T10:00:00Z' }]
        })
      }
      // Species Catalog load is held open so we stay inside selectTab('all')'s await.
      if (url === '/species/all') return new Promise(resolve => { resolveAll = () => resolve({ data: [] }) })
      // Cardinal's photo lookup is held open so its card stays on the placeholder.
      if (isPhotoInfo(url)) return new Promise(resolve => { resolveCardinal = resolve })
      return Promise.resolve({ data: [] })
    })

    const wrapper = mountGallery()
    await flushPromises()

    const cardinalCalls = () => lookupsFor('Northern Cardinal')

    // Visit 'frequent' — Cardinal's lookup is now in flight, card on placeholder.
    await wrapper.vm.selectTab('frequent')
    await flushPromises()
    expect(cardinalCalls()).toBe(1)

    // Switch to the (slow) Species Catalog while Cardinal's lookup is pending.
    // The selectedTab change re-renders the outgoing 'frequent' list; the
    // Cardinal placeholder must NOT be re-observed/re-fetched under the new
    // version while we sit in selectTab('all')'s await.
    wrapper.vm.selectTab('all')  // intentionally not awaited — loadTab('all') is pending
    await flushPromises()

    // Resolve Cardinal's original (now-stale) lookup. The stale-version guard
    // drops it; without the fix, a duplicate would have been queued under the
    // 'all' version and would now fire a second fetch.
    resolveCardinal(photoInfo({ authorName: 'B' }))
    await flushPromises()

    expect(cardinalCalls()).toBe(1)

    resolveAll()
    await flushPromises()
  })

  describe('photo changed elsewhere (bird-image:changed)', () => {
    // Per-species photo version the lookup currently answers with.
    let versions

    // Let lookups finish and every staggered reveal play out.
    const settle = async () => {
      for (let i = 0; i < 3; i++) {
        await flushPromises()
        vi.advanceTimersByTime(500)
      }
      await flushPromises()
    }

    afterEach(() => {
      vi.useRealTimers()
    })

    beforeEach(() => {
      vi.useFakeTimers()
      versions = { Sparrow: '1', Robin: '1', 'Blue Jay': '1' }
      mockApi.get.mockImplementation((url, config) => {
        if (url === '/sightings/unique') {
          return Promise.resolve({
            data: ['Sparrow', 'Robin'].map((name, i) => ({
              id: i, common_name: name, scientific_name: name, timestamp: '2024-08-01T12:00:00Z'
            }))
          })
        }
        if (url === '/sightings' && config?.params?.type === 'frequent') {
          return Promise.resolve({
            data: ['Blue Jay', 'Sparrow'].map((name, i) => ({
              id: i, common_name: name, scientific_name: name, timestamp: '2024-08-02T10:00:00Z'
            }))
          })
        }
        if (isPhotoInfo(url)) {
          const name = speciesOf(url)
          return Promise.resolve(photoInfo({ version: versions[name], authorName: `${name} v${versions[name]}` }))
        }
        return Promise.resolve({ data: [] })
      })
    })

    const cardFor = (wrapper, name) => wrapper.findAll('.bird-card').find(c => c.text().includes(name))

    it('re-resolves the named species\' card on screen, and only that one', async () => {
      const wrapper = mountGallery()
      await settle()
      expect(cardFor(wrapper, 'Sparrow').find('img.gallery-reveal').attributes('src')).toBe(photoSrc('Sparrow', '1'))

      versions.Sparrow = '2'
      announcePhotoChange('Sparrow')
      await settle()

      expect(lookupsFor('Sparrow')).toBe(2)
      expect(lookupsFor('Robin')).toBe(1)
      expect(cardFor(wrapper, 'Sparrow').find('img.gallery-reveal').attributes('src')).toBe(photoSrc('Sparrow', '2'))
      expect(wrapper.text()).toContain('Sparrow v2')
    })

    it('re-resolves the species in a cached tab on the next visit to it', async () => {
      const wrapper = mountGallery()
      await settle()
      await wrapper.vm.selectTab('frequent')
      await settle()
      await wrapper.vm.selectTab('recent')
      await settle()
      expect(lookupsFor('Blue Jay')).toBe(1)

      // Changed while the 'frequent' tab is cached but not shown.
      versions['Blue Jay'] = '5'
      announcePhotoChange('Blue Jay')
      await settle()

      await wrapper.vm.selectTab('frequent')
      await settle()

      expect(lookupsFor('Blue Jay')).toBe(2)
      expect(cardFor(wrapper, 'Blue Jay').find('img.gallery-reveal').attributes('src')).toBe(photoSrc('Blue Jay', '5'))
      // The other cached card, unchanged, is not looked up again.
      // Sparrow's cards in both tabs were looked up once each, never again.
      expect(lookupsFor('Sparrow')).toBe(2)
    })

    it('ignores the event for a species not in the gallery', async () => {
      const wrapper = mountGallery()
      await settle()

      announcePhotoChange('Northern Cardinal')
      await settle()

      expect(lookupsFor('Sparrow')).toBe(1)
      expect(lookupsFor('Robin')).toBe(1)
      expect(lookupsFor('Northern Cardinal')).toBe(0)
      expect(wrapper.findAll('img.gallery-reveal')).toHaveLength(2)
    })

    it('re-enables error fallback after a new photo is applied to an errored card', async () => {
      const wrapper = mountGallery()
      await settle()
      const sparrowImg = () => cardFor(wrapper, 'Sparrow').find('img.gallery-reveal')

      // First image fails → falls back to the illustration.
      await sparrowImg().trigger('error')
      await settle()
      expect(sparrowImg().exists()).toBe(false)

      // A new photo is applied: the errored card resolves it.
      versions.Sparrow = '2'
      announcePhotoChange('Sparrow')
      await settle()
      expect(sparrowImg().attributes('src')).toBe(photoSrc('Sparrow', '2'))

      // If the new image also fails, the fallback must fire again.
      await sparrowImg().trigger('error')
      await settle()
      expect(sparrowImg().exists()).toBe(false)
    })
  })

  describe('parallel loading and ordered reveal', () => {
    const species = ['A', 'B', 'C', 'D', 'E', 'F']
    let pending

    beforeEach(() => {
      pending = {}
      mockApi.get.mockImplementation((url) => {
        if (url === '/sightings/unique') {
          return Promise.resolve({
            data: species.map((name, i) => ({ id: i, common_name: name, scientific_name: name, timestamp: '2024-08-01T12:00:00Z' }))
          })
        }
        if (isPhotoInfo(url)) {
          // Hold every lookup open so the test controls completion order.
          pending[speciesOf(url)] = deferred()
          return pending[speciesOf(url)].promise
        }
        return Promise.resolve({ data: [] })
      })
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    const photo = (name) => photoInfo({ version: name, authorName: name })
    const cardPhoto = (wrapper, i) => wrapper.findAll('.bird-card')[i].find('img.gallery-reveal')

    it('loads up to four cards at once', async () => {
      mountGallery()
      await flushPromises()
      expect(Object.keys(pending)).toEqual(['A', 'B', 'C', 'D'])

      pending.A.resolve(photo('A'))
      await flushPromises()
      expect(Object.keys(pending)).toEqual(['A', 'B', 'C', 'D', 'E'])
    })

    it('reveals cards in reading order even when a later one loads first', async () => {
      vi.useFakeTimers()
      const wrapper = mountGallery()
      await flushPromises()

      pending.B.resolve(photo('B'))
      await flushPromises()
      expect(cardPhoto(wrapper, 1).exists()).toBe(false)  // waits for A

      pending.A.resolve(photo('A'))
      await flushPromises()
      expect(cardPhoto(wrapper, 0).attributes('src')).toBe(photoSrc('A', 'A'))

      vi.advanceTimersByTime(100)  // one reveal gap
      await flushPromises()
      expect(cardPhoto(wrapper, 1).attributes('src')).toBe(photoSrc('B', 'B'))
    })

    it('shows the loading sheen until a card settles, and stops it when there is no photo', async () => {
      const wrapper = mountGallery()
      await flushPromises()
      const sheen = (i) => wrapper.findAll('.bird-card')[i].find('.gallery-sheen')
      expect(sheen(0).exists()).toBe(true)

      pending.A.resolve({ data: { source: 'none', hasSavedChoice: false } })
      await flushPromises()
      expect(sheen(0).exists()).toBe(false)
      expect(cardPhoto(wrapper, 0).exists()).toBe(false)  // stays on the illustration

      // Later reveals re-render every card; the settled no-photo card must
      // not be re-observed and looked up again.
      pending.B.resolve(photo('B'))
      await flushPromises()
      expect(lookupsFor('A')).toBe(1)
    })
  })

  describe('keep-alive behavior', () => {
    const Placeholder = defineComponent({
      name: 'Placeholder',
      template: '<div>placeholder</div>'
    })

    const mountInKeepAlive = () => {
      const showGallery = ref(true)
      const wrapper = mount(defineComponent({
        components: { BirdGallery, Placeholder },
        setup() { return { showGallery } },
        template: `
          <keep-alive include="BirdGallery">
            <BirdGallery v-if="showGallery" />
            <Placeholder v-else />
          </keep-alive>
        `
      }), {
        global: {
          stubs: { 'router-link': RouterLinkStub }
        }
      })
      return { wrapper, showGallery }
    }

    beforeEach(() => {
      vi.useFakeTimers()
      mockApi.get.mockImplementation((url) => {
        if (url === '/sightings/unique') {
          return Promise.resolve({
            data: [{ id: 1, common_name: 'Sparrow', scientific_name: 'Passer domesticus', timestamp: '2024-08-01T12:00:00Z' }]
          })
        }
        if (isPhotoInfo(url)) {
          return Promise.resolve(photoInfo({ authorName: 'Doe' }))
        }
        return Promise.resolve({ data: [] })
      })
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it('first mount does not double-fetch', async () => {
      mountInKeepAlive()
      await flushPromises()

      // onActivated fires on initial mount but hasBeenDeactivated is false, so no extra fetch
      const uniqueCalls = mockApi.get.mock.calls.filter(c => c[0] === '/sightings/unique')
      expect(uniqueCalls).toHaveLength(1)
    })

    it('re-activation after stale threshold triggers re-fetch', async () => {
      const { showGallery } = mountInKeepAlive()
      await flushPromises()

      const initialCalls = mockApi.get.mock.calls.filter(c => c[0] === '/sightings/unique').length

      // Deactivate
      showGallery.value = false
      await nextTick()

      // Advance time past stale threshold (2 minutes)
      vi.advanceTimersByTime(3 * 60 * 1000)

      // Reactivate
      showGallery.value = true
      await nextTick()
      await flushPromises()

      const totalCalls = mockApi.get.mock.calls.filter(c => c[0] === '/sightings/unique').length
      expect(totalCalls).toBeGreaterThan(initialCalls)
    })

    it('re-activation within threshold does not re-fetch', async () => {
      const { showGallery } = mountInKeepAlive()
      await flushPromises()

      const initialCalls = mockApi.get.mock.calls.filter(c => c[0] === '/sightings/unique').length

      // Deactivate
      showGallery.value = false
      await nextTick()

      // Advance time but stay within stale threshold
      vi.advanceTimersByTime(30 * 1000)

      // Reactivate
      showGallery.value = true
      await nextTick()
      await flushPromises()

      const totalCalls = mockApi.get.mock.calls.filter(c => c[0] === '/sightings/unique').length
      expect(totalCalls).toBe(initialCalls)
    })
  })
})
