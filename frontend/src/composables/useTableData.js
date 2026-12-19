import { ref, computed } from 'vue'
import api, { SLOW_QUERY_TIMEOUT } from '@/services/api'
import { useLogger } from './useLogger'
import { normalizeHour } from '@/utils/inputHelpers'
import { ERR_UNREACHABLE, fetchErrorMessage } from '@/utils/errorMessages'

// DELETE /detections/batch accepts at most this many ids per request
// (backend/core/routes/detections.py); larger selections go in chunks.
const BATCH_DELETE_MAX = 100

// Why a delete request failed, for display: the server's own error when it
// sent one (a maintenance 503's retry advice, a rejected request, a 500).
// Only no reply at all, or a proxy's error page, reads as unreachable.
function deleteErrorMessage(err) {
  if (err.response?.status === 401) return 'Please log in to delete'
  const message = err.response?.data?.error
  return typeof message === 'string' && message ? message : ERR_UNREACHABLE
}

/**
 * Composable for managing paginated detection table data.
 * Handles fetching, filtering, sorting, pagination, and deletion.
 */
export function useTableData() {
  const logger = useLogger('useTableData')

  // Pagination state
  const currentPage = ref(1)
  const perPage = ref(25)
  const totalItems = ref(0)
  const totalPages = computed(() =>
    perPage.value > 0 ? Math.ceil(totalItems.value / perPage.value) : 0
  )

  // Data state
  const detections = ref([])
  const isLoading = ref(false)
  const error = ref(null)
  const actionError = ref(null)

  // Filter state
  const startDate = ref(null)
  const endDate = ref(null)
  const selectedSpecies = ref(null)
  // Hour-of-day filter (0-23), or null for "any hour". 0 is a valid value,
  // so every check below uses `!== null` rather than a truthy test.
  const selectedHour = ref(null)
  // Owner-only "Starred" filter. The server ignores it for anonymous callers.
  const starredOnly = ref(false)

  // Sorting state
  const sortField = ref('timestamp')
  const sortOrder = ref('desc')

  // Selection state
  const selectedIds = ref(new Set())

  // Computed for pagination info
  const hasNextPage = computed(() => currentPage.value < totalPages.value)
  const hasPrevPage = computed(() => currentPage.value > 1)

  // Computed for active filters
  const hasActiveFilters = computed(() =>
    !!(startDate.value || endDate.value || selectedSpecies.value) ||
    selectedHour.value !== null || starredOnly.value
  )

  // Computed for selection
  const selectedCount = computed(() => selectedIds.value.size)
  const allSelected = computed(() =>
    detections.value.length > 0 &&
    detections.value.every(d => selectedIds.value.has(d.id))
  )

  // Monotonic fetch id, same latest-wins pattern as useFetchBirdData: with
  // the generous SLOW_QUERY_TIMEOUT, a response for an abandoned query
  // (filter/page/sort changed mid-flight) can land after the newer one and
  // must not overwrite its results.
  let fetchVersion = 0

  /**
   * Fetch detections from API with current filters and pagination.
   */
  async function fetchDetections() {
    const myVersion = ++fetchVersion
    isLoading.value = true
    error.value = null

    try {
      while (true) {
        const params = {
          page: currentPage.value,
          per_page: perPage.value,
          sort: sortField.value,
          order: sortOrder.value
        }

        if (startDate.value) params.start_date = startDate.value
        if (endDate.value) params.end_date = endDate.value
        if (selectedSpecies.value) params.species = selectedSpecies.value
        if (selectedHour.value !== null) params.hour = selectedHour.value
        if (starredOnly.value) params.starred = 1

        logger.info('Fetching detections', params)

        const response = await api.get('/detections', { params, timeout: SLOW_QUERY_TIMEOUT })
        if (myVersion !== fetchVersion) return // superseded by a newer fetch
        logger.api('GET', '/detections', params, response)

        detections.value = Array.isArray(response.data?.detections)
          ? response.data.detections
          : []
        totalItems.value = Number(response.data?.pagination?.total_items) || 0

        const serverTotalPages = response.data?.pagination?.total_pages
        if (Number.isFinite(serverTotalPages) && serverTotalPages > 0 && currentPage.value > serverTotalPages) {
          currentPage.value = serverTotalPages
          continue
        }

        if (Number.isFinite(serverTotalPages) && serverTotalPages === 0) {
          currentPage.value = 1
        }

        logger.debug('Detections fetched successfully', {
          count: detections.value.length,
          totalItems: totalItems.value,
          page: currentPage.value
        })

        break
      }
    } catch (err) {
      if (myVersion !== fetchVersion) return // stale failure — newer fetch owns the UI
      logger.error('Failed to fetch detections', err)
      error.value = fetchErrorMessage(err)
      detections.value = []
      totalItems.value = 0
    } finally {
      if (myVersion === fetchVersion) {
        isLoading.value = false
      }
    }
  }

  /**
   * Delete a detection by ID.
   * @param {number} id - Detection ID to delete
   * @returns {Promise<boolean>} - True if deletion was successful
   */
  async function deleteDetection(id) {
    logger.info('Deleting detection', { id })
    actionError.value = null

    try {
      // Deletes wait out the same post-restart SQLite busy window as reads;
      // aborting client-side at the 15s default reports a false failure for
      // a delete that then lands server-side (retry shows a confusing 404).
      const response = await api.delete(`/detections/${id}`, { timeout: SLOW_QUERY_TIMEOUT })
      logger.api('DELETE', `/detections/${id}`, null, response)

      if (response.data?.status === 'deleted') {
        logger.info('Detection deleted successfully', {
          id,
          species: response.data.species
        })

        await removeDeleted(id)
        return true
      }
      return false
    } catch (err) {
      logger.error('Failed to delete detection', err)

      actionError.value = err.response?.status === 404
        ? 'Detection not found'
        : deleteErrorMessage(err)
      return false
    }
  }

  /**
   * Reflect a detection deleted elsewhere (row action or the detail modal):
   * drop it from the selection so "Delete Selected" doesn't count a dead id,
   * then refresh the current page.
   * @param {number} id - Detection ID
   */
  async function removeDeleted(id) {
    if (selectedIds.value.has(id)) {
      const newSet = new Set(selectedIds.value)
      newSet.delete(id)
      selectedIds.value = newSet
    }
    await fetchDetections()
  }

  /**
   * Toggle selection for a single detection.
   * @param {number} id - Detection ID
   */
  function toggleSelection(id) {
    const newSet = new Set(selectedIds.value)
    if (newSet.has(id)) {
      newSet.delete(id)
    } else {
      newSet.add(id)
    }
    selectedIds.value = newSet
  }

  /**
   * Check if a detection is selected.
   * @param {number} id - Detection ID
   * @returns {boolean}
   */
  function isSelected(id) {
    return selectedIds.value.has(id)
  }

  /**
   * Toggle select all on current page.
   */
  function toggleSelectAll() {
    if (allSelected.value) {
      // Deselect all on current page
      const newSet = new Set(selectedIds.value)
      detections.value.forEach(d => newSet.delete(d.id))
      selectedIds.value = newSet
    } else {
      // Select all on current page
      const newSet = new Set(selectedIds.value)
      detections.value.forEach(d => newSet.add(d.id))
      selectedIds.value = newSet
    }
  }

  /**
   * Clear all selections.
   */
  function clearSelection() {
    selectedIds.value = new Set()
  }

  /**
   * Delete all selected detections, in chunks the batch endpoint accepts.
   * Stops at the first failed request: whatever was already processed leaves
   * the selection and the table refreshes, so a retry covers only the rest.
   * @returns {Promise<{success: boolean, deleted: number, failed: number}>}
   */
  async function deleteSelected() {
    if (selectedIds.value.size === 0) {
      return { success: false, deleted: 0, failed: 0 }
    }

    const ids = Array.from(selectedIds.value)
    logger.info('Batch deleting detections', { count: ids.length })
    actionError.value = null

    let deleted = 0
    let failed = 0
    let requestError = null
    const processed = []

    for (let i = 0; i < ids.length; i += BATCH_DELETE_MAX) {
      const chunk = ids.slice(i, i + BATCH_DELETE_MAX)
      try {
        // Same slow budget as single deletes — see deleteDetection.
        const response = await api.delete('/detections/batch', { data: { ids: chunk }, timeout: SLOW_QUERY_TIMEOUT })
        logger.api('DELETE', '/detections/batch', { ids: chunk }, response)
        deleted += response.data.deleted
        failed += response.data.failed
        processed.push(...chunk)
      } catch (err) {
        logger.error('Failed to batch delete detections', err)
        // A maintenance 503 still lists what this chunk deleted before stopping
        const partial = err.response?.data?.deleted_ids ?? []
        deleted += partial.length
        processed.push(...partial)
        requestError = err
        break
      }
    }

    if (requestError) {
      if (processed.length > 0) {
        const remaining = new Set(selectedIds.value)
        processed.forEach(id => remaining.delete(id))
        selectedIds.value = remaining
        await fetchDetections()
      }
      const reason = deleteErrorMessage(requestError)
      actionError.value = deleted > 0 ? `Deleted ${deleted} of ${ids.length}. ${reason}` : reason
      return { success: false, deleted, failed: ids.length - deleted }
    }

    if (deleted > 0) {
      logger.info('Batch deletion successful', { deleted, failed })
      clearSelection()
      await fetchDetections()
    }

    if (failed > 0) {
      actionError.value = `Deleted ${deleted}, but ${failed} failed`
    }

    return { success: deleted > 0, deleted, failed }
  }

  /**
   * Navigate to a specific page.
   * @param {number} page - Page number (1-indexed)
   */
  function goToPage(page) {
    if (page >= 1 && page <= totalPages.value) {
      currentPage.value = page
      fetchDetections()
    }
  }

  /**
   * Go to next page if available.
   */
  function nextPage() {
    if (hasNextPage.value) {
      goToPage(currentPage.value + 1)
    }
  }

  /**
   * Go to previous page if available.
   */
  function prevPage() {
    if (hasPrevPage.value) {
      goToPage(currentPage.value - 1)
    }
  }

  /**
   * Set filters and reset to page 1.
   * @param {Object} filters - Filter values
   * @param {string} [filters.startDate] - Start date (YYYY-MM-DD)
   * @param {string} [filters.endDate] - End date (YYYY-MM-DD)
   * @param {string} [filters.species] - Species common name
   * @param {number|string|null} [filters.hour] - Hour of day 0-23, or null/'' to clear
   * @param {boolean} [filters.starred] - Only starred detections
   */
  function setFilters(filters) {
    if (filters.startDate !== undefined) startDate.value = filters.startDate || null
    if (filters.endDate !== undefined) endDate.value = filters.endDate || null
    if (filters.species !== undefined) selectedSpecies.value = filters.species || null
    if (filters.hour !== undefined) selectedHour.value = normalizeHour(filters.hour)
    if (filters.starred !== undefined) starredOnly.value = !!filters.starred

    // Reset to page 1 when filters change
    currentPage.value = 1
    fetchDetections()
  }

  /**
   * Clear all filters and reset to page 1.
   */
  function clearFilters() {
    startDate.value = null
    endDate.value = null
    selectedSpecies.value = null
    selectedHour.value = null
    starredOnly.value = false
    currentPage.value = 1
    fetchDetections()
  }

  /**
   * Toggle sort order or change sort field.
   * @param {string} field - Field to sort by (timestamp, confidence, common_name)
   */
  function toggleSort(field) {
    if (sortField.value === field) {
      // Toggle order if same field
      sortOrder.value = sortOrder.value === 'desc' ? 'asc' : 'desc'
    } else {
      // Change field and default to desc
      sortField.value = field
      sortOrder.value = 'desc'
    }

    // Reset to page 1 when sort changes
    currentPage.value = 1
    fetchDetections()
  }

  /**
   * Change the number of items per page.
   * @param {number} count - Items per page (25, 50, or 100)
   */
  function setPerPage(count) {
    if ([25, 50, 100, 200].includes(count)) {
      perPage.value = count
      currentPage.value = 1
      fetchDetections()
    }
  }

  /**
   * Clear error message.
   */
  function clearError() {
    error.value = null
    actionError.value = null
  }

  function clearActionError() {
    actionError.value = null
  }

  return {
    // State
    detections,
    currentPage,
    perPage,
    totalItems,
    totalPages,
    isLoading,
    error,
    actionError,

    // Filters
    startDate,
    endDate,
    selectedSpecies,
    selectedHour,
    starredOnly,
    hasActiveFilters,

    // Sorting
    sortField,
    sortOrder,

    // Selection
    selectedIds,
    selectedCount,
    allSelected,

    // Pagination
    hasNextPage,
    hasPrevPage,

    // Methods
    fetchDetections,
    deleteDetection,
    removeDeleted,
    deleteSelected,
    toggleSelection,
    isSelected,
    toggleSelectAll,
    clearSelection,
    goToPage,
    nextPage,
    prevPage,
    setFilters,
    clearFilters,
    toggleSort,
    setPerPage,
    clearError,
    clearActionError
  }
}
