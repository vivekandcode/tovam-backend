import {
  BadRequestException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { RolesService } from '../roles/roles.service';
import { User } from '../users/entities/user.entity';
import { UsersService, UserWithPermissions } from '../users/users.service';
import {
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
} from './dto/auth.dto';
import {
  generateResetToken,
  hashPassword,
  hashResetToken,
  verifyPassword,
} from './utils/password.util';

export interface AuthResponse {
  accessToken: string;
  user: UserWithPermissions;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly rolesService: RolesService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async register(dto: RegisterDto): Promise<AuthResponse> {
    const passwordHash = await hashPassword(dto.password);
    const defaultRole = await this.rolesService.findDefaultUserRole();
    const created = await this.usersService.createWithPassword({
      name: dto.name,
      email: dto.email,
      passwordHash,
      roleId: defaultRole?.id ?? null,
    });
    const user = await this.usersService.findOneWithPermissions(created.id);
    const accessToken = await this.signToken(created);
    return { accessToken, user };
  }

  async login(dto: LoginDto): Promise<AuthResponse> {
    const user = await this.usersService.findByEmailWithAuth(dto.email);
    if (!user || !user.passwordHash || !user.isActive) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const isValid = await verifyPassword(dto.password, user.passwordHash);
    if (!isValid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const userWithPermissions = await this.usersService.findOneWithPermissions(
      user.id,
    );
    const accessToken = await this.signToken(user);
    return { accessToken, user: userWithPermissions };
  }

  async forgotPassword(dto: ForgotPasswordDto): Promise<{ message: string }> {
    const user = await this.usersService.findByEmailWithAuth(dto.email);
    if (user && user.isActive) {
      const { rawToken, tokenHash } = generateResetToken();
      const ttlMinutes = Number(
        this.configService.get<string>('PASSWORD_RESET_TTL_MINUTES') ?? 15,
      );
      const expiresAt = new Date(Date.now() + ttlMinutes * 60_000);
      await this.usersService.setPasswordResetToken(user.id, tokenHash, expiresAt);

      if (this.configService.get<string>('NODE_ENV') !== 'production') {
        this.logger.debug(
          `Password reset token generated for ${user.email}: ${rawToken}`,
        );
      }
    }

    return {
      message:
        'If an account with that email exists, a password reset instruction has been sent.',
    };
  }

  async resetPassword(dto: ResetPasswordDto): Promise<{ message: string }> {
    const tokenHash = hashResetToken(dto.token.trim());
    const user = await this.usersService.findByResetTokenHash(tokenHash);

    if (
      !user ||
      !user.passwordResetExpiresAt ||
      user.passwordResetExpiresAt.getTime() < Date.now()
    ) {
      throw new BadRequestException('Invalid or expired password reset token');
    }

    const newPasswordHash = await hashPassword(dto.newPassword);
    await this.usersService.updatePasswordAndClearReset(user.id, newPasswordHash);

    return { message: 'Password has been reset successfully.' };
  }

  async getProfile(userId: string): Promise<UserWithPermissions> {
    return this.usersService.findOneWithPermissions(userId);
  }

  private signToken(user: User): Promise<string> {
    return this.jwtService.signAsync({
      sub: user.id,
      email: user.email,
    });
  }
}

