import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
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
  CreateFaqDto,
  CreatePageDto,
  UpdateFaqDto,
  UpdatePageDto,
} from './content.dto';
import { ContentService } from './content.service';

@ApiTags('content')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('faqs')
export class FaqsController {
  constructor(private readonly content: ContentService) {}

  @Get()
  @RequirePermissions('content', 'view')
  list() {
    return this.content.faqs();
  }

  @Post()
  @RequirePermissions('content', 'create')
  create(@Body() dto: CreateFaqDto, @Req() req: RequestWithContext) {
    return this.content.createFaq(dto, auditFrom(req));
  }

  @Patch(':id')
  @RequirePermissions('content', 'update')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateFaqDto,
    @Req() req: RequestWithContext,
  ) {
    return this.content.updateFaq(id, dto, auditFrom(req));
  }

  @Delete(':id')
  @RequirePermissions('content', 'delete')
  delete(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithContext,
  ) {
    return this.content.deleteFaq(id, auditFrom(req));
  }
}

@ApiTags('content')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('pages')
export class PagesController {
  constructor(private readonly content: ContentService) {}

  @Get()
  @RequirePermissions('content', 'view')
  list() {
    return this.content.pages();
  }

  @Get(':id')
  @RequirePermissions('content', 'view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.content.page(id);
  }

  @Post()
  @RequirePermissions('content', 'create')
  create(@Body() dto: CreatePageDto, @Req() req: RequestWithContext) {
    return this.content.createPage(dto, auditFrom(req));
  }

  @Patch(':id')
  @RequirePermissions('content', 'update')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePageDto,
    @Req() req: RequestWithContext,
  ) {
    return this.content.updatePage(id, dto, auditFrom(req));
  }

  @Delete(':id')
  @RequirePermissions('content', 'delete')
  delete(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: RequestWithContext,
  ) {
    return this.content.deletePage(id, auditFrom(req));
  }
}

/** Public, in the language of Accept-Language. */
@ApiTags('store-content')
@Controller('store')
export class StoreContentController {
  constructor(private readonly content: ContentService) {}

  @Get('faqs')
  faqs() {
    return this.content.publicFaqs();
  }

  @Get('pages')
  pages() {
    return this.content.publicPages();
  }

  /** `body` is Markdown. */
  @Get('pages/:slug')
  page(@Param('slug') slug: string) {
    return this.content.publicPage(slug);
  }
}
