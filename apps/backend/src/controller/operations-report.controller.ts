import { Controller, Get, Inject } from '@midwayjs/core';
import { Context } from '@midwayjs/koa';
import { ApiResponse } from '../interface';
import { ReportInputError, validateReport } from '../service/report.service';
import {
  OperationsReportService,
} from '../service/operations-report.service';

@Controller('/api/v1/reports/operations')
export class OperationsReportController {
  @Inject()
  ctx: Context;
  @Inject()
  operationsReportService: OperationsReportService;

  @Get('/')
  async details(): Promise<ApiResponse> {
    try {
      validateReport({ kitId: this.ctx.state?.kitId });
      const query = (key: string) => {
        const value = this.ctx.query[key];
        if (Array.isArray(value))
          throw new ReportInputError('请勿重复提交筛选条件');
        return value;
      };
      const data = await this.operationsReportService.report(
        this.ctx.state?.kitId,
        {
          kind: query('kind'),
          startDate: query('startDate'),
          endDate: query('endDate'),
          customer: query('customer'),
          contract: query('contract'),
          owner: query('owner'),
          category: query('category'),
        }
      );
      return { success: true, data };
    } catch (error) {
      if (error instanceof ReportInputError)
        return { success: false, code: 400, message: error.message };
      this.ctx.logger.error(error);
      return { success: false, code: 500, message: '读取报表失败' };
    }
  }
}
