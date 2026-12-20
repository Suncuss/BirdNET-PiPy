/**
 * Tests for useFetchBirdData composable
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useFetchBirdData } from '@/composables/useFetchBirdData'
import { API_BASE } from '@/services/baseUrl'
import { httpError } from '../helpers/httpError'
import { deferred } from '../helpers/deferred'

const isPhotoInfo = (url) => url.endsWith('/photo/info')
const photoUrl = (encodedName, version) => `${API_BASE}/bird/${encodedName}/photo?v=${version}`
const ROBIN_PHOTO_URL = photoUrl('American%20Robin', '1')
const photoLookups = () => mockApi.get.mock.calls.filter(([url]) => isPhotoInfo(url))
// Lets fire-and-forget photo lookups settle.
const settle = () => new Promise(resolve => setTimeout(resolve, 0))

// Mock the api service
const mockApi = vi.hoisted(() => ({
  get: vi.fn()
}))

vi.mock('@/services/api', () => ({
  default: mockApi,
  SLOW_QUERY_TIMEOUT: 45000
}))

// Mock useLogger
vi.mock('@/composables/useLogger', () => ({
  useLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    api: vi.fn()
  })
}))

describe('useFetchBirdData', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe('initialization', () => {
    it('returns all expected refs', () => {
      const result = useFetchBirdData()

      expect(result).toHaveProperty('hourlyBirdActivityData')
      expect(result).toHaveProperty('detailedBirdActivityData')
      expect(result).toHaveProperty('latestObservationData')
      expect(result).toHaveProperty('recentObservationsData')
      expect(result).toHaveProperty('summaryData')
      expect(result).toHaveProperty('hourlyBirdActivityError')
      expect(result).toHaveProperty('detailedBirdActivityError')
      expect(result).toHaveProperty('latestObservationError')
      expect(result).toHaveProperty('recentObservationsError')
      expect(result).toHaveProperty('summaryError')
      expect(result).toHaveProperty('summaryLoading')
      expect(result).toHaveProperty('summaryErrors')
      expect(result).toHaveProperty('latestObservationimageUrl')
    })

    it('returns fetch functions', () => {
      const result = useFetchBirdData()

      expect(result).toHaveProperty('fetchDashboardData')
      expect(result).toHaveProperty('fetchSummaryData')
      expect(result).toHaveProperty('setActivityOrder')
      expect(result).toHaveProperty('setRecentObsMode')
      expect(result).toHaveProperty('fetchChartsData')
      expect(typeof result.fetchDashboardData).toBe('function')
      expect(typeof result.fetchSummaryData).toBe('function')
      expect(typeof result.setActivityOrder).toBe('function')
      expect(typeof result.setRecentObsMode).toBe('function')
      expect(typeof result.fetchChartsData).toBe('function')
    })

    it('initializes with empty/default values', () => {
      const result = useFetchBirdData()

      expect(result.hourlyBirdActivityData.value).toEqual([])
      expect(result.detailedBirdActivityData.value).toEqual([])
      expect(result.latestObservationData.value).toBeNull()
      expect(result.recentObservationsData.value).toEqual([])
      expect(result.summaryData.value).toEqual({})
      expect(result.summaryLoading.value).toEqual({})
      expect(result.summaryErrors.value).toEqual({})
      expect(result.latestObservationimageUrl.value).toBe('default_bird.webp')
    })

    it('initializes errors as null', () => {
      const result = useFetchBirdData()

      expect(result.hourlyBirdActivityError.value).toBeNull()
      expect(result.detailedBirdActivityError.value).toBeNull()
      expect(result.latestObservationError.value).toBeNull()
      expect(result.recentObservationsError.value).toBeNull()
      expect(result.summaryError.value).toBeNull()
    })
  })

  describe('fetchChartsData', () => {
    it('fetches hourly and detailed activity data', async () => {
      const mockHourlyData = [{ hour: 0, count: 5 }, { hour: 1, count: 10 }]
      const mockDetailedData = [{ species: 'Robin', count: 3 }]

      mockApi.get.mockImplementation((url) => {
        if (url.includes('/activity/hourly')) {
          return Promise.resolve({ data: mockHourlyData })
        }
        if (url.includes('/activity/overview')) {
          return Promise.resolve({ data: mockDetailedData })
        }
        return Promise.reject(new Error('Unknown URL'))
      })

      const { fetchChartsData, hourlyBirdActivityData, detailedBirdActivityData } = useFetchBirdData()

      await fetchChartsData('2025-11-26')

      expect(hourlyBirdActivityData.value).toEqual(mockHourlyData)
      expect(detailedBirdActivityData.value).toEqual(mockDetailedData)
    })

    it('handles API errors gracefully for hourly data', async () => {
      mockApi.get.mockImplementation((url) => {
        if (url.includes('/activity/hourly')) {
          return Promise.reject(new Error('Network error'))
        }
        if (url.includes('/activity/overview')) {
          return Promise.resolve({ data: [] })
        }
        return Promise.reject(new Error('Unknown URL'))
      })

      const { fetchChartsData, hourlyBirdActivityData, hourlyBirdActivityError } = useFetchBirdData()

      await fetchChartsData('2025-11-26')

      expect(hourlyBirdActivityData.value).toEqual([])
      expect(hourlyBirdActivityError.value).toBe('Hmm, cannot reach the server')
    })

    it('handles API errors gracefully for detailed data', async () => {
      mockApi.get.mockImplementation((url) => {
        if (url.includes('/activity/hourly')) {
          return Promise.resolve({ data: [] })
        }
        if (url.includes('/activity/overview')) {
          return Promise.reject(new Error('Network error'))
        }
        return Promise.reject(new Error('Unknown URL'))
      })

      const { fetchChartsData, detailedBirdActivityData, detailedBirdActivityError } = useFetchBirdData()

      await fetchChartsData('2025-11-26')

      expect(detailedBirdActivityData.value).toEqual([])
      expect(detailedBirdActivityError.value).toBe('Hmm, cannot reach the server')
    })

    it('passes date parameter to API calls', async () => {
      mockApi.get.mockResolvedValue({ data: [] })

      const { fetchChartsData } = useFetchBirdData()

      await fetchChartsData('2025-12-01')

      expect(mockApi.get).toHaveBeenCalledWith(
        '/activity/hourly',
        { params: { date: '2025-12-01' } }
      )
      expect(mockApi.get).toHaveBeenCalledWith(
        '/activity/overview',
        { params: { date: '2025-12-01', order: 'most' } }
      )
    })
  })

  describe('fetchDashboardData', () => {
    const mockDashboardResponse = (overrides = {}) => ({
      latestObservation: { common_name: 'American Robin', confidence: 0.95 },
      recentObservations: {
        all: [{ common_name: 'Blue Jay' }, { common_name: 'Cardinal' }],
        unique: [{ common_name: 'Blue Jay' }, { common_name: 'Cardinal' }]
      },
      summary: { today: {}, week: {}, month: {}, allTime: {} },
      hourlyActivity: [{ hour: '00:00', count: 0 }],
      activityOverview: {
        most: [{ species: 'Robin', count: 3 }],
        least: [{ species: 'Sparrow', count: 1 }]
      },
      ...overrides
    })

    it('fetches all dashboard data and sets activity order from param', async () => {
      const dashData = mockDashboardResponse()

      mockApi.get.mockImplementation((url) => {
        if (url === '/dashboard') {
          return Promise.resolve({ data: dashData })
        }
        if (isPhotoInfo(url)) {
          return Promise.resolve({ data: { source: 'default', version: '1' } })
        }
        return Promise.reject(new Error(`Unknown URL: ${url}`))
      })

      const {
        fetchDashboardData,
        latestObservationData,
        recentObservationsData,
        summaryData,
        hourlyBirdActivityData,
        detailedBirdActivityData
      } = useFetchBirdData()

      await fetchDashboardData('most')

      expect(latestObservationData.value).toEqual(dashData.latestObservation)
      expect(recentObservationsData.value).toEqual(dashData.recentObservations.all)
      expect(summaryData.value).toEqual(dashData.summary)
      expect(hourlyBirdActivityData.value).toEqual(dashData.hourlyActivity)
      expect(detailedBirdActivityData.value).toEqual(dashData.activityOverview.most)
    })

    it('fetches one lazy summary period and stores it by period', async () => {
      const weekSummary = {
        totalObservations: 42,
        uniqueSpecies: 7,
        mostActiveHour: '09:00',
        mostCommonSpecies: 'Robin',
        rarestSpecies: 'Sparrow'
      }

      mockApi.get.mockImplementation((url) => {
        if (url === '/dashboard/summary') {
          return Promise.resolve({ data: weekSummary })
        }
        return Promise.reject(new Error(`Unknown URL: ${url}`))
      })

      const {
        fetchSummaryData,
        summaryData,
        summaryLoading,
        summaryErrors
      } = useFetchBirdData()

      const result = await fetchSummaryData('week')

      expect(result).toEqual(weekSummary)
      expect(mockApi.get).toHaveBeenCalledWith('/dashboard/summary', {
        params: { period: 'week' }
      })
      expect(summaryData.value.week).toEqual(weekSummary)
      expect(summaryLoading.value.week).toBe(false)
      expect(summaryErrors.value.week).toBe(null)
    })

    it('does not refetch an already-loaded summary period unless forced', async () => {
      mockApi.get.mockResolvedValue({
        data: { totalObservations: 42 }
      })

      const { fetchSummaryData, summaryData } = useFetchBirdData()

      await fetchSummaryData('week')
      await fetchSummaryData('week')
      expect(mockApi.get).toHaveBeenCalledTimes(1)

      await fetchSummaryData('week', { force: true })
      expect(mockApi.get).toHaveBeenCalledTimes(2)
      expect(summaryData.value.week).toEqual({ totalObservations: 42 })
    })

    it('dashboard refresh drops hidden lazy summaries so they refetch when selected later', async () => {
      const initialData = mockDashboardResponse({
        summary: {
          today: { totalObservations: 1 },
          week: { totalObservations: 7 }
        }
      })
      const refreshedData = mockDashboardResponse({
        summary: {
          today: { totalObservations: 2 }
        }
      })

      mockApi.get.mockImplementation((url) => {
        if (url === '/dashboard') {
          return Promise.resolve({
            data: mockApi.get.mock.calls.filter(([calledUrl]) => calledUrl === '/dashboard').length === 1
              ? initialData
              : refreshedData
          })
        }
        if (isPhotoInfo(url)) {
          return Promise.resolve({ data: { source: 'default', version: '1' } })
        }
        return Promise.reject(new Error(`Unknown URL: ${url}`))
      })

      const { fetchDashboardData, summaryData } = useFetchBirdData()

      await fetchDashboardData()
      expect(summaryData.value.week).toEqual({ totalObservations: 7 })

      await fetchDashboardData()
      expect(summaryData.value).toEqual({ today: { totalObservations: 2 } })
    })

    it('records lazy summary period errors without clearing loaded summaries', async () => {
      mockApi.get.mockImplementation((url) => {
        if (url === '/dashboard') {
          return Promise.resolve({
            data: mockDashboardResponse({ summary: { today: { totalObservations: 5 } } })
          })
        }
        if (isPhotoInfo(url)) {
          return Promise.resolve({ data: { source: 'default', version: '1' } })
        }
        if (url === '/dashboard/summary') {
          return Promise.reject(new Error('Network error'))
        }
        return Promise.reject(new Error(`Unknown URL: ${url}`))
      })

      const {
        fetchDashboardData,
        fetchSummaryData,
        summaryData,
        summaryErrors,
        summaryLoading
      } = useFetchBirdData()

      await fetchDashboardData()
      await fetchSummaryData('allTime')

      expect(summaryData.value.today).toEqual({ totalObservations: 5 })
      expect(summaryErrors.value.allTime).toBe('Hmm, cannot reach the server')
      expect(summaryLoading.value.allTime).toBe(false)
    })

    it('switches activity order instantly via setActivityOrder', async () => {
      const dashData = mockDashboardResponse()

      mockApi.get.mockImplementation((url) => {
        if (url === '/dashboard') {
          return Promise.resolve({ data: dashData })
        }
        if (isPhotoInfo(url)) {
          return Promise.resolve({ data: { source: 'default', version: '1' } })
        }
        return Promise.reject(new Error(`Unknown URL: ${url}`))
      })

      const { fetchDashboardData, setActivityOrder, detailedBirdActivityData } = useFetchBirdData()

      await fetchDashboardData('most')

      expect(detailedBirdActivityData.value).toEqual(dashData.activityOverview.most)

      setActivityOrder('least')
      expect(detailedBirdActivityData.value).toEqual(dashData.activityOverview.least)
    })

    it('passes order param to set detailedBirdActivityData directly', async () => {
      const dashData = mockDashboardResponse()

      mockApi.get.mockImplementation((url) => {
        if (url === '/dashboard') {
          return Promise.resolve({ data: dashData })
        }
        if (isPhotoInfo(url)) {
          return Promise.resolve({ data: { source: 'default', version: '1' } })
        }
        return Promise.reject(new Error(`Unknown URL: ${url}`))
      })

      const { fetchDashboardData, detailedBirdActivityData } = useFetchBirdData()

      await fetchDashboardData('least')
      expect(detailedBirdActivityData.value).toEqual(dashData.activityOverview.least)

      await fetchDashboardData('most')
      expect(detailedBirdActivityData.value).toEqual(dashData.activityOverview.most)
    })

    it('looks up the latest species photo and shows it', async () => {
      mockApi.get.mockImplementation((url) => {
        if (url === '/dashboard') {
          return Promise.resolve({ data: mockDashboardResponse() })
        }
        if (isPhotoInfo(url)) {
          return Promise.resolve({ data: { source: 'default', version: '1' } })
        }
        return Promise.reject(new Error(`Unknown URL: ${url}`))
      })

      const { fetchDashboardData, latestObservationimageUrl } = useFetchBirdData()

      await fetchDashboardData()
      // The photo lookup is fire-and-forget — flush microtasks
      await vi.waitFor(() => {
        expect(latestObservationimageUrl.value).toBe(ROBIN_PHOTO_URL)
      })

      expect(mockApi.get).toHaveBeenCalledWith('/bird/American%20Robin/photo/info', expect.anything())
    })

    it('shows a custom upload through the same versioned photo url', async () => {
      mockApi.get.mockImplementation((url) => {
        if (url === '/dashboard') {
          return Promise.resolve({ data: mockDashboardResponse() })
        }
        if (isPhotoInfo(url)) {
          return Promise.resolve({ data: { source: 'custom', version: 'c9', hasSavedChoice: false } })
        }
        return Promise.reject(new Error(`Unknown URL: ${url}`))
      })

      const { fetchDashboardData, latestObservationimageUrl } = useFetchBirdData()

      await fetchDashboardData()
      await vi.waitFor(() => {
        expect(latestObservationimageUrl.value).toBe(photoUrl('American%20Robin', 'c9'))
      })
    })

    it('keeps default image when no latest observation', async () => {
      mockApi.get.mockImplementation((url) => {
        if (url === '/dashboard') {
          return Promise.resolve({ data: mockDashboardResponse({ latestObservation: null }) })
        }
        return Promise.reject(new Error(`Unknown URL: ${url}`))
      })

      const { fetchDashboardData, latestObservationimageUrl } = useFetchBirdData()

      await fetchDashboardData()
      await settle()

      expect(latestObservationimageUrl.value).toBe('default_bird.webp')
      // Should not look up a photo at all
      expect(photoLookups()).toHaveLength(0)
    })

    it('keeps default image when the photo lookup fails', async () => {
      mockApi.get.mockImplementation((url) => {
        if (url === '/dashboard') {
          return Promise.resolve({ data: mockDashboardResponse() })
        }
        if (isPhotoInfo(url)) {
          return Promise.reject(httpError(503))
        }
        return Promise.reject(new Error(`Unknown URL: ${url}`))
      })

      const {
        fetchDashboardData,
        latestObservationimageUrl,
        latestObservationError
      } = useFetchBirdData()

      await fetchDashboardData()
      await settle()

      // Image stays at default but dashboard data is still populated
      expect(photoLookups()).toHaveLength(1)
      expect(latestObservationimageUrl.value).toBe('default_bird.webp')
      expect(latestObservationError.value).toBeNull()
    })

    it('selects correct recent mode from cached response', async () => {
      const allObs = [{ common_name: 'Robin' }, { common_name: 'Robin' }]
      const uniqueObs = [{ common_name: 'Robin' }, { common_name: 'Jay' }]
      const dashData = mockDashboardResponse({
        recentObservations: { all: allObs, unique: uniqueObs }
      })

      mockApi.get.mockImplementation((url) => {
        if (url === '/dashboard') {
          return Promise.resolve({ data: dashData })
        }
        if (isPhotoInfo(url)) {
          return Promise.resolve({ data: { source: 'default', version: '1' } })
        }
        return Promise.reject(new Error(`Unknown URL: ${url}`))
      })

      const { fetchDashboardData, recentObservationsData, setRecentObsMode } = useFetchBirdData()

      // Default recentMode='unique'
      await fetchDashboardData('most')
      expect(recentObservationsData.value).toEqual(uniqueObs)

      // Instant switch to all (no network call)
      setRecentObsMode('all')
      expect(recentObservationsData.value).toEqual(allObs)

      // Switch back
      setRecentObsMode('unique')
      expect(recentObservationsData.value).toEqual(uniqueObs)
    })

    it('uses recentMode param to select initial mode', async () => {
      const allObs = [{ common_name: 'Robin' }]
      const uniqueObs = [{ common_name: 'Jay' }]
      const dashData = mockDashboardResponse({
        recentObservations: { all: allObs, unique: uniqueObs }
      })

      mockApi.get.mockImplementation((url) => {
        if (url === '/dashboard') {
          return Promise.resolve({ data: dashData })
        }
        if (isPhotoInfo(url)) {
          return Promise.resolve({ data: { source: 'default', version: '1' } })
        }
        return Promise.reject(new Error(`Unknown URL: ${url}`))
      })

      const { fetchDashboardData, recentObservationsData } = useFetchBirdData()

      await fetchDashboardData('most', { recentMode: 'unique' })
      expect(recentObservationsData.value).toEqual(uniqueObs)
    })

    it('keeps the latest recent mode when a fetch resolves after a toggle', async () => {
      let resolveDashboard
      const allObs = [{ common_name: 'Robin' }, { common_name: 'Robin' }]
      const uniqueObs = [{ common_name: 'Robin' }, { common_name: 'Jay' }]
      const dashData = mockDashboardResponse({
        recentObservations: { all: allObs, unique: uniqueObs }
      })

      mockApi.get.mockImplementation((url) => {
        if (url === '/dashboard') {
          return new Promise(resolve => {
            resolveDashboard = () => resolve({ data: dashData })
          })
        }
        if (isPhotoInfo(url)) {
          return Promise.resolve({ data: { source: 'default', version: '1' } })
        }
        return Promise.reject(new Error(`Unknown URL: ${url}`))
      })

      const { fetchDashboardData, recentObservationsData, setRecentObsMode } = useFetchBirdData()

      const pendingFetch = fetchDashboardData('most', { recentMode: 'all' })
      setRecentObsMode('unique')

      resolveDashboard()
      await pendingFetch

      expect(recentObservationsData.value).toEqual(uniqueObs)
    })

    it('keeps the latest activity order when a fetch resolves after a toggle', async () => {
      let resolveDashboard
      const dashData = mockDashboardResponse({
        activityOverview: {
          most: [{ species: 'Robin', count: 5 }],
          least: [{ species: 'Jay', count: 1 }]
        }
      })

      mockApi.get.mockImplementation((url) => {
        if (url === '/dashboard') {
          return new Promise(resolve => {
            resolveDashboard = () => resolve({ data: dashData })
          })
        }
        if (isPhotoInfo(url)) {
          return Promise.resolve({ data: { source: 'default', version: '1' } })
        }
        return Promise.reject(new Error(`Unknown URL: ${url}`))
      })

      const { fetchDashboardData, detailedBirdActivityData, setActivityOrder } = useFetchBirdData()

      const pendingFetch = fetchDashboardData('most')
      setActivityOrder('least')

      resolveDashboard()
      await pendingFetch

      expect(detailedBirdActivityData.value).toEqual(dashData.activityOverview.least)
    })

    it('sets all error messages on dashboard API failure', async () => {
      mockApi.get.mockImplementation((url) => {
        if (url === '/dashboard') {
          return Promise.reject(new Error('Server error'))
        }
        return Promise.reject(new Error(`Unknown URL: ${url}`))
      })

      const {
        fetchDashboardData,
        latestObservationError,
        recentObservationsError,
        summaryError,
        hourlyBirdActivityError,
        detailedBirdActivityError
      } = useFetchBirdData()

      await fetchDashboardData()

      expect(latestObservationError.value).toBe('Hmm, cannot reach the server')
      expect(recentObservationsError.value).toBe('Hmm, cannot reach the server')
      expect(summaryError.value).toBe('Hmm, cannot reach the server')
      expect(hourlyBirdActivityError.value).toBe('Hmm, cannot reach the server')
      expect(detailedBirdActivityError.value).toBe('Hmm, cannot reach the server')
    })

    it('shows the sign-in message, not "unreachable", when the dashboard is auth-gated (401)', async () => {
      // Axios attaches the response to the error — a 401 means the server
      // answered fine, so it must never render as "cannot reach the server"
      mockApi.get.mockRejectedValue(httpError(401))

      const {
        fetchDashboardData,
        latestObservationError,
        recentObservationsError,
        summaryError,
        hourlyBirdActivityError,
        detailedBirdActivityError
      } = useFetchBirdData()

      await fetchDashboardData()

      expect(latestObservationError.value).toBe('Sign in to view this data')
      expect(recentObservationsError.value).toBe('Sign in to view this data')
      expect(summaryError.value).toBe('Sign in to view this data')
      expect(hourlyBirdActivityError.value).toBe('Sign in to view this data')
      expect(detailedBirdActivityError.value).toBe('Sign in to view this data')
    })

    it('keeps "unreachable" for a non-auth server error response (500)', async () => {
      mockApi.get.mockRejectedValue(httpError(500))

      const { fetchDashboardData, latestObservationError } = useFetchBirdData()

      await fetchDashboardData()

      expect(latestObservationError.value).toBe('Hmm, cannot reach the server')
    })

    it('classifies a 401 on the charts endpoints as sign-in required', async () => {
      mockApi.get.mockRejectedValue(httpError(401))

      const {
        fetchChartsData,
        hourlyBirdActivityError,
        detailedBirdActivityError
      } = useFetchBirdData()

      await fetchChartsData('2025-11-26')

      expect(hourlyBirdActivityError.value).toBe('Sign in to view this data')
      expect(detailedBirdActivityError.value).toBe('Sign in to view this data')
    })
  })

  describe('fetch race guard', () => {
    const mockDashboardResponse = (overrides = {}) => ({
      latestObservation: null,
      recentObservations: { all: [], unique: [] },
      summary: {},
      hourlyActivity: [],
      activityOverview: { most: [], least: [] },
      ...overrides
    })

    it('discards stale response when a newer fetch starts', async () => {
      let resolveStale
      const staleData = mockDashboardResponse({
        recentObservations: { all: [], unique: [{ common_name: 'Stale Robin' }] }
      })
      const freshData = mockDashboardResponse({
        recentObservations: { all: [], unique: [{ common_name: 'Fresh Jay' }] }
      })

      mockApi.get
        .mockImplementationOnce(() => new Promise(resolve => {
          resolveStale = () => resolve({ data: staleData })
        }))
        .mockResolvedValueOnce({ data: freshData })

      const { fetchDashboardData, recentObservationsData } = useFetchBirdData()

      // Start first fetch (will be deferred)
      const staleFetch = fetchDashboardData()

      // Start second fetch (resolves immediately)
      await fetchDashboardData()

      // Now resolve the stale one
      resolveStale()
      await staleFetch

      // Data should be from fresh fetch, not stale
      expect(recentObservationsData.value).toEqual([{ common_name: 'Fresh Jay' }])
    })

    it('discards stale error when a newer fetch succeeds', async () => {
      let rejectStale
      const freshData = mockDashboardResponse()

      mockApi.get
        .mockImplementationOnce(() => new Promise((_, reject) => {
          rejectStale = () => reject(new Error('Stale error'))
        }))
        .mockResolvedValueOnce({ data: freshData })

      const { fetchDashboardData, latestObservationError } = useFetchBirdData()

      const staleFetch = fetchDashboardData()
      await fetchDashboardData()

      rejectStale()
      await staleFetch

      // Error should be null (from fresh success), not from stale rejection
      expect(latestObservationError.value).toBeNull()
    })
  })

  describe('latest detection photo across polls', () => {
    const PHOTO_RETRY_MS = 5 * 60 * 1000
    let species
    let photoOutcome
    let now

    const dashboard = () => ({
      latestObservation: species ? { common_name: species, confidence: 0.95 } : null,
      recentObservations: { all: [], unique: [] },
      summary: {},
      hourlyActivity: [],
      activityOverview: { most: [], least: [] }
    })
    const lookupsFor = (encodedName) =>
      photoLookups().filter(([url]) => url === `/bird/${encodedName}/photo/info`).length

    beforeEach(() => {
      species = 'American Robin'
      // Per-lookup outcome: a function of the encoded species path segment.
      photoOutcome = () => Promise.resolve({ data: { source: 'default', version: '1' } })
      now = 1_000_000
      vi.spyOn(Date, 'now').mockImplementation(() => now)
      mockApi.get.mockImplementation((url) => {
        if (url === '/dashboard') return Promise.resolve({ data: dashboard() })
        if (isPhotoInfo(url)) return photoOutcome(url.split('/')[2])
        return Promise.reject(new Error(`Unknown URL: ${url}`))
      })
    })

    // One dashboard poll, then let its photo lookup settle.
    const poll = async (fetchDashboardData) => {
      await fetchDashboardData()
      await settle()
    }

    it('looks the photo up once per species, not on every poll', async () => {
      const { fetchDashboardData, latestObservationimageUrl } = useFetchBirdData()

      await poll(fetchDashboardData)
      await poll(fetchDashboardData)
      now += PHOTO_RETRY_MS * 2
      await poll(fetchDashboardData)

      expect(photoLookups()).toHaveLength(1)
      // The shown photo is kept, never reset to default between polls.
      expect(latestObservationimageUrl.value).toBe(ROBIN_PHOTO_URL)
    })

    it('retries a failed lookup only after the retry delay', async () => {
      photoOutcome = () => Promise.reject(httpError(503))
      const { fetchDashboardData, latestObservationimageUrl } = useFetchBirdData()

      await poll(fetchDashboardData)
      expect(photoLookups()).toHaveLength(1)
      expect(latestObservationimageUrl.value).toBe('default_bird.webp')

      // Next poll (and any poll inside the retry window): no new lookup.
      now += 9000
      await poll(fetchDashboardData)
      now += PHOTO_RETRY_MS - 9000 - 1
      await poll(fetchDashboardData)
      expect(photoLookups()).toHaveLength(1)

      // Once the window has passed, the next poll retries — and succeeds.
      photoOutcome = () => Promise.resolve({ data: { source: 'default', version: '1' } })
      now += 1
      await poll(fetchDashboardData)
      expect(photoLookups()).toHaveLength(2)
      expect(latestObservationimageUrl.value).toBe(ROBIN_PHOTO_URL)

      // Settled now: no further lookups.
      now += PHOTO_RETRY_MS * 2
      await poll(fetchDashboardData)
      expect(photoLookups()).toHaveLength(2)
    })

    it('restarts the retry window after a retry fails again', async () => {
      photoOutcome = () => Promise.reject(httpError(429))
      const { fetchDashboardData } = useFetchBirdData()

      await poll(fetchDashboardData)
      now += PHOTO_RETRY_MS
      await poll(fetchDashboardData)
      expect(photoLookups()).toHaveLength(2)

      now += PHOTO_RETRY_MS - 1
      await poll(fetchDashboardData)
      expect(photoLookups()).toHaveLength(2)
      now += 1
      await poll(fetchDashboardData)
      expect(photoLookups()).toHaveLength(3)
    })

    it('never retries a species that has no photo', async () => {
      photoOutcome = () => Promise.resolve({ data: { source: 'none', hasSavedChoice: false } })
      const { fetchDashboardData, latestObservationimageUrl } = useFetchBirdData()

      await poll(fetchDashboardData)
      now += PHOTO_RETRY_MS * 3
      await poll(fetchDashboardData)
      await poll(fetchDashboardData)

      expect(photoLookups()).toHaveLength(1)
      expect(latestObservationimageUrl.value).toBe('default_bird.webp')
    })

    it('resets to the default image and looks up the new species when the species changes', async () => {
      const jayLookup = deferred()
      photoOutcome = (name) => name === 'Blue%20Jay'
        ? jayLookup.promise
        : Promise.resolve({ data: { source: 'default', version: '1' } })
      const { fetchDashboardData, latestObservationimageUrl } = useFetchBirdData()

      await poll(fetchDashboardData)
      expect(latestObservationimageUrl.value).toBe(ROBIN_PHOTO_URL)

      species = 'Blue Jay'
      await poll(fetchDashboardData)
      // Robin's photo must not linger beside the Blue Jay detection.
      expect(latestObservationimageUrl.value).toBe('default_bird.webp')
      expect(lookupsFor('Blue%20Jay')).toBe(1)

      jayLookup.resolve({ data: { source: 'chosen', version: '4' } })
      await settle()
      expect(latestObservationimageUrl.value).toBe(photoUrl('Blue%20Jay', '4'))
    })

    it('a species change ends a pending retry window for the old species', async () => {
      photoOutcome = (name) => name === 'American%20Robin'
        ? Promise.reject(httpError(503))
        : Promise.resolve({ data: { source: 'default', version: '2' } })
      const { fetchDashboardData, latestObservationimageUrl } = useFetchBirdData()

      await poll(fetchDashboardData)
      species = 'Blue Jay'
      await poll(fetchDashboardData)

      expect(lookupsFor('Blue%20Jay')).toBe(1)
      expect(latestObservationimageUrl.value).toBe(photoUrl('Blue%20Jay', '2'))
    })

    it('ignores a late photo for a species that is no longer the latest', async () => {
      const robinLookup = deferred()
      photoOutcome = (name) => name === 'American%20Robin'
        ? robinLookup.promise
        : Promise.resolve({ data: { source: 'default', version: '2' } })
      const { fetchDashboardData, latestObservationimageUrl } = useFetchBirdData()

      await poll(fetchDashboardData)
      species = 'Blue Jay'
      await poll(fetchDashboardData)
      expect(latestObservationimageUrl.value).toBe(photoUrl('Blue%20Jay', '2'))

      robinLookup.resolve({ data: { source: 'default', version: '1' } })
      await settle()
      expect(latestObservationimageUrl.value).toBe(photoUrl('Blue%20Jay', '2'))
    })

    it('shows the default image when there is no latest detection, and looks up again when one returns', async () => {
      const { fetchDashboardData, latestObservationimageUrl } = useFetchBirdData()

      await poll(fetchDashboardData)
      expect(latestObservationimageUrl.value).toBe(ROBIN_PHOTO_URL)

      species = null
      await poll(fetchDashboardData)
      expect(latestObservationimageUrl.value).toBe('default_bird.webp')

      species = 'American Robin'
      await poll(fetchDashboardData)
      expect(lookupsFor('American%20Robin')).toBe(2)
      expect(latestObservationimageUrl.value).toBe(ROBIN_PHOTO_URL)
    })
  })

  describe('reactive updates', () => {
    it('data refs are reactive and update on subsequent fetches', async () => {
      const initialData = [{ species: 'Robin', count: 1 }]
      const updatedData = [{ species: 'Robin', count: 5 }, { species: 'Jay', count: 3 }]

      let callCount = 0
      mockApi.get.mockImplementation((url) => {
        if (url.includes('/activity/hourly')) {
          return Promise.resolve({ data: [] })
        }
        if (url.includes('/activity/overview')) {
          callCount++
          return Promise.resolve({ data: callCount === 1 ? initialData : updatedData })
        }
        return Promise.resolve({ data: [] })
      })

      const { fetchChartsData, detailedBirdActivityData } = useFetchBirdData()

      await fetchChartsData('2025-11-26')
      expect(detailedBirdActivityData.value).toEqual(initialData)

      await fetchChartsData('2025-11-27')
      expect(detailedBirdActivityData.value).toEqual(updatedData)
    })

    it('clears error on successful retry', async () => {
      let shouldFail = true
      mockApi.get.mockImplementation((url) => {
        if (url.includes('/activity/hourly')) {
          if (shouldFail) {
            return Promise.reject(new Error('Network error'))
          }
          return Promise.resolve({ data: [{ hour: 0, count: 10 }] })
        }
        return Promise.resolve({ data: [] })
      })

      const { fetchChartsData, hourlyBirdActivityError, hourlyBirdActivityData } = useFetchBirdData()

      // First call fails
      await fetchChartsData('2025-11-26')
      expect(hourlyBirdActivityError.value).toBe('Hmm, cannot reach the server')

      // Retry succeeds
      shouldFail = false
      await fetchChartsData('2025-11-26')
      expect(hourlyBirdActivityError.value).toBeNull()
      expect(hourlyBirdActivityData.value).toEqual([{ hour: 0, count: 10 }])
    })
  })
})
