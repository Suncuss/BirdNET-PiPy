<template>
  <div class="charts-view p-4">
    <div class="bg-white rounded-lg shadow p-4">
      <div class="flex flex-col lg:flex-row lg:items-center lg:justify-between mb-4">
        <h2 class="text-lg font-semibold mb-2">
          Activity Overview
        </h2>
        <div class="flex flex-wrap items-stretch gap-2 justify-center lg:justify-end">
          <div class="hidden sm:flex items-center bg-gray-100 rounded-full p-0.5">
            <button
              v-for="limit in speciesLimits"
              :key="limit"
              :class="[
                'px-3 py-1 text-xs font-medium rounded-full transition-all duration-200',
                speciesLimit === limit
                  ? 'bg-white text-gray-900 shadow-sm'
                  : 'text-gray-500 hover:text-gray-700'
              ]"
              :disabled="isUpdating"
              @click="setSpeciesLimit(limit)"
            >
              {{ limit === 0 ? 'All' : limit }}
            </button>
          </div>
          <button 
            :class="[
              'p-2 rounded-lg transition-all duration-200 flex items-center justify-center',
              isUpdating 
                ? 'text-gray-300 cursor-not-allowed' 
                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
            ]"
            :disabled="isUpdating"
            @click="previousDay"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              class="h-5 w-5"
              viewBox="0 0 20 20"
              fill="currentColor"
            >
              <path
                fill-rule="evenodd"
                d="M12.707 5.293a1 1 0 010 1.414L9.414 10l3.293 3.293a1 1 0 01-1.414 1.414l-4-4a1 1 0 010-1.414l4-4a1 1 0 011.414 0z"
                clip-rule="evenodd"
              />
            </svg>
          </button>
          <AppDatePicker
            v-model="selectedDate"
            :max="maxDate"
            :disabled="isUpdating"
            @change="onDateChange"
          />
          <button 
            :class="[
              'p-2 rounded-lg transition-all duration-200 flex items-center justify-center',
              canGoForward 
                ? 'text-gray-600 hover:text-gray-900 hover:bg-gray-100' 
                : 'text-gray-300 cursor-not-allowed'
            ]"
            :disabled="!canGoForward || isUpdating"
            @click="nextDay"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              class="h-5 w-5"
              viewBox="0 0 20 20"
              fill="currentColor"
            >
              <path
                fill-rule="evenodd"
                d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z"
                clip-rule="evenodd"
              />
            </svg>
          </button>
          <AppButton
            size="row"
            :disabled="isUpdating"
            @click="goToToday"
          >
            Today
          </AppButton>
        </div>
      </div>

      <!-- Same chart pair, row density and height easing as the Dashboard's
           Activity Overview (.activity-chart-region in style.css). -->
      <div
        class="activity-chart-region"
        :style="{ '--rows': activityRowsShown }"
      >
        <CenteredMessage
          v-if="!chartsLoadedOnce"
          variant="loading"
          container-class="h-full"
        >
          Fetching the latest data...
        </CenteredMessage>
        <ActivityOverviewCharts
          v-else-if="!isDataEmpty && !detailedBirdActivityError"
          ref="activityCharts"
          :species-axis-layout="speciesAxisLayout"
          :time-axis-layout="timeAxisLayout"
        />
        <CenteredMessage
          v-else-if="detailedBirdActivityError"
          variant="error"
          container-class="h-full"
        >
          {{ detailedBirdActivityError }}
        </CenteredMessage>
        <CenteredMessage
          v-else
          variant="info"
          container-class="h-full"
        >
          No bird activity recorded for this day.
        </CenteredMessage>
      </div>
    </div>

    <!-- Detection Trends -->
    <div class="bg-white rounded-lg shadow p-4 mt-4">
      <div class="flex flex-col lg:flex-row lg:items-center lg:justify-between mb-4">
        <h2 class="text-lg font-semibold mb-2">
          Detection Trends
        </h2>
        <div class="flex flex-wrap items-stretch gap-2 justify-center lg:justify-end">
          <!-- Time Range Dropdown -->
          <AppListbox
            v-model="trendsTimeRange"
            :options="trendsRangeOptions"
            class="w-32"
            :disabled="isUpdatingTrends"
            size="sm"
            aria-label="Time range"
            @change="onTrendsTimeRangeChange"
          />

          <!-- Date Navigation -->
          <button
            :class="[
              'p-2 rounded-lg transition-all duration-200 flex items-center justify-center',
              isUpdatingTrends
                ? 'text-gray-300 cursor-not-allowed'
                : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
            ]"
            :disabled="isUpdatingTrends"
            @click="previousTrendsPeriod"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              class="h-5 w-5"
              viewBox="0 0 20 20"
              fill="currentColor"
            >
              <path
                fill-rule="evenodd"
                d="M12.707 5.293a1 1 0 010 1.414L9.414 10l3.293 3.293a1 1 0 01-1.414 1.414l-4-4a1 1 0 010-1.414l4-4a1 1 0 011.414 0z"
                clip-rule="evenodd"
              />
            </svg>
          </button>

          <AppDatePicker
            v-model="trendsEndDate"
            :max="trendsMaxDate"
            :disabled="isUpdatingTrends"
            @change="onTrendsEndDateChange"
          />

          <button
            :class="[
              'p-2 rounded-lg transition-all duration-200 flex items-center justify-center',
              canGoForwardTrends
                ? 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
                : 'text-gray-300 cursor-not-allowed'
            ]"
            :disabled="!canGoForwardTrends || isUpdatingTrends"
            @click="nextTrendsPeriod"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              class="h-5 w-5"
              viewBox="0 0 20 20"
              fill="currentColor"
            >
              <path
                fill-rule="evenodd"
                d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z"
                clip-rule="evenodd"
              />
            </svg>
          </button>

          <AppButton
            size="row"
            :disabled="isUpdatingTrends"
            @click="goToTodayTrends"
          >
            Today
          </AppButton>
        </div>
      </div>

      <!-- Chart or Placeholder -->
      <CenteredMessage
        v-if="!trendsLoadedOnce"
        variant="loading"
        container-class="h-[300px] lg:h-[375px]"
      >
        Fetching the latest data...
      </CenteredMessage>
      <div
        v-else-if="trendsChartData.data.length > 0 && !trendsChartError"
        class="h-[300px] lg:h-[375px]"
      >
        <canvas
          ref="trendsChart"
          class="h-full"
        />
      </div>
      <CenteredMessage
        v-else-if="trendsChartError"
        variant="error"
        container-class="h-[300px] lg:h-[375px]"
      >
        {{ trendsChartError }}
      </CenteredMessage>
      <CenteredMessage
        v-else
        variant="info"
        container-class="h-[300px] lg:h-[375px]"
      >
        No detection data available for the selected period.
      </CenteredMessage>
    </div>

    <!-- Species Detection Distribution -->
    <div class="bg-white rounded-lg shadow p-4 mt-4">
      <div class="flex flex-col lg:flex-row lg:items-center lg:justify-between mb-4">
        <h2 class="text-lg font-semibold mb-2">
          Species Detection Distribution
        </h2>
        <div class="flex flex-wrap items-center gap-4 justify-center lg:justify-end">
          <!-- Species Dropdown -->
          <AppCombobox
            :model-value="selectedSpecies"
            :options="allSpecies"
            :get-label="getDisplayCommonName"
            :filter="matchesBirdQuery"
            :option-key="speciesKey"
            placeholder="Search or select species..."
            aria-label="Species"
            empty-text="No species found"
            size="sm"
            :disabled="isLoadingSpecies"
            class="w-56 sm:w-64 lg:w-72"
            @update:model-value="onSpeciesPicked"
          >
            <template #option="{ option }">
              <div class="font-medium">
                {{ getDisplayCommonName(option) }}
              </div>
              <div class="text-xs text-gray-500">
                {{ option.scientific_name }}
              </div>
            </template>
          </AppCombobox>

          <!-- View Options and Navigation -->
          <div
            v-if="selectedSpecies"
            class="flex flex-wrap items-center justify-center gap-2 lg:gap-4"
          >
            <AppListbox
              :model-value="speciesView"
              :options="speciesViewOptions"
              :disabled="isUpdatingSpecies"
              size="sm"
              aria-label="View period"
              @change="onSpeciesViewChange"
            />

            <!-- Navigation buttons -->
            <div class="flex items-center space-x-2">
              <button 
                :class="[
                  'p-2 rounded-lg transition-all duration-200',
                  isUpdatingSpecies 
                    ? 'text-gray-300 cursor-not-allowed' 
                    : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
                ]"
                :disabled="isUpdatingSpecies"
                @click="previousSpeciesPeriod"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  class="h-5 w-5"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                >
                  <path
                    fill-rule="evenodd"
                    d="M12.707 5.293a1 1 0 010 1.414L9.414 10l3.293 3.293a1 1 0 01-1.414 1.414l-4-4a1 1 0 010-1.414l4-4a1 1 0 011.414 0z"
                    clip-rule="evenodd"
                  />
                </svg>
              </button>
              <span class="text-sm font-medium text-gray-700 min-w-[120px] text-center">{{ speciesDateDisplay }}</span>
              <button 
                :class="[
                  'p-2 rounded-lg transition-all duration-200',
                  canGoForwardSpecies 
                    ? 'text-gray-600 hover:text-gray-900 hover:bg-gray-100' 
                    : 'text-gray-300 cursor-not-allowed'
                ]"
                :disabled="!canGoForwardSpecies || isUpdatingSpecies"
                @click="nextSpeciesPeriod"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  class="h-5 w-5"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                >
                  <path
                    fill-rule="evenodd"
                    d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z"
                    clip-rule="evenodd"
                  />
                </svg>
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Chart or Placeholder -->
      <div
        v-if="selectedSpecies && !speciesChartError"
        class="h-[300px] lg:h-[375px]"
      >
        <canvas
          ref="speciesChart"
          class="h-full"
        />
      </div>
      <div
        v-else-if="speciesChartError"
        class="flex items-center justify-center h-[300px] lg:h-[375px]"
      >
        <p class="text-lg text-gray-500">
          {{ speciesChartError }}
        </p>
      </div>
      <div
        v-else
        class="flex items-center justify-center h-[300px] lg:h-[375px]"
      >
        <p class="text-lg text-gray-500 text-center">
          <span class="sm:hidden">Select a species to view detections.</span>
          <span class="hidden sm:inline">Please select a bird species from the dropdown to view its detection distribution.</span>
        </p>
      </div>
    </div>
  </div>
</template>

<script>
import { ref, onMounted, onBeforeUnmount, computed, watch, nextTick } from 'vue'
import Chart from 'chart.js/auto'
import { MatrixController, MatrixElement } from 'chartjs-chart-matrix'
import { useFetchBirdData } from '@/composables/useFetchBirdData'
import { useBirdCharts } from '@/composables/useBirdCharts'
import { useDateNavigation } from '@/composables/useDateNavigation'
import { useChartHelpers } from '@/composables/useChartHelpers'
import { useTallViewport, ACTIVITY_ROWS } from '@/composables/useTallViewport'
import api from '@/services/api'
import AppButton from '@/components/AppButton.vue'
import AppDatePicker from '@/components/AppDatePicker.vue'
import AppListbox from '@/components/AppListbox.vue'
import CenteredMessage from '@/components/CenteredMessage.vue'
import ActivityOverviewCharts from '@/components/ActivityOverviewCharts.vue'
import AppCombobox from '@/components/AppCombobox.vue'
import { getDisplayCommonName, matchesBirdQuery } from '@/utils/birdNames'

Chart.register(MatrixController, MatrixElement)

export default {
    name: 'Charts',
    components: {
        AppButton,
        AppDatePicker,
        AppListbox,
        AppCombobox,
        CenteredMessage,
        ActivityOverviewCharts,
    },
    setup() {
        const {
            detailedBirdActivityData,
            detailedBirdActivityError,
            fetchChartsData,
            fetchTrendsData
        } = useFetchBirdData()

        // Use composables
        const {
            colorPalette,
            destroyChart,
            createTotalObservationsChart: createTotalObsChart,
            createHourlyActivityHeatmap: createHeatmap,
            speciesAxisLayout,
            timeAxisLayout
        } = useBirdCharts()

        const { getLocalDateString } = useChartHelpers()

        // Use date navigation for species chart
        const {
            selectedView: speciesView,
            anchorDate: speciesAnchorDate,
            isUpdating: isUpdatingSpecies,
            dateDisplay: speciesDateDisplay,
            canGoForward: canGoForwardSpecies,
            navigatePrevious: navPreviousSpecies,
            navigateNext: navNextSpecies,
            changeView: changeSpeciesView
        } = useDateNavigation({ initialView: 'month' })

        // Main date selection (for bird activity overview)
        const selectedDate = ref(getLocalDateString())
        const maxDate = ref(getLocalDateString())
        const isUpdating = ref(false)
        const chartsLoadedOnce = ref(false)

        // Species limit choices per viewport tier (0 = All). The first is the
        // default and is the Dashboard's row count for that tier, so the two
        // Activity Overviews open showing the same number of species.
        const SPECIES_LIMITS = {
            base: [ACTIVITY_ROWS.base, 20, 30, 0],
            tall: [ACTIVITY_ROWS.tall, 30, 0]
        }
        const { isTallViewport } = useTallViewport()
        const speciesLimits = computed(() => (
            isTallViewport.value ? SPECIES_LIMITS.tall : SPECIES_LIMITS.base
        ))
        // The chosen limit is remembered per browser, so someone who always
        // reviews with "All" doesn't re-pick it on every visit. It's saved
        // only on an explicit pick: a tier flip that can't offer it falls back
        // to that tier's default without forgetting the choice.
        const SPECIES_LIMIT_KEY = 'birdnet_charts_species_limit'
        const storedSpeciesLimit = () => {
            const raw = localStorage.getItem(SPECIES_LIMIT_KEY)
            return raw === null ? null : Number(raw)
        }
        const preferredLimit = (limits) => {
            const stored = storedSpeciesLimit()
            return limits.includes(stored) ? stored : limits[0]
        }
        const speciesLimit = ref(preferredLimit(speciesLimits.value))
        // On a tier flip keep a choice both tiers offer (30, All); otherwise
        // move to the remembered choice if this tier offers it, else its
        // default. No chart animation: the region is already easing to its
        // new height mid-resize.
        watch(speciesLimits, (limits) => {
            if (limits.includes(speciesLimit.value)) return
            speciesLimit.value = preferredLimit(limits)
            if (!isDataEmpty.value) createCharts({ animate: false })
        })

        // The Activity Overview canvases live in ActivityOverviewCharts; these
        // read like the template refs they replace, so the chart helpers
        // (which take a ref or an element) are called exactly as before.
        const activityCharts = ref(null)
        const totalObservationsChart = computed(() => activityCharts.value?.barCanvas ?? null)
        const hourlyActivityHeatmap = computed(() => activityCharts.value?.heatmapCanvas ?? null)

        // Species dropdown and chart
        const allSpecies = ref([])
        const selectedSpecies = ref(null)
        const isLoadingSpecies = ref(false)
        const speciesChart = ref(null)
        const speciesChartInstance = ref(null)
        const speciesChartError = ref(null)

        // Detection Trends chart
        const trendsChart = ref(null)
        const trendsChartInstance = ref(null)
        const trendsTimeRange = ref('30')  // Default 30 days
        const trendsEndDate = ref(getLocalDateString())
        const trendsMaxDate = ref(getLocalDateString())
        const isUpdatingTrends = ref(false)
        const trendsChartData = ref({ labels: [], data: [] })
        const trendsChartError = ref(null)
        const trendsLoadedOnce = ref(false)

        // Computed properties
        const limitedBirdActivityData = computed(() => {
            if (speciesLimit.value === 0 || speciesLimit.value >= detailedBirdActivityData.value.length) {
                return detailedBirdActivityData.value
            }
            return detailedBirdActivityData.value.slice(0, speciesLimit.value)
        })

        const isDataEmpty = computed(() =>
            detailedBirdActivityData.value.length === 0 ||
            detailedBirdActivityData.value.every(bird => bird.hourlyActivity.every(count => count === 0))
        )

        const canGoForward = computed(() => {
            return selectedDate.value < maxDate.value
        })

        // Rows the chart region is sized for, which keeps the per-row height
        // the same across the species limits. With fewer species than the
        // base tier shows, the region is pinned to that height and the rows
        // stretch to fill it (as on the Dashboard).
        const activityRowsShown = computed(() =>
            Math.max(limitedBirdActivityData.value.length, ACTIVITY_ROWS.base)
        )

        const canGoForwardTrends = computed(() => {
            return trendsEndDate.value < trendsMaxDate.value
        })

        const trendsRangeLabels = {
            '7': 'Week',
            '14': 'Two Weeks',
            '30': 'Month',
            '90': '3 Month',
            '180': '6 Month',
            '365': 'Year'
        }

        const speciesViewLabels = {
            day: 'Day',
            week: 'Week',
            month: 'Month',
            '6month': '6 Month',
            year: 'Year'
        }

        // The two range pickers read from the label maps above, so a label only
        // ever has to be changed in one place.
        const toOptions = (labelMap) =>
            Object.entries(labelMap).map(([value, label]) => ({ value, label }))
        const trendsRangeOptions = toOptions(trendsRangeLabels)
        const speciesViewOptions = toOptions(speciesViewLabels)

        const TRENDS_FETCH_ERROR = 'Failed to load detection trends'

        // Methods
        const onDateChange = async () => {
            if (isUpdating.value) return

            isUpdating.value = true

            try {
                await fetchChartsData(selectedDate.value)
                // Flip BEFORE createCharts so Vue's next render unmounts
                // the loading placeholder and the data branch's <canvas>
                // is in the DOM by the time createCharts's nextTick
                // resolves. Mirrors the dfa2c90 fix on the trends path.
                chartsLoadedOnce.value = true
                if (!isDataEmpty.value) {
                    await createCharts()
                }
            } finally {
                isUpdating.value = false
            }
        }

        const previousDay = () => {
            if (isUpdating.value) return
            const date = new Date(selectedDate.value + 'T00:00:00')
            date.setDate(date.getDate() - 1)
            selectedDate.value = getLocalDateString(date)
            onDateChange()
        }

        const nextDay = () => {
            if (!canGoForward.value || isUpdating.value) return
            const date = new Date(selectedDate.value + 'T00:00:00')
            date.setDate(date.getDate() + 1)
            selectedDate.value = getLocalDateString(date)
            onDateChange()
        }

        const goToToday = () => {
            if (isUpdating.value) return
            const today = getLocalDateString()
            if (selectedDate.value === today) return
            selectedDate.value = today
            onDateChange()
        }

        const createCharts = async ({ animate = true } = {}) => {
            // Add small delay to ensure DOM is ready
            await nextTick()
            await createTotalObsChart(totalObservationsChart, limitedBirdActivityData.value, { animate, title: null })
            await createHeatmap(hourlyActivityHeatmap, limitedBirdActivityData.value, { animate, title: null, date: selectedDate.value })
        }

        const setSpeciesLimit = (limit) => {
            if (isUpdating.value || speciesLimit.value === limit) return
            speciesLimit.value = limit
            localStorage.setItem(SPECIES_LIMIT_KEY, String(limit))
            if (!isDataEmpty.value) {
                createCharts()
            }
        }

        // Species dropdown methods
        const fetchAllSpecies = async () => {
            isLoadingSpecies.value = true
            try {
                const { data } = await api.get('/species/all')
                allSpecies.value = data
            } catch (error) {
                console.error('Error fetching species list:', error)
                speciesChartError.value = 'Failed to load species list'
            } finally {
                isLoadingSpecies.value = false
            }
        }

        // common_name is unique per species, so it is a stable option key.
        const speciesKey = (species) => species.common_name

        const onSpeciesPicked = (species) => {
            selectedSpecies.value = species
            speciesChartError.value = null
            updateSpeciesChart()  // no-op guard when species is null (cleared)
        }

        const updateSpeciesChart = async () => {
            if (!selectedSpecies.value || isUpdatingSpecies.value) return

            isUpdatingSpecies.value = true
            speciesChartError.value = null

            try {
                const dateString = getLocalDateString(speciesAnchorDate.value)
                const { data } = await api.get(
                    `/bird/${selectedSpecies.value.common_name}/detection_distribution`,
                    {
                        params: {
                            view: speciesView.value,
                            date: dateString
                        }
                    }
                )

                await nextTick()
                createSpeciesChart(data)
            } catch (error) {
                console.error('Error fetching species distribution:', error)
                speciesChartError.value = 'Failed to load detection data'
            } finally {
                isUpdatingSpecies.value = false
            }
        }

        // Wrapped navigation functions that trigger chart updates
        const onSpeciesViewChange = (newView) => {
            changeSpeciesView(newView)
            updateSpeciesChart()
        }

        const previousSpeciesPeriod = () => {
            navPreviousSpecies()
            updateSpeciesChart()
        }

        const nextSpeciesPeriod = () => {
            navNextSpecies()
            updateSpeciesChart()
        }

        const createSpeciesChart = (data) => {
            if (!speciesChart.value) return

            destroyChart(speciesChart)

            const viewLabel = speciesViewLabels[speciesView.value] || speciesView.value
            const ctx = speciesChart.value.getContext('2d')
            speciesChartInstance.value = new Chart(ctx, {
                type: 'bar',
                data: {
                    labels: data.labels,
                    datasets: [{
                        label: 'Detections',
                        data: data.data,
                        backgroundColor: colorPalette.secondary,
                        borderColor: colorPalette.primary,
                        borderWidth: 1
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { display: false },
                        title: {
                            display: true,
                            text: `${getDisplayCommonName(selectedSpecies.value)} - ${viewLabel} View`,
                            font: { size: 14 },
                            color: colorPalette.text
                        }
                    },
                    scales: {
                        y: {
                            beginAtZero: true,
                            title: {
                                display: true,
                                text: 'Number of Detections',
                                color: colorPalette.text
                            },
                            ticks: {
                                color: colorPalette.text,
                                callback: (value) => {
                                    const numericValue = Number(value)
                                    return Number.isInteger(numericValue) ? numericValue.toString() : ''
                                }
                            }
                        },
                        x: {
                            title: {
                                display: true,
                                text: 'Time Period',
                                color: colorPalette.text
                            },
                            ticks: {
                                color: colorPalette.text,
                                maxRotation: 45,
                                minRotation: 45
                            }
                        }
                    }
                }
            })
        }

        // Detection Trends chart methods
        const getTrendsStartDate = () => {
            const endDate = new Date(trendsEndDate.value + 'T00:00:00')
            const daysBack = parseInt(trendsTimeRange.value) - 1
            const startDate = new Date(endDate)
            startDate.setDate(startDate.getDate() - daysBack)
            return getLocalDateString(startDate)
        }

        const updateTrendsChart = async () => {
            if (isUpdatingTrends.value) return

            isUpdatingTrends.value = true
            trendsChartError.value = null

            try {
                const startDate = getTrendsStartDate()
                const endDate = trendsEndDate.value

                const data = await fetchTrendsData(startDate, endDate)
                // Flip the loaded flag BEFORE the nextTick that swaps the
                // loading placeholder for the <canvas>; otherwise the canvas
                // ref is still null when createTrendsChart runs and Chart.js
                // never draws on the initial load.
                trendsLoadedOnce.value = true

                if (data) {
                    trendsChartData.value = data
                    await nextTick()
                    createTrendsChart(data)
                } else {
                    // fetchTrendsData swallows network errors and returns null;
                    // surface that as an error and drop the prior chart so a
                    // stale line doesn't render under a new date range.
                    trendsChartError.value = TRENDS_FETCH_ERROR
                    trendsChartData.value = { labels: [], data: [] }
                    destroyChart(trendsChart)
                }
            } catch (error) {
                console.error('Error updating trends chart:', error)
                trendsChartError.value = TRENDS_FETCH_ERROR
                destroyChart(trendsChart)
                trendsLoadedOnce.value = true
            } finally {
                isUpdatingTrends.value = false
            }
        }

        const createTrendsChart = (data) => {
            if (!trendsChart.value) return

            destroyChart(trendsChart)

            const ctx = trendsChart.value.getContext('2d')

            // Format labels for display (shorter date format)
            const displayLabels = data.labels.map(dateStr => {
                const date = new Date(dateStr + 'T00:00:00')
                return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
            })

            const rangeLabel = trendsRangeLabels[trendsTimeRange.value] || `${trendsTimeRange.value} Days`

            trendsChartInstance.value = new Chart(ctx, {
                type: 'line',
                data: {
                    labels: displayLabels,
                    datasets: [{
                        label: 'Total Detections',
                        data: data.data,
                        borderColor: colorPalette.secondary,
                        backgroundColor: colorPalette.secondary + '40',  // 25% opacity
                        fill: false,
                        tension: 0.4,  // Cubic interpolation for smooth curves
                        pointRadius: data.data.length > 60 ? 0 : 3,  // Hide points for long ranges
                        pointHoverRadius: 5,
                        pointBackgroundColor: colorPalette.secondary
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: {
                        intersect: false,
                        mode: 'index'
                    },
                    plugins: {
                        legend: { display: false },
                        title: {
                            display: true,
                            text: `Daily Detections - ${rangeLabel}`,
                            font: { size: 14 },
                            color: colorPalette.text
                        },
                        tooltip: {
                            callbacks: {
                                title: (context) => {
                                    // Show full date in tooltip
                                    const index = context[0].dataIndex
                                    const fullDate = data.labels[index]
                                    const date = new Date(fullDate + 'T00:00:00')
                                    return date.toLocaleDateString('en-US', {
                                        weekday: 'short',
                                        month: 'short',
                                        day: 'numeric',
                                        year: 'numeric'
                                    })
                                }
                            }
                        }
                    },
                    scales: {
                        y: {
                            beginAtZero: true,
                            title: {
                                display: true,
                                text: 'Detections',
                                color: colorPalette.text
                            },
                            ticks: {
                                color: colorPalette.text,
                                callback: (value) => {
                                    return Number.isInteger(value) ? value : ''
                                }
                            }
                        },
                        x: {
                            title: {
                                display: true,
                                text: 'Date',
                                color: colorPalette.text
                            },
                            ticks: {
                                color: colorPalette.text,
                                maxRotation: 45,
                                minRotation: 45,
                                // Auto-skip labels for readability
                                autoSkip: true,
                                maxTicksLimit: 15
                            }
                        }
                    }
                }
            })
        }

        const onTrendsTimeRangeChange = () => {
            updateTrendsChart()
        }

        const onTrendsEndDateChange = () => {
            updateTrendsChart()
        }

        const previousTrendsPeriod = () => {
            if (isUpdatingTrends.value) return
            const date = new Date(trendsEndDate.value + 'T00:00:00')
            const daysBack = parseInt(trendsTimeRange.value)
            date.setDate(date.getDate() - daysBack)
            trendsEndDate.value = getLocalDateString(date)
            updateTrendsChart()
        }

        const nextTrendsPeriod = () => {
            if (!canGoForwardTrends.value || isUpdatingTrends.value) return
            const date = new Date(trendsEndDate.value + 'T00:00:00')
            const daysForward = parseInt(trendsTimeRange.value)
            date.setDate(date.getDate() + daysForward)
            // Cap at today
            const today = new Date()
            if (date > today) {
                trendsEndDate.value = getLocalDateString(today)
            } else {
                trendsEndDate.value = getLocalDateString(date)
            }
            updateTrendsChart()
        }

        const goToTodayTrends = () => {
            if (isUpdatingTrends.value) return
            const today = getLocalDateString()
            if (trendsEndDate.value === today) return
            trendsEndDate.value = today
            updateTrendsChart()
        }

        // Lifecycle
        onMounted(async () => {
            await fetchChartsData(selectedDate.value)
            chartsLoadedOnce.value = true
            if (!isDataEmpty.value) {
                createCharts()
            }
            await fetchAllSpecies()
            await updateTrendsChart()
        })

        // onBeforeUnmount, while the canvas refs are still set (see
        // destroyChart). ActivityOverviewCharts releases its own two charts.
        onBeforeUnmount(() => {
            destroyChart(speciesChart)
            destroyChart(trendsChart)
        })

        // Watch for data changes
        watch(detailedBirdActivityData, (newData) => {
            if (newData && newData.length > 0 && !isDataEmpty.value) {
                createCharts()
            }
        })


        return {
            selectedDate,
            maxDate,
            activityCharts,
            activityRowsShown,
            speciesAxisLayout,
            timeAxisLayout,
            isDataEmpty,
            detailedBirdActivityError,
            onDateChange,
            canGoForward,
            isUpdating,
            chartsLoadedOnce,
            speciesLimit,
            speciesLimits,
            setSpeciesLimit,
            previousDay,
            nextDay,
            goToToday,
            // Species dropdown and chart
            allSpecies,
            selectedSpecies,
            isLoadingSpecies,
            getDisplayCommonName,
            matchesBirdQuery,
            speciesView,
            speciesViewOptions,
            speciesChart,
            speciesChartError,
            isUpdatingSpecies,
            onSpeciesPicked,
            speciesKey,
            updateSpeciesChart,
            speciesDateDisplay,
            canGoForwardSpecies,
            onSpeciesViewChange,
            previousSpeciesPeriod,
            nextSpeciesPeriod,
            // Detection Trends chart
            trendsChart,
            trendsTimeRange,
            trendsRangeOptions,
            trendsEndDate,
            trendsMaxDate,
            trendsChartData,
            trendsChartError,
            trendsLoadedOnce,
            isUpdatingTrends,
            canGoForwardTrends,
            onTrendsTimeRangeChange,
            onTrendsEndDateChange,
            previousTrendsPeriod,
            nextTrendsPeriod,
            goToTodayTrends
        }
    }
}
</script>
