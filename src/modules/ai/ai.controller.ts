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
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/strategies/jwt.strategy';
import { AiConfigService } from './ai-config.service';
import { AiService } from './ai.service';
import { AiChatDto } from './dto/ai-chat.dto';
import {
  CreateAiConfigDto,
  UpdateAiConfigDto,
} from './dto/ai-config.dto';

@Controller('ai')
@UseGuards(JwtAuthGuard)
export class AiController {
  constructor(
    private readonly aiConfigService: AiConfigService,
    private readonly aiService: AiService,
  ) {}

  @Get('config')
  listConfigs(@CurrentUser() user: AuthenticatedUser) {
    return this.aiConfigService.findAll(user.id);
  }

  @Get('config/:id')
  getConfig(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.aiConfigService.findOne(user.id, id);
  }

  @Post('config')
  createConfig(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateAiConfigDto,
  ) {
    return this.aiConfigService.create(user.id, dto);
  }

  @Patch('config/:id')
  updateConfig(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateAiConfigDto,
  ) {
    return this.aiConfigService.update(user.id, id, dto);
  }

  @Post('config/:id/activate')
  @HttpCode(HttpStatus.OK)
  activateConfig(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.aiConfigService.activate(user.id, id);
  }

  @Post('config/:id/refresh-quota')
  @HttpCode(HttpStatus.OK)
  refreshQuota(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.aiConfigService.refreshQuota(user.id, id);
  }

  @Delete('config/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeConfig(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.aiConfigService.remove(user.id, id);
  }

  @Post('chat')
  @HttpCode(HttpStatus.OK)
  chat(@CurrentUser() user: AuthenticatedUser, @Body() dto: AiChatDto) {
    return this.aiService.chat(user.id, dto);
  }

  @Post('conversations/:id/summarize')
  @HttpCode(HttpStatus.OK)
  summarizeConversation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.aiService.refreshConversationSummary(user.id, id);
  }
}
