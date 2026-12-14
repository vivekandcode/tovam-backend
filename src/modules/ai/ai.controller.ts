import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { AiConfigService } from './ai-config.service';
import { AiService, AiStreamEvent } from './ai.service';
import { AiChatDto } from './dto/ai-chat.dto';
import {
  CreateProviderConnectionDto,
  ReorderAiConfigsDto,
  UpdateAiModelDto,
  UpdateProviderConnectionDto,
} from './dto/ai-config.dto';

@Controller('ai')
@UseGuards(JwtAuthGuard)
export class AiController {
  constructor(
    private readonly aiConfigService: AiConfigService,
    private readonly aiService: AiService,
  ) {}

  // --- Provider Connections (1 Provider -> Many Models) ---
  @Get('providers')
  listProviders(@CurrentUser() user: AuthenticatedUser) {
    return this.aiConfigService.findAllProviders(user.id);
  }

  @Get('providers/:id')
  getProvider(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.aiConfigService.findOneProvider(user.id, id);
  }

  @Post('providers')
  createProvider(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateProviderConnectionDto,
  ) {
    return this.aiConfigService.createProvider(user.id, dto);
  }

  @Patch('providers/:id')
  updateProvider(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateProviderConnectionDto,
  ) {
    return this.aiConfigService.updateProvider(user.id, id, dto);
  }

  @Delete('providers/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeProvider(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.aiConfigService.removeProvider(user.id, id);
  }

  @Post('providers/:id/discover-models')
  @HttpCode(HttpStatus.OK)
  discoverProviderModels(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.aiConfigService.discoverModelsForProvider(user.id, id);
  }

  // --- Individual Models & Fallback Chain ---
  @Get('models')
  listModels(@CurrentUser() user: AuthenticatedUser) {
    return this.aiConfigService.findAllModels(user.id);
  }

  @Get('models/:id')
  getModel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.aiConfigService.findOneModel(user.id, id);
  }

  @Patch('models/reorder')
  reorderModels(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ReorderAiConfigsDto,
  ) {
    return this.aiConfigService.reorderModels(user.id, dto.orderedIds);
  }

  @Patch('models/:id')
  updateModel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateAiModelDto,
  ) {
    return this.aiConfigService.updateModel(user.id, id, dto);
  }

  @Post('models/:id/activate')
  @HttpCode(HttpStatus.OK)
  activateModel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.aiConfigService.activateModel(user.id, id);
  }

  @Post('models/:id/refresh-quota')
  @HttpCode(HttpStatus.OK)
  refreshModelQuota(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.aiConfigService.refreshQuota(user.id, id);
  }

  @Delete('models/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeModel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.aiConfigService.removeModel(user.id, id);
  }

  // --- Backwards-compatible /ai/config aliases ---
  @Get('config')
  listConfigs(@CurrentUser() user: AuthenticatedUser) {
    return this.aiConfigService.findAllModels(user.id);
  }

  @Post('config/:id/refresh-quota')
  @HttpCode(HttpStatus.OK)
  refreshQuota(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.aiConfigService.refreshQuota(user.id, id);
  }

  @Post('chat')
  @HttpCode(HttpStatus.OK)
  chat(@CurrentUser() user: AuthenticatedUser, @Body() dto: AiChatDto) {
    return this.aiService.chat(user.id, dto);
  }

  @Post('chat/stream')
  async chatStream(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: AiChatDto,
    @Res() res: Response,
  ) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableFinished) {
        abortController.abort(new Error('Client disconnected'));
      }
    };
    res.on('close', onClose);

    const writeEvent = (event: AiStreamEvent) => {
      if (!res.writableEnded && !abortController.signal.aborted) {
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      }
    };

    try {
      await this.aiService.chatStream(
        user.id,
        dto,
        writeEvent,
        abortController.signal,
      );
    } catch (error) {
      if (!abortController.signal.aborted) {
        const message =
          error instanceof Error ? error.message : 'Assistant streaming failed';
        writeEvent({ type: 'error', message });
      }
    } finally {
      res.off('close', onClose);
      if (!res.writableEnded) {
        res.end();
      }
    }
  }
}
