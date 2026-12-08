import { Controller, Get } from '@nestjs/common';

@Controller('health')
export class HealthController {
  @Get()
  getHealth() {
    return {
      status: 'ok',
      service: 'personal-assistant-backend',
      timestamp: new Date().toISOString(),
    };
  }
}
