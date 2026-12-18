import { Controller, Get, Post, Put, Del, Body, Param, Inject } from '@midwayjs/decorator';
import { Context } from '@midwayjs/koa';
import { ApiTags, ApiBearerAuth } from '@midwayjs/swagger';
import { KitInput, KitService } from '../service/kit.service';
import { ApiResponse } from '../interface';

function positiveId(value: number) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('编号无效');
  return id;
}

@ApiTags(['套账管理'])
@ApiBearerAuth()
@Controller('/api/v1/kits')
export class KitController {
  @Inject()
  kitService: KitService;

  @Inject()
  ctx: Context;

  private async manage(action: () => Promise<unknown>, self?: number): Promise<ApiResponse> {
    const actor = this.ctx.state?.user?.id;
    try {
      if (!actor || (actor !== self && !(await this.kitService.isAdmin(actor)))) {
        this.ctx.status = 403;
        return { success: false, code: 403, message: '仅管理员可管理套账和用户授权' };
      }
      const data = await action();
      if (!data) return { success: false, code: 404, message: '套账不存在' };
      return { success: true, data };
    } catch (error) {
      const message = error.code === 'ER_DUP_ENTRY' ? '套账编码已存在' : error.query ? '套账操作失败' : error.message;
      return { success: false, code: 400, message };
    }
  }

  @Get('/')
  async getAllKits() {
    return this.manage(() => this.kitService.getAllKits());
  }

  @Get('/:id')
  async getKitById(@Param('id') id: number) {
    return this.manage(() => this.kitService.getKitById(positiveId(id)));
  }

  @Post('/')
  async createKit(@Body() body: KitInput) {
    return this.manage(() => this.kitService.createKit(body));
  }

  @Put('/:id')
  async updateKit(@Param('id') id: number, @Body() body: KitInput) {
    return this.manage(() => this.kitService.updateKit(positiveId(id), body));
  }

  @Del('/:id')
  async deleteKit(@Param('id') id: number) {
    return this.manage(() => this.kitService.updateKit(positiveId(id), { status: 'inactive' }));
  }

  @Get('/user/:userId')
  async getUserKits(@Param('userId') userId: number) {
    return this.manage(() => this.kitService.getKitsByUserId(positiveId(userId)), Number(userId));
  }

  @Post('/user/:userId/assign')
  async assignUserToKit(@Param('userId') userId: number,
    @Body() body: { kitId: number; isDefault?: boolean; can_approve?: boolean }) {
    return this.manage(() => this.kitService.assignUserToKit(
      positiveId(userId), positiveId(body.kitId), body.isDefault, body.can_approve
    ));
  }

  @Del('/user/:userId/kit/:kitId')
  async removeUserFromKit(@Param('userId') userId: number, @Param('kitId') kitId: number) {
    return this.manage(() => this.kitService.removeUserFromKit(positiveId(userId), positiveId(kitId)));
  }

  @Put('/user/:userId/default/:kitId')
  async setUserDefaultKit(@Param('userId') userId: number, @Param('kitId') kitId: number) {
    return this.manage(() => this.kitService.setUserDefaultKit(positiveId(userId), positiveId(kitId)), Number(userId));
  }
}
