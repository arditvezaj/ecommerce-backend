import {
  BadRequestException,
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
  UploadedFile,
  UseGuards,
  UseInterceptors,
  ParseUUIDPipe,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { err } from '../common/i18n/translate';
import { auditFrom } from '../common/request-audit';
import type { AuthenticatedUser, RequestWithContext } from '../common/types';
import {
  BulkProductIdsDto,
  BulkProductStatusDto,
  CreateProductDto,
  ProductQueryDto,
  UpdateProductDto,
} from './dto/product.dto';
import { ProductImportService } from './product-import.service';
import { ProductsService } from './products.service';

@ApiTags('products')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('products')
export class ProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly importer: ProductImportService,
  ) {}

  @Get()
  @RequirePermissions('products', 'view')
  list(@Query() query: ProductQueryDto) {
    return this.products.list(query);
  }

  @Get('all')
  @RequirePermissions('products', 'view')
  all() {
    return this.products.all();
  }

  @Get(':id')
  @RequirePermissions('products', 'view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.products.get(id);
  }

  @Post()
  @RequirePermissions('products', 'create')
  create(
    @Body() dto: CreateProductDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.products.create(dto, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Patch(':id')
  @RequirePermissions('products', 'update')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.products.update(id, dto, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Delete(':id')
  @RequirePermissions('products', 'delete')
  delete(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.products.delete(id, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  /**
   * CSV upload (`file`, UTF-8, at most 2 MB): creates or updates by `sku`.
   * `?dryRun=true` only checks it. `{ created, updated, errors: [{ row, sku, message }] }`
   */
  @Post('import')
  @HttpCode(200)
  @RequirePermissions('products', 'create')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 2_097_152 } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    },
  })
  @ApiQuery({ name: 'dryRun', required: false, type: Boolean })
  import(
    @Req() req: RequestWithContext,
    @UploadedFile() file?: Express.Multer.File,
    @Query('dryRun') dryRun?: string,
  ) {
    if (!file) throw new BadRequestException(err('import.invalidFile'));
    return this.importer.run(
      file.buffer.toString('utf8'),
      dryRun === 'true',
      auditFrom(req),
    );
  }

  @Post('bulk-delete')
  @RequirePermissions('products', 'delete')
  bulkDelete(
    @Body() dto: BulkProductIdsDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.products.bulkDelete(dto.ids, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Post('bulk-status')
  @RequirePermissions('products', 'update')
  bulkStatus(
    @Body() dto: BulkProductStatusDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.products.bulkStatus(dto, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }

  @Post('export')
  @RequirePermissions('products', 'export')
  export(
    @Body() query: ProductQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: RequestWithContext,
  ) {
    return this.products.export(query, {
      actorId: user.id,
      requestId: req.requestId,
      ip: req.ip,
    });
  }
}
