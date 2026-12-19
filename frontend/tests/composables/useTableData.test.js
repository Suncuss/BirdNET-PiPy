/**
 * Tests for useTableData composable
 */
import { flushPromises } from '@vue/test-utils'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useTableData } from '@/composables/useTableData'
import { httpError } from '../helpers/httpError'

// Mock the api service
const mockApi = vi.hoisted(() => ({
  get: vi.fn(),
  delete: vi.fn()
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

describe('useTableData', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

	  describe('initialization', () => {
	    it('returns all expected state refs', () => {
	      const result = useTableData()

      expect(result).toHaveProperty('detections')
      expect(result).toHaveProperty('currentPage')
      expect(result).toHaveProperty('perPage')
      expect(result).toHaveProperty('totalItems')
	      expect(result).toHaveProperty('totalPages')
	      expect(result).toHaveProperty('isLoading')
	      expect(result).toHaveProperty('error')
	      expect(result).toHaveProperty('actionError')
	    })

    it('returns filter state refs', () => {
      const result = useTableData()

      expect(result).toHaveProperty('startDate')
      expect(result).toHaveProperty('endDate')
      expect(result).toHaveProperty('selectedSpecies')
      expect(result).toHaveProperty('selectedHour')
      expect(result).toHaveProperty('hasActiveFilters')
    })

    it('returns sorting state refs', () => {
      const result = useTableData()

      expect(result).toHaveProperty('sortField')
      expect(result).toHaveProperty('sortOrder')
    })

    it('returns pagination computed refs', () => {
      const result = useTableData()

      expect(result).toHaveProperty('hasNextPage')
      expect(result).toHaveProperty('hasPrevPage')
    })

	    it('returns all methods', () => {
	      const result = useTableData()

      expect(typeof result.fetchDetections).toBe('function')
      expect(typeof result.deleteDetection).toBe('function')
      expect(typeof result.goToPage).toBe('function')
      expect(typeof result.nextPage).toBe('function')
      expect(typeof result.prevPage).toBe('function')
      expect(typeof result.setFilters).toBe('function')
      expect(typeof result.clearFilters).toBe('function')
	      expect(typeof result.toggleSort).toBe('function')
	      expect(typeof result.setPerPage).toBe('function')
	      expect(typeof result.clearError).toBe('function')
	      expect(typeof result.clearActionError).toBe('function')
	    })

	    it('initializes with default values', () => {
	      const result = useTableData()

      expect(result.detections.value).toEqual([])
      expect(result.currentPage.value).toBe(1)
      expect(result.perPage.value).toBe(25)
	      expect(result.totalItems.value).toBe(0)
	      expect(result.isLoading.value).toBe(false)
	      expect(result.error.value).toBeNull()
	      expect(result.actionError.value).toBeNull()
	      expect(result.startDate.value).toBeNull()
	      expect(result.endDate.value).toBeNull()
	      expect(result.selectedSpecies.value).toBeNull()
	      expect(result.selectedHour.value).toBeNull()
	      expect(result.sortField.value).toBe('timestamp')
	      expect(result.sortOrder.value).toBe('desc')
	    })

    it('computes totalPages correctly', () => {
      const result = useTableData()

      // No items
      expect(result.totalPages.value).toBe(0)

      // Set total items
      result.totalItems.value = 100
      result.perPage.value = 25
      expect(result.totalPages.value).toBe(4)

      result.totalItems.value = 101
      expect(result.totalPages.value).toBe(5)
    })

    it('computes hasActiveFilters correctly', () => {
      const result = useTableData()

      expect(result.hasActiveFilters.value).toBe(false)

      result.startDate.value = '2024-01-01'
      expect(result.hasActiveFilters.value).toBe(true)

      result.startDate.value = null
      result.selectedSpecies.value = 'Robin'
      expect(result.hasActiveFilters.value).toBe(true)
    })

    it('treats hour 0 as an active filter', () => {
      const result = useTableData()

      expect(result.hasActiveFilters.value).toBe(false)

      // 0 is falsy but a valid hour — must still count as an active filter
      result.selectedHour.value = 0
      expect(result.hasActiveFilters.value).toBe(true)

      result.selectedHour.value = null
      expect(result.hasActiveFilters.value).toBe(false)
    })
  })

	  describe('fetchDetections', () => {
    it('fetches detections with default params', async () => {
      const mockResponse = {
        data: {
          detections: [
            { id: 1, common_name: 'Robin', confidence: 0.9 }
          ],
          pagination: {
            total_items: 1,
            page: 1,
            per_page: 25
          }
        }
      }

      mockApi.get.mockResolvedValueOnce(mockResponse)

      const { fetchDetections, detections, totalItems, isLoading } = useTableData()

      await fetchDetections()

      expect(mockApi.get).toHaveBeenCalledWith('/detections', {
        params: {
          page: 1,
          per_page: 25,
          sort: 'timestamp',
          order: 'desc'
        },
        timeout: 45000
      })

      expect(detections.value).toEqual(mockResponse.data.detections)
      expect(totalItems.value).toBe(1)
      expect(isLoading.value).toBe(false)
    })

    it('includes filters in request params', async () => {
      mockApi.get.mockResolvedValueOnce({
        data: { detections: [], pagination: { total_items: 0 } }
      })

      const { fetchDetections, startDate, endDate, selectedSpecies } = useTableData()

      startDate.value = '2024-01-01'
      endDate.value = '2024-01-31'
      selectedSpecies.value = 'Blue Jay'

      await fetchDetections()

      expect(mockApi.get).toHaveBeenCalledWith('/detections', {
        params: {
          page: 1,
          per_page: 25,
          sort: 'timestamp',
          order: 'desc',
          start_date: '2024-01-01',
          end_date: '2024-01-31',
          species: 'Blue Jay'
        },
        timeout: 45000
      })
    })

    it('sends starred=1 only while the Starred filter is on', async () => {
      mockApi.get.mockResolvedValue({
        data: { detections: [], pagination: { total_items: 0 } }
      })
      const { setFilters, clearFilters, hasActiveFilters } = useTableData()

      setFilters({ starred: true })
      await flushPromises()
      expect(mockApi.get.mock.calls.at(-1)[1].params.starred).toBe(1)
      expect(hasActiveFilters.value).toBe(true)

      clearFilters()
      await flushPromises()
      expect(mockApi.get.mock.calls.at(-1)[1].params).not.toHaveProperty('starred')
      expect(hasActiveFilters.value).toBe(false)
    })

    it('includes hour filter in request params, including hour 0', async () => {
      mockApi.get.mockResolvedValue({
        data: { detections: [], pagination: { total_items: 0 } }
      })

      const { fetchDetections, selectedHour } = useTableData()

      selectedHour.value = 14
      await fetchDetections()
      expect(mockApi.get).toHaveBeenLastCalledWith('/detections', {
        params: {
          page: 1,
          per_page: 25,
          sort: 'timestamp',
          order: 'desc',
          hour: 14
        },
        timeout: 45000
      })

      // hour 0 is falsy but valid — it must still be sent
      selectedHour.value = 0
      await fetchDetections()
      expect(mockApi.get).toHaveBeenLastCalledWith('/detections', {
        params: {
          page: 1,
          per_page: 25,
          sort: 'timestamp',
          order: 'desc',
          hour: 0
        },
        timeout: 45000
      })

      // null means "any hour" — param omitted entirely
      selectedHour.value = null
      await fetchDetections()
      expect(mockApi.get).toHaveBeenLastCalledWith('/detections', {
        params: {
          page: 1,
          per_page: 25,
          sort: 'timestamp',
          order: 'desc'
        },
        timeout: 45000
      })
    })

    it('discards a stale response that resolves after a newer fetch', async () => {
      let resolveSlow
      const slowResponse = new Promise(resolve => {
        resolveSlow = resolve
      })
      mockApi.get
        .mockReturnValueOnce(slowResponse)
        .mockResolvedValueOnce({
          data: {
            detections: [{ id: 2, common_name: 'Cardinal', confidence: 0.8 }],
            pagination: { total_items: 1, total_pages: 1 }
          }
        })

      const { fetchDetections, detections, isLoading } = useTableData()

      const stale = fetchDetections() // request A, still in flight
      await fetchDetections() // request B supersedes it

      resolveSlow({
        data: {
          detections: [{ id: 1, common_name: 'Robin', confidence: 0.9 }],
          pagination: { total_items: 1, total_pages: 1 }
        }
      })
      await stale

      // The late response must not overwrite the newer results or restart
      // the spinner.
      expect(detections.value).toEqual([{ id: 2, common_name: 'Cardinal', confidence: 0.8 }])
      expect(isLoading.value).toBe(false)
    })

    it('a stale failure does not blank results from a newer fetch', async () => {
      let rejectSlow
      const slowResponse = new Promise((resolve, reject) => {
        rejectSlow = reject
      })
      mockApi.get
        .mockReturnValueOnce(slowResponse)
        .mockResolvedValueOnce({
          data: {
            detections: [{ id: 2, common_name: 'Cardinal', confidence: 0.8 }],
            pagination: { total_items: 1, total_pages: 1 }
          }
        })

      const { fetchDetections, detections, error } = useTableData()

      const stale = fetchDetections()
      await fetchDetections()

      rejectSlow(new Error('timeout of 45000ms exceeded'))
      await stale

      expect(detections.value).toEqual([{ id: 2, common_name: 'Cardinal', confidence: 0.8 }])
      expect(error.value).toBe(null)
    })

    it('handles API errors', async () => {
      mockApi.get.mockRejectedValueOnce(new Error('Network error'))

      const { fetchDetections, error, detections, totalItems } = useTableData()

      await fetchDetections()

      expect(error.value).toBe('Hmm, cannot reach the server')
      expect(detections.value).toEqual([])
      expect(totalItems.value).toBe(0)
    })

    it('shows the sign-in message when detections are auth-gated (401)', async () => {
      mockApi.get.mockRejectedValueOnce(httpError(401))

      const { fetchDetections, error } = useTableData()

      await fetchDetections()

      expect(error.value).toBe('Sign in to view this data')
    })

	    it('sets isLoading during fetch', async () => {
      let resolvePromise
      const pendingPromise = new Promise(resolve => {
        resolvePromise = resolve
      })

      mockApi.get.mockReturnValueOnce(pendingPromise)

      const { fetchDetections, isLoading } = useTableData()

      const fetchPromise = fetchDetections()
      expect(isLoading.value).toBe(true)

      resolvePromise({ data: { detections: [], pagination: { total_items: 0 } } })
      await fetchPromise

	      expect(isLoading.value).toBe(false)
	    })

	    it('clamps currentPage when server total_pages is lower', async () => {
	      mockApi.get
	        .mockResolvedValueOnce({
	          data: {
	            detections: [],
	            pagination: { total_items: 100, total_pages: 4 }
	          }
	        })
	        .mockResolvedValueOnce({
	          data: {
	            detections: [{ id: 99, common_name: 'Robin', confidence: 0.9 }],
	            pagination: { total_items: 100, total_pages: 4 }
	          }
	        })

	      const { fetchDetections, detections, currentPage } = useTableData()
	      currentPage.value = 5

	      await fetchDetections()

	      expect(currentPage.value).toBe(4)
	      expect(mockApi.get).toHaveBeenCalledTimes(2)
	      expect(mockApi.get).toHaveBeenNthCalledWith(1, '/detections', {
	        params: {
	          page: 5,
	          per_page: 25,
	          sort: 'timestamp',
	          order: 'desc'
	        },
	        timeout: 45000
	      })
	      expect(mockApi.get).toHaveBeenNthCalledWith(2, '/detections', {
	        params: {
	          page: 4,
	          per_page: 25,
	          sort: 'timestamp',
	          order: 'desc'
	        },
	        timeout: 45000
	      })
	      expect(detections.value).toEqual([{ id: 99, common_name: 'Robin', confidence: 0.9 }])
	    })
	  })

	  describe('deleteDetection', () => {
    it('deletes detection and refreshes data', async () => {
      mockApi.delete.mockResolvedValueOnce({
        data: { status: 'deleted', id: 1, species: 'Robin' }
      })

      mockApi.get.mockResolvedValueOnce({
        data: { detections: [], pagination: { total_items: 0 } }
      })

      const { deleteDetection } = useTableData()

      const result = await deleteDetection(1)

      expect(result).toBe(true)
      expect(mockApi.delete).toHaveBeenCalledWith('/detections/1', { timeout: 45000 })
      expect(mockApi.get).toHaveBeenCalled() // Should refresh after delete
    })

    it('drops a deleted detection from the selection', async () => {
      mockApi.delete.mockResolvedValueOnce({
        data: { status: 'deleted', id: 1, species: 'Robin' }
      })
      mockApi.get.mockResolvedValueOnce({
        data: { detections: [], pagination: { total_items: 0 } }
      })

      const { deleteDetection, toggleSelection, selectedCount, isSelected } = useTableData()
      toggleSelection(1)
      toggleSelection(2)

      await deleteDetection(1)

      expect(isSelected(1)).toBe(false)
      expect(isSelected(2)).toBe(true)
      expect(selectedCount.value).toBe(1)
    })

    it('removeDeleted (delete from the detail modal) clears selection and refreshes', async () => {
      mockApi.get.mockResolvedValueOnce({
        data: { detections: [], pagination: { total_items: 0 } }
      })

      const { removeDeleted, toggleSelection, isSelected } = useTableData()
      toggleSelection(7)

      await removeDeleted(7)

      expect(isSelected(7)).toBe(false)
      expect(mockApi.get).toHaveBeenCalled()
    })

	    it('handles 401 error', async () => {
	      mockApi.delete.mockRejectedValueOnce({
	        response: { status: 401 }
	      })

	      const { deleteDetection, error, actionError } = useTableData()

	      const result = await deleteDetection(1)

	      expect(result).toBe(false)
	      expect(error.value).toBeNull()
	      expect(actionError.value).toBe('Please log in to delete')
	    })

	    it('handles 404 error', async () => {
	      mockApi.delete.mockRejectedValueOnce({
	        response: { status: 404 }
	      })

	      const { deleteDetection, error, actionError } = useTableData()

	      const result = await deleteDetection(1)

	      expect(result).toBe(false)
	      expect(error.value).toBeNull()
	      expect(actionError.value).toBe('Detection not found')
	    })

	    it('handles generic errors', async () => {
	      mockApi.delete.mockRejectedValueOnce(new Error('Network error'))

	      const { deleteDetection, error, actionError } = useTableData()

	      const result = await deleteDetection(1)

	      expect(result).toBe(false)
	      expect(error.value).toBeNull()
	      expect(actionError.value).toBe('Hmm, cannot reach the server')
	    })

    it('shows the retry advice from a maintenance 503', async () => {
      mockApi.delete.mockRejectedValueOnce(httpError(503, {
        error: 'Maintenance in progress, please retry shortly',
        retryable: true
      }))

      const { deleteDetection, actionError } = useTableData()

      expect(await deleteDetection(1)).toBe(false)
      expect(actionError.value).toBe('Maintenance in progress, please retry shortly')
    })
	  })

  describe('deleteSelected', () => {
    const emptyPage = { data: { detections: [], pagination: { total_items: 0 } } }
    const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
    // The backend's 200 reply for a chunk it deleted in full
    const deleteAll = (_url, { data }) => Promise.resolve({
      data: { deleted: data.ids.length, failed: 0, deleted_ids: data.ids, errors: [] }
    })

    afterEach(() => {
      mockApi.delete.mockReset()
      mockApi.get.mockReset()
    })

    it('sends a large selection in chunks of at most 100 and refreshes once', async () => {
      mockApi.delete.mockImplementation(deleteAll)
      mockApi.get.mockResolvedValue(emptyPage)
      const { deleteSelected, selectedIds, actionError } = useTableData()
      selectedIds.value = new Set(range(1, 250))

      const result = await deleteSelected()

      const chunks = mockApi.delete.mock.calls.map(([url, config]) => {
        expect(url).toBe('/detections/batch')
        return config.data.ids
      })
      expect(chunks.map(chunk => chunk.length)).toEqual([100, 100, 50])
      expect(chunks.flat()).toEqual(range(1, 250))
      expect(result).toEqual({ success: true, deleted: 250, failed: 0 })
      expect(selectedIds.value.size).toBe(0)
      expect(actionError.value).toBeNull()
      expect(mockApi.get).toHaveBeenCalledTimes(1)
    })

    it('reports ids the server could not delete', async () => {
      mockApi.delete.mockResolvedValueOnce({
        data: { deleted: 2, failed: 1, deleted_ids: [1, 2], errors: [{ id: 3, error: 'Not found' }] }
      })
      mockApi.get.mockResolvedValue(emptyPage)
      const { deleteSelected, selectedIds, actionError } = useTableData()
      selectedIds.value = new Set([1, 2, 3])

      const result = await deleteSelected()

      expect(result).toEqual({ success: true, deleted: 2, failed: 1 })
      expect(actionError.value).toBe('Deleted 2, but 1 failed')
    })

    it('stops at maintenance and keeps only the undeleted rows selected', async () => {
      mockApi.delete
        .mockImplementationOnce(deleteAll)
        .mockRejectedValueOnce(httpError(503, {
          error: 'Maintenance in progress, please retry shortly',
          retryable: true,
          deleted: 30,
          deleted_ids: range(101, 130)
        }))
      mockApi.get.mockResolvedValue(emptyPage)
      const { deleteSelected, selectedIds, actionError } = useTableData()
      selectedIds.value = new Set(range(1, 250))

      const result = await deleteSelected()

      expect(mockApi.delete).toHaveBeenCalledTimes(2)
      expect(result).toEqual({ success: false, deleted: 130, failed: 120 })
      expect([...selectedIds.value]).toEqual(range(131, 250))
      expect(actionError.value).toBe(
        'Deleted 130 of 250. Maintenance in progress, please retry shortly'
      )
      expect(mockApi.get).toHaveBeenCalledTimes(1)
    })

    it.each([
      ['a 401', httpError(401), 'Please log in to delete'],
      ['a network failure', new Error('Network Error'), 'Hmm, cannot reach the server'],
      // The server answered and said why: never "cannot reach the server"
      ['a rejected request', httpError(400, { error: 'Maximum 100 items per batch' }),
        'Maximum 100 items per batch'],
      ['a server error', httpError(500, { error: 'Internal server error' }), 'Internal server error'],
      // A proxy's HTML error page carries no usable reason
      ['a proxy error page', httpError(502, '<html>Bad Gateway</html>'), 'Hmm, cannot reach the server']
    ])('keeps the whole selection after %s on the first request', async (_, err, message) => {
      mockApi.delete.mockRejectedValueOnce(err)
      const { deleteSelected, selectedIds, actionError } = useTableData()
      selectedIds.value = new Set([1, 2, 3])

      const result = await deleteSelected()

      expect(result).toEqual({ success: false, deleted: 0, failed: 3 })
      expect(selectedIds.value.size).toBe(3)
      expect(actionError.value).toBe(message)
      expect(mockApi.get).not.toHaveBeenCalled()
    })
  })

  describe('pagination methods', () => {
    it('goToPage navigates to valid page', async () => {
      mockApi.get.mockResolvedValue({
        data: { detections: [], pagination: { total_items: 100 } }
      })

      const { goToPage, currentPage, totalItems, perPage } = useTableData()
      totalItems.value = 100
      perPage.value = 25

      await goToPage(3)

      expect(currentPage.value).toBe(3)
      expect(mockApi.get).toHaveBeenCalled()
    })

    it('goToPage does not navigate to invalid page', async () => {
      const { goToPage, currentPage, totalItems, perPage } = useTableData()
      totalItems.value = 100
      perPage.value = 25

      await goToPage(10) // Only 4 pages exist

      expect(currentPage.value).toBe(1) // Should stay at 1
      expect(mockApi.get).not.toHaveBeenCalled()
    })

    it('nextPage increments page', async () => {
      mockApi.get.mockResolvedValue({
        data: { detections: [], pagination: { total_items: 100 } }
      })

      const { nextPage, currentPage, totalItems, perPage } = useTableData()
      totalItems.value = 100
      perPage.value = 25

      await nextPage()

      expect(currentPage.value).toBe(2)
    })

    it('prevPage decrements page', async () => {
      mockApi.get.mockResolvedValue({
        data: { detections: [], pagination: { total_items: 100 } }
      })

      const { prevPage, currentPage, totalItems, perPage } = useTableData()
      totalItems.value = 100
      perPage.value = 25
      currentPage.value = 3

      await prevPage()

      expect(currentPage.value).toBe(2)
    })

    it('hasNextPage computed correctly', () => {
      const { hasNextPage, currentPage, totalItems, perPage } = useTableData()
      totalItems.value = 100
      perPage.value = 25

      currentPage.value = 1
      expect(hasNextPage.value).toBe(true)

      currentPage.value = 4
      expect(hasNextPage.value).toBe(false)
    })

    it('hasPrevPage computed correctly', () => {
      const { hasPrevPage, currentPage } = useTableData()

      currentPage.value = 1
      expect(hasPrevPage.value).toBe(false)

      currentPage.value = 2
      expect(hasPrevPage.value).toBe(true)
    })
  })

  describe('filter methods', () => {
    it('setFilters updates filters and resets page', async () => {
      mockApi.get.mockResolvedValue({
        data: { detections: [], pagination: { total_items: 0 } }
      })

      const { setFilters, startDate, endDate, selectedSpecies, currentPage } = useTableData()
      currentPage.value = 3

      await setFilters({
        startDate: '2024-01-01',
        endDate: '2024-01-31',
        species: 'Robin'
      })

      expect(startDate.value).toBe('2024-01-01')
      expect(endDate.value).toBe('2024-01-31')
      expect(selectedSpecies.value).toBe('Robin')
      expect(currentPage.value).toBe(1)
      expect(mockApi.get).toHaveBeenCalled()
    })

    it('clearFilters resets all filters', async () => {
      mockApi.get.mockResolvedValue({
        data: { detections: [], pagination: { total_items: 0 } }
      })

      const { clearFilters, startDate, endDate, selectedSpecies, selectedHour, currentPage } = useTableData()
      startDate.value = '2024-01-01'
      endDate.value = '2024-01-31'
      selectedSpecies.value = 'Robin'
      selectedHour.value = 0
      currentPage.value = 3

      await clearFilters()

      expect(startDate.value).toBeNull()
      expect(endDate.value).toBeNull()
      expect(selectedSpecies.value).toBeNull()
      expect(selectedHour.value).toBeNull()
      expect(currentPage.value).toBe(1)
      expect(mockApi.get).toHaveBeenCalled()
    })

    it('setFilters normalizes the hour value', async () => {
      mockApi.get.mockResolvedValue({
        data: { detections: [], pagination: { total_items: 0 } }
      })

      const { setFilters, selectedHour } = useTableData()

      await setFilters({ hour: 9 })
      expect(selectedHour.value).toBe(9)

      // 0 must be preserved, not coerced to null
      await setFilters({ hour: 0 })
      expect(selectedHour.value).toBe(0)

      // numeric strings (route query) are coerced to numbers
      await setFilters({ hour: '23' })
      expect(selectedHour.value).toBe(23)

      // empty string / null / non-numeric clear the filter
      await setFilters({ hour: '' })
      expect(selectedHour.value).toBeNull()

      selectedHour.value = 5
      await setFilters({ hour: null })
      expect(selectedHour.value).toBeNull()

      selectedHour.value = 5
      await setFilters({ hour: 'abc' })
      expect(selectedHour.value).toBeNull()

      // omitting hour entirely leaves it untouched
      selectedHour.value = 7
      await setFilters({ species: 'Robin' })
      expect(selectedHour.value).toBe(7)
    })
  })

  describe('sort methods', () => {
    it('toggleSort changes sort order for same field', async () => {
      mockApi.get.mockResolvedValue({
        data: { detections: [], pagination: { total_items: 0 } }
      })

      const { toggleSort, sortField, sortOrder, currentPage } = useTableData()
      currentPage.value = 3

      await toggleSort('timestamp')

      expect(sortField.value).toBe('timestamp')
      expect(sortOrder.value).toBe('asc') // Was desc, toggled to asc
      expect(currentPage.value).toBe(1)
    })

    it('toggleSort changes field and defaults to desc', async () => {
      mockApi.get.mockResolvedValue({
        data: { detections: [], pagination: { total_items: 0 } }
      })

      const { toggleSort, sortField, sortOrder } = useTableData()

      await toggleSort('confidence')

      expect(sortField.value).toBe('confidence')
      expect(sortOrder.value).toBe('desc')
    })
  })

  describe('perPage methods', () => {
    it('setPerPage updates per_page and resets page', async () => {
      mockApi.get.mockResolvedValue({
        data: { detections: [], pagination: { total_items: 0 } }
      })

      const { setPerPage, perPage, currentPage } = useTableData()
      currentPage.value = 3

      await setPerPage(50)

      expect(perPage.value).toBe(50)
      expect(currentPage.value).toBe(1)
      expect(mockApi.get).toHaveBeenCalled()
    })

    it('setPerPage accepts 200', async () => {
      mockApi.get.mockResolvedValue({
        data: { detections: [], pagination: { total_items: 0 } }
      })

      const { setPerPage, perPage, currentPage } = useTableData()
      currentPage.value = 2

      await setPerPage(200)

      expect(perPage.value).toBe(200)
      expect(currentPage.value).toBe(1)
      expect(mockApi.get).toHaveBeenCalled()
    })

    it('setPerPage only accepts valid values', async () => {
      const { setPerPage, perPage } = useTableData()

      await setPerPage(30) // Invalid

      expect(perPage.value).toBe(25) // Should stay at default
      expect(mockApi.get).not.toHaveBeenCalled()
    })
  })

	  describe('error handling', () => {
	    it('clearError clears error message', () => {
	      const { error, actionError, clearError } = useTableData()
	      error.value = 'Some error'
	      actionError.value = 'Some action error'

	      clearError()

	      expect(error.value).toBeNull()
	      expect(actionError.value).toBeNull()
	    })

	    it('clearActionError clears action error message', () => {
	      const { actionError, clearActionError } = useTableData()
	      actionError.value = 'Some action error'

	      clearActionError()

	      expect(actionError.value).toBeNull()
	    })
	  })
	})
