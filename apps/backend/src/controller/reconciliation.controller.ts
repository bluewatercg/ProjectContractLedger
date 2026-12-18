import { Body, Controller, Get, Inject, Param, Post, Put, Query } from '@midwayjs/core';
import { Context } from '@midwayjs/koa';
import { QueryFailedError } from 'typeorm';
import { ApiResponse } from '../interface';
import { CheckQuery, ReconciliationService } from '../service/reconciliation.service';

@Controller('/api/v1/reconciliations')
export class ReconciliationController {
  @Inject()
  reconciliationService: ReconciliationService;

  @Inject()
  ctx: Context;

  private async run(action: (kitId: number, userId: number) => Promise<unknown>): Promise<ApiResponse> {
    const { kitId, user } = this.ctx.state;
    if (!user?.id) return { success: false, code: 401, message: '请先登录' };
    if (!kitId) return { success: false, code: 400, message: '请选择套账' };
    try {
      return { success: true, data: await action(kitId, user.id) };
    } catch (error) {
      if (error instanceof QueryFailedError) {
        return { success: false, code: 500, message: '对账操作失败，请刷新后重试' };
      }
      return { success: false, code: 400, message: error.message };
    }
  }

  @Get('/checks/list')
  async listChecks(@Query() query: CheckQuery) {
    return this.run((kitId, userId) => this.reconciliationService.listChecks(kitId, userId, query));
  }

  @Get('/checks/:id/history')
  async getHistory(@Param('id') id: number) {
    return this.run(kitId => this.reconciliationService.getHistory(kitId, Number(id)));
  }

  @Post('/checks')
  async submitChecks(@Body() body: { items: { paymentId: number; revision: number }[]; notes?: string }) {
    return this.run((kitId, userId) => this.reconciliationService.submitChecks(kitId, userId, body));
  }

  @Put('/checks/:id/review')
  async reviewCheck(@Param('id') id: number, @Body() body: { revision: number; approved: boolean; notes?: string }) {
    return this.run((kitId, userId) => this.reconciliationService.reviewCheck(kitId, userId, Number(id), body));
  }

  @Get('/stats/summary')
  async getReconciliationStats() {
    return this.run(kitId => this.reconciliationService.getReconciliationStats(kitId));
  }

  @Get('/')
  async getReconciliations(@Query() query: CheckQuery & { approvalStatus?: string; startDate?: string; endDate?: string }) {
    return this.run(kitId => this.reconciliationService.getReconciliations({ ...query, kitId }));
  }

  @Get('/:id')
  async getReconciliationById(@Param('id') id: number) {
    return this.run(kitId => this.reconciliationService.getReconciliationById(Number(id), kitId));
  }
}
