import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Express, Request, Response } from 'express';
import { AppModule } from './app.module';

let cachedServer: Express | null = null;

async function createApp(): Promise<Express> {
  if (cachedServer) {
    return cachedServer;
  }

  const app = await NestFactory.create(AppModule);

  app.setGlobalPrefix('api');
  app.enableCors({
    origin:
      process.env.FRONTEND_ORIGIN?.split(',').map((origin) => origin.trim()) ??
      'http://localhost:5173',
    credentials: true,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  await app.init();
  cachedServer = app.getHttpAdapter().getInstance() as Express;
  return cachedServer;
}

export default async function handler(req: Request, res: Response) {
  const server = await createApp();
  return server(req, res);
}

if (!process.env.VERCEL) {
  void createApp().then((server) => {
    const port = Number(process.env.PORT ?? 3000);
    server.listen(port, '0.0.0.0');
  });
}
