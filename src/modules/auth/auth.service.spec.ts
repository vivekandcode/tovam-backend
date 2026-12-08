import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AuthService } from './auth.service';
import {
  generateResetToken,
  hashPassword,
  hashResetToken,
  verifyPassword,
} from './utils/password.util';

describe('password.util', () => {
  it('hashes and verifies passwords with unique salts', async () => {
    const hash1 = await hashPassword('super-secret-123');
    const hash2 = await hashPassword('super-secret-123');

    assert.notEqual(hash1, hash2);
    assert.equal(await verifyPassword('super-secret-123', hash1), true);
    assert.equal(await verifyPassword('wrong-password', hash1), false);
  });

  it('generates and hashes reset tokens consistently', () => {
    const { rawToken, tokenHash } = generateResetToken();
    assert.equal(hashResetToken(rawToken), tokenHash);
  });
});

describe('AuthService', () => {
  function createAuthService(userRecord: any = null) {
    let savedReset: { userId: string; tokenHash: string; expiresAt: Date } | null = null;
    let updatedPasswordHash: string | null = null;

    const fakeUsersService = {
      createWithPassword: async ({ name, email }: any) => ({
        id: 'user-1',
        name,
        email,
        isActive: true,
      }),
      findByEmailWithAuth: async () => userRecord,
      findByResetTokenHash: async (tokenHash: string) =>
        userRecord && userRecord.passwordResetTokenHash === tokenHash
          ? userRecord
          : null,
      findOne: async (id: string) => ({
        id,
        name: userRecord?.name ?? 'User',
        email: userRecord?.email ?? 'user@example.com',
        isActive: true,
      }),
      setPasswordResetToken: async (
        userId: string,
        tokenHash: string,
        expiresAt: Date,
      ) => {
        savedReset = { userId, tokenHash, expiresAt };
        if (userRecord) {
          userRecord.passwordResetTokenHash = tokenHash;
          userRecord.passwordResetExpiresAt = expiresAt;
        }
      },
      updatePasswordAndClearReset: async (_userId: string, passwordHash: string) => {
        updatedPasswordHash = passwordHash;
        if (userRecord) {
          userRecord.passwordHash = passwordHash;
          userRecord.passwordResetTokenHash = null;
          userRecord.passwordResetExpiresAt = null;
        }
      },
    };

    const fakeJwtService = {
      signAsync: async (payload: any) => `jwt.${payload.sub}`,
    };

    const fakeConfigService = {
      get: (key: string) => {
        if (key === 'PASSWORD_RESET_TTL_MINUTES') return '15';
        if (key === 'NODE_ENV') return 'test';
        return undefined;
      },
    };

    return {
      service: new AuthService(
        fakeUsersService as any,
        fakeJwtService as any,
        fakeConfigService as any,
      ),
      getSavedReset: () => savedReset,
      getUpdatedPasswordHash: () => updatedPasswordHash,
    };
  }

  it('registers a user and returns accessToken', async () => {
    const { service } = createAuthService();
    const res = await service.register({
      name: 'Alice',
      email: 'alice@example.com',
      password: 'Password123!',
    });
    assert.equal(res.accessToken, 'jwt.user-1');
    assert.equal(res.user.email, 'alice@example.com');
  });

  it('logs in with valid credentials and rejects invalid credentials', async () => {
    const passwordHash = await hashPassword('Password123!');
    const { service } = createAuthService({
      id: 'user-1',
      name: 'Alice',
      email: 'alice@example.com',
      isActive: true,
      passwordHash,
    });

    const res = await service.login({
      email: 'alice@example.com',
      password: 'Password123!',
    });
    assert.equal(res.accessToken, 'jwt.user-1');

    await assert.rejects(
      () => service.login({ email: 'alice@example.com', password: 'WrongPassword' }),
      (err: unknown) => err instanceof UnauthorizedException,
    );
  });

  it('generates reset token on forgotPassword and resets password with valid token', async () => {
    const userRecord: any = {
      id: 'user-1',
      name: 'Alice',
      email: 'alice@example.com',
      isActive: true,
      passwordHash: await hashPassword('OldPassword123!'),
      passwordResetTokenHash: null,
      passwordResetExpiresAt: null,
    };
    const { service, getSavedReset, getUpdatedPasswordHash } =
      createAuthService(userRecord);

    const forgotRes = await service.forgotPassword({ email: 'alice@example.com' });
    assert.ok(forgotRes.message.includes('If an account'));
    assert.ok(getSavedReset()?.tokenHash);

    // Expired token should fail
    userRecord.passwordResetExpiresAt = new Date(Date.now() - 1000);
    await assert.rejects(
      () =>
        service.resetPassword({
          token: 'any-token',
          newPassword: 'NewPassword123!',
        }),
      (err: unknown) => err instanceof BadRequestException,
    );

    // Valid token should succeed
    const { rawToken, tokenHash } = generateResetToken();
    userRecord.passwordResetTokenHash = tokenHash;
    userRecord.passwordResetExpiresAt = new Date(Date.now() + 60_000);

    const resetRes = await service.resetPassword({
      token: rawToken,
      newPassword: 'NewPassword123!',
    });
    assert.equal(resetRes.message, 'Password has been reset successfully.');
    assert.ok(getUpdatedPasswordHash());
    assert.equal(
      await verifyPassword('NewPassword123!', getUpdatedPasswordHash()!),
      true,
    );
  });
});

