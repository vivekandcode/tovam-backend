import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { listAiProviders } from './ai-provider.registry';
import { AiProviderDiscoveryService } from './ai-provider-discovery.service';
import { DiscoverModelsDto, TestConnectionDto } from './dto/ai-config.dto';
import { RateLimitGuard } from './guards/rate-limit.guard';

@Controller('ai-providers')
export class AiProvidersController {
  @Get()
  listProviders() {
    return listAiProviders();
  }
}

@Controller('ai-provider-configs')
@UseGuards(JwtAuthGuard, RateLimitGuard)
export class AiProviderConfigsController {
  constructor(
    private readonly discoveryService: AiProviderDiscoveryService,
  ) {}

  @Post('discover-models')
  @HttpCode(HttpStatus.OK)
  discoverModels(@Body() dto: DiscoverModelsDto) {
    return this.discoveryService.discoverModels(dto);
  }

  @Post('test-connection')
  @HttpCode(HttpStatus.OK)
  testConnection(@Body() dto: TestConnectionDto) {
    return this.discoveryService.testConnection(dto);
  }
}

