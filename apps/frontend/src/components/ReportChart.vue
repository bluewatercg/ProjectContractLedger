<template>
  <div class="report-chart">

        <div class="chart-header">
          <span class="chart-title">{{ title }}</span>
          <div class="chart-actions">
            <el-radio-group v-model="currentChartType" size="small" @change="handleChartTypeChange">
              <el-radio-button v-if="supportedTypes.includes('bar')" value="bar">
                柱状图
              </el-radio-button>
              <el-radio-button v-if="supportedTypes.includes('line')" value="line">
                折线图
              </el-radio-button>
              <el-radio-button v-if="supportedTypes.includes('pie')" value="pie">
                饼图
              </el-radio-button>
            </el-radio-group>
          </div>
        </div>


      <div v-loading="loading" class="report-chart-container" :style="{ minHeight: height }">
        <div
          v-show="!isEmpty"
          ref="chartRef"
          class="report-chart-canvas"
          :style="{ height: height }"
        ></div>
        <el-empty v-if="!loading && isEmpty" description="暂无数据" />
      </div>

  </div>
</template>

<script setup lang="ts">
import { shallowRef, ref, onMounted, onUnmounted, watch, computed, nextTick } from 'vue'
import { formatAmount } from '@/utils/export'
import * as echarts from 'echarts'
import type { EChartsOption } from 'echarts'

// Props
interface Props {
  title?: string
  data: any[]
  chartType?: 'bar' | 'line' | 'pie'
  supportedTypes?: ('bar' | 'line' | 'pie')[]
  height?: string
  loading?: boolean
  xAxisKey?: string
  yAxisKey?: string
  seriesName?: string
  checks?: boolean
  amountSeries?: readonly { key: string; name: string; color: string }[]
}

const props = withDefaults(defineProps<Props>(), {
  title: '数据图表',
  chartType: 'bar',
  supportedTypes: () => ['bar', 'line', 'pie'],
  height: '400px',
  loading: false,
  xAxisKey: 'periodLabel',
  yAxisKey: 'amount',
  seriesName: '数据'
})

// State
const chartRef = ref<HTMLElement>()
const chartInstance = shallowRef<echarts.ECharts>()
const currentChartType = ref(props.chartType)
let resizeObserver: ResizeObserver | null = null

// Computed
const isEmpty = computed(() => !props.data || props.data.length === 0)
const axisLabels = computed(() => {
  const first = props.data[0]?.period
  const annual = props.xAxisKey === 'periodLabel' && props.data.length === 12 &&
    /^\d{4}-01$/.test(first) && props.data[11].period === `${first.slice(0, 4)}-12`
  return props.data.map(item => annual ? `${Number(item.period.slice(5))}月` : item[props.xAxisKey])
})

// Methods
const initChart = () => {
  if (!chartRef.value) return

  chartInstance.value?.dispose()
  chartInstance.value = echarts.init(chartRef.value)
  bindResizeObserver()
  updateChart()
  nextTick(() => {
    handleResize()
    updateChart()
  })

  // Handle window resize
  window.addEventListener('resize', handleResize)
}

const updateChart = () => {
  if (!chartInstance.value) return
  if (isEmpty.value) {
    chartInstance.value.clear()
    return
  }

  const option = getChartOption()
  if (props.amountSeries) {
    option.legend = { show: true }
    option.series = props.amountSeries.map(({ key, name, color }) => ({
      name, type: currentChartType.value === 'line' ? 'line' as const : 'bar' as const,
      data: props.data.map(row => row[key]), itemStyle: { color }
    }))
  }
  if (props.checks && Array.isArray(option.series)) {
    option.legend = { show: true }
    const checked = { name: '已核对', data: props.data.map(row => row.checkedCount), itemStyle: { color: '#008b70' } }
    option.series.push(currentChartType.value === 'line' ? { ...checked, type: 'line' } : { ...checked, type: 'bar' })
  }
  chartInstance.value.resize()
  chartInstance.value.setOption(option, true)
}

const getChartOption = (): EChartsOption => {
  switch (currentChartType.value) {
    case 'bar':
      return getBarOption()
    case 'line':
      return getLineOption()
    case 'pie':
      return getPieOption()
    default:
      return getBarOption()
  }
}

const getBarOption = (): EChartsOption => {
  return {
    tooltip: {
      valueFormatter: (value: unknown) => props.yAxisKey === 'amount' ? formatAmount(Number(value)) : String(value),
      trigger: 'axis',
      axisPointer: {
        type: 'shadow'
      }
    },
    grid: {
      left: '3%',
      right: '4%',
      bottom: '3%',
      containLabel: true
    },
    xAxis: {
      type: 'category',
      data: axisLabels.value,
      axisLabel: { rotate: props.data.length > 12 ? 45 : 0 }
    },
    yAxis: {
      type: 'value',
      axisLabel: { formatter: (value: number) => props.yAxisKey === 'amount' ? formatAmount(Number(value)) : String(value) }
    },
    series: [
      {
        name: props.seriesName,
        type: 'bar',
        data: props.data.map(item => item[props.yAxisKey]),
        itemStyle: {
          color: '#543bf5'
        }
      }
    ]
  }
}

const getLineOption = (): EChartsOption => {
  return {
    tooltip: {
      valueFormatter: (value: unknown) => props.yAxisKey === 'amount' ? formatAmount(Number(value)) : String(value),
      trigger: 'axis'
    },
    grid: {
      left: '3%',
      right: '4%',
      bottom: '3%',
      containLabel: true
    },
    xAxis: {
      type: 'category',
      data: axisLabels.value,
      boundaryGap: false
    },
    yAxis: {
      type: 'value',
      axisLabel: { formatter: (value: number) => props.yAxisKey === 'amount' ? formatAmount(Number(value)) : String(value) }
    },
    series: [
      {
        name: props.seriesName,
        type: 'line',
        data: props.data.map(item => item[props.yAxisKey]),
        smooth: true,
        itemStyle: {
          color: '#543bf5'
        },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: 'rgba(84, 59, 245, 0.3)' },
            { offset: 1, color: 'rgba(84, 59, 245, 0.05)' }
          ])
        }
      }
    ]
  }
}

const getPieOption = (): EChartsOption => {
  return {
    tooltip: {
      trigger: 'item',
      valueFormatter: (value: unknown) => String(value)
    },
    color: ['#543bf5', '#008b70', '#468ad4', '#e0a244', '#bd3c53'],
    legend: {
      formatter: (name: string) => {
        const item = props.data.find(row => row[props.xAxisKey] === name)
        return `${name}   ${item.count}   ${Number(item.percentage).toFixed(2)}%`
      },
      orient: 'vertical',
      right: 10,
      top: 'center'
    },
    series: [
      {
        name: props.seriesName,
        type: 'pie',
        center: ['27%', '50%'],
        radius: ['40%', '62%'],
        avoidLabelOverlap: false,
        itemStyle: {
          borderRadius: 10,
          borderColor: '#fff',
          borderWidth: 2
        },
        label: {
          show: false,
          position: 'center'
        },
        emphasis: {
          label: {
            show: true,
            fontSize: 20,
            fontWeight: 'bold'
          }
        },
        labelLine: {
          show: false
        },
        data: props.data.map(item => ({
          name: item[props.xAxisKey],
          value: item[props.yAxisKey]
        }))
      }
    ]
  }
}

const handleChartTypeChange = () => {
  updateChart()
}

const handleResize = () => {
  chartInstance.value?.resize()
}

const bindResizeObserver = () => {
  if (typeof ResizeObserver === 'undefined' || !chartRef.value) return
  const target = chartRef.value.parentElement
  if (!target) return

  resizeObserver?.disconnect()
  resizeObserver = new ResizeObserver(() => {
    handleResize()
  })
  resizeObserver.observe(target)
}

// Lifecycle
onMounted(() => {
  initChart()
})

onUnmounted(() => {
  window.removeEventListener('resize', handleResize)
  resizeObserver?.disconnect()
  resizeObserver = null
  chartInstance.value?.dispose()
})

// Watch data changes
watch(() => props.data, () => {
  nextTick(() => {
    updateChart()
  })
}, { deep: true })

watch(() => props.loading, (newVal) => {
  if (!newVal) {
    nextTick(() => {
      updateChart()
    })
  }
})

watch(() => currentChartType.value, () => {
  nextTick(() => {
    updateChart()
  })
})
</script>

<style scoped>
.report-chart {
  margin-bottom: 20px;
  min-width: 0;
  padding: 18px 20px 8px;
  border: 1px solid var(--color-border-base);
  border-radius: 14px;
  background: var(--el-bg-color);
}

.chart-header {
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.chart-title {
  font-size: 17px;
  font-weight: 600;
  color: var(--color-text-primary);
}

.report-chart-container {
  width: 100%;
}

.report-chart-canvas {
  width: 100%;
}

@media (max-width: 768px) {
  .chart-header {
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
  }
}
</style>
