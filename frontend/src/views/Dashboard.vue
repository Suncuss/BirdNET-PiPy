<template>
  <div class="dashboard">
    <!-- Dashboard content (hidden during setup via locationConfigured check,
         and while sign-in is required so the login modal sits over a blank
         shell like any other auth-guarded view) -->
    <div
      v-if="locationConfigured !== false && !authGated"
      class="p-4 grid grid-cols-1 lg:grid-cols-3 gap-4"
    >
      <!-- Activity Overview — the chart region's height tracks the viewport
           tier and the visible row count (VIEWPORT_TIERS in the script,
           .activity-chart-region in style.css). -->
      <div class="bg-white rounded-lg shadow p-4 lg:col-span-3">
        <div class="flex items-center justify-between mb-2">
          <h2 class="text-lg font-semibold">
            Activity Overview
          </h2>
          <button
            v-if="hasLoadedOnce && !isDataEmpty && !detailedBirdActivityError"
            class="hidden sm:inline-flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700 transition-colors"
            :disabled="isActivityUpdating"
            @click="toggleActivityOrder"
          >
            Reverse
            <svg
              xmlns="http://www.w3.org/2000/svg"
              class="h-3.5 w-3.5 transition-transform duration-200"
              :class="{ 'rotate-180': showLeastCommon }"
              viewBox="0 0 20 20"
              fill="currentColor"
            >
              <path
                fill-rule="evenodd"
                d="M5.293 7.707a1 1 0 010-1.414l4-4a1 1 0 011.414 0l4 4a1 1 0 01-1.414 1.414L10 4.414l-3.293 3.293a1 1 0 01-1.414 0zM5.293 13.707a1 1 0 010-1.414L10 7.586l4.707 4.707a1 1 0 01-1.414 1.414L10 10.414l-3.293 3.293a1 1 0 01-1.414 0z"
                clip-rule="evenodd"
              />
            </svg>
          </button>
        </div>
        <div
          class="activity-chart-region"
          :style="{ '--rows': activityRowsShown }"
        >
          <CenteredMessage
            v-if="!hasLoadedOnce"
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
            No bird activity recorded yet for today. Check back later!
          </CenteredMessage>
        </div>
      </div>
      <!-- Latest Observation -->
      <div class="bg-white rounded-lg shadow p-4 lg:col-span-2 flex flex-col lg:h-[220px]">
        <h2 class="text-lg font-semibold mb-2 text-left">
          Latest Observation
        </h2>
        <CenteredMessage
          v-if="!hasLoadedOnce"
          variant="loading"
          container-class="flex-1"
        >
          Fetching the latest data...
        </CenteredMessage>
        <div
          v-else-if="latestObservationData && !latestObservationError"
          class="flex flex-col lg:flex-row items-center lg:items-stretch lg:space-x-6 w-full h-full"
        >
          <!-- Bird Profile — the image and both names are real links to THIS
               detection's standalone page so ⌘/Ctrl/middle-click opens it in a
               new tab; a plain click opens the in-place modal. The timestamp/
               confidence row is deliberately plain text: identity elements are
               the click targets, metadata isn't (matches the recent list and
               the player header). -->
          <div
            class="flex flex-col items-center lg:flex-row lg:items-center space-y-1.5 lg:space-y-0 lg:space-x-3 lg:w-[250px] lg:pl-1 lg:pr-3 lg:h-full lg:relative lg:after:content-[''] lg:after:absolute lg:after:right-0 lg:after:top-4 lg:after:bottom-4 lg:after:w-px lg:after:bg-gray-200"
          >
            <a
              :href="recordingPath(latestObservationData.common_name, latestObservationData.id)"
              class="group flex-shrink-0"
              @click="onInfoClick($event, latestObservationData)"
            >
              <div class="relative">
                <img
                  :src="latestObservationimageUrl"
                  :alt="getDisplayCommonName(latestObservationData)"
                  class="w-[85px] h-[85px] object-cover rounded-full group-hover:opacity-80 transition-opacity duration-300"
                >
                <div
                  class="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                >
                  <font-awesome-icon
                    icon="fas fa-info-circle"
                    class="text-white text-xl"
                  />
                </div>
              </div>
            </a>
            <div class="flex flex-col items-center lg:items-stretch lg:flex-1 lg:min-w-0 text-center lg:text-left">
              <a
                :href="recordingPath(latestObservationData.common_name, latestObservationData.id)"
                class="group block hover:text-blue-600 transition-colors duration-300"
                @click="onInfoClick($event, latestObservationData)"
              >
                <h3 class="text-[15px] font-medium group-hover:underline lg:line-clamp-2">
                  {{ getDisplayCommonName(latestObservationData) }}
                </h3>
              </a>
              <a
                :href="recordingPath(latestObservationData.common_name, latestObservationData.id)"
                class="group block transition-colors duration-300"
                @click="onInfoClick($event, latestObservationData)"
              >
                <p class="text-[13px] italic text-gray-600 group-hover:text-blue-600 group-hover:underline lg:line-clamp-2">
                  {{ latestObservationData.scientific_name }}
                </p>
              </a>
              <span class="text-[13px] text-gray-600">
                {{ formatTimestamp(latestObservationData.timestamp) }} {{ formatConfidence(latestObservationData.confidence) }}
              </span>
            </div>
          </div>
          <!-- Call Player -->
          <div
            class="w-full lg:flex-1 lg:h-full mt-3 lg:mt-0 flex items-center justify-center lg:pr-2"
          >
            <div class="w-full h-full relative flex items-center justify-center">
              <div
                v-show="!latestObservationIsPlaying"
                class="absolute inset-0 flex justify-center items-center gap-2 px-2 z-10"
              >
                <button
                  class="flex-shrink-0 bg-black bg-opacity-50 hover:bg-opacity-70 text-white rounded-full flex items-center justify-center w-10 h-10 lg:w-14 lg:h-14 transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-blue-300"
                  @click="playLatestObservation"
                >
                  <font-awesome-icon
                    icon="fas fa-play"
                    class="text-lg lg:text-2xl"
                  />
                </button>
                <p
                  v-if="latestPlaybackError"
                  role="alert"
                  class="min-w-0 rounded bg-white/80 px-2 py-1 text-xs lg:text-sm text-red-700"
                >
                  {{ latestPlaybackError }}
                </p>
              </div>
              <div
                class="bg-gray-200 h-12 lg:h-[110px] w-full rounded-lg overflow-hidden flex items-center justify-center"
              >
                <canvas
                  ref="spectrogramCanvas"
                  class="w-full h-full rounded-lg"
                  :class="{ 'cursor-pointer': latestObservationIsPlaying }"
                  @click="pauseLatestObservation"
                />
              </div>
            </div>
          </div>
        </div>
        <CenteredMessage
          v-else-if="latestObservationError"
          variant="error"
          container-class="flex-1"
        >
          {{ latestObservationError }}
        </CenteredMessage>
        <CenteredMessage
          v-else
          variant="info"
          container-class="flex-1"
        >
          No observations available yet.
        </CenteredMessage>
      </div>
      <!-- Observation Summary -->
      <div class="bg-white rounded-lg shadow p-4 flex flex-col">
        <h2 class="text-lg font-semibold mb-2">
          Observation Summary
        </h2>
        <CenteredMessage
          v-if="!hasLoadedOnce"
          variant="loading"
          container-class="flex-1"
        >
          Fetching the latest data...
        </CenteredMessage>
        <div
          v-else
          class="flex flex-col flex-1"
        >
          <div class="mb-3">
            <nav
              class="flex space-x-1"
              aria-label="Tabs"
            >
              <button
                v-for="tab in summaryPeriods"
                :key="tab.value"
                :class="[
                  'px-2 py-1 text-xs font-medium rounded-md',
                  currentSummaryPeriod === tab.value
                    ? 'bg-blue-100 text-blue-700'
                    : 'text-gray-500 hover:text-gray-700'
                ]"
                @click="selectSummaryPeriod(tab.value)"
              >
                {{ tab.label }}
              </button>
            </nav>
          </div>
          <CenteredMessage
            v-if="currentSummaryLoading"
            variant="loading"
            container-class="flex-1"
          >
            Fetching the latest data...
          </CenteredMessage>
          <ul
            v-else-if="!currentSummaryError && summaryEntries.length"
            class="space-y-1 text-sm"
          >
            <li
              v-for="entry in summaryEntries"
              :key="entry.key"
              class="flex items-baseline"
            >
              <span class="font-medium whitespace-nowrap mr-1">{{ formatSummaryKey(entry.key) }}:</span>
              <router-link
                v-if="(entry.key === 'mostCommonSpecies' || entry.key === 'rarestSpecies') && entry.value !== 'N/A'"
                :to="{ name: 'BirdDetails', params: { name: entry.value } }"
                :title="getSummarySpeciesDisplay(currentPeriodSummary, entry.key)"
                class="font-medium hover:text-blue-600 hover:underline transition-colors duration-300 truncate min-w-0"
              >
                {{ getSummarySpeciesDisplay(currentPeriodSummary, entry.key) }}
              </router-link>
              <span
                v-else
                class="truncate min-w-0"
              >{{ formatSummaryValue(entry.key, entry.value) }}</span>
            </li>
          </ul>
          <p
            v-else-if="!currentSummaryError"
            class="text-gray-500"
          >
            No summary data available for this period.
          </p>
          <CenteredMessage
            v-else
            variant="error"
            container-class="flex-1"
          >
            {{ currentSummaryError }}
          </CenteredMessage>
        </div>
      </div>

      <!-- Recent Observations -->
      <div class="bg-white rounded-lg shadow p-4 lg:col-span-2">
        <div class="flex items-center justify-between mb-2">
          <h2 class="text-lg font-semibold">
            Recent Observations
          </h2>
          <div class="flex items-center bg-gray-100 rounded-full p-0.5">
            <button
              v-for="opt in recentObsFilterOptions"
              :key="opt.label"
              :class="[
                'px-3 py-1 text-xs font-medium rounded-full transition-all duration-200',
                showUniqueSpecies === opt.value
                  ? 'bg-white text-gray-900 shadow-sm'
                  : 'text-gray-500 hover:text-gray-700'
              ]"
              @click="toggleRecentObsFilter(opt.value)"
            >
              <span class="sm:hidden">{{ opt.shortLabel }}</span>
              <span class="hidden sm:inline">{{ opt.label }}</span>
            </button>
          </div>
        </div>
        <AlertBanner
          :message="audioError || ''"
          variant="error"
          @dismiss="clearAudioError"
        />
        <CenteredMessage
          v-if="!hasLoadedOnce"
          variant="loading"
          container-class="min-h-[200px]"
        >
          Fetching the latest data...
        </CenteredMessage>
        <ul
          v-else-if="visibleRecentObservations.length && !recentObservationsError"
          class="space-y-2"
        >
          <li
            v-for="observation in visibleRecentObservations"
            :key="observation.id"
            class="flex items-center justify-between"
          >
            <div>
              <!-- Real link to this detection's standalone page so ⌘/Ctrl/middle-click
                   opens it in a new tab; a plain click opens the in-place modal. -->
              <a
                :href="recordingPath(observation.common_name, observation.id)"
                class="font-medium hover:text-blue-600 hover:underline transition-colors duration-300"
                @click="onInfoClick($event, observation)"
              >
                {{ getDisplayCommonName(observation) }}
              </a>
              <span class="text-xs text-gray-500 ml-2">{{ formatTimestamp(observation.timestamp) }}</span>
              <span class="text-xs text-gray-500 ml-2 hidden lg:inline">
                {{ formatConfidence(observation.confidence) }}
              </span>
            </div>
            <div class="flex items-center space-x-2">
              <button
                class="text-blue-500 hover:text-blue-700"
                @click="togglePlayBirdCall(observation)"
              >
                <font-awesome-icon
                  :icon="currentPlayingId === observation.id ? ['fas', 'pause'] : ['fas', 'play']"
                  class="h-4 w-4"
                />
              </button>
              <button
                class="text-green-600 hover:text-green-700"
                @click="showSpectrogram(observation.spectrogram_file_name, observation.spectrogram_sig)"
              >
                <SpectrogramIcon class="h-4 w-4" />
              </button>
            </div>
          </li>
        </ul>
        <CenteredMessage
          v-else-if="recentObservationsError"
          variant="error"
          container-class="min-h-[200px]"
        >
          {{ recentObservationsError }}
        </CenteredMessage>
        <CenteredMessage
          v-else
          variant="info"
          container-class="min-h-[200px]"
        >
          No recent observations available.
        </CenteredMessage>
      </div>


      <!-- Hourly Activity Chart — the chart flex-fills the card, which the
           grid row stretches level with the Recent Observations card at
           either tier's row count (same follower-card pattern as the
           species page's Distribution chart); the absolutely-positioned
           canvas keeps sizing stable. min-h preserves the compact height
           on mobile and short viewports. -->
      <div class="bg-white rounded-lg shadow p-4 flex flex-col">
        <h2 class="text-lg font-semibold mb-2">
          Hourly Activity
        </h2>
        <CenteredMessage
          v-if="!hasLoadedOnce"
          variant="loading"
          container-class="flex-1 min-h-[220px]"
        >
          Fetching the latest data...
        </CenteredMessage>
        <div
          v-else-if="!hourlyBirdActivityError"
          class="relative flex-1 min-h-[220px]"
        >
          <canvas
            ref="hourlyActivityChart"
            class="absolute inset-0 w-full h-full"
          />
        </div>
        <CenteredMessage
          v-else
          variant="error"
          container-class="flex-1 min-h-[220px]"
        >
          {{ hourlyBirdActivityError }}
        </CenteredMessage>
      </div>
    </div>

    <!-- Spectrogram Modal -->
    <SpectrogramModal
      :is-visible="isSpectrogramModalVisible"
      :image-url="currentSpectrogramUrl"
      alt="Spectrogram"
      @close="isSpectrogramModalVisible = false"
    />

    <!-- Detection Detail Modal — clicking a bird name (latest observation card,
         recent observations list) opens the full player here in place instead of
         navigating. detailObservation is kept (not
         nulled) on close so the player props stay stable through the leave
         transition; only the visibility flag toggles. -->
    <DetectionModal
      :id="detailObservation?.id"
      :is-visible="isDetailModalVisible"
      :name="detailObservation?.common_name"
      @close="isDetailModalVisible = false"
      @deleted="refreshDashboardData"
    />
  </div>
</template>

<script>
import { ref, onMounted, onUnmounted, onActivated, onDeactivated, computed, watch, nextTick } from 'vue'
import Chart from 'chart.js/auto'
import { MatrixController, MatrixElement } from 'chartjs-chart-matrix'

import { library } from '@fortawesome/fontawesome-svg-core';
import { FontAwesomeIcon } from '@fortawesome/vue-fontawesome';
import { faPlay, faPause, faCircleInfo } from '@fortawesome/free-solid-svg-icons';

	import { useFetchBirdData } from '@/composables/useFetchBirdData';
	import { useBirdCharts } from '@/composables/useBirdCharts';
	import { useChartHelpers } from '@/composables/useChartHelpers';
	import { useAudioPlayer } from '@/composables/useAudioPlayer';
	import { useAppStatus } from '@/composables/useAppStatus';
import { useAuth } from '@/composables/useAuth';
import { useTimeFormat } from '@/composables/useTimeFormat';
import { useTallViewport, ACTIVITY_ROWS } from '@/composables/useTallViewport';
import SpectrogramModal from '@/components/SpectrogramModal.vue';
import SpectrogramIcon from '@/components/icons/SpectrogramIcon.vue';
import CenteredMessage from '@/components/CenteredMessage.vue';
import AlertBanner from '@/components/AlertBanner.vue';
import ActivityOverviewCharts from '@/components/ActivityOverviewCharts.vue';
import DetectionModal from '@/components/DetectionModal.vue';
import { getAudioUrl, getSpectrogramUrl } from '@/services/media'
import { getDisplayCommonName } from '@/utils/birdNames'
import { ERR_RECORDING_MISSING, playbackErrorMessage } from '@/utils/errorMessages'
import { recordingPath } from '@/utils/detectionLinks'
import { formatConfidence } from '@/utils/format'
import { createScrollPacer } from '@/utils/scrollPacer'
import { SPECTROGRAM_MAX_HZ } from '@/utils/spectrogram'

library.add(faPlay, faPause, faCircleInfo);
Chart.register(MatrixController, MatrixElement)

export default {
    name: 'Dashboard',
    components: {
        FontAwesomeIcon,
        SpectrogramModal,
        SpectrogramIcon,
        CenteredMessage,
        AlertBanner,
        ActivityOverviewCharts,
        DetectionModal
    },
    setup() {
        const {
            // Dashboard data state
            hourlyBirdActivityData,
            detailedBirdActivityData,
            latestObservationData,
            recentObservationsData,
            summaryData,
            latestObservationimageUrl,

            // Dashboard error state
            hourlyBirdActivityError,
            detailedBirdActivityError,
            latestObservationError,
            recentObservationsError,
            summaryError,
            summaryLoading,
            summaryErrors,

            // Loading state
            hasLoadedOnce,

            // Methods
            fetchDashboardData,
            fetchSummaryData,
            setActivityOrder,
            setRecentObsMode
        } = useFetchBirdData();

        // Audio state
        let audioCtx, audioAnalyser, source, frequencyDataArray, prevFrequencyDataArray, timeDomainDataArray, animationId;
        let spectrogramCanvasCtx, canvasWidth, canvasHeight;
        let audioClockRunning = false; // Tracks 'playing' vs 'waiting'/'pause' — gates scrolling on real playback progress
        const SPECTROGRAM_SUPERSAMPLE = 2; // Render at 2x internal resolution; browser downscales for smoother edges
        // Scroll speed in CSS px per second of wall-clock. 240 matches the look this
        // view had on a 120 Hz display when it stepped a fixed 2 CSS px per animation
        // frame — but now it's the same on every browser and refresh rate, instead of
        // tracking the rAF cadence (2x faster at 120 Hz than 60 Hz, slower on frame
        // drops), which made the same call render wider or narrower per display.
        const SPECTROGRAM_SCROLL_PX_PER_SEC = 240;
        // Wall-clock scroll pacing (see @/utils/scrollPacer). Paced in CSS px; the
        // backing store is SPECTROGRAM_SUPERSAMPLE× denser, so multiply when drawing.
        const scrollPacer = createScrollPacer(SPECTROGRAM_SCROLL_PX_PER_SEC);
        // Fixed dB window (not a per-playback peak), matching the Live Feed view:
        // floor -110 dBFS up to -30 dBFS — an 80 dB span. Brightness stays stable
        // instead of auto-gaining to the loudest recent bin.
        const SPEC_DB_FLOOR = -110;
        const SPEC_DB_RANGE = 80;
        // Waveform samples at or below this amplitude (~-120 dBFS) count as digital
        // silence — far under any live-mic noise floor, above resampler float dust.
        // The analyser only ever sees it outside the clip (see gate in drawSpectrogram).
        const SPEC_SILENCE_AMPLITUDE = 1e-6;
        // Gamma <1 brightens midtones without shifting the dark floor or white peak — keeps
        // the Greens_r identity but lifts the bulk of typical bin values up the ramp.
        const SPEC_BRIGHTNESS_GAMMA = 0.8;
        // matplotlib Greens_r: ColorBrewer 9-class Greens reversed (dark → light) and linearly
        // interpolated to 256 entries — same construction matplotlib uses for the saved spectrogram.
        const SPECTROGRAM_COLOR_LUT = (() => {
            const stops = [
                [0x00, 0x44, 0x1b], [0x00, 0x6d, 0x2c], [0x23, 0x8b, 0x45],
                [0x41, 0xab, 0x5d], [0x74, 0xc4, 0x76], [0xa1, 0xd9, 0x9b],
                [0xc7, 0xe9, 0xc0], [0xe5, 0xf5, 0xe0], [0xf7, 0xfc, 0xf5],
            ];
            const segs = stops.length - 1;
            return Array.from({ length: 256 }, (_, i) => {
                const x = (i / 255) * segs;
                const idx = Math.min(segs - 1, Math.floor(x));
                const f = x - idx;
                const a = stops[idx], b = stops[idx + 1];
                const r = Math.round(a[0] + (b[0] - a[0]) * f);
                const g = Math.round(a[1] + (b[1] - a[1]) * f);
                const bl = Math.round(a[2] + (b[2] - a[2]) * f);
                return `rgb(${r},${g},${bl})`;
            });
        })();
        // Idle background — pale green for an inviting "ready to play" look. Once playback
        // starts, the canvas scrolls fresh dark-green silence in from the right.
        const SPECTROGRAM_BG_COLOR = '#E8F5E9';
        const dbToLutIndex = (db) => {
            if (!Number.isFinite(db)) return 0;
            const t = (db - SPEC_DB_FLOOR) / SPEC_DB_RANGE;
            if (t <= 0) return 0;
            if (t >= 1) return 255;
            return Math.round(Math.pow(t, SPEC_BRIGHTNESS_GAMMA) * 255);
        };
        let audioElement;

        // Polling state (Fix 1: single merged interval)
        const POLL_INTERVAL = 9000
        let pollInterval;
        // Bumped by stopPolling so a poll whose fetch is already in flight
        // (clearTimeout can't reach it) knows its loop was stopped.
        let pollGeneration = 0
        // When the last dashboard refresh finished — lets "user is back"
        // signals refresh immediately only if the data actually went stale.
        let lastFetchTime = 0

        // Keep-alive state
        let isActive = true
        let hasBeenDeactivated = false
        let activationId = 0

        // Visibility change handler
        let visibilityHandler = null

        const currentSummaryPeriod = ref('today')
        const showLeastCommon = ref(false)
        const isActivityUpdating = ref(false)

        // Rows shown per viewport tier (see useTallViewport for the tier
        // itself). The tall counts match the server's dashboard caps
        // (activityOverview 15, recentObservations 8 — the client slices
        // down).
        const VIEWPORT_TIERS = {
            base: { activityRows: ACTIVITY_ROWS.base, recentRows: 7 },
            tall: { activityRows: ACTIVITY_ROWS.tall, recentRows: 8 }
        }
        // On a tier flip the redraw comes from the client-side cache, no
        // refetch.
        const { isTallViewport } = useTallViewport()
        watch(isTallViewport, () => {
            if (isActive) redrawActivityCharts()
        })
        const viewportTier = computed(() => (
            isTallViewport.value ? VIEWPORT_TIERS.tall : VIEWPORT_TIERS.base
        ))
        // Rows the chart region is sized for. On the tall tier it grows with
        // the actual species count instead of jumping straight to the 15-row
        // height, but never shrinks below the 10-row region.
        const activityRowsShown = computed(() => Math.min(
            Math.max(detailedBirdActivityData.value.length, VIEWPORT_TIERS.base.activityRows),
            viewportTier.value.activityRows
        ))

        const visibleRecentObservations = computed(() => (
            recentObservationsData.value.slice(0, viewportTier.value.recentRows)
        ))

        // Recent observations filter: true = Unique (one per species, the
        // default), false = All. Only an explicit stored "false" opts into All.
        const showUniqueSpecies = ref(
            localStorage.getItem('birdnet_recent_unique') !== 'false'
        )
        const recentObsFilterOptions = [
            { label: 'Unique', shortLabel: 'Uniq', value: true },
            { label: 'All', shortLabel: 'All', value: false }
        ]

        const isSpectrogramModalVisible = ref(false)
        const currentSpectrogramUrl = ref('')
        // Detection detail modal (opened by clicking a bird name in the latest
        // observation card or recent observations list). The observation
        // is kept (not nulled) on close so the player props stay stable through the
        // leave transition; only the visibility flag toggles.
        const isDetailModalVisible = ref(false)
        const detailObservation = ref(null)
        const hourlyActivityChart = ref(null)

        // The Activity Overview canvases live in ActivityOverviewCharts; these
        // read like the template refs they replace, so the chart helpers
        // (which take a ref or an element) are called exactly as before.
        const activityCharts = ref(null)
        const totalObservationsChart = computed(() => activityCharts.value?.barCanvas ?? null)
        const hourlyActivityHeatmap = computed(() => activityCharts.value?.heatmapCanvas ?? null)

        const latestObservationIsPlaying = ref(false)
        const initialLoad = ref(true)
        const spectrogramCanvas = ref(null)
        const latestPlaybackError = ref(null)

        // Audio player composable for simple play/stop in Recent Observations list
        const {
            currentPlayingId,
            togglePlay: audioTogglePlay,
            stopAudio,
            error: audioError,
            clearError: clearAudioError
        } = useAudioPlayer()

        const summaryPeriods = [
            { label: 'Today', value: 'today' },
            { label: '7-Day', value: 'week' },
            { label: '30-Day', value: 'month' },
            { label: 'All Time', value: 'allTime' }
        ]

        // Use bird charts composable for chart creation
        const {
            freezeChart,
            createTotalObservationsChart: createTotalObsChart,
            createHourlyActivityHeatmap: createHeatmap,
            createHourlyActivityChart: createHourlyChart,
            speciesAxisLayout,
            timeAxisLayout
        } = useBirdCharts()
        const { getLocalDateString } = useChartHelpers()

        // App status for coordinating with setup flow
        const { locationConfigured } = useAppStatus()

        // authGated blanks the template only — polling deliberately keeps
        // running while gated: each tick's 401 re-summons a dismissed login
        // modal and picks up auth/public-access changes, and the server
        // rejects the requests before any heavy work.
        const { isAuthenticated, authGated } = useAuth()

        // User-configurable time-format helper
        const { formatTime: formatTimeOfDay, formatHourLabel } = useTimeFormat()

        const currentOrder = () => showLeastCommon.value ? 'least' : 'most'
        const recentMode = () => showUniqueSpecies.value ? 'unique' : 'all'

        const toggleRecentObsFilter = (value) => {
            if (showUniqueSpecies.value === value) return
            showUniqueSpecies.value = value
            localStorage.setItem('birdnet_recent_unique', String(value))
            setRecentObsMode(recentMode())
        }

        const refreshDashboardData = async () => {
            // fetchDashboardData drops non-today summary periods; re-seed the
            // visible one so its tab keeps showing data through the refetch.
            const period = currentSummaryPeriod.value
            const staleSummary = period !== 'today' ? summaryData.value?.[period] : undefined
            await fetchDashboardData(currentOrder(), { recentMode: recentMode() })
            if (period !== 'today') {
                if (staleSummary) {
                    summaryData.value = { ...summaryData.value, [period]: staleSummary }
                }
                await fetchSummaryData(period, { force: true })
            }
            lastFetchTime = Date.now()
        }

        const selectSummaryPeriod = async (period) => {
            currentSummaryPeriod.value = period
            if (!summaryData.value?.[period]) {
                await fetchSummaryData(period)
            }
        }

        // Single-in-flight poll loop: waits for the current fetch to
        // finish before scheduling the next one, so slow responses never
        // pile up and get discarded by the race guard. pollInterval stays
        // truthy while a fetch is in flight (it keeps the fired timer's id),
        // so startPolling won't stack a second loop onto a live one.
        const startPolling = (firstDelay = POLL_INTERVAL) => {
            if (pollInterval) return
            const myGeneration = pollGeneration
            const poll = async () => {
                await refreshDashboardData()
                if (myGeneration !== pollGeneration) return  // stopped while fetching
                if (document.hidden) {
                    // Tabs opened in the background never fire visibilitychange,
                    // so the loop must also pause itself.
                    stopPolling()
                    return
                }
                redrawCharts()
                pollInterval = setTimeout(poll, POLL_INTERVAL)
            }
            pollInterval = setTimeout(poll, firstDelay)
        }

        const stopPolling = () => {
            pollGeneration++
            if (pollInterval) {
                clearTimeout(pollInterval)
                pollInterval = null
            }
        }

        // Delay until the data turns POLL_INTERVAL old: 0 (refresh right away)
        // when it went stale while polling was paused, but never a pointless
        // refetch when the user was only away for a couple of seconds.
        const nextPollDelay = () => Math.min(
            POLL_INTERVAL,
            Math.max(0, lastFetchTime + POLL_INTERVAL - Date.now())
        )

        // Start data fetching and charts
        const startDashboard = async () => {
            // Register visibility handler before any await so it's never
            // skipped if the component is deactivated mid-fetch (idempotent)
            if (!visibilityHandler) {
                visibilityHandler = () => {
                    if (!isActive) return
                    if (document.hidden) {
                        stopPolling()
                    } else {
                        // Resume through the poll loop: if the data went stale
                        // while hidden the first poll fires immediately and
                        // redraws; a fresh dashboard just resumes cadence.
                        startPolling(nextPollDelay())
                    }
                }
                document.addEventListener('visibilitychange', visibilityHandler)
            }

            await refreshDashboardData();
            if (!isActive) return  // Deactivated while fetching — bail out
            startPolling()

            // Wait for DOM to render canvas elements (they're behind v-if="!isDataEmpty")
            await nextTick()

            if (!hourlyBirdActivityError.value) {
                createHourlyChart(hourlyActivityChart, hourlyBirdActivityData.value, { animate: initialLoad.value });
            }
            if (!isDataEmpty.value) {
                await redrawActivityCharts(initialLoad.value)
            }

            // Initialize spectrogram canvas after DOM updates with new data
            nextTick(() => {
                initializeCanvas();
            });
        }

        // Lifecycle hooks
        onMounted(async () => {
            // Only start fetching if location is already configured
            if (locationConfigured.value === true) {
                await startDashboard();
            }
        });

        // Watch for location to become configured (after setup modal)
        // A playback error is about one recording; a new detection clears it.
        watch(() => latestObservationData.value?.id, () => { latestPlaybackError.value = null })

        watch(locationConfigured, async (configured) => {
            if (configured === true && !pollInterval) {
                await startDashboard();
            }
        });

        // Refetch right after a successful login — otherwise the auth-gated
        // placeholders would linger until the next poll tick.
        watch(isAuthenticated, async (authed) => {
            if (!authed || !isActive || locationConfigured.value !== true) return
            // Reset the poll loop so its pending tick doesn't repeat this
            // refetch of the heavy /dashboard aggregation moments later.
            stopPolling()
            await refreshDashboardData()
            if (!isActive) return
            await nextTick()  // error placeholders swap for canvases before drawing
            await redrawCharts()
            // The spectrogram canvas first mounts with this data; skip if
            // startDashboard already initialized it (don't wipe a drawing).
            if (!spectrogramCanvasCtx) initializeCanvas()
            startPolling()
        });

        onUnmounted(() => {
            // Clear intervals
            stopPolling()

            // Remove visibility handler
            if (visibilityHandler) {
                document.removeEventListener('visibilitychange', visibilityHandler)
                visibilityHandler = null
            }

            pauseLatestObservation()

            if (audioCtx) {
                audioCtx.close()
                audioCtx = null
            }

            if (audioElement) {
                audioElement.src = ''
                audioElement = null
            }

            // Note: currentAudioElement cleanup for togglePlayBirdCall is handled by useAudioPlayer composable

            // Clean up other audio resources
            source = null
            audioAnalyser = null
            frequencyDataArray = null
            prevFrequencyDataArray = null
            timeDomainDataArray = null
            audioClockRunning = false
        })

        onDeactivated(() => {
            hasBeenDeactivated = true
            isActive = false
            stopPolling()

            pauseLatestObservation()

            // Suspend AudioContext to free browser resources while cached
            if (audioCtx && audioCtx.state === 'running') {
                audioCtx.suspend()
            }

            // Stop any playing audio (Recent Observations list player)
            stopAudio()
        })

        onActivated(async () => {
            isActive = true
            const myActivation = ++activationId
            if (hasBeenDeactivated && locationConfigured.value === true) {
                // Freeze old charts so ResizeObserver renders instantly
                // (no animation) when keep-alive re-inserts the DOM.
                freezeChart(totalObservationsChart)
                freezeChart(hourlyActivityHeatmap)
                freezeChart(hourlyActivityChart)

                // Immediately redraw with stale data + animation to give
                // the impression of fresh content; if the data went stale
                // while away, the poll loop below fetches right away and
                // silently redraws — a quick away-and-back skips the refetch.
                await nextTick()
                await redrawCharts(true)
                if (!isActive || myActivation !== activationId) return
                startPolling(nextPollDelay())
            }
        })

        // Computed properties
        const currentPeriodSummary = computed(() => {
            return summaryData.value && summaryData.value[currentSummaryPeriod.value]
                ? summaryData.value[currentSummaryPeriod.value]
                : {}
        })

        const currentSummaryLoading = computed(() => (
            !!summaryLoading.value?.[currentSummaryPeriod.value]
        ))

        const currentSummaryError = computed(() => (
            summaryErrors.value?.[currentSummaryPeriod.value] || summaryError.value
        ))

        const summaryEntries = computed(() => (
            Object.entries(currentPeriodSummary.value || {})
                // Hide *Display variants (rendered separately via getSummarySpeciesDisplay)
                // and *ScientificName fields (backend-only stable key used by
                // _localize_summary, not a user-visible summary entry).
                .filter(([key]) => !key.endsWith('Display') && !key.endsWith('ScientificName'))
                .map(([key, value]) => ({ key, value }))
        ))

        const isDataEmpty = computed(() =>
            detailedBirdActivityData.value.length === 0 ||
            detailedBirdActivityData.value.every(bird => bird.hourlyActivity.every(count => count === 0))
        )

        // Methods
        const drawSpectrogram = (nowMs) => {
            animationId = requestAnimationFrame(drawSpectrogram);

            // Only draw while the media clock is running ('playing' → 'waiting'/'pause') —
            // otherwise startup latency and buffering stalls scroll in blank (silent) columns.
            // Reset the pacer while stopped so a resume starts fresh rather than jumping
            // forward by the elapsed time.
            if (!audioClockRunning) { scrollPacer.reset(); return; }

            // The media clock alone leaves blank-column windows at both edges of the
            // clip: 'playing' fires slightly before decoded samples reach the analyser,
            // and the source feeds the graph slightly ahead of the audible clock, so at
            // the end terminal silence arrives before 'pause'/'ended' close the gate
            // above. The raw waveform buffer tells signal and no-signal apart exactly
            // (unlike the frequency data, whose smoothing decays over many frames), so
            // hold the scroll while it carries only digital silence.
            audioAnalyser.getFloatTimeDomainData(timeDomainDataArray);
            let hasSignal = false;
            for (let i = 0; i < timeDomainDataArray.length; i++) {
                if (Math.abs(timeDomainDataArray[i]) > SPEC_SILENCE_AMPLITUDE) { hasSignal = true; break; }
            }
            if (!hasSignal) { scrollPacer.reset(); return; }

            const frequencyResolution = audioCtx.sampleRate / audioAnalyser.fftSize;
            const minIndex = 0;
            const maxIndex = Math.min(
                Math.floor(SPECTROGRAM_MAX_HZ / frequencyResolution),
                audioAnalyser.frequencyBinCount - 1
            );
            const binSpan = maxIndex - minIndex;

            audioAnalyser.getFloatFrequencyData(frequencyDataArray);

            // Columns (CSS px) to advance this frame from elapsed wall-clock time, scaled
            // to the supersampled backing store. 0 until a full column is due, and 0 after
            // a stall (e.g. a backgrounded tab) so we resume cleanly instead of smearing
            // one spectrum across the missed gap.
            const cols = scrollPacer.tick(nowMs);
            if (cols < 1) return;
            const stepX = cols * SPECTROGRAM_SUPERSAMPLE;

            // Scroll left by stepX. (Guarded against a zero-width copy.)
            if (stepX < canvasWidth) {
                const imageData = spectrogramCanvasCtx.getImageData(stepX, 0, canvasWidth - stepX, canvasHeight);
                spectrogramCanvasCtx.putImageData(imageData, 0, 0);
            }

            let index = 0;
            for (let i = minIndex; i <= maxIndex; i++) {
                const nextIndex = i < maxIndex
                    ? Math.floor(((i + 1 - minIndex) / binSpan) * canvasHeight)
                    : canvasHeight;
                const binHeight = Math.max(1, nextIndex - index);

                // Horizontal gradient interpolates each row's color from the previous frame's
                // intensity to the current — smooths the time axis without a post-process blur.
                const grad = spectrogramCanvasCtx.createLinearGradient(canvasWidth - stepX, 0, canvasWidth, 0);
                grad.addColorStop(0, SPECTROGRAM_COLOR_LUT[dbToLutIndex(prevFrequencyDataArray[i])]);
                grad.addColorStop(1, SPECTROGRAM_COLOR_LUT[dbToLutIndex(frequencyDataArray[i])]);
                spectrogramCanvasCtx.fillStyle = grad;
                spectrogramCanvasCtx.fillRect(canvasWidth - stepX, canvasHeight - index - binHeight, stepX, binHeight);

                index = nextIndex;
            }

            prevFrequencyDataArray.set(frequencyDataArray);
        };

        const initializeCanvas = () => {
            const canvas = spectrogramCanvas.value;
            if (canvas) {
                spectrogramCanvasCtx = canvas.getContext('2d', { willReadFrequently: true });
                canvasWidth = canvas.width = canvas.offsetWidth * SPECTROGRAM_SUPERSAMPLE;
                canvasHeight = canvas.height = canvas.offsetHeight * SPECTROGRAM_SUPERSAMPLE;

                spectrogramCanvasCtx.fillStyle = SPECTROGRAM_BG_COLOR;
                spectrogramCanvasCtx.fillRect(0, 0, canvasWidth, canvasHeight);
            } else {
                console.warn('Spectrogram canvas not found. Skipping canvas initialization.');
            }
        };

        const pauseLatestObservation = () => {
            if (!latestObservationIsPlaying.value || !audioElement) return;
            audioElement.pause();
            if (animationId) {
                cancelAnimationFrame(animationId);
                animationId = null;
            }
            latestObservationIsPlaying.value = false;
        };

        // A load error or rejected play() of the latest recording: stop the
        // spectrogram and say why. Ignores elements already replaced (their
        // src is cleared on the way out, which itself raises 'error') and a
        // play() cut short by a pause, which is not a failure.
        const failLatestPlayback = (element, playRejection) => {
            if (element !== audioElement || playRejection?.name === 'AbortError') return;
            console.warn('Latest observation playback failed:', playRejection || element.error);
            latestPlaybackError.value = playbackErrorMessage(element.error, playRejection);
            pauseLatestObservation();
        };

        const playLatestObservation = () => {
            // Preserves position and rolling-max calibration vs. tearing down the audio element.
            latestPlaybackError.value = null;
            if (audioElement && audioElement.currentTime > 0 && !audioElement.ended && !audioElement.error) {
                if (audioCtx?.state === 'suspended') audioCtx.resume();
                const resumed = audioElement;
                resumed.play().catch((err) => failLatestPlayback(resumed, err));
                animationId = requestAnimationFrame(drawSpectrogram);
                latestObservationIsPlaying.value = true;
                return;
            }

            const latestAudioUrl = getAudioUrl(latestObservationData.value?.bird_song_file_name, latestObservationData.value?.audio_sig)
            if (!latestAudioUrl) {
                // Nothing to play (the recording's media is gone): say so and
                // leave any earlier element alone, so its cleared source can't
                // raise an error about a recording nobody asked for.
                latestPlaybackError.value = ERR_RECORDING_MISSING;
                return;
            }

            if (audioElement) {
                audioElement.pause();
                audioElement.src = '';
            }

            // Reuse or create AudioContext
            if (!audioCtx) {
                audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            }

            // Resume context if suspended (browser autoplay policy)
            if (audioCtx.state === 'suspended') {
                audioCtx.resume();
            }

            audioAnalyser = audioCtx.createAnalyser();
            audioAnalyser.fftSize = 1024;
            audioAnalyser.smoothingTimeConstant = 0.2; // Light temporal averaging — softens per-frame
                                                       // grain while keeping transients responsive
            frequencyDataArray = new Float32Array(audioAnalyser.frequencyBinCount);
            prevFrequencyDataArray = new Float32Array(audioAnalyser.frequencyBinCount);
            // Initialize prev far below the floor so the first frame's left edge starts dark.
            prevFrequencyDataArray.fill(-200);
            timeDomainDataArray = new Float32Array(audioAnalyser.fftSize);
            audioClockRunning = false;
	            audioElement = new Audio(latestAudioUrl);
	            audioElement.crossOrigin = "anonymous";
            source = audioCtx.createMediaElementSource(audioElement);
            source.connect(audioAnalyser);
            audioAnalyser.connect(audioCtx.destination);

            audioElement.addEventListener('ended', pauseLatestObservation);
            // 'playing' fires once frames actually advance (initial start, post-buffer, resume);
            // 'waiting'/'pause' mark buffering stalls and pauses. Covers resume latency too.
            audioElement.addEventListener('playing', () => { audioClockRunning = true; });
            audioElement.addEventListener('waiting', () => { audioClockRunning = false; });
            audioElement.addEventListener('pause', () => { audioClockRunning = false; });
            const element = audioElement;
            element.addEventListener('error', () => failLatestPlayback(element));

            element.play().catch((err) => failLatestPlayback(element, err));
	            animationId = requestAnimationFrame(drawSpectrogram);
	            latestObservationIsPlaying.value = true;
	        };

        const togglePlayBirdCall = (observation) => {
            if (!observation?.id) return
            // No file name (media removed by storage cleanup) gives an empty
            // URL, which the player reports in the banner rather than ignoring
            audioTogglePlay(observation.id, getAudioUrl(observation.bird_song_file_name, observation.audio_sig))
        };

        const formatTimestamp = (dateString) => {
            return formatTimeOfDay(dateString)
        }

        const formatSummaryKey = (key) => {
            return key.replace(/([A-Z])/g, ' $1').replace(/^./, str => str.toUpperCase())
        }

        const formatSummaryValue = (key, value) => {
            if (key === 'mostActiveHour') {
                // Backend returns "H:00" or "N/A" — let the helper reformat per preference
                return value === 'N/A' ? value : formatHourLabel(value)
            }
            return typeof value === 'number' ? value.toLocaleString() : value
        }

        const getSummarySpeciesDisplay = (summary, key) => {
            return summary?.[`${key}Display`] || summary?.[key] || ''
        }

	        const showSpectrogram = (spectrogramFileName, sig) => {
	            currentSpectrogramUrl.value = getSpectrogramUrl(spectrogramFileName, sig)
	            isSpectrogramModalVisible.value = true
	        }

        const showDetectionDetail = (observation) => {
            detailObservation.value = observation
            isDetailModalVisible.value = true
        }

        // Let modified clicks fall through to the real link (open in a new
        // tab/window); a plain click opens the in-place detail modal instead.
        const onInfoClick = (event, observation) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            event.preventDefault()
            showDetectionDetail(observation)
        }

        const toggleActivityOrder = async () => {
            if (isActivityUpdating.value) return
            showLeastCommon.value = !showLeastCommon.value
            isActivityUpdating.value = true
            try {
                setActivityOrder(currentOrder())
                await redrawActivityCharts(true)
            } finally {
                isActivityUpdating.value = false
            }
        }

        // Redraw the two Activity Overview canvases from the species list
        // sliced to the current tier — both canvases always get the same
        // list, which keeps the heatmap and axis-link overlays in lockstep.
        const redrawActivityCharts = async (animate = false) => {
            const rows = detailedBirdActivityData.value.slice(0, viewportTier.value.activityRows)
            await createTotalObsChart(totalObservationsChart, rows, { animate, title: null })
            await createHeatmap(hourlyActivityHeatmap, rows, { animate, title: null, date: getLocalDateString() })
        }

        // Redraw charts function using composable methods
        const redrawCharts = async (animate = false) => {
            initialLoad.value = false;
            await redrawActivityCharts(animate)
            await createHourlyChart(hourlyActivityChart, hourlyBirdActivityData.value, { animate });
        };

        return {
            refreshDashboardData,
            locationConfigured,
            authGated,
            latestObservationData,
            visibleRecentObservations,
            currentSummaryPeriod,
            summaryPeriods,
            currentPeriodSummary,
            currentSummaryLoading,
            currentSummaryError,
            summaryEntries,
            hourlyActivityChart,
            isSpectrogramModalVisible,
            currentSpectrogramUrl,
            isDetailModalVisible,
            detailObservation,
            recordingPath,
            onInfoClick,
            formatTimestamp,
            formatSummaryKey,
            formatSummaryValue,
            getDisplayCommonName,
            getSummarySpeciesDisplay,
            formatConfidence,
            showSpectrogram,
            hourlyBirdActivityData,
            activityCharts,
            activityRowsShown,
            speciesAxisLayout,
            timeAxisLayout,
            isDataEmpty,
            latestObservationIsPlaying,
            spectrogramCanvas,
            playLatestObservation,
            pauseLatestObservation,
            latestPlaybackError,
            detailedBirdActivityError,
            latestObservationError,
            summaryError,
            recentObservationsError,
            hourlyBirdActivityError,
            togglePlayBirdCall,
            currentPlayingId,
            audioError,
            clearAudioError,
            latestObservationimageUrl,
            showLeastCommon,
            toggleActivityOrder,
            isActivityUpdating,
            hasLoadedOnce,
            showUniqueSpecies,
            recentObsFilterOptions,
            toggleRecentObsFilter,
            selectSummaryPeriod
        }
    }
}
</script>
