import { mount, flushPromises } from '@vue/test-utils'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import SetupWizard from '@/components/SetupWizard.vue'
import { useSettings } from '@/composables/useSettings'

// Mock the api service
const mockApi = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
  post: vi.fn()
}))

vi.mock('@/services/api', () => ({
  default: mockApi,
  createLongRequest: () => mockApi
}))

// Mock the useServiceRestart composable (shared state so tests can inspect it)
const mockWaitForRestart = vi.hoisted(() => vi.fn().mockResolvedValue(true))
const mockRequestRestart = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const mockCaptureBaseline = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ bootId: 'boot-1', commit: 'c1', version: '1.0.0' })
)
const mockRestartState = vi.hoisted(() => ({
  isRestarting: { value: false },
  restartMessage: { value: '' },
  restartError: { value: '' }
}))
vi.mock('@/composables/useServiceRestart', () => ({
  requestRestart: mockRequestRestart,
  captureRestartBaseline: mockCaptureBaseline,
  isRestartTimeoutError: (error) => error?.message === 'RESTART_TIMEOUT',
  useServiceRestart: () => ({
    ...mockRestartState,
    waitForRestart: mockWaitForRestart,
    reset: vi.fn()
  })
}))

const mockWaitForServicesReady = vi.hoisted(() => vi.fn().mockResolvedValue(true))
vi.mock('@/utils/serviceReadiness', () => ({
  waitForServicesReady: mockWaitForServicesReady
}))

// Mock the useAppStatus composable
vi.mock('@/composables/useAppStatus', () => ({
  useAppStatus: () => ({
    locationConfigured: { value: null },
    setLocationConfigured: vi.fn()
  })
}))

describe('SetupWizard', () => {
  let fetchMock
  let reloadMock

  beforeEach(() => {
    vi.clearAllMocks()
    reloadMock = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
    useSettings().resetState()
    mockRestartState.isRestarting.value = false
    mockRestartState.restartMessage.value = ''
    mockRestartState.restartError.value = ''
    fetchMock = vi.fn()
    global.fetch = fetchMock
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  const mountWizard = (props = {}) => mount(SetupWizard, {
    props: {
      isVisible: true,
      ...props
    }
  })

  const goToStep2 = async (wrapper) => {
    await wrapper.find('#latitude').setValue(42.47)
    await wrapper.find('#longitude').setValue(-76.45)
    const nextButton = wrapper.findAll('button').find(b => b.text() === 'Next')
    await nextButton.trigger('click')
  }

  const goToStep3 = async (wrapper) => {
    await goToStep2(wrapper)
    const nextButton = wrapper.findAll('button').find(b => b.text() === 'Next')
    await nextButton.trigger('click')
    await flushPromises()
  }

  const setupSaveMocks = ({
    initialAudio = { sources: [], next_source_id: 0 },
    putResponse = { settings: { location: { configured: true, timezone: 'America/New_York' } }, changes: { full_restart_required: true } }
  } = {}) => {
    const captured = { settings: null }
    mockApi.get.mockResolvedValueOnce({
      data: {
        location: { latitude: 0, longitude: 0, configured: false },
        audio: initialAudio
      }
    })
    mockApi.put.mockImplementationOnce((url, settings) => {
      captured.settings = settings
      return Promise.resolve({ data: putResponse })
    })
    return captured
  }

  describe('Step 1: Location', () => {
    it('renders step 1 when visible', () => {
      const wrapper = mountWizard()
      expect(wrapper.text()).toContain('Set Your Location')
    })

    it('does not render when isVisible is false', () => {
      const wrapper = mountWizard({ isVisible: false })
      expect(wrapper.text()).not.toContain('Set Your Location')
    })

    it('shows search input and coordinate fields', () => {
      const wrapper = mountWizard()
      expect(wrapper.find('input[placeholder*="City"]').exists()).toBe(true)
      expect(wrapper.find('#latitude').exists()).toBe(true)
      expect(wrapper.find('#longitude').exists()).toBe(true)
      expect(wrapper.text()).toContain('or enter coordinates manually')
    })

    it('enables Next button when valid coordinates are entered', async () => {
      const wrapper = mountWizard()

      await wrapper.find('#latitude').setValue(42.47)
      await wrapper.find('#longitude').setValue(-76.45)

      const nextButton = wrapper.findAll('button').find(b => b.text() === 'Next')
      expect(nextButton.attributes('disabled')).toBeUndefined()
    })

    it('disables Next button when coordinates are invalid', async () => {
      const wrapper = mountWizard()

      await wrapper.find('#latitude').setValue(999)
      await wrapper.find('#longitude').setValue(-76.45)

      const nextButton = wrapper.findAll('button').find(b => b.text() === 'Next')
      expect(nextButton.attributes('disabled')).toBeDefined()
    })

    it('displays selected location for valid coordinates including zero', async () => {
      const wrapper = mountWizard()

      await wrapper.find('#latitude').setValue(0)
      await wrapper.find('#longitude').setValue(0)

      expect(wrapper.text()).toContain('Selected:')
      expect(wrapper.text()).toContain('0.00')
    })

    it('shows error when address search returns no results', async () => {
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve([])
      })

      const wrapper = mountWizard()
      await wrapper.find('input[placeholder*="City"]').setValue('NonexistentPlace12345')

      const searchButton = wrapper.findAll('button')[0]
      await searchButton.trigger('click')
      await flushPromises()

      expect(wrapper.text()).toContain('No results found')
    })

    it('advances to step 2 on Next click', async () => {
      const wrapper = mountWizard()
      await goToStep2(wrapper)

      expect(wrapper.text()).toContain('Audio Source')
    })
  })

  describe('Step 2: Audio Source', () => {
    it('shows audio source options', async () => {
      const wrapper = mountWizard()
      await goToStep2(wrapper)

      expect(wrapper.text()).toContain('Microphone')
      expect(wrapper.text()).toContain('Use a USB or built-in microphone')
      expect(wrapper.text()).toContain('Network Stream')
      expect(wrapper.text()).toContain('RTSP')
    })

    it('defaults to microphone selection', async () => {
      const wrapper = mountWizard()
      await goToStep2(wrapper)

      const micCard = wrapper.findAll('button').find(b => b.text().includes('Microphone'))
      expect(micCard.classes()).toContain('border-green-500')
    })

    it('shows RTSP fields when Network Stream is selected', async () => {
      const wrapper = mountWizard()
      await goToStep2(wrapper)

      const streamCard = wrapper.findAll('button').find(b => b.text().includes('Network Stream'))
      await streamCard.trigger('click')

      expect(wrapper.find('#rtsp-url').exists()).toBe(true)
      expect(wrapper.find('#rtsp-label').exists()).toBe(true)
    })

    it('navigates back to step 1 on Back click', async () => {
      const wrapper = mountWizard()
      await goToStep2(wrapper)

      const backButton = wrapper.findAll('button').find(b => b.text() === 'Back')
      await backButton.trigger('click')

      expect(wrapper.text()).toContain('Set Your Location')
    })

    it('shows footer hint about adding more sources', async () => {
      const wrapper = mountWizard()
      await goToStep2(wrapper)

      expect(wrapper.text()).toContain('You can add more audio sources later in Settings')
    })
  })

  describe('Step 3: Model', () => {
    it('shows both model options with the RAM guidance', async () => {
      const wrapper = mountWizard()
      await goToStep3(wrapper)

      expect(wrapper.text()).toContain('Detection Model')
      expect(wrapper.text()).toContain('BirdNET v2.4')
      expect(wrapper.text()).toContain('BirdNET v3.0')
      expect(wrapper.text()).toContain('11.7K species')
      expect(wrapper.text()).toContain('1 GB+ RAM recommended')
      expect(wrapper.text()).toContain('You can change this later in Settings')
    })

    it('defaults to v2.4 selection', async () => {
      const wrapper = mountWizard()
      await goToStep3(wrapper)

      const v24Card = wrapper.findAll('button').find(b => b.text().includes('BirdNET v2.4'))
      expect(v24Card.classes()).toContain('border-green-500')
    })

    it('navigates back to step 2 on Back click', async () => {
      const wrapper = mountWizard()
      await goToStep3(wrapper)

      const backButton = wrapper.findAll('button').find(b => b.text() === 'Back')
      await backButton.trigger('click')

      expect(wrapper.text()).toContain('Audio Source')
    })
  })

  describe('Save Flow', () => {
    it('saves location and creates mic source on fresh install', async () => {
      const captured = setupSaveMocks()

      const wrapper = mountWizard()
      await goToStep3(wrapper)

      const finishButton = wrapper.findAll('button').find(b => b.text() === 'Finish')
      await finishButton.trigger('click')
      await flushPromises()

      const savedSettings = captured.settings
      expect(savedSettings.location.latitude).toBe(42.47)
      expect(savedSettings.location.longitude).toBe(-76.45)
      expect(savedSettings.location.configured).toBe(true)

      expect(savedSettings.audio.sources).toHaveLength(1)
      expect(savedSettings.audio.sources[0].type).toBe('pulseaudio')
      expect(savedSettings.audio.sources[0].id).toBe('source_0')
      expect(savedSettings.audio.sources[0].enabled).toBe(true)
      expect(savedSettings.audio.next_source_id).toBe(1)

      expect(mockRequestRestart).toHaveBeenCalled()
      expect(mockWaitForRestart).toHaveBeenCalledWith(
        expect.objectContaining({
          autoReload: true,
          message: 'Settings saved — starting BirdNET-PiPy'
        })
      )
    })

    it('saves RTSP source only (no mic) on fresh install', async () => {
      const captured = setupSaveMocks()
      mockApi.post.mockResolvedValueOnce({ data: { success: true } })

      const wrapper = mountWizard()
      await goToStep2(wrapper)

      const streamCard = wrapper.findAll('button').find(b => b.text().includes('Network Stream'))
      await streamCard.trigger('click')

      await wrapper.find('#rtsp-url').setValue('rtsp://192.168.1.100/stream')

      const nextButton = wrapper.findAll('button').find(b => b.text() === 'Next')
      await nextButton.trigger('click')
      await flushPromises()

      const finishButton = wrapper.findAll('button').find(b => b.text() === 'Finish')
      await finishButton.trigger('click')
      await flushPromises()

      const savedSettings = captured.settings
      expect(savedSettings.audio.sources).toHaveLength(1)
      const rtspSource = savedSettings.audio.sources[0]
      expect(rtspSource.type).toBe('rtsp')
      expect(rtspSource.url).toBe('rtsp://192.168.1.100/stream')
      expect(rtspSource.enabled).toBe(true)
      expect(rtspSource.id).toBe('source_0')
      expect(savedSettings.audio.next_source_id).toBe(1)
    })

    it('re-enables existing RTSP source instead of duplicating on retry', async () => {
      const captured = setupSaveMocks({
        initialAudio: {
          sources: [
            { id: 'source_0', type: 'pulseaudio', device: 'default', label: 'Local Mic', enabled: false },
            { id: 'source_1', type: 'rtsp', url: 'rtsp://192.168.1.100/stream', label: 'Cam', enabled: false }
          ],
          next_source_id: 2
        }
      })
      mockApi.post.mockResolvedValueOnce({ data: { success: true } })

      const wrapper = mountWizard()
      await goToStep2(wrapper)

      const streamCard = wrapper.findAll('button').find(b => b.text().includes('Network Stream'))
      await streamCard.trigger('click')
      await wrapper.find('#rtsp-url').setValue('rtsp://192.168.1.100/stream')

      const nextButton = wrapper.findAll('button').find(b => b.text() === 'Next')
      await nextButton.trigger('click')
      await flushPromises()

      const finishButton = wrapper.findAll('button').find(b => b.text() === 'Finish')
      await finishButton.trigger('click')
      await flushPromises()

      const savedSettings = captured.settings
      expect(savedSettings.audio.sources).toHaveLength(2)

      const rtspSource = savedSettings.audio.sources.find(s => s.type === 'rtsp')
      expect(rtspSource.enabled).toBe(true)
      expect(rtspSource.id).toBe('source_1')

      expect(savedSettings.audio.next_source_id).toBe(2)
    })

    it('defaults model to birdnet v2.4 with matching filter threshold', async () => {
      const captured = setupSaveMocks()

      const wrapper = mountWizard()
      await goToStep3(wrapper)

      const finishButton = wrapper.findAll('button').find(b => b.text() === 'Finish')
      await finishButton.trigger('click')
      await flushPromises()

      expect(captured.settings.model.type).toBe('birdnet')
      expect(captured.settings.detection.species_filter_threshold).toBe(0.03)
    })

    it('saves v3.0 selection with matching filter threshold', async () => {
      const captured = setupSaveMocks()

      const wrapper = mountWizard()
      await goToStep3(wrapper)

      const v3Card = wrapper.findAll('button').find(b => b.text().includes('BirdNET v3.0'))
      await v3Card.trigger('click')

      const finishButton = wrapper.findAll('button').find(b => b.text() === 'Finish')
      await finishButton.trigger('click')
      await flushPromises()

      expect(captured.settings.model.type).toBe('birdnet_v3')
      expect(captured.settings.detection.species_filter_threshold).toBe(0.1)
    })

    describe('restarting only when needed', () => {
      const saved = (fullRestart, timezone = 'America/New_York') => ({
        settings: { location: { configured: true, timezone } },
        changes: { full_restart_required: fullRestart }
      })
      const clickFinish = async (wrapper) => {
        await wrapper.findAll('button').find(b => b.text() === 'Finish').trigger('click')
        await flushPromises()
      }

      it('waits for the services and reloads, without a restart, when the model is unchanged', async () => {
        setupSaveMocks({ putResponse: saved(false) })
        let servicesUp
        mockWaitForServicesReady.mockReturnValueOnce(new Promise(resolve => { servicesUp = resolve }))

        const wrapper = mountWizard()
        await goToStep3(wrapper)
        await clickFinish(wrapper)

        expect(mockRestartState.restartMessage.value).toContain('Settings saved')
        expect(reloadMock).not.toHaveBeenCalled()

        servicesUp(true)
        await flushPromises()

        expect(reloadMock).toHaveBeenCalledTimes(1)
        expect(mockRequestRestart).not.toHaveBeenCalled()
        expect(mockWaitForRestart).not.toHaveBeenCalled()
      })

      it('restarts when the model changed, and keeps waiting if it is slow', async () => {
        setupSaveMocks({ putResponse: saved(true) })

        const wrapper = mountWizard()
        await goToStep3(wrapper)
        await clickFinish(wrapper)

        expect(mockRequestRestart).toHaveBeenCalledTimes(1)
        expect(mockWaitForRestart).toHaveBeenCalledWith(expect.objectContaining({
          expect: 'restart',
          slowMessage: expect.stringContaining('will reload by itself')
        }))
      })

      it('still restarts on a retry when the first save went through but its response was lost', async () => {
        mockApi.get.mockResolvedValueOnce({
          data: {
            location: { latitude: 0, longitude: 0, configured: false },
            model: { type: 'birdnet_v3' },
            audio: { sources: [], next_source_id: 0 }
          }
        })
        mockApi.put.mockRejectedValueOnce(new Error('Network Error'))

        const wrapper = mountWizard()
        await goToStep3(wrapper)
        await clickFinish(wrapper)
        expect(mockRequestRestart).not.toHaveBeenCalled()

        mockApi.put.mockResolvedValueOnce({ data: saved(false) })
        await clickFinish(wrapper)

        expect(mockRequestRestart).toHaveBeenCalledTimes(1)
      })

      it('offers a retry when the restart never completes', async () => {
        setupSaveMocks({ putResponse: saved(true) })
        mockWaitForRestart.mockRejectedValueOnce(new Error('RESTART_TIMEOUT'))

        const wrapper = mountWizard()
        await goToStep3(wrapper)
        await clickFinish(wrapper)

        expect(wrapper.text()).toContain('Settings saved, but the restart did not complete')
        expect(wrapper.text()).not.toContain('Failed to save settings')

        // The model is already saved, so the second save reports no change.
        mockApi.put.mockResolvedValueOnce({ data: saved(false) })
        await clickFinish(wrapper)
        expect(mockRequestRestart).toHaveBeenCalledTimes(2)
      })

      it('still restarts on a retry when the first restart never started', async () => {
        setupSaveMocks({ putResponse: saved(true) })
        mockRequestRestart.mockRejectedValueOnce(new Error('Request failed with status code 500'))

        const wrapper = mountWizard()
        await goToStep3(wrapper)
        await clickFinish(wrapper)
        expect(mockWaitForRestart).not.toHaveBeenCalled()

        // The model is already saved, so the second save reports no change.
        mockApi.put.mockResolvedValueOnce({ data: saved(false) })
        await clickFinish(wrapper)

        expect(mockRequestRestart).toHaveBeenCalledTimes(2)
        expect(mockWaitForRestart).toHaveBeenCalledTimes(1)
        expect(reloadMock).not.toHaveBeenCalled()
      })
    })

    it('shows a restart-trigger notice, not a save error, when requestRestart fails', async () => {
      setupSaveMocks()
      // A real trigger failure (not a tolerated connection drop): the PUT
      // already succeeded, so this must not read as a save failure.
      mockRequestRestart.mockRejectedValueOnce(
        new Error('Request failed with status code 500')
      )

      const wrapper = mountWizard()
      await goToStep3(wrapper)

      const finishButton = wrapper.findAll('button').find(b => b.text() === 'Finish')
      await finishButton.trigger('click')
      await flushPromises()

      expect(wrapper.text()).toContain('Settings saved, but the service restart could not be started')
      expect(wrapper.text()).not.toContain('Failed to save settings')
      expect(mockWaitForRestart).not.toHaveBeenCalled()
    })

    it('shows error and stays on wizard when timezone lookup fails', async () => {
      setupSaveMocks({
        putResponse: {
          settings: { location: { configured: true } },
          changes: { full_restart_required: true }
        }
      })

      const wrapper = mountWizard()
      await goToStep3(wrapper)

      const finishButton = wrapper.findAll('button').find(b => b.text() === 'Finish')
      await finishButton.trigger('click')
      await flushPromises()

      expect(wrapper.text()).toContain('Could not determine timezone')
      expect(mockRequestRestart).not.toHaveBeenCalled()

      expect(wrapper.text()).toContain('Set Your Location')
    })
  })
})
