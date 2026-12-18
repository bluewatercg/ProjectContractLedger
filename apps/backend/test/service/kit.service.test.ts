import { DataSource } from 'typeorm';
import { Kit } from '../../src/entity/kit.entity';
import { User } from '../../src/entity/user.entity';
import { UserKit } from '../../src/entity/user-kit.entity';
import { KitService } from '../../src/service/kit.service';
import { UserService } from '../../src/service/user.service';
import { AuthService } from '../../src/service/auth.service';
import { KitController } from '../../src/controller/kit.controller';
import { UserController } from '../../src/controller/user.controller';

describe('kit membership and approval', () => {
  let db: DataSource;
  let kits: KitService;
  let users: UserService;
  let admin: User;
  let member: User;
  let kit: Kit;

  beforeEach(async () => {
    db = await new DataSource({
      type: 'sqlite', database: ':memory:', synchronize: true,
      entities: [User, Kit, UserKit],
    }).initialize();
    await db.query('CREATE TABLE payments (kit_id INTEGER, check_status TEXT)');
    kits = new KitService();
    kits.kitRepository = db.getRepository(Kit);
    kits.userKitRepository = db.getRepository(UserKit);
    users = new UserService();
    users.userModel = db.getRepository(User);
    [admin, member] = await users.userModel.save(['admin', 'user'].map(role =>
      users.userModel.create({ username: role, email: `${role}@example.org`, password: 'unused', role })
    ));
    kit = await kits.createKit({ name: '业务', code: 'A', userIds: [member.id, admin.id], approverIds: [] });
  });

  afterEach(async () => {
    if (db?.isInitialized) await db.destroy();
  });

  it('falls back to an active grant, never a disabled default or another kit', async () => {
    await kits.setUserDefaultKit(member.id, kit.id);
    const other = await kits.createKit({ name: '项目', code: 'B' });
    await kits.assignUserToKit(member.id, other.id);
    await kits.updateKit(kit.id, { status: 'inactive' });
    expect(await kits.checkUserKitAccess(member.id, kit.id)).toBe(false);
    expect((await kits.getUserDefaultKit(member.id))?.id).toBe(other.id);
    expect(await kits.getUserDefaultKit(admin.id)).toBeNull();
    expect(await kits.getKitsByUserId(admin.id)).toEqual([]);
    await expect(kits.setUserDefaultKit(admin.id, other.id)).rejects.toThrow('权限');
    await kits.updateKit(kit.id, { status: 'active' });
    expect((await kits.getUserDefaultKit(member.id))?.id).toBe(kit.id);
    await users.update(member.id, { status: 'inactive' });
    expect(await kits.checkUserKitAccess(member.id, kit.id)).toBe(false);
  });

  it('requires an explicit active member; an administrator can designate themselves', async () => {
    const enable = { reconciliation_requires_approval: true };
    await expect(kits.updateKit(kit.id, enable)).rejects.toThrow('审批人');
    await expect(kits.createKit({ name: '无效', code: 'B', ...enable })).rejects.toThrow('审批人');
    expect(await kits.kitRepository.findOneBy({ code: 'B' })).toBeNull();
    await expect(kits.updateKit(kit.id, { ...enable, userIds: [member.id], approverIds: [admin.id] })).rejects.toThrow('审批人');
    await users.update(member.id, { status: 'inactive' });
    await expect(kits.updateKit(kit.id, { ...enable, userIds: [member.id], approverIds: [member.id] })).rejects.toThrow('审批人');
    await kits.updateKit(kit.id, { ...enable, userIds: [admin.id], approverIds: [admin.id] });
    expect(await kits.getKitsByUserId(admin.id)).toMatchObject([{ ...enable, can_approve: true }]);
  });

  it('protects pending approvals after switching off and permits atomic replacement', async () => {
    await kits.updateKit(kit.id, { reconciliation_requires_approval: true, userIds: [member.id], approverIds: [member.id] });
    await db.query('INSERT INTO payments VALUES (?, ?)', [kit.id, 'pending']);
    await kits.updateKit(kit.id, { reconciliation_requires_approval: false });
    await expect(kits.updateKit(kit.id, { status: 'inactive' })).rejects.toThrow('待审批');
    await expect(kits.removeUserFromKit(member.id, kit.id)).rejects.toThrow('审批人');
    await expect(kits.assignUserToKit(member.id, kit.id, false, false)).rejects.toThrow('审批人');
    await expect(users.update(member.id, { status: 'inactive' })).rejects.toThrow('审批人');
    await expect(users.delete(member.id)).rejects.toThrow('审批人');
    expect(await kits.getKitsByUserId(member.id)).toMatchObject([{ can_approve: true }]);
    await kits.updateKit(kit.id, { userIds: [admin.id], approverIds: [admin.id] });
    await users.update(member.id, { status: 'inactive' });
    expect(await kits.getKitsByUserId(admin.id)).toMatchObject([{ can_approve: true }]);
    expect(await db.query('SELECT check_status FROM payments')).toEqual([{ check_status: 'pending' }]);
  });

  it('checks the current role for every management route and limits reads to self', async () => {
    const ctx = { state: { user: { id: member.id, role: 'admin' } }, status: 200 };
    const kc = Object.assign(new KitController(), { ctx, kitService: kits });
    const uc = Object.assign(new UserController(), { ctx, kitService: kits, userService: users });
    expect(await kc.getUserKits(member.id)).toMatchObject({ success: true });
    for (const result of await Promise.all([
      kc.getUserKits(admin.id), kc.getAllKits(), kc.updateKit(kit.id, { name: '更名' }),
      kc.assignUserToKit(member.id, { kitId: kit.id, can_approve: true }),
      uc.index({}), uc.update(member.id, { role: 'admin' }), uc.destroy(admin.id),
    ])) expect(result).toMatchObject({ success: false, code: 403 });
    expect(await kits.isAdmin(member.id)).toBe(false);
  });

  it('ignores privilege fields at registration, requires unique email and preserves phone', async () => {
    const auth = new AuthService();
    auth.userRepository = users.userModel;
    const input = { username: 'tester', password: 'not-a-secret', email: ' Tester@Example.org ', phone: ' 010-55555555 ', role: 'admin', userIds: [admin.id], can_approve: true };
    await expect(auth.register({ ...input, email: ' ' })).rejects.toThrow('邮箱');
    const result = await auth.register(input);
    expect(result).toMatchObject({ role: 'user', email: 'tester@example.org', phone: '010-55555555' });
    expect(await kits.getKitsByUserId(result.id)).toEqual([]);
    await expect(users.create({ ...input, username: 'other' })).rejects.toThrow('邮箱');
    await expect(users.update(member.id, { email: 'TESTER@example.org' })).rejects.toThrow('邮箱');
    await expect(users.update(member.id, { email: '' })).rejects.toThrow('邮箱');
    const updated = await users.update(member.id, { phone: '13800138000', id: admin.id });
    expect(updated).toMatchObject({ id: member.id, phone: '13800138000', email: member.email });
    expect(updated).not.toHaveProperty('password');
  });
});
