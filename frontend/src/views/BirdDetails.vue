<template>
  <div
    v-if="birdDetails"
    class="bird-details p-4"
  >
    <h1 class="text-2xl font-semibold mb-4 text-gray-800">
      {{ birdDetails.display_common_name || birdDetails.common_name }}
    </h1>
    <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <!-- Bird Image, Quick Stats, and Attribution -->
      <div class="bg-white rounded-lg shadow overflow-hidden lg:col-span-1">
        <!-- aspect-square capped by max-h goes wide on desktop; useFocalPoint
             tracks this box's measured aspect through the ref. -->
        <div
          ref="imageContainer"
          class="relative overflow-hidden w-full aspect-square max-h-[300px] bg-gray-200"
        >
          <template v-if="hasCustomImage">
            <img
              :src="photoUrl"
              :alt="birdDetails.display_common_name || birdDetails.common_name"
              class="absolute inset-0 w-full h-full object-cover"
              style="object-position: 50% 50%"
              @error="onPhotoError"
            >
          </template>
          <template v-else>
            <a
              :href="photo?.pageUrl || undefined"
              target="_blank"
              rel="noopener noreferrer"
              class="block w-full h-full cursor-pointer"
              :title="`View ${birdDetails.display_common_name || birdDetails.common_name} on Wikimedia Commons`"
            >
              <img
                :src="photoUrl"
                :alt="birdDetails.display_common_name || birdDetails.common_name"
                class="absolute inset-0 w-full h-full object-cover transition-[opacity,transform] duration-200 hover:scale-110"
                :class="{ 'opacity-0': !imageReady, 'opacity-100': imageReady }"
                :style="{ objectPosition: imageFocalPoint }"
                @error="onPhotoError"
              >
            </a>
          </template>
          <button
            class="group absolute bottom-2 right-2 bg-black/50 hover:bg-black/70 text-white rounded-full h-9 px-2 flex items-center justify-end overflow-hidden transition-colors"
            title="Customize image"
            @click="openImageModal"
          >
            <span
              class="max-w-0 group-hover:max-w-[12rem] group-hover:mr-2 overflow-hidden whitespace-nowrap text-sm transition-[max-width,margin] duration-300 ease-out"
            >
              Customize image
            </span>
            <svg
              xmlns="http://www.w3.org/2000/svg"
              class="w-5 h-5 shrink-0"
              viewBox="0 0 20 20"
              fill="currentColor"
            >
              <path
                fill-rule="evenodd"
                d="M11.49 3.17c-.38-1.56-2.6-1.56-2.98 0a1.532 1.532 0 0 1-2.286.948c-1.372-.836-2.942.734-2.106 2.106.54.886.061 2.042-.947 2.287-1.561.379-1.561 2.6 0 2.978a1.532 1.532 0 0 1 .947 2.287c-.836 1.372.734 2.942 2.106 2.106a1.532 1.532 0 0 1 2.287.947c.379 1.561 2.6 1.561 2.978 0a1.533 1.533 0 0 1 2.287-.947c1.372.836 2.942-.734 2.106-2.106a1.533 1.533 0 0 1 .947-2.287c1.561-.379 1.561-2.6 0-2.978a1.532 1.532 0 0 1-.947-2.287c.836-1.372-.734-2.942-2.106-2.106a1.532 1.532 0 0 1-2.287-.947ZM10 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z"
                clip-rule="evenodd"
              />
            </svg>
          </button>
        </div>
        <div class="p-4 bg-gray-100 text-sm text-gray-600">
          <template v-if="hasCustomImage">
            <div class="flex items-center justify-between">
              <p>Custom image</p>
              <button
                class="text-blue-600 underline hover:text-blue-800"
                @click="revertToWikimedia"
              >
                Revert to default
              </button>
            </div>
          </template>
          <p
            v-else-if="photo?.authorName"
            class="flex items-baseline"
          >
            <span class="shrink-0">Photo by&nbsp;</span>
            <a
              :href="photo.authorUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="text-blue-600 underline truncate min-w-0"
            >{{ photo.authorName }}</a>
            <span class="shrink-0">,&nbsp;licensed under {{ photo.licenseType }}</span>
          </p>
          <p v-else-if="photo?.source === 'none'">
            No photo available
          </p>
          <!-- Holds the panel's height while the photo loads (or failed). -->
          <p v-else>
            &nbsp;
          </p>
        </div>
        <div class="p-6 space-y-2">
          <p><span class="font-semibold text-gray-700">Total Detections:</span> {{ totalVisits }}</p>
          <p><span class="font-semibold text-gray-700">First Detected:</span> {{ formatDate(firstDetected) }}</p>
          <p><span class="font-semibold text-gray-700">Last Detected:</span> {{ formatDate(lastDetected) }}</p>
          <p><span class="font-semibold text-gray-700">Most Activity Time:</span> {{ formatHourLabel(peakActivityTime) }}</p>
          <p v-if="birdDetails.ebird_code">
            <a
              :href="`https://ebird.org/species/${birdDetails.ebird_code}`"
              target="_blank"
              rel="noopener noreferrer"
              class="text-blue-600 hover:text-blue-800 font-semibold inline-flex items-center gap-1"
            >
              eBird
              <svg
                xmlns="http://www.w3.org/2000/svg"
                class="w-3.5 h-3.5"
                viewBox="0 0 20 20"
                fill="currentColor"
              >
                <path
                  fill-rule="evenodd"
                  d="M4.25 5.5a.75.75 0 00-.75.75v8.5c0 .414.336.75.75.75h8.5a.75.75 0 00.75-.75v-4a.75.75 0 011.5 0v4A2.25 2.25 0 0112.75 17h-8.5A2.25 2.25 0 012 14.75v-8.5A2.25 2.25 0 014.25 4h5a.75.75 0 010 1.5h-5zm7.25-.182a.75.75 0 01.75-.75h3.5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0V6.56l-5.22 5.22a.75.75 0 11-1.06-1.06l5.22-5.22h-2.19a.75.75 0 01-.75-.75z"
                  clip-rule="evenodd"
                />
              </svg>
            </a>
          </p>
        </div>
      </div>


      <!-- Detection Distribution -->
      <div class="bg-white rounded-lg shadow p-6 lg:col-span-2 flex flex-col">
        <h2 class="text-lg font-semibold mb-2">
          Distribution
        </h2>
        
        <!-- Tab Navigation -->
        <div class="flex flex-wrap gap-2 mb-4">
          <button
            v-for="view in viewOptions"
            :key="view.value"
            :disabled="isUpdating"
            :class="[
              'h-9 px-4 rounded-md font-medium transition-colors duration-200 inline-flex items-center justify-center',
              view.value === '6month' || view.value === 'year' ? 'hidden sm:block' : '',
              selectedView === view.value 
                ? 'bg-green-600 text-white' 
                : isUpdating
                  ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                  : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
            ]"
            @click="changeView(view.value)"
          >
            {{ view.label }}
          </button>
        </div>
        
        <!-- Date Navigation -->
        <div class="flex items-center justify-between mb-4">
          <button
            :disabled="isUpdating"
            :class="[
              'h-9 flex items-center px-2 sm:px-3 text-xs sm:text-sm font-medium rounded-md border transition-colors',
              isUpdating
                ? 'text-gray-400 bg-gray-100 border-gray-200 cursor-not-allowed'
                : 'text-gray-700 bg-white border-gray-300 hover:bg-gray-50'
            ]"
            @click="navigatePrevious"
          >
            <ChevronIcon
              direction="left"
              class="w-3 h-3 sm:w-4 sm:h-4 mr-1"
            />
            <span class="hidden sm:inline">Previous</span>
            <span class="sm:hidden">Prev</span>
          </button>
          
          <span class="text-sm sm:text-lg font-medium text-gray-800 text-center px-2">{{ currentDateDisplay }}</span>
          
          <button
            :disabled="isNextDisabled || isUpdating"
            :class="[
              'h-9 flex items-center px-2 sm:px-3 text-xs sm:text-sm font-medium rounded-md border transition-colors',
              (isNextDisabled || isUpdating)
                ? 'text-gray-400 bg-gray-100 border-gray-200 cursor-not-allowed' 
                : 'text-gray-700 bg-white border-gray-300 hover:bg-gray-50'
            ]"
            @click="navigateNext"
          >
            <span class="hidden sm:inline">Next</span>
            <span class="sm:hidden">Next</span>
            <ChevronIcon
              direction="right"
              class="w-3 h-3 sm:w-4 sm:h-4 ml-1"
            />
          </button>
        </div>
        
        <!-- Fills the card's grid-stretched height; the absolutely-positioned
             canvas keeps Safari sizing stable. -->
        <div class="relative flex-1 min-h-[300px]">
          <canvas
            ref="detectionChart"
            class="absolute inset-0 w-full h-full"
          />

          <!-- Loading -->
          <div
            v-if="chartLoading"
            class="absolute inset-0 flex items-center justify-center bg-white"
          >
            <Spinner class="h-8 w-8 text-green-600" />
            <span class="ml-3 text-gray-600">Loading data...</span>
          </div>

          <!-- Error -->
          <div
            v-else-if="chartError"
            class="absolute inset-0 flex items-center justify-center bg-white text-gray-500"
          >
            Couldn't load chart data.
          </div>

          <!-- Empty -->
          <div
            v-else-if="!chartHasData"
            class="absolute inset-0 flex items-center justify-center bg-white text-gray-500"
          >
            No detections in this period.
          </div>
        </div>
      </div>

      <!-- Recordings Section -->
      <div class="bg-white rounded-lg shadow px-4 py-4 sm:px-6 lg:col-span-3">
        <!-- Header with Selector -->
        <div class="flex items-center justify-between mb-4">
          <h2 class="text-lg font-semibold">
            Recordings
          </h2>
          <div class="flex items-center bg-gray-100 rounded-full p-0.5">
            <button
              v-for="opt in recordingSortOptions"
              :key="opt.value"
              :class="[
                'px-3 py-1 text-xs font-medium rounded-full transition-all duration-200',
                recordingSort === opt.value
                  ? 'bg-white text-gray-900 shadow-sm'
                  : 'text-gray-500 hover:text-gray-700'
              ]"
              @click="setRecordingSort(opt.value)"
            >
              <span class="sm:hidden">{{ opt.shortLabel }}</span>
              <span class="hidden sm:inline">{{ opt.label }}</span>
            </button>
          </div>
        </div>

        <!-- Loading -->
        <div
          v-if="recordingsLoading"
          class="flex items-center justify-center py-8"
        >
          <Spinner class="h-6 w-6 text-green-600" />
          <span class="ml-3 text-gray-500">Loading recordings...</span>
        </div>

        <!-- Recordings Grid (show 4 per page) -->
        <div
          v-else-if="currentPageRecordings.length > 0"
          class="grid grid-cols-1 md:grid-cols-2 gap-6"
        >
          <SpectrogramPlayer
            v-for="recording in currentPageRecordings"
            :key="recording.id"
            :recording="recording"
            class="rounded-lg border border-gray-200"
            @expand="openSpectrogram(recording.spectrogram_filename, recording.spectrogram_sig)"
          />
        </div>

        <!-- Empty state -->
        <div
          v-else
          class="text-center py-8 text-gray-500"
        >
          {{ recordingSort === 'starred'
            ? 'No starred recordings for this species yet.'
            : 'No recordings available for this species.' }}
        </div>

        <!-- Pagination: 1 2 3 4 -->
        <div
          v-if="totalPages > 1"
          class="flex justify-center items-center gap-2 mt-4"
        >
          <button
            v-for="page in totalPages"
            :key="page"
            :class="[
              'w-10 py-1 rounded-md font-medium transition-colors text-center',
              page === currentPage
                ? 'bg-green-600 text-white'
                : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
            ]"
            @click="currentPage = page"
          >
            {{ page }}
          </button>
        </div>
      </div>
    </div>

    <!-- Spectrogram Modal -->
    <SpectrogramModal
      :is-visible="!!selectedSpectrogramUrl"
      :image-url="selectedSpectrogramUrl || ''"
      alt="Spectrogram"
      @close="closeSpectrogram"
    />

    <!-- Bird Image Customization Modal -->
    <BirdImageModal
      v-if="birdDetails"
      :is-visible="imageModalOpen"
      :species-name="birdDetails.common_name"
      :has-custom-image="hasCustomImage"
      :has-saved-choice="Boolean(photo?.hasSavedChoice)"
      :selected-file-title="photo?.fileTitle ?? null"
      @close="imageModalOpen = false"
      @applied="loadPhoto"
    />
  </div>
</template>


<script>
import { ref, onMounted, onBeforeUnmount, computed, nextTick, watch } from 'vue'
import { useRoute } from 'vue-router'
import Chart from 'chart.js/auto'
import SpectrogramModal from '@/components/SpectrogramModal.vue'
import SpectrogramPlayer from '@/components/SpectrogramPlayer.vue'
import BirdImageModal from '@/components/BirdImageModal.vue'
import Spinner from '@/components/Spinner.vue'
import ChevronIcon from '@/components/icons/ChevronIcon.vue'
import { useAuth } from '@/composables/useAuth'
import { useDateNavigation } from '@/composables/useDateNavigation'
import { useChartHelpers } from '@/composables/useChartHelpers'
import { useChartColors } from '@/composables/useChartColors'
import { useSmartCrop } from '@/composables/useSmartCrop'
import { useTimeFormat } from '@/composables/useTimeFormat'
import api from '@/services/api'
import { announceBirdPhotoChange, fetchBirdPhoto } from '@/services/birdPhoto'
import { getDefaultBirdImageUrl, getSpectrogramUrl } from '@/services/media'

export default {
  name: 'BirdDetails',
  components: {
    SpectrogramModal,
    SpectrogramPlayer,
    BirdImageModal,
    Spinner,
    ChevronIcon
  },
  setup() {
    const route = useRoute()
    const { needsLogin, isAuthenticated } = useAuth()
    const birdDetails = ref(null)
    const totalVisits = ref(0)
    const firstDetected = ref(null)
    const lastDetected = ref(null)
    const detectionChart = ref(null)
    const detectionChartInstance = ref(null)
    const chartHasData = ref(false)
    const chartLoadedOnce = ref(false)
    const chartError = ref(false)
    const peakActivityTime = ref('')
    // Recordings state
    const allRecordings = ref([])       // Store all 16 fetched recordings
    const recordingSort = ref('recent') // Default to most recent
    const currentPage = ref(1)
    const recordingsPerPage = 4
    // Starts true: mount kicks off a fetch immediately.
    const isLoadingRecordings = ref(true)
    const selectedSpectrogramUrl = ref(null)

    // The species' picture (see fetchBirdPhoto). null while loading or when
    // the lookup failed: the illustration shows, with no credit line.
    const photo = ref(null)
    const hasCustomImage = computed(() => photo.value?.source === 'custom')
    const photoUrl = computed(() => photo.value?.url || getDefaultBirdImageUrl())
    const imageModalOpen = ref(false)

	    const openSpectrogram = (filename, sig) => {
	      selectedSpectrogramUrl.value = getSpectrogramUrl(filename, sig)
	    }

    const closeSpectrogram = () => {
      selectedSpectrogramUrl.value = null
    }

    // Use date navigation composable
    const {
      selectedView,
      anchorDate: currentAnchorDate,
      isUpdating,
      dateDisplay: currentDateDisplay,
      canGoForward,
      navigatePrevious: navPrevious,
      navigateNext: navNext,
      changeView: changeViewBase,
      getLocalDateString
    } = useDateNavigation({ initialView: 'month' })

    const { destroyChart } = useChartHelpers()
    const { colorPalette } = useChartColors()
    const { useFocalPoint } = useSmartCrop()
    const { formatHourLabel } = useTimeFormat()
    const imageContainer = ref(null)
    const { focalPoint: imageFocalPoint, isReady: imageReady, updateFocalPoint } = useFocalPoint(imageContainer)

    // Detect mobile portrait mode and return appropriate tick limits
    const getMaxTicksLimit = (view) => {
      const isMobilePortrait = window.innerWidth < 640 && window.innerHeight > window.innerWidth

      if (isMobilePortrait) {
        // Reduced tick density for mobile portrait
        switch (view) {
          case 'day': return 8      // Show every 3rd hour
          case 'week': return 7     // Show all days
          case 'month': return 10   // Show ~every 3rd day
          case '6month': return 6   // Show one per month
          case 'year': return 6     // Show every other month
          default: return 10
        }
      }

      // Default tick density for larger screens
      switch (view) {
        case 'day': return 24
        case 'week': return 7
        case 'month': return 31
        case '6month': return 12
        case 'year': return 12
        default: return 12
      }
    }

    let resizeTimeout
    let currentMaxTicksLimit = null

    const syncChartTickDensity = () => {
      const chart = detectionChartInstance.value
      if (!chart) return

      const nextMaxTicksLimit = getMaxTicksLimit(selectedView.value)
      if (nextMaxTicksLimit === currentMaxTicksLimit) return

      currentMaxTicksLimit = nextMaxTicksLimit
      chart.options.scales.x.ticks.maxTicksLimit = nextMaxTicksLimit
      chart.update('none')
    }

    const handleResize = () => {
      clearTimeout(resizeTimeout)
      resizeTimeout = setTimeout(syncChartTickDensity, 250)
    }

    // Update queue for chart updates
    const updateQueue = ref([])

    const viewOptions = [
      { value: 'day', label: 'Day' },
      { value: 'week', label: 'Week' },
      { value: 'month', label: 'Month' },
      { value: '6month', label: '6 Month' },
      { value: 'year', label: 'Year' }
    ]

    // Inverted logic for template compatibility
    const isNextDisabled = computed(() => !canGoForward.value)

    // Distinct from chartHasData (a resolved-but-empty period) so loading
    // and empty never collapse together.
    const chartLoading = computed(() => isUpdating.value || !chartLoadedOnce.value)
    // Re-sorts keep the old grid visible (no flash); only show the loader
    // when there's nothing to show yet.
    const recordingsLoading = computed(
      () => isLoadingRecordings.value && allRecordings.value.length === 0
    )

    // Recordings pagination computed properties
    const totalPages = computed(() => Math.ceil(allRecordings.value.length / recordingsPerPage))

    const currentPageRecordings = computed(() => {
      const start = (currentPage.value - 1) * recordingsPerPage
      const end = start + recordingsPerPage
      return allRecordings.value.slice(start, end)
    })

    const fetchBirdDetails = async () => {
      try {
        const { data } = await api.get(`/bird/${route.params.name}`)
        birdDetails.value = data
        totalVisits.value = data.total_visits
        firstDetected.value = new Date(data.first_detected)
        lastDetected.value = new Date(data.last_detected)
        peakActivityTime.value = data.peak_activity_time
      } catch (error) {
        console.error('Error fetching bird details:', error)
        return
      }

      // Independent of the photo fetch below: a slow photo lookup can't
      // strand these loading states.
      fetchRecordings()
      updateChart()

      await loadPhoto()
    }

    // Fetch recordings with current sort option
    const fetchRecordings = async () => {
      isLoadingRecordings.value = true
      try {
        const { data } = await api.get(
          `/bird/${route.params.name}/recordings`,
          { params: { sort: recordingSort.value, limit: 16 } }
        )
        allRecordings.value = data
        currentPage.value = 1  // Reset to page 1
      } catch (error) {
        console.error('Error fetching recordings:', error)
        allRecordings.value = []
      } finally {
        isLoadingRecordings.value = false
      }
    }

    // "Starred" is the owner's own picks; visitors never see stars.
    const recordingSortOptions = computed(() => [
      { label: 'Most Recent', shortLabel: 'Recent', value: 'recent' },
      { label: 'Best Recordings', shortLabel: 'Best', value: 'best' },
      ...(isAuthenticated.value
        ? [{ label: 'Starred', shortLabel: 'Starred', value: 'starred' }]
        : [])
    ])

    // Handle sort change - re-fetch with new sort, reset to page 1
    const setRecordingSort = (value) => {
      if (value === recordingSort.value) return
      recordingSort.value = value
      fetchRecordings()
    }

    // Signing out while viewing "Starred" falls back to the default view
    // (the server rejects that sort for visitors).
    watch(isAuthenticated, (authed) => {
      if (!authed && recordingSort.value === 'starred') setRecordingSort('recent')
    })

    // Clean chart update function following Chart.js best practices
    const updateChart = async () => {
      // If already updating, queue this update
      if (isUpdating.value) {
        updateQueue.value.push({ view: selectedView.value, date: new Date(currentAnchorDate.value) })
        return
      }

      isUpdating.value = true
      chartError.value = false

      try {
        const localDateString = getLocalDateString(currentAnchorDate.value)

        const { data: chartData } = await api.get(`/bird/${route.params.name}/detection_distribution`, {
          params: {
            view: selectedView.value,
            date: localDateString
          }
        })

        // All-zero counts count as empty (no flat, bar-less axis).
        chartHasData.value = Array.isArray(chartData.data) &&
          chartData.data.some((count) => Number(count) > 0)

        // Wait for Vue to update DOM
        await nextTick()

        // Check if canvas exists
        if (!detectionChart.value) {
          console.error('Chart canvas element not found')
          return
        }

        // Destroy existing chart using composable helper
        destroyChart(detectionChart)

        currentMaxTicksLimit = getMaxTicksLimit(selectedView.value)

        // Create new chart
        detectionChartInstance.value = new Chart(detectionChart.value, {
          type: 'bar',
          data: {
            labels: chartData.labels,
            datasets: [{
              label: 'Detections',
              data: chartData.data,
              backgroundColor: colorPalette.secondary,
              borderColor: colorPalette.primary,
              borderWidth: 1
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: {
              duration: 300
            },
            interaction: {
              intersect: false
            },
            layout: {
              padding: {
                left: 0,
                right: 0,
                top: 0,
                bottom: 0
              }
            },
            scales: {
              y: {
                beginAtZero: true,
                title: {
                  display: true,
                  text: 'Number of Detections',
                  color: colorPalette.text,
                  padding: 2
                },
                ticks: {
                  color: colorPalette.text,
                  padding: 2,
                  callback: (value) => {
                    const numericValue = Number(value)
                    return Number.isInteger(numericValue) ? numericValue.toString() : ''
                  }
                },
                grid: {
                  color: 'rgba(0, 0, 0, 0.1)',
                  lineWidth: 1
                }
              },
              x: {
                title: {
                  display: true,
                  text: 'Time Period',
                  color: colorPalette.text,
                  padding: 2
                },
                ticks: {
                  color: colorPalette.text,
                  maxRotation: 45,
                  minRotation: 45,
                  autoSkip: true,
                  maxTicksLimit: currentMaxTicksLimit,
                  padding: 2
                },
                grid: {
                  color: 'rgba(0, 0, 0, 0.05)',
                  lineWidth: 1
                }
              }
            },
            plugins: {
              legend: { display: false }
            }
          }
        })

      } catch (error) {
        console.error('Error updating chart:', error)
        chartError.value = true
        // Drop any existing chart so a fresh date label doesn't annotate
        // stale bars. The error overlay covers the empty canvas.
        destroyChart(detectionChart)
        detectionChartInstance.value = null
      } finally {
        isUpdating.value = false
        chartLoadedOnce.value = true
        
        // Process queued updates
        if (updateQueue.value.length > 0) {
          const next = updateQueue.value.shift()
          selectedView.value = next.view
          currentAnchorDate.value = next.date
          // Small delay to prevent rapid updates
          setTimeout(() => updateChart(), 100)
        }
      }
    }
    
    // Wrapped navigation functions that trigger chart updates
    const changeView = (newView) => {
      changeViewBase(newView)
      updateChart()
    }

    const navigatePrevious = () => {
      navPrevious()
      updateChart()
    }

    const navigateNext = () => {
      navNext()
      updateChart()
    }

    const openImageModal = () => {
      if (needsLogin.value) {
        window.dispatchEvent(new CustomEvent('auth:required'))
        return
      }
      imageModalOpen.value = true
    }

    // (Re)load the picture, e.g. after the customize-image modal changed it.
    const loadPhoto = async () => {
      try {
        photo.value = await fetchBirdPhoto(birdDetails.value.common_name)
      } catch (error) {
        // Don't keep showing a picture (or upload controls) the station may
        // no longer have; fall back to the illustration.
        photo.value = null
        console.error('Error fetching bird photo:', error)
        return
      }
      // Centre a Wikimedia photo on the bird (an upload shows as framed);
      // also preloads it before fading it in.
      if (photo.value.url && !hasCustomImage.value) {
        await updateFocalPoint(photo.value.url)
      }
    }

    // A picture that fails to load falls back to the illustration.
    const onPhotoError = () => {
      if (photo.value?.url) photo.value = { ...photo.value, url: null }
    }

    // Quick "Revert to default" link in the attribution panel — deletes only the
    // custom upload, leaving any saved Wikimedia choice (sidecar) intact. Distinct
    // from the modal's full reset, which deletes both. Per our precedence
    // (custom > saved choice > default), this surfaces the saved choice if one exists.
    const revertToWikimedia = async () => {
      if (needsLogin.value) {
        window.dispatchEvent(new CustomEvent('auth:required'))
        return
      }
      try {
        await api.delete(`/bird/${encodeURIComponent(birdDetails.value.common_name)}/image`)
        announceBirdPhotoChange(birdDetails.value.common_name)
        await loadPhoto()
      } catch (error) {
        console.error('Error reverting to default image:', error)
      }
    }

    const formatDate = (date) => {
      return date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
    }

    onMounted(() => {
      fetchBirdDetails()
      window.addEventListener('resize', handleResize)
    })

    // onBeforeUnmount, while the canvas ref is still set (see destroyChart).
    onBeforeUnmount(() => {
      window.removeEventListener('resize', handleResize)
      clearTimeout(resizeTimeout)
      destroyChart(detectionChart)
    })

    return {
      birdDetails,
      totalVisits,
      firstDetected,
      lastDetected,
      photo,
      photoUrl,
      imageContainer,
      imageFocalPoint,
      imageReady,
      hasCustomImage,
      imageModalOpen,
      openImageModal,
      onPhotoError,
      loadPhoto,
      revertToWikimedia,
      peakActivityTime,
      formatDate,
      formatHourLabel,
	      detectionChart,
	      selectedView,
      currentAnchorDate,
      viewOptions,
      currentDateDisplay,
      isNextDisabled,
      isUpdating,
      chartLoading,
      chartHasData,
      chartError,
      changeView,
      navigatePrevious,
      navigateNext,
      // Recordings section
      recordingsLoading,
      recordingSort,
      recordingSortOptions,
      currentPage,
      totalPages,
      currentPageRecordings,
      setRecordingSort,
      // Spectrogram modal
      selectedSpectrogramUrl,
      openSpectrogram,
      closeSpectrogram,
    }
  }
}
</script>
