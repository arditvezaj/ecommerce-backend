import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { auditFrom } from '../common/request-audit';
import type { AuthenticatedUser, RequestWithContext } from '../common/types';
import {
  BulkReviewIdsDto,
  BulkReviewStatusDto,
  CreateReviewDto,
  ReviewQueryDto,
  ReviewReplyDto,
  ReviewStatusDto,
  UpdateReviewDto,
} from './dto/review.dto';
import { ReviewsService } from './reviews.service';

@ApiTags('reviews')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('reviews')
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  @RequirePermissions('reviews', 'view')
  list(@Query() query: ReviewQueryDto) {
    return this.reviews.list(query);
  }

  @Get(':id')
  @RequirePermissions('reviews', 'view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.reviews.get(id);
  }

  @Post()
  @RequirePermissions('reviews', 'create')
  create(
    @Body() dto: CreateReviewDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.reviews.create(dto, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Patch(':id')
  @RequirePermissions('reviews', 'update')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateReviewDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.reviews.update(id, dto, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Delete(':id')
  @RequirePermissions('reviews', 'delete')
  delete(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.reviews.delete(id, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Patch(':id/status')
  @RequirePermissions('reviews', 'approve')
  status(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewStatusDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.reviews.status(id, dto, user.id, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Post(':id/reply')
  @HttpCode(200)
  @RequirePermissions('reviews', 'update')
  reply(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewReplyDto,
    @Req() req: RequestWithContext,
  ) {
    return this.reviews.reply(id, dto.reply, auditFrom(req));
  }

  @Post('bulk-status')
  @RequirePermissions('reviews', 'approve')
  bulkStatus(
    @Body() dto: BulkReviewStatusDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.reviews.bulkStatus(dto, user.id, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Post('bulk-delete')
  @RequirePermissions('reviews', 'delete')
  bulkDelete(
    @Body() dto: BulkReviewIdsDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.reviews.bulkDelete(dto.ids, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Post('export')
  @RequirePermissions('reviews', 'export')
  export(
    @Body() query: ReviewQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.reviews.export(query, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }
}
