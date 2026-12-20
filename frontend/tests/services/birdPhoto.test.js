import { describe, it, expect, vi, beforeEach } from 'vitest'
import { API_BASE } from '@/services/baseUrl'
import {
  BIRD_PHOTO_CHANGED_EVENT,
  announceBirdPhotoChange,
  fetchBirdPhoto
} from '@/services/birdPhoto'
import { httpError } from '../helpers/httpError'

const mockApi = vi.hoisted(() => ({
  get: vi.fn()
}))

vi.mock('@/services/api', () => ({
  default: mockApi
}))

describe('birdPhoto service', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('fetchBirdPhoto', () => {
    it('looks up the info by encoded name and builds a versioned photo url', async () => {
      const info = {
        source: 'default',
        version: 'abc 1',
        hasSavedChoice: false,
        fileTitle: 'File:Jay.jpg',
        pageUrl: 'https://commons.wikimedia.org/wiki/File:Jay.jpg',
        authorName: 'Jane',
        authorUrl: 'https://example.com/jane',
        licenseType: 'CC BY 4.0'
      }
      mockApi.get.mockResolvedValue({ data: info })

      const photo = await fetchBirdPhoto('Blue Jay')

      // A first lookup can take the station a while (Wikimedia), so the
      // client waits longer than its 15s default.
      expect(mockApi.get).toHaveBeenCalledWith('/bird/Blue%20Jay/photo/info', { timeout: 60000 })
      expect(photo).toEqual({
        ...info,
        url: `${API_BASE}/bird/Blue%20Jay/photo?v=abc%201`
      })
    })

    it('encodes names that would otherwise break the path', async () => {
      mockApi.get.mockResolvedValue({ data: { source: 'custom', version: '7' } })

      const photo = await fetchBirdPhoto("Bewick's Wren/x?")

      expect(mockApi.get).toHaveBeenCalledWith("/bird/Bewick's%20Wren%2Fx%3F/photo/info", expect.anything())
      expect(photo.url).toBe(`${API_BASE}/bird/Bewick's%20Wren%2Fx%3F/photo?v=7`)
    })

    it('returns a null url when the species has no photo', async () => {
      mockApi.get.mockResolvedValue({ data: { source: 'none', hasSavedChoice: false } })

      const photo = await fetchBirdPhoto('Blue Jay')

      expect(photo.source).toBe('none')
      expect(photo.url).toBeNull()
    })

    it('rejects when the lookup fails (e.g. Wikimedia busy)', async () => {
      const error = httpError(503, { error: 'busy' })
      mockApi.get.mockRejectedValue(error)

      await expect(fetchBirdPhoto('Blue Jay')).rejects.toBe(error)
    })
  })

  describe('announceBirdPhotoChange', () => {
    it('dispatches the change event carrying only the species', () => {
      const listener = vi.fn()
      window.addEventListener(BIRD_PHOTO_CHANGED_EVENT, listener)
      try {
        announceBirdPhotoChange('Blue Jay')
      } finally {
        window.removeEventListener(BIRD_PHOTO_CHANGED_EVENT, listener)
      }

      expect(BIRD_PHOTO_CHANGED_EVENT).toBe('bird-image:changed')
      expect(listener).toHaveBeenCalledTimes(1)
      expect(listener.mock.calls[0][0].detail).toEqual({ species: 'Blue Jay' })
    })
  })
})
