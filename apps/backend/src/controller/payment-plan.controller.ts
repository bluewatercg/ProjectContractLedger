import { Body, Controller, Del, Get, Inject, Param, Post, Put, Query } from '@midwayjs/decorator';
import { Validate } from '@midwayjs/validate';
import { Context } from '@midwayjs/koa';
import { ApiResponse } from '../interface';
import { PaymentPlanService, PlanInput } from '../service/payment-plan.service';

@Controller('/api/v1/payment-plans')
export class PaymentPlanController {
  @Inject()
  ctx: Context;

  @Inject()
  paymentPlanService: PaymentPlanService;

  private async execute<T>(fn: (kitId: number) => Promise<T>): Promise<ApiResponse<T>> {
    try {
      const { kitId, user } = this.ctx.state;
      if (!kitId || !user?.id) throw new Error('请登录并选择当前套账');
      return { success: true, data: await fn(kitId), message: '收款计划操作成功' };
    } catch (error) {
      return { success: false, message: error.message, code: 400 };
    }
  }

  @Get('/')
  async list(@Query('contractId') contractId: number) {
    return this.execute(kit => this.paymentPlanService.list(Number(contractId), kit));
  }

  @Post('/')
  @Validate()
  async create(@Body() dto: PlanInput) {
    return this.execute(kit => this.paymentPlanService.save(kit, dto));
  }

  @Put('/:id')
  @Validate()
  async update(@Param('id') id: number, @Body() dto: PlanInput) {
    return this.execute(kit => this.paymentPlanService.save(kit, dto, Number(id)));
  }

  @Del('/:id')
  async remove(@Param('id') id: number) {
    return this.execute(kit => this.paymentPlanService.remove(Number(id), kit));
  }
}
