import {
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiProduces,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentCustomer } from '../auth/current-customer.decorator';
import { CustomerJwtGuard } from '../auth/customer-jwt.guard';
import type { AuthenticatedCustomer } from '../common/store.types';
import {
  INVOICE_LINK_TTL_SECONDS,
  InvoicesService,
  type RenderedInvoice,
} from './invoices.service';

/** Sends a rendered invoice as a PDF attachment with its file name. */
export const sendPdf = (
  res: Response,
  rendered: Pick<RenderedInvoice, 'pdf' | 'filename'>,
) => {
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="${rendered.filename}"`,
    'Content-Length': String(rendered.pdf.length),
    'Cache-Control': 'private, no-store',
  });
  return new StreamableFile(rendered.pdf);
};

@ApiTags('store-orders')
@ApiBearerAuth()
@UseGuards(CustomerJwtGuard)
@Controller('store/orders')
export class StoreInvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  /** The order's invoice as a PDF. 404 for missing orders and other customers' orders. */
  @Get(':id/invoice')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiProduces('application/pdf')
  @ApiOkResponse({ description: 'Invoice PDF (attachment).' })
  async download(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return sendPdf(res, await this.invoices.renderForCustomer(customer.id, id));
  }

  /**
   * A signed URL that downloads the invoice without the Bearer header (for
   * opening in a browser or share sheet). It lives for 5 minutes.
   */
  @Post(':id/invoice/link')
  @HttpCode(200)
  @ApiOkResponse({
    description: `{ url, expiresAt }; the url is valid for ${INVOICE_LINK_TTL_SECONDS} seconds.`,
  })
  link(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.invoices.signedLink(customer.id, id);
  }
}

@ApiTags('store-orders')
@Controller('store/invoices')
export class StoreInvoiceLinksController {
  constructor(private readonly invoices: InvoicesService) {}

  /** Download through a signed link from POST /store/orders/:id/invoice/link. */
  @Get('download')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Header('Referrer-Policy', 'no-referrer')
  @ApiQuery({ name: 'token', required: true })
  @ApiProduces('application/pdf')
  async download(
    @Query('token') token: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return sendPdf(res, await this.invoices.renderFromToken(token));
  }
}
