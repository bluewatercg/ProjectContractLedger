import { Controller, Get, Post, Inject } from '@midwayjs/decorator';
import { Context } from '@midwayjs/koa';
import { WecomService } from '../service/wecom.service';
import { ApiResponse } from '../interface';

@Controller('/api/v1/wecom')
export class WecomController {
  @Inject()
  wecomService: WecomService;

  @Inject()
  ctx: Context;

  /**
   * 手动触发企业微信推送
   */
  @Post('/push')
  async triggerPush(): Promise<ApiResponse> {
    try {
      const kitId = this.ctx.state?.kitId;
      if (!Number.isSafeInteger(kitId) || kitId <= 0) {
        return {
          success: false,
          message: '请选择套账',
          code: 400,
        };
      }

      const result = await this.wecomService.triggerPush(kitId);
      return {
        success: result.success,
        message: result.message,
      };
    } catch (error) {
      return {
        success: false,
        message: error.message || '推送失败',
        code: 500,
      };
    }
  }

  @Get('/preview')
  async preview(): Promise<ApiResponse> {
    const kitId = this.ctx.state?.kitId;
    if (!Number.isSafeInteger(kitId) || kitId <= 0) return { success: false, code: 400, message: '请选择套账' };
    try {
      return { success: true, data: await this.wecomService.previewRenewals(kitId) };
    } catch (error) {
      return { success: false, code: 500, message: error.message || '预览失败' };
    }
  }

  /**
   * 获取企业微信推送配置
   */
  @Get('/config')
  async getConfig(): Promise<ApiResponse> {
    const kitId = this.ctx.state?.kitId;
    if (!Number.isSafeInteger(kitId) || kitId <= 0) {
      return { success: false, code: 400, message: '请选择套账' };
    }
    return {
      success: true,
      data: { ...this.wecomService.getConfig(), kitId },
      message: '获取配置成功',
    };
  }
}
