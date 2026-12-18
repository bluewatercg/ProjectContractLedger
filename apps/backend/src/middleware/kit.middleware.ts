import { Middleware, IMiddleware } from '@midwayjs/core';
import { Context, NextFunction } from '@midwayjs/koa';
import { KitService } from '../service/kit.service';

@Middleware()
export class KitMiddleware implements IMiddleware<Context, NextFunction> {
  resolve() {
    return async (ctx: Context, next: NextFunction) => {
      const path = ctx.path;
      if (ctx.method === 'OPTIONS' || path === '/' ||
        /^\/(health|swagger|swagger-ui|api-docs|favicon\.ico)(\/|$)/.test(path) ||
        /^\/api\/v1\/(auth\/(login|register|refresh|me)|wecom\/config)\/?$/.test(path) ||
        /^\/api\/v1\/(kits|users)(\/|$)/.test(path)) {
        await next();
        return;
      }

      const reject = (code: number, message: string) => {
        ctx.status = code;
        ctx.body = { success: false, message, code };
      };
      const userId = ctx.state?.user?.id;
      if (!userId) return reject(401, '请先登录');
      const service = await ctx.requestContext.getAsync(KitService);
      if (/^\/api\/get_user\/?$/i.test(path)) {
        if (!(await service.isAdmin(userId))) return reject(403, '仅管理员可查看用户');
        await next();
        return;
      }
      const header = ctx.get('X-Kit-Id');
      const kitId = Number(header);
      if (!/^[1-9]\d*$/.test(header) || !Number.isSafeInteger(kitId)) {
        return reject(400, '请选择套账，X-Kit-Id 必须是正整数');
      }
      for (const value of [ctx.query, ctx.request?.body]) {
        if (!value || typeof value !== 'object') continue;
        const input = value as Record<string, unknown>;
        if (input.viewAll !== undefined && input.viewAll !== 'false' && input.viewAll !== false) {
          return reject(400, '不支持跨套账操作');
        }
        for (const id of [input.kit_id, input.kitId]) {
          if (id !== undefined && id !== kitId && id !== header) {
            return reject(400, '请求与当前套账不一致');
          }
        }
      }
      if (!(await service.checkUserKitAccess(userId, kitId))) {
        return reject(403, '套账未启用或没有访问权限');
      }
      ctx.state.kitId = kitId;
      await next();
    };
  }

  static getName(): string {
    return 'kit';
  }
}
