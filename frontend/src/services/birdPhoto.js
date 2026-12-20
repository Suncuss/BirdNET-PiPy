import api from '@/services/api'
import { API_BASE } from '@/services/baseUrl'

const photoPath = (speciesName) => `/bird/${encodeURIComponent(speciesName)}/photo`

// A species' first lookup makes the station fetch from Wikimedia, which can
// wait for a free slot and then make several requests; match the backend's
// 60s cap rather than the client's 15s default.
const PHOTO_INFO_TIMEOUT_MS = 60 * 1000

/**
 * The picture the station shows for a species, served from its own copy.
 *
 * Resolves to the backend's photo info plus `url`: `source` is 'custom',
 * 'chosen', 'default' or 'none' (then `url` is null); Wikimedia sources carry
 * fileTitle/pageUrl/authorName/authorUrl/licenseType, and `hasSavedChoice`
 * says whether the owner saved a Wikimedia choice. The url is versioned, so a
 * changed picture gets a new url and an unchanged one stays browser-cached.
 *
 * Rejects when the lookup failed (Wikimedia busy or unreachable, network):
 * that is temporary, unlike `source: 'none'`, so callers may retry later.
 */
export async function fetchBirdPhoto (speciesName) {
  const { data } = await api.get(`${photoPath(speciesName)}/info`, { timeout: PHOTO_INFO_TIMEOUT_MS })
  const url = data.source === 'none'
    ? null
    : `${API_BASE}${photoPath(speciesName)}?v=${encodeURIComponent(data.version)}`
  return { ...data, url }
}

// Sent by the customize-image modal after it changes a species' picture, so
// views showing that species (e.g. the keep-alive'd gallery) can re-resolve it.
export const BIRD_PHOTO_CHANGED_EVENT = 'bird-image:changed'

export const announceBirdPhotoChange = (speciesName) => {
  window.dispatchEvent(new CustomEvent(BIRD_PHOTO_CHANGED_EVENT, { detail: { species: speciesName } }))
}
