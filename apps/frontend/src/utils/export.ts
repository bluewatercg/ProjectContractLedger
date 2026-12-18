import { useKitStore } from '@/stores/kit'
import { reportApi } from '@/api/report'
import type { ExportReportDto } from '@/api/types'

/**
 * 下载文件工具函数
 */
export const downloadFile = (blob: Blob, filename: string) => {
  const url = window.URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => window.URL.revokeObjectURL(url), 1000)
}

/**
 * 导出报表封装
 */
export const exportReport = async (
  reportType: 'contract' | 'invoice' | 'payment' | 'reconciliation' | 'financial',
  format: 'excel' | 'pdf' | 'csv',
  params: Pick<ExportReportDto, 'startDate' | 'endDate' | 'groupBy'>,
  stillCurrent: () => boolean
) => {
  const kit = useKitStore()
  const id = kit.currentKitId
  if (!id || !stillCurrent()) return
  const blob = await reportApi.exportReport({ reportType, format, ...params })
  if (!stillCurrent() || id !== kit.currentKitId) return
  const names = { contract: '合同报表', invoice: '发票报表', payment: '收款报表', reconciliation: '对账报表', financial: '财务汇总' }
  const extension = format === 'excel' ? 'xlsx' : format
  downloadFile(blob, `${names[reportType]}_${id}_${params.startDate || '全部'}_${params.endDate || ''}.${extension}`)
}

/**
 * 格式化金额
 */
export const formatAmount = (amount: number): string => {
  return amount.toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })
}

/**
 * 格式化百分比
 */
export const formatPercentage = (value: number): string => {
  return value.toFixed(2) + '%'
}

/**
 * 格式化日期
 */
export const formatDate = (date: string | Date): string => {
  if (!date) return '-'
  const d = new Date(date)
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/**
 * 格式化日期时间
 */
export const formatDateTime = (date: string | Date): string => {
  if (!date) return '-'
  const d = new Date(date)
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const hour = String(d.getHours()).padStart(2, '0')
  const minute = String(d.getMinutes()).padStart(2, '0')
  return `${year}-${month}-${day} ${hour}:${minute}`
}
