import { Provide } from '@midwayjs/core';
import { InjectEntityModel } from '@midwayjs/typeorm';
import { Repository } from 'typeorm';
import { User, normalizeEmail, normalizePhone } from '../entity/user.entity';
import { Kit } from '../entity/kit.entity';
import { UserKit } from '../entity/user-kit.entity';
import { ensureApprovers, writeLock } from './kit.service';
import * as bcrypt from 'bcryptjs';

@Provide()
export class UserService {
  @InjectEntityModel(User)
  userModel: Repository<User>;

  async getUser(options: { uid: number; username?: string }) {
    return this.findOne(Number(options.uid));
  }

  async findAll(query: any = {}) {
    const { page = 1, pageSize = 10, ...params } = query;
    const skip = (page - 1) * pageSize;

    // Build query builder for flexible filtering
    const qb = this.userModel.createQueryBuilder('user');

    if (params.username) {
      qb.andWhere('user.username LIKE :username', { username: `%${params.username}%` });
    }

    if (params.email) {
      qb.andWhere('user.email LIKE :email', { email: `%${params.email}%` });
    }

    if (params.role) {
      qb.andWhere('user.role = :role', { role: params.role });
    }

    if (params.status) {
      qb.andWhere('user.status = :status', { status: params.status });
    }

    qb.orderBy('user.created_at', 'DESC')
      .skip(skip)
      .take(pageSize);

    const [list, total] = await qb.getManyAndCount();

    // Remove passwords from result
    const safeList = list.map(u => {
      const { password, ...rest } = u;
      return rest;
    });

    return { list: safeList, total };
  }

  async findOne(id: number) {
    if (!Number.isSafeInteger(id) || id <= 0) return null;
    const user = await this.userModel.findOne({ where: { id } });
    if (user) {
      const { password, ...rest } = user;
      return rest;
    }
    return null;
  }

  private async fields(data: Partial<User>, id?: number) {
    const fields: Partial<User> = {};
    if (!id) {
      fields.username = data.username?.trim();
      if (!fields.username || fields.username.length > 50) throw new Error('请输入有效用户名');
    }
    if (!id || data.email !== undefined) {
      const email = normalizeEmail(data.email);
      const existing = await this.userModel.findOne({ where: { email } });
      if (existing && existing.id !== id) throw new Error('邮箱已存在');
      fields.email = email;
    }
    if (data.phone !== undefined) fields.phone = normalizePhone(data.phone);
    if (data.full_name !== undefined) fields.full_name = data.full_name?.trim();
    if (data.role !== undefined) {
      if (!['admin', 'user'].includes(data.role)) throw new Error('用户角色无效');
      fields.role = data.role;
    }
    if (data.status !== undefined) {
      if (!['active', 'inactive'].includes(data.status)) throw new Error('用户状态无效');
      fields.status = data.status;
    }
    if (!id || data.password !== undefined) {
      if (typeof data.password !== 'string' || data.password.length < 6 || data.password.length > 50) {
        throw new Error('密码长度为 6 到 50 个字符');
      }
      fields.password = await bcrypt.hash(data.password, 10);
    }
    return fields;
  }

  async create(data: Partial<User>) {
    const user = this.userModel.create(await this.fields(data));
    try {
      await this.userModel.save(user);
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw new Error('用户名或邮箱已存在');
      throw new Error('创建用户失败');
    }
    const { password, ...safe } = user;
    return safe;
  }

  async update(id: number, data: Partial<User>) {
    const fields = await this.fields(data, id);
    await this.changeUser(id, fields);
    return this.findOne(id);
  }

  delete(id: number) {
    return this.changeUser(id, null);
  }

  private changeUser(id: number, fields: Partial<User> | null) {
    return this.userModel.manager.transaction(async manager => {
      // ponytail: lock all kits before disabling a user; narrow to grant locks if account churn grows.
      const disabling = !fields || fields.status === 'inactive';
      const kits = disabling ? await manager.find(Kit, { order: { id: 'ASC' }, ...writeLock(manager) }) : [];
      const user = await manager.findOne(User, { where: { id }, ...writeLock(manager) });
      if (!user) throw new Error('用户不存在');
      if (disabling) {
        const grants = await manager.findBy(UserKit, { user_id: id, can_approve: true });
        if (fields) await manager.update(UserKit, { user_id: id }, { can_approve: false });
        else await manager.delete(UserKit, { user_id: id });
        const affected = new Set(grants.map(row => row.kit_id));
        for (const kit of kits) {
          if (affected.has(kit.id)) await ensureApprovers(manager, kit);
        }
      }
      try {
        if (fields) await manager.update(User, id, fields);
        else await manager.delete(User, id);
      } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') throw new Error('邮箱已存在');
        throw new Error(fields ? '更新用户失败' : '用户已有业务记录，请改为停用');
      }
    });
  }
}
