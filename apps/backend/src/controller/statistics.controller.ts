import { Controller, Get, Post, Query, Inject } from '@midwayjs/decorator';
import { Context } from '@midwayjs/koa';
import { StatisticsService } from '../service/statistics.service';
import { businessDay } from '../utils/contract-lifecycle';
import { ApiResponse } from '../interface';

@Controller('/api/v1/statistics')
export class StatisticsController {
  @Inject()
  ctx: Context;

  @Inject()
  statisticsService: StatisticsService;

  private invalidYear(year?: number) {
    return year !== undefined && !/^[1-9]\d{3}$/.test(String(year));
  }

  @Get('/dashboard')
  async getDashboardStats(@Query('year') year?: number, @Query('refresh') refresh?: string): Promise<ApiResponse> {
    try {
      const kitId = this.ctx.state?.kitId;
      if (!Number.isSafeInteger(kitId) || kitId <= 0) return { success: false, code: 400, message: '请选择套账' };
      if (this.invalidYear(year)) return { success: false, code: 400, message: '年份无效' };
      year = year === undefined ? undefined : Number(year);
      const stats = await this.statisticsService.getDashboardStats(year, kitId, String(refresh) === 'true');
      return {
        success: true,
        data: stats,
        message: '获取仪表板统计数据成功',
      };
    } catch (error) {
      return {
        success: false,
        message: error.message || '获取仪表板统计数据失败',
        code: 500,
      };
    }
  }

  /**
   * 获取月度收入趋势（固定12个月）
   */
  @Get('/revenue/trend')
  async getMonthlyRevenueTrend(
    @Query('year') year?: number
  ): Promise<ApiResponse> {
    try {
      const kitId = this.ctx.state?.kitId;
      if (!Number.isSafeInteger(kitId) || kitId <= 0) return { success: false, code: 400, message: '请选择套账' };
      if (this.invalidYear(year)) return { success: false, code: 400, message: '年份无效' };
      year = year === undefined ? Number(businessDay().slice(0, 4)) : Number(year);
      const trend =
        await this.statisticsService.getMonthlyRevenueTrend(year, kitId);
      return {
        success: true,
        data: trend,
        message: '获取月度收入趋势成功',
      };
    } catch (error) {
      return {
        success: false,
        message: error.message || '获取月度收入趋势失败',
        code: 500,
      };
    }
  }

  /**
   * 获取客户贡献统计（Top 5）
   */
  @Get('/customers/contribution')
  async getCustomerContribution(
    @Query('year') year?: number,
    @Query('limit') limit?: number
  ): Promise<ApiResponse> {
    try {
      const kitId = this.ctx.state?.kitId;
      if (!Number.isSafeInteger(kitId) || kitId <= 0) return { success: false, code: 400, message: '请选择套账' };
      if (this.invalidYear(year)) return { success: false, code: 400, message: '年份无效' };
      year = year === undefined ? Number(businessDay().slice(0, 4)) : Number(year);
      const contribution = await this.statisticsService.getCustomerContribution(
        year,
        kitId,
        Math.min(100, Math.max(1, Number(limit) || 5))
      );
      return {
        success: true,
        data: contribution,
        message: '获取客户贡献统计成功',
      };
    } catch (error) {
      return {
        success: false,
        message: error.message || '获取客户贡献统计失败',
        code: 500,
      };
    }
  }

  /**
   * 获取合同状态分布
   */
  @Get('/contracts/status')
  async getContractStatusDistribution(
    @Query('year') year?: number
  ): Promise<ApiResponse> {
    try {
      const kitId = this.ctx.state?.kitId;
      if (!Number.isSafeInteger(kitId) || kitId <= 0) return { success: false, code: 400, message: '请选择套账' };
      if (this.invalidYear(year)) return { success: false, code: 400, message: '年份无效' };
      year = year === undefined ? Number(businessDay().slice(0, 4)) : Number(year);
      const distribution =
        await this.statisticsService.getContractStatusDistribution(year, kitId);
      return {
        success: true,
        data: distribution,
        message: '获取合同状态分布成功',
      };
    } catch (error) {
      return {
        success: false,
        message: error.message || '获取合同状态分布失败',
        code: 500,
      };
    }
  }

  /**
   * 获取发票状态分布
   */
  @Get('/invoices/status')
  async getInvoiceStatusDistribution(
    @Query('year') year?: number
  ): Promise<ApiResponse> {
    try {
      const kitId = this.ctx.state?.kitId;
      if (!Number.isSafeInteger(kitId) || kitId <= 0) return { success: false, code: 400, message: '请选择套账' };
      if (this.invalidYear(year)) return { success: false, code: 400, message: '年份无效' };
      year = year === undefined ? Number(businessDay().slice(0, 4)) : Number(year);
      const distribution =
        await this.statisticsService.getInvoiceStatusDistribution(year, kitId);
      return {
        success: true,
        data: distribution,
        message: '获取发票状态分布成功',
      };
    } catch (error) {
      return {
        success: false,
        message: error.message || '获取发票状态分布失败',
        code: 500,
      };
    }
  }

  /**
   * 获取支付方式统计
   */
  @Get('/payments/methods')
  async getPaymentMethodStats(@Query('year') year?: number): Promise<ApiResponse> {
    try {
      const kitId = this.ctx.state?.kitId;
      if (!Number.isSafeInteger(kitId) || kitId <= 0) return { success: false, code: 400, message: '请选择套账' };
      if (this.invalidYear(year)) return { success: false, code: 400, message: '年份无效' };
      year = year === undefined ? undefined : Number(year);
      const stats = await this.statisticsService.getPaymentMethodStats(kitId, year);
      return {
        success: true,
        data: stats,
        message: '获取支付方式统计成功',
      };
    } catch (error) {
      return {
        success: false,
        message: error.message || '获取支付方式统计失败',
        code: 500,
      };
    }
  }

  /**
   * 获取逾期发票提醒
   */
  @Get('/alerts/overdue')
  async getOverdueInvoicesAlert(): Promise<ApiResponse> {
    try {
      const kitId = this.ctx.state?.kitId;
      if (!Number.isSafeInteger(kitId) || kitId <= 0) return { success: false, code: 400, message: '请选择套账' };
      const alert = await this.statisticsService.getOverdueInvoicesAlert(kitId);
      return {
        success: true,
        data: alert,
        message: '获取逾期发票提醒成功',
      };
    } catch (error) {
      return {
        success: false,
        message: error.message || '获取逾期发票提醒失败',
        code: 500,
      };
    }
  }

  /**
   * 清除统计数据缓存
   */
  @Post('/cache/clear')
  async clearCache(): Promise<ApiResponse> {
    try {
      const kitId = this.ctx.state?.kitId;
      if (!Number.isSafeInteger(kitId) || kitId <= 0) return { success: false, code: 400, message: '请选择套账' };
      this.statisticsService.clearCache();
      return {
        success: true,
        message: '缓存清除成功',
      };
    } catch (error) {
      return {
        success: false,
        message: error.message || '缓存清除失败',
        code: 500,
      };
    }
  }

  /**
   * 获取可用年份列表
   */
  @Get('/available-years')
  async getAvailableYears(): Promise<ApiResponse> {
    try {
      const kitId = this.ctx.state?.kitId;
      if (!Number.isSafeInteger(kitId) || kitId <= 0) return { success: false, code: 400, message: '请选择套账' };
      const years = await this.statisticsService.getAvailableYears(kitId);
      return {
        success: true,
        data: years,
        message: '获取可用年份列表成功',
      };
    } catch (error) {
      return {
        success: false,
        message: error.message || '获取可用年份列表失败',
        code: 500,
      };
    }
  }

  /**
   * 获取账龄分析
   */
  @Get('/aging-analysis')
  async getAgingAnalysis(@Query('year') year?: number): Promise<ApiResponse> {
    try {
      const kitId = this.ctx.state?.kitId;
      if (!Number.isSafeInteger(kitId) || kitId <= 0) return { success: false, code: 400, message: '请选择套账' };
      if (this.invalidYear(year)) return { success: false, code: 400, message: '年份无效' };
      year = year === undefined ? undefined : Number(year);
      const result = await this.statisticsService.getAgingAnalysis(year, kitId);
      return {
        success: true,
        data: result,
        message: '获取账龄分析成功',
      };
    } catch (error) {
      return {
        success: false,
        message: error.message || '获取账龄分析失败',
        code: 500,
      };
    }
  }
}
