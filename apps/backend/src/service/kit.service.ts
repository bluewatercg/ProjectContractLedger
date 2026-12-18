import { Provide } from '@midwayjs/core';
import { InjectEntityModel } from '@midwayjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { Kit } from '../entity/kit.entity';
import { UserKit } from '../entity/user-kit.entity';
import { User } from '../entity/user.entity';

export interface KitInput {
  name?: string;
  code?: string;
  description?: string;
  status?: string;
  reconciliation_requires_approval?: boolean;
  userIds?: number[];
  approverIds?: number[];
}

function ids(values: number[]) {
  if (!Array.isArray(values) || values.some(v => !Number.isSafeInteger(v) || v <= 0)) {
    throw new Error('用户编号无效');
  }
  return new Set(values);
}

export function writeLock(manager: EntityManager) {
  return manager.connection.options.type === 'sqlite' ? {} : { lock: { mode: 'pessimistic_write' as const } };
}

export async function ensureApprovers(manager: EntityManager, kit: Kit) {
  const pending = await manager.query(
    'SELECT 1 FROM payments WHERE kit_id = ? AND check_status = ? LIMIT 1',
    [kit.id, 'pending']
  );
  if (pending.length && kit.status !== 'active') {
    throw new Error('套账还有待审批收款，不能停用');
  }
  if (!kit.reconciliation_requires_approval && !pending.length) return;
  const approver = await manager.findOne(UserKit, {
    where: { kit_id: kit.id, can_approve: true, user: { status: 'active' } },
  });
  if (!approver) throw new Error(`套账「${kit.name}」至少需要一位已启用且有访问权限的审批人`);
}

@Provide()
export class KitService {
  @InjectEntityModel(Kit)
  kitRepository: Repository<Kit>;

  @InjectEntityModel(UserKit)
  userKitRepository: Repository<UserKit>;

  async isAdmin(id: number) {
    if (!Number.isSafeInteger(id) || id <= 0) return false;
    return !!(await this.kitRepository.manager.findOneBy(User, { id, role: 'admin', status: 'active' }));
  }

  async getAllKits() {
    const kits = await this.kitRepository.find({ relations: ['userKits'], order: { id: 'ASC' } });
    return kits.map(({ userKits, ...kit }) => ({
      ...kit,
      userIds: userKits.map(u => u.user_id),
      approverIds: userKits.filter(u => u.can_approve).map(u => u.user_id),
    }));
  }

  getKitById(id: number) {
    return this.kitRepository.findOneBy({ id });
  }

  async getKitsByUserId(userId: number) {
    const rows = await this.userKitRepository.find({
      where: { user_id: userId, user: { status: 'active' }, kit: { status: 'active' } },
      relations: ['kit'],
      order: { is_default: 'DESC', id: 'ASC' },
    });
    return rows.map(({ kit, is_default, can_approve }) => ({ ...kit, is_default, can_approve }));
  }

  async getUserDefaultKit(userId: number) {
    const row = await this.userKitRepository.findOne({
      where: { user_id: userId, user: { status: 'active' }, kit: { status: 'active' } },
      relations: ['kit'],
      order: { is_default: 'DESC', id: 'ASC' },
    });
    return row?.kit ?? null;
  }

  async checkUserKitAccess(userId: number, kitId: number) {
    if (![kitId, userId].every(id => Number.isSafeInteger(id) && id > 0)) return false;
    return !!(await this.userKitRepository.findOne({
      where: { user_id: userId, kit_id: kitId, user: { status: 'active' }, kit: { status: 'active' } },
    }));
  }

  private async change(id: number | null, apply: (manager: EntityManager, kit: Kit) => Promise<void>) {
    return this.kitRepository.manager.transaction(async manager => {
      const kit = id === null ? manager.create(Kit, { status: 'active', reconciliation_requires_approval: false })
        : await manager.findOne(Kit, { where: { id }, ...writeLock(manager) });
      if (!kit) throw new Error('套账不存在');
      await apply(manager, kit);
      await ensureApprovers(manager, kit);
      return kit;
    });
  }

  createKit(data: KitInput) {
    return this.saveKit(null, data);
  }

  updateKit(id: number, data: KitInput) {
    return this.saveKit(id, data);
  }

  private saveKit(id: number | null, data: KitInput) {
    return this.change(id, async (manager, kit) => {
      if (id === null) kit.code = data.code?.trim();
      if (data.name !== undefined) kit.name = data.name.trim();
      if (!kit.code || kit.code.length > 50 || !kit.name || kit.name.length > 100) {
        throw new Error('请填写有效的套账名称和编码');
      }
      if (data.description !== undefined) kit.description = data.description.trim();
      if (data.status !== undefined) {
        if (!['active', 'inactive'].includes(data.status)) throw new Error('套账状态无效');
        kit.status = data.status;
      }
      if (data.reconciliation_requires_approval !== undefined) {
        if (typeof data.reconciliation_requires_approval !== 'boolean') throw new Error('审批开关无效');
        kit.reconciliation_requires_approval = data.reconciliation_requires_approval;
      }
      await manager.save(Kit, kit);
      if (data.userIds === undefined && data.approverIds === undefined) return;
      const members = ids(data.userIds);
      const approvers = ids(data.approverIds);
      const users = await manager.find(User, { where: { id: In([...members]) }, select: ['id', 'status'] });
      const active = new Set(users.filter(u => u.status === 'active').map(u => u.id));
      if (users.length !== members.size || [...approvers].some(uid => !active.has(uid))) {
        throw new Error('审批人必须是已启用且有套账访问权限的用户');
      }
      const existing = await manager.findBy(UserKit, { kit_id: kit.id });
      const removed = existing.filter(row => !members.has(row.user_id));
      if (removed.length) await manager.remove(UserKit, removed);
      const updates: UserKit[] = [];
      for (const row of existing) {
        if (!members.delete(row.user_id)) continue;
        const approve = approvers.has(row.user_id);
        if (row.can_approve !== approve) {
          row.can_approve = approve;
          updates.push(row);
        }
      }
      for (const uid of members) {
        if (!active.has(uid)) throw new Error('不能向停用用户授权');
        updates.push(manager.create(UserKit, { kit_id: kit.id, user_id: uid, can_approve: approvers.has(uid) }));
      }
      if (updates.length) await manager.save(UserKit, updates);
    });
  }

  async assignUserToKit(userId: number, kitId: number, isDefault?: boolean, canApprove?: boolean) {
    let result: UserKit;
    await this.change(kitId, async (manager, kit) => {
      const user = await manager.findOne(User, { where: { id: userId, status: 'active' }, ...writeLock(manager) });
      if (!user) throw new Error('用户不存在或已停用');
      if ([isDefault, canApprove].some(v => v !== undefined && typeof v !== 'boolean')) throw new Error('授权参数无效');
      const key = { user_id: userId, kit_id: kitId };
      const grant = await manager.findOneBy(UserKit, key) ?? manager.create(UserKit, key);
      if (isDefault) {
        if (kit.status !== 'active') throw new Error('不能默认选择停用套账');
        await manager.update(UserKit, { user_id: userId }, { is_default: false });
      }
      if (isDefault !== undefined) grant.is_default = isDefault;
      if (canApprove !== undefined) grant.can_approve = canApprove;
      result = await manager.save(UserKit, grant);
    });
    return result;
  }

  removeUserFromKit(userId: number, kitId: number) {
    return this.change(kitId, async manager => {
      await manager.delete(UserKit, { user_id: userId, kit_id: kitId });
    });
  }

  setUserDefaultKit(userId: number, kitId: number) {
    return this.change(kitId, async (manager, kit) => {
      const user = await manager.findOne(User, { where: { id: userId, status: 'active' }, ...writeLock(manager) });
      const key = { user_id: userId, kit_id: kitId };
      if (!user || kit.status !== 'active' || !(await manager.findOneBy(UserKit, key))) throw new Error('没有该套账访问权限');
      await manager.update(UserKit, { user_id: userId }, { is_default: false });
      await manager.update(UserKit, key, { is_default: true });
    });
  }
}
