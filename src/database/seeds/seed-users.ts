import 'reflect-metadata';
import dataSource from '../data-source';
import { User } from '../../modules/users/entities/user.entity';
import { hashPassword } from '../../modules/auth/utils/password.util';

const SEED_USERS = [
  {
    email: 'admin@yopmail.com',
    name: 'admin',
    isActive: true,
    password: 'Admin@123',
  },
  {
    email: 'vivek@yopmail.com',
    name: 'vivek',
    isActive: true,
    password: 'Vivek@123',
  },
];

async function seedUsers(): Promise<void> {
  await dataSource.initialize();

  try {
    const userRepo = dataSource.getRepository(User);

    for (const item of SEED_USERS) {
      const email = item.email.trim().toLowerCase();
      const existing = await userRepo.findOne({ where: { email } });
      const passwordHash = await hashPassword(item.password);

      if (existing) {
        existing.name = item.name;
        existing.isActive = item.isActive;
        existing.passwordHash = passwordHash;
        await userRepo.save(existing);
        console.log(`Updated user: ${email}`);
      } else {
        const user = userRepo.create({
          email,
          name: item.name,
          isActive: item.isActive,
          passwordHash,
        });
        await userRepo.save(user);
        console.log(`Created user: ${email}`);
      }
    }
  } finally {
    await dataSource.destroy();
  }
}

seedUsers().catch((err) => {
  console.error('Failed to seed users:', err);
  process.exit(1);
});

