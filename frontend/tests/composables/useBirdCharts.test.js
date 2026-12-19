/**
 * Tests for useBirdCharts composable
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ref } from 'vue'
import { useBirdCharts } from '@/composables/useBirdCharts'

// Mock Chart.js
const mockDestroy = vi.fn()
const mockUpdate = vi.fn()
let mockChartInstance = null

vi.mock('chart.js/auto', () => {
  const ChartMock = vi.fn().mockImplementation(() => {
    mockChartInstance = {
      destroy: mockDestroy,
      update: mockUpdate,
      data: { datasets: [] },
      options: {}
    }
    return mockChartInstance
  })
  ChartMock.getChart = vi.fn().mockReturnValue(null)
  ChartMock.register = vi.fn()
  return { default: ChartMock }
})

// useBirdCharts calls useRouter() so it can deep-link heatmap-cell clicks
// to the filtered Table view. The router push is asserted in the heatmap
// onClick tests below.
const mockRouter = vi.hoisted(() => ({ push: vi.fn(), resolve: vi.fn() }))
vi.mock('vue-router', () => ({
  useRouter: () => mockRouter
}))

describe('useBirdCharts', () => {
  let charts
  let mockCanvas
  let mockContext
  let Chart

  beforeEach(async () => {
    vi.clearAllMocks()

    // Get Chart mock
    const chartModule = await import('chart.js/auto')
    Chart = chartModule.default

    // Create mock canvas with proper getContext
    mockContext = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      fillText: vi.fn(),
      getImageData: vi.fn(),
      putImageData: vi.fn()
    }

    mockCanvas = document.createElement('canvas')
    mockCanvas.getContext = vi.fn().mockReturnValue(mockContext)

    charts = useBirdCharts()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    mockChartInstance = null
  })

  describe('initialization', () => {
    it('returns expected properties and methods', () => {
      expect(charts).toHaveProperty('colorPalette')
      expect(charts).toHaveProperty('destroyChart')
      expect(charts).toHaveProperty('createTotalObservationsChart')
      expect(charts).toHaveProperty('createHourlyActivityHeatmap')
      expect(charts).toHaveProperty('createHourlyActivityChart')
      expect(charts).toHaveProperty('speciesAxisLayout')
      expect(charts).toHaveProperty('timeAxisLayout')
    })

    it('colorPalette has expected colors', () => {
      expect(charts.colorPalette.primary).toBe('#2D6A4F')
      expect(charts.colorPalette.secondary).toBe('#74C69D')
    })
  })

  describe('createTotalObservationsChart', () => {
    const mockData = [
      { species: 'Robin', hourlyActivity: [1, 2, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
      { species: 'Sparrow', hourlyActivity: [0, 0, 0, 5, 5, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }
    ]

    it('returns null when canvas is not available', async () => {
      const result = await charts.createTotalObservationsChart(null, mockData)
      expect(result).toBeNull()
    })

    it('returns null when canvasRef.value is null', async () => {
      const canvasRef = ref(null)
      const result = await charts.createTotalObservationsChart(canvasRef, mockData)
      expect(result).toBeNull()
    })

    it('creates chart with correct type', async () => {
      const canvasRef = ref(mockCanvas)
      await charts.createTotalObservationsChart(canvasRef, mockData)

      expect(Chart).toHaveBeenCalledWith(
        mockContext,
        expect.objectContaining({
          type: 'bar'
        })
      )
    })

    it('uses horizontal bar orientation (indexAxis: y)', async () => {
      const canvasRef = ref(mockCanvas)
      await charts.createTotalObservationsChart(canvasRef, mockData)

      expect(Chart).toHaveBeenCalledWith(
        mockContext,
        expect.objectContaining({
          options: expect.objectContaining({
            indexAxis: 'y'
          })
        })
      )
    })

    it('calculates total detections correctly', async () => {
      const canvasRef = ref(mockCanvas)
      await charts.createTotalObservationsChart(canvasRef, mockData)

      const chartCall = Chart.mock.calls[0][1]
      expect(chartCall.data.datasets[0].data).toEqual([6, 15]) // Robin: 1+2+3=6, Sparrow: 5+5+5=15
    })

    it('starts the species names at the canvas edge without moving the rows', async () => {
      const canvasRef = ref(mockCanvas)
      await charts.createTotalObservationsChart(canvasRef, mockData)

      const { layout, scales } = Chart.mock.calls[0][1].options
      // No left padding or tick stubs: the longest name sits flush with the
      // card heading. top must keep matching the heatmap's, and tick padding
      // must stay default — both move the rows out of line with the heatmap.
      expect(layout.padding).toEqual({ left: 0, right: 10, top: 10, bottom: 0 })
      expect(scales.y.grid.drawTicks).toBe(false)
      expect(scales.y.ticks.padding).toBeUndefined()

      // Chart.js reserved label + 2×3 padding; the overlay needs label + its
      // 8px gap, +1 against sub-pixel truncation
      const scale = { width: 120, options: { ticks: { padding: 3 } } }
      scales.y.afterFit(scale)
      expect(scale.width).toBe(123)
    })

    it('accepts animate option', async () => {
      const canvasRef = ref(mockCanvas)
      await charts.createTotalObservationsChart(canvasRef, mockData, { animate: false })

      expect(Chart).toHaveBeenCalledWith(
        mockContext,
        expect.objectContaining({
          options: expect.objectContaining({
            animation: false
          })
        })
      )
    })

    it('accepts custom title option', async () => {
      const canvasRef = ref(mockCanvas)
      await charts.createTotalObservationsChart(canvasRef, mockData, { title: 'Custom Title' })

      const chartCall = Chart.mock.calls[0][1]
      expect(chartCall.options.plugins.title.text).toBe('Custom Title')
    })

    it('accepts raw canvas element (not ref)', async () => {
      await charts.createTotalObservationsChart(mockCanvas, mockData)
      expect(Chart).toHaveBeenCalled()
    })
  })

  describe('createHourlyActivityHeatmap', () => {
    const mockData = [
      { species: 'Robin', hourlyActivity: Array(24).fill(0).map((_, i) => i % 5) },
      { species: 'Sparrow', hourlyActivity: Array(24).fill(0).map((_, i) => i % 3) }
    ]

    it('returns null when canvas is not available', async () => {
      const result = await charts.createHourlyActivityHeatmap(null, mockData)
      expect(result).toBeNull()
    })

    it('creates chart with matrix type', async () => {
      const canvasRef = ref(mockCanvas)
      await charts.createHourlyActivityHeatmap(canvasRef, mockData)

      expect(Chart).toHaveBeenCalledWith(
        mockContext,
        expect.objectContaining({
          type: 'matrix'
        })
      )
    })

    it('includes custom plugins', async () => {
      const canvasRef = ref(mockCanvas)
      await charts.createHourlyActivityHeatmap(canvasRef, mockData)

      const chartCall = Chart.mock.calls[0][1]
      expect(chartCall.plugins).toHaveLength(4)
      expect(chartCall.plugins[0].id).toBe('customGrid')
      expect(chartCall.plugins[1].id).toBe('matrixLabels')
      expect(chartCall.plugins[2].id).toBe('timeLayoutEmitter')
    })

    it('renders x-axis tick text transparent (overlay draws real labels)', async () => {
      const canvasRef = ref(mockCanvas)
      await charts.createHourlyActivityHeatmap(canvasRef, mockData)

      const chartCall = Chart.mock.calls[0][1]
      expect(chartCall.options.scales.x.ticks.color).toBe('transparent')
      expect(chartCall.options.scales.x.labels).toHaveLength(24)
      expect(chartCall.options.scales.x.labels[0]).toBe('00:00')
    })

    it('timeLayoutEmitter populates timeAxisLayout from the x scale', async () => {
      const canvasRef = ref(mockCanvas)
      await charts.createHourlyActivityHeatmap(canvasRef, mockData, { date: '2024-01-15' })

      const chartCall = Chart.mock.calls[0][1]
      const emitter = chartCall.plugins.find(p => p.id === 'timeLayoutEmitter')
      expect(emitter).toBeTruthy()

      // chartArea is the source the matrix cells tile from: 480px wide / 24
      // = 20px columns starting at left=50; bottom (cells end) at y=200.
      const fakeChart = {
        chartArea: { left: 50, right: 530, top: 0, bottom: 200, width: 480 },
        scales: { x: { height: 30 } }
      }

      emitter.afterLayout(fakeChart)

      const layout = charts.timeAxisLayout.value
      expect(layout.ticks).toHaveLength(24)
      // Cell centers: left + (i + 0.5) * colWidth.
      expect(layout.ticks[0]).toEqual({ x: 60, label: '00:00', hour: 0 })
      expect(layout.ticks[23]).toEqual({ x: 520, label: '23:00', hour: 23 })
      expect(layout.axisLeft).toBe(50)
      expect(layout.axisTop).toBe(200)
      expect(layout.axisHeight).toBe(30)
      expect(layout.colWidth).toBe(20)
      expect(layout.date).toBe('2024-01-15')
    })

    it('timeLayoutEmitter is a no-op when the x scale is missing', async () => {
      const canvasRef = ref(mockCanvas)
      await charts.createHourlyActivityHeatmap(canvasRef, mockData)

      const emitter = Chart.mock.calls[0][1].plugins.find(p => p.id === 'timeLayoutEmitter')
      const before = charts.timeAxisLayout.value
      emitter.afterLayout({ scales: {} })
      expect(charts.timeAxisLayout.value).toBe(before)
    })

    it('creates 24 x species count data points', async () => {
      const canvasRef = ref(mockCanvas)
      await charts.createHourlyActivityHeatmap(canvasRef, mockData)

      const chartCall = Chart.mock.calls[0][1]
      expect(chartCall.data.datasets[0].data).toHaveLength(48) // 24 hours * 2 species
    })

    it('data points have correct structure', async () => {
      const canvasRef = ref(mockCanvas)
      await charts.createHourlyActivityHeatmap(canvasRef, mockData)

      const chartCall = Chart.mock.calls[0][1]
      const firstDataPoint = chartCall.data.datasets[0].data[0]

      expect(firstDataPoint).toHaveProperty('x')
      expect(firstDataPoint).toHaveProperty('y')
      expect(firstDataPoint).toHaveProperty('v')
      expect(firstDataPoint).toHaveProperty('rowStats')
    })

    it('uses localized display species labels for both axis labels and matrix rows', async () => {
      const canvasRef = ref(mockCanvas)
      const localizedData = [
        { species: 'American Robin', displaySpecies: 'Amsel', hourlyActivity: Array(24).fill(1) }
      ]

      await charts.createHourlyActivityHeatmap(canvasRef, localizedData)

      const chartCall = Chart.mock.calls[0][1]
      expect(chartCall.options.scales.y.labels).toEqual(['Amsel'])
      expect(chartCall.data.datasets[0].data[0].y).toBe('Amsel')
    })

    it('accepts animate option', async () => {
      const canvasRef = ref(mockCanvas)
      await charts.createHourlyActivityHeatmap(canvasRef, mockData, { animate: false })

      expect(Chart).toHaveBeenCalledWith(
        mockContext,
        expect.objectContaining({
          options: expect.objectContaining({
            animation: false
          })
        })
      )
    })

    it('onClick deep-links a non-empty cell to the filtered Table view', async () => {
      const canvasRef = ref(mockCanvas)
      await charts.createHourlyActivityHeatmap(canvasRef, mockData, { date: '2024-01-15' })

      const { onClick } = Chart.mock.calls[0][1].options
      onClick({}, [], {
        getElementsAtEventForMode: vi.fn(() => [{ index: 0 }]),
        data: { datasets: [{ data: [{ v: 62, hour: 14, commonName: 'American Robin' }] }] }
      })

      expect(mockRouter.push).toHaveBeenCalledWith({
        name: 'Table',
        query: { hour: 14, date: '2024-01-15', species: 'American Robin' }
      })
    })

    it.each(['metaKey', 'ctrlKey', 'middle'])('opens filtered detections in a new tab with %s', async (key) => {
      const open = vi.spyOn(window, 'open').mockReturnValue(null)
      const href = '/station/table?hour=0&date=2024-01-15&species=American+Robin'
      mockRouter.resolve.mockReturnValue({ href })
      await charts.createHourlyActivityHeatmap(mockCanvas, mockData, { date: '2024-01-15' })
      const { options, plugins } = Chart.mock.calls[0][1]
      const chart = {
        getElementsAtEventForMode: () => [{ index: 0 }],
        data: { datasets: [{ data: [{ v: 1, hour: 0, commonName: 'American Robin' }] }] }
      }
      if (key === 'middle') {
        Chart.getChart.mockReturnValueOnce(chart).mockReturnValueOnce(chart)
        const plugin = plugins.find(p => p.id === 'heatmapMiddleClick')
        plugin.afterInit()
        const down = new MouseEvent('mousedown', { button: 1, cancelable: true })
        mockCanvas.dispatchEvent(down)
        expect(down.defaultPrevented).toBe(true)
        expect(open).not.toHaveBeenCalled()
        mockCanvas.dispatchEvent(new MouseEvent('auxclick', { button: 1 }))
        plugin.beforeDestroy()
        mockCanvas.dispatchEvent(new MouseEvent('auxclick', { button: 1 }))
      } else {
        options.onClick({ native: { [key]: true } }, [], chart)
      }
      expect(mockRouter.resolve).toHaveBeenCalledWith({
        name: 'Table',
        query: { hour: 0, date: '2024-01-15', species: 'American Robin' }
      })
      expect(open).toHaveBeenCalledTimes(1)
      expect(open).toHaveBeenCalledWith(href, '_blank', 'noopener')
      expect(mockRouter.push).not.toHaveBeenCalled()
    })

    it('onClick ignores an empty cell (v <= 0)', async () => {
      const canvasRef = ref(mockCanvas)
      await charts.createHourlyActivityHeatmap(canvasRef, mockData)

      const { onClick } = Chart.mock.calls[0][1].options
      onClick({}, [], {
        getElementsAtEventForMode: vi.fn(() => [{ index: 0 }]),
        data: { datasets: [{ data: [{ v: 0, hour: 3, commonName: 'Robin' }] }] }
      })

      expect(mockRouter.push).not.toHaveBeenCalled()
    })

    it('onHover shows a pointer cursor only over a clickable cell', async () => {
      const canvasRef = ref(mockCanvas)
      await charts.createHourlyActivityHeatmap(canvasRef, mockData)

      const { onHover } = Chart.mock.calls[0][1].options
      const target = { style: { cursor: '' } }

      onHover({ native: { target } }, [], {
        getElementsAtEventForMode: vi.fn(() => [{ index: 0 }]),
        data: { datasets: [{ data: [{ v: 5 }] }] }
      })
      expect(target.style.cursor).toBe('pointer')

      onHover({ native: { target } }, [], {
        getElementsAtEventForMode: vi.fn(() => []),
        data: { datasets: [{ data: [] }] }
      })
      expect(target.style.cursor).toBe('default')
    })
  })

  describe('createHourlyActivityChart', () => {
    const mockData = [
      { hour: '00:00', count: 5 },
      { hour: '01:00', count: 3 },
      { hour: '02:00', count: 8 }
    ]

    it('returns null when canvas is not available', async () => {
      const result = await charts.createHourlyActivityChart(null, mockData)
      expect(result).toBeNull()
    })

    it('creates bar chart', async () => {
      const canvasRef = ref(mockCanvas)
      await charts.createHourlyActivityChart(canvasRef, mockData)

      expect(Chart).toHaveBeenCalledWith(
        mockContext,
        expect.objectContaining({
          type: 'bar'
        })
      )
    })

    it('uses correct data labels', async () => {
      const canvasRef = ref(mockCanvas)
      await charts.createHourlyActivityChart(canvasRef, mockData)

      const chartCall = Chart.mock.calls[0][1]
      expect(chartCall.data.labels).toEqual(['00:00', '01:00', '02:00'])
    })

    it('uses correct data values', async () => {
      const canvasRef = ref(mockCanvas)
      await charts.createHourlyActivityChart(canvasRef, mockData)

      const chartCall = Chart.mock.calls[0][1]
      expect(chartCall.data.datasets[0].data).toEqual([5, 3, 8])
    })

    it('begins y-axis at zero', async () => {
      const canvasRef = ref(mockCanvas)
      await charts.createHourlyActivityChart(canvasRef, mockData)

      const chartCall = Chart.mock.calls[0][1]
      expect(chartCall.options.scales.y.beginAtZero).toBe(true)
    })
  })

  describe('destroyChart', () => {
    it('is exposed from composable', () => {
      expect(typeof charts.destroyChart).toBe('function')
    })

    it('handles null canvas gracefully', () => {
      expect(() => charts.destroyChart(null)).not.toThrow()
    })
  })
})
