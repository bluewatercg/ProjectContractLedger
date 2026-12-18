import apiClient from "./config";
import type { ApiResponse, DashboardStats } from "./types";

export type DashboardData = DashboardStats & {
  contracts: { cancelled: number };
  invoices: { totalCount: number; overdueAmount: number };
  payments: { unallocatedAmount: number };
};

export const statisticsApi = {
  getDashboardStats(year?: number, useCache = true): Promise<ApiResponse<DashboardData>> {
    return apiClient.get('/statistics/dashboard', {
      params: { year, refresh: !useCache },
    }).then(res => res.data);
  },

  /**
   * 获取月度收入趋势（固定12个月）
   */
  getMonthlyRevenueTrend(year: number): Promise<ApiResponse<any[]>> {
    return apiClient
      .get("/statistics/revenue/trend", {
        params: { year },
      })
      .then((res) => res.data);
  },

  /**
   * 获取客户贡献统计
   */
  getCustomerContribution(
    year: number,
    limit?: number,
  ): Promise<ApiResponse<any[]>> {
    return apiClient
      .get("/statistics/customers/contribution", {
        params: { year, limit },
      })
      .then((res) => res.data);
  },

  /**
   * 获取合同状态分布
   */
  getContractStatusDistribution(year: number): Promise<ApiResponse<any[]>> {
    return apiClient
      .get("/statistics/contracts/status", {
        params: { year },
      })
      .then((res) => res.data);
  },

  /**
   * 获取发票状态分布
   */
  getInvoiceStatusDistribution(year: number): Promise<ApiResponse<any[]>> {
    return apiClient
      .get("/statistics/invoices/status", {
        params: { year },
      })
      .then((res) => res.data);
  },

  /**
   * 获取支付方式统计
   */
  getPaymentMethodStats(year?: number): Promise<ApiResponse<any[]>> {
    return apiClient
      .get("/statistics/payments/methods", { params: { year } })
      .then((res) => res.data);
  },

  /**
   * 获取逾期发票提醒
   */
  getOverdueInvoicesAlert(): Promise<ApiResponse<any>> {
    return apiClient.get("/statistics/alerts/overdue").then((res) => res.data);
  },

  /**
   * 获取可用年份列表
   */
  getAvailableYears(): Promise<ApiResponse<number[]>> {
    return apiClient.get("/statistics/available-years").then((res) => res.data);
  },

  refreshDashboardStats(year?: number) {
    return this.getDashboardStats(year, false);
  },

  /**
   * 获取账龄分析
   */
  getAgingAnalysis(year?: number): Promise<ApiResponse<any>> {
    return apiClient
      .get("/statistics/aging-analysis", {
        params: { year },
      })
      .then((res) => res.data);
  },
};

