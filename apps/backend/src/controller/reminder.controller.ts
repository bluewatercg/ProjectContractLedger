import {
  Controller,
  Get,
  Post,
  Param,
  Query,
  Inject,
} from '@midwayjs/decorator';
import { Context } from '@midwayjs/koa';
import { ApiResponse } from '../interface';
import { ReminderService } from '../service/reminder.service';

@Controller('/api/v1/reminders')
export class ReminderController {
  @Inject()
  ctx: Context;

  @Inject()
  reminderService: ReminderService;

  @Get('/')
  async getAllReminders(@Query('type') type?: string, @Query('page') page?: number, @Query('limit') limit?: number): Promise<ApiResponse> {
    const kitId = this.ctx.state?.kitId;
    if (!Number.isSafeInteger(kitId) || kitId <= 0) return { success: false, code: 400, message: '请选择套账' };
    const current = Number(page ?? 1);
    const size = limit === undefined ? undefined : Number(limit);
    if (!Number.isSafeInteger(current) || current < 1 ||
        (size !== undefined && (!Number.isSafeInteger(size) || size < 1 || size > 100))) {
      return { success: false, code: 400, message: '分页参数无效' };
    }
    try {
      const data = await this.reminderService.getAllReminders(kitId, type, current, size);
      return { success: true, data };
    } catch (error) {
      return { success: false, code: 500, message: '获取待办失败：' + error.message };
    }
  }

  @Get('/count')
  async getReminderCount(@Query('type') type?: string): Promise<ApiResponse> {
    const result = await this.getAllReminders(type, 1, 1);
    if (!result.success) return result;
    return { success: true, data: { type: type || 'all', count: result.data.total } };
  }

  @Post('/:id/handled')
  async markAsHandled(@Param('id') id: number, @Query('type') type: string, @Query('occurrence') occurrence?: string): Promise<ApiResponse> {
    const kitId = this.ctx.state?.kitId;
    if (!Number.isSafeInteger(kitId) || kitId <= 0 || !type || !Number.isSafeInteger(Number(id)) || Number(id) < 1) {
      return { success: false, code: 400, message: '套账或提醒参数无效' };
    }
    try {
      const success = await this.reminderService.markReminderAsHandled(Number(id), type, kitId, occurrence);
      return success ? { success, message: '已忽略此提醒' } : { success, code: 404, message: '提醒已变更，请刷新' };
    } catch (error) {
      return { success: false, code: 500, message: '忽略失败：' + error.message };
    }
  }

  @Get('/contract-fulfillment')
  async getContractFulfillment(@Query('page') page?: number, @Query('limit') limit?: number) {
    return this.getAllReminders('fulfillment', page, limit);
  }

  @Get('/invoice-needed')
  async getInvoiceNeeded(@Query('page') page?: number, @Query('limit') limit?: number) {
    return this.getAllReminders('invoice', page, limit);
  }

  @Get('/payment-needed')
  async getPaymentNeeded(@Query('page') page?: number, @Query('limit') limit?: number) {
    return this.getAllReminders('payment', page, limit);
  }

  @Get('/contract-renewals')
  async getContractRenewals(@Query('page') page?: number, @Query('limit') limit?: number) {
    return this.getAllReminders('contract_renewal', page, limit);
  }

  @Get('/payment-collection')
  async getPaymentCollection(@Query('page') page?: number, @Query('limit') limit?: number) {
    return this.getAllReminders('payment', page, limit);
  }
}
