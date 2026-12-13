import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { QueryLookupsDto, UpsertLookupDto } from './dto/lookup.dto';
import { LookupsService } from './lookups.service';

@Controller('lookups')
@UseGuards(JwtAuthGuard)
export class LookupsController {
  constructor(private readonly lookupsService: LookupsService) {}

  @Get()
  findAll(@Query() query: QueryLookupsDto) {
    return this.lookupsService.findAll(query.type, {
      includeInactive: query.includeInactive,
      includeExpired: query.includeExpired,
    });
  }

  @Get(':type/:key')
  async findOne(
    @Param('type') type: string,
    @Param('key') key: string,
    @Query() query: QueryLookupsDto,
  ) {
    const item = await this.lookupsService.findOne(type, key, {
      includeInactive: query.includeInactive,
      includeExpired: query.includeExpired,
    });
    if (!item) {
      throw new NotFoundException(`Lookup ${type}:${key} was not found`);
    }
    return item;
  }

  @Put()
  upsert(@Body() dto: UpsertLookupDto) {
    return this.lookupsService.upsert(dto);
  }
}
