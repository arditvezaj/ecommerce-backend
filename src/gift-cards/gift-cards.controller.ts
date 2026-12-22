import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { auditFrom } from '../common/request-audit';
import type { RequestWithContext } from '../common/types';
import {
  CreateGiftCardDto,
  GiftCardQueryDto,
  UpdateGiftCardDto,
} from './gift-card.dto';
import { GiftCardsService } from './gift-cards.service';

@ApiTags('gift-cards')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('gift-cards')
export class GiftCardsController {
  constructor(private readonly giftCards: GiftCardsService) {}

  @Get()
  @RequirePermissions('coupons', 'view')
  list(@Query() query: GiftCardQueryDto) {
    return this.giftCards.list(query);
  }

  @Get(':id')
  @RequirePermissions('coupons', 'view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.giftCards.get(id);
  }

  @Post()
  @RequirePermissions('coupons', 'create')
  create(@Body() dto: CreateGiftCardDto, @Req() req: RequestWithContext) {
    return this.giftCards.create(dto, auditFrom(req));
  }

  @Patch(':id')
  @RequirePermissions('coupons', 'update')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateGiftCardDto,
    @Req() req: RequestWithContext,
  ) {
    return this.giftCards.update(id, dto, auditFrom(req));
  }
}
