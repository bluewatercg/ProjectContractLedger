import { WecomController } from '../../src/controller/wecom.controller';

describe('WecomController manual push', () => {
  it('uses the authenticated kit context instead of query kitId', async () => {
    const controller = new WecomController() as any;
    controller.ctx = { state: { kitId: 2 } };
    controller.wecomService = {
      triggerPush: jest.fn().mockResolvedValue({
        success: true,
        message: '推送成功',
      }),
    };

    const result = await (controller.triggerPush as any)(999);

    expect(controller.wecomService.triggerPush).toHaveBeenCalledWith(2);
    expect(result).toMatchObject({ success: true });
  });

  it('rejects a push when kit context is missing', async () => {
    const controller = new WecomController() as any;
    controller.ctx = { state: {} };
    controller.wecomService = {
      triggerPush: jest.fn(),
    };

    const result = await controller.triggerPush();

    expect(result).toMatchObject({ success: false, code: 400 });
    expect(controller.wecomService.triggerPush).not.toHaveBeenCalled();
  });
});

it('previews only the authorized kit and never sends a message', async () => {
  const controller = new WecomController();
  const push = jest.fn();
  const state = { kitId: 0 };
  Object.assign(controller, {
    ctx: { state, query: { kitId: 99 } },
    wecomService: {
      triggerPush: push,
      previewRenewals: async (kitId: number) => ({ items: [{ id: kitId === 2 ? 42 : 27 }] }),
    },
  });
  expect(await controller.preview()).toMatchObject({ success: false, code: 400 });
  state.kitId = 2;
  expect(await controller.preview()).toMatchObject({ success: true, data: { items: [{ id: 42 }] } });
  expect(push).not.toHaveBeenCalled();
});
