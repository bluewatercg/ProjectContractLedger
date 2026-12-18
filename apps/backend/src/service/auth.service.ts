import { Provide, Inject, Config } from '@midwayjs/core';
import { InjectEntityModel } from '@midwayjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import * as jwt from 'jsonwebtoken';
import { User, normalizeEmail, normalizePhone } from '../entity/user.entity';
import { LoginDto, RegisterDto, UserInfo } from '../interface';
import { KitService } from './kit.service';

@Provide()
export class AuthService {
  @InjectEntityModel(User)
  userRepository: Repository<User>;

  @Inject()
  kitService: KitService;

  @Config('jwt.secret')
  jwtSecret: string;

  /**
   * 用户登录
   */
  async login(loginDto: LoginDto): Promise<{
    token: string;
    user: UserInfo;
    kits: any[];
    defaultKit: any | null;
  }> {
    const { username, password } = loginDto;

    // 查找用户
    const user = await this.userRepository.findOne({
      where: { username },
    });

    if (!user) {
      throw new Error('用户名或密码错误');
    }

    // 验证密码
    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      throw new Error('用户名或密码错误');
    }

    // 检查用户状态
    if (user.status !== 'active') {
      throw new Error('用户账户已被禁用');
    }

    // 生成JWT token
    const expiresIn = process.env.JWT_EXPIRES_IN || '24h';

    const token = jwt.sign(
      {
        id: user.id,
        username: user.username,
        role: user.role,
      },
      this.jwtSecret,
      { expiresIn } as jwt.SignOptions
    );

    // 返回用户信息（不包含密码）
    const userInfo: UserInfo = {
      id: user.id,
      username: user.username,
      email: user.email,
      full_name: user.full_name,
      phone: user.phone,
      role: user.role,
      status: user.status,
    };

    // 获取用户授权的套装列表
    const kits = await this.kitService.getKitsByUserId(user.id);
    const defaultKit = await this.kitService.getUserDefaultKit(user.id);

    return { token, user: userInfo, kits, defaultKit };
  }

  /**
   * 用户注册
   */
  async register(registerDto: RegisterDto): Promise<UserInfo> {
    const { password, full_name } = registerDto;
    const username = registerDto.username?.trim();
    const email = normalizeEmail(registerDto.email);
    const phone = normalizePhone(registerDto.phone);
    if (!username || username.length > 50 || typeof password !== 'string' || password.length < 6) {
      throw new Error('请填写用户名和至少 6 位密码');
    }

    // 检查用户名是否已存在
    const existingUser = await this.userRepository.findOne({
      where: [{ username }, { email }],
    });

    if (existingUser) {
      throw new Error('用户名或邮箱已存在');
    }

    // 加密密码
    const hashedPassword = await bcrypt.hash(password, 10);

    // 创建新用户
    const newUser = this.userRepository.create({
      username,
      email,
      password: hashedPassword,
      full_name,
      phone,
      role: 'user',
      status: 'active',
    });

    const savedUser = await this.userRepository.save(newUser);

    // 返回用户信息（不包含密码）
    return {
      id: savedUser.id,
      username: savedUser.username,
      email: savedUser.email,
      full_name: savedUser.full_name,
      phone: savedUser.phone,
      role: savedUser.role,
      status: savedUser.status,
    };
  }

  /**
   * 验证JWT token
   */
  async verifyToken(token: string): Promise<any> {
    try {
      return jwt.verify(token, this.jwtSecret, { algorithms: ['HS256'] });
    } catch {
      throw new Error('无效的token');
    }
  }

  /**
   * 根据ID获取用户信息
   */
  async getUserById(id: number): Promise<UserInfo | null> {
    const user = await this.userRepository.findOne({
      where: { id },
    });

    if (!user) {
      return null;
    }

    return {
      id: user.id,
      username: user.username,
      email: user.email,
      full_name: user.full_name,
      phone: user.phone,
      role: user.role,
      status: user.status,
    };
  }
}
