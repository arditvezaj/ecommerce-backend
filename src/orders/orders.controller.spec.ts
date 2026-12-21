import { StreamableFile } from '@nestjs/common';
import {
  PERMISSIONS_KEY,
  type RequiredPermission,
} from '../common/decorators/permissions.decorator';
import { OrdersController } from './orders.controller';

const ORDER_ID = '11111111-1111-4111-8111-111111111111';

describe('OrdersController invoice download', () => {
  const setup = () => {
    const pdf = Buffer.from('%PDF-1.7 test');
    const invoices = {
      renderIssued: jest.fn().mockResolvedValue({
        pdf,
        filename: 'invoice-INV-000042.pdf',
      }),
    };
    const controller = new OrdersController({} as any, invoices as any);
    const res = { set: jest.fn() };
    return { controller, invoices, res, pdf };
  };

  it('needs orders:view, like the order itself', () => {
    const handler = Object.getOwnPropertyDescriptor(
      OrdersController.prototype,
      'invoice',
    )?.value as object;
    const required = Reflect.getMetadata(PERMISSIONS_KEY, handler) as
      RequiredPermission[] | undefined;
    expect(required).toEqual([{ module: 'orders', action: 'view' }]);
  });

  it('sends the already issued invoice as a PDF attachment with its file name', async () => {
    const { controller, invoices, res, pdf } = setup();
    const file = await controller.invoice(ORDER_ID, res as any);

    expect(invoices.renderIssued).toHaveBeenCalledWith(ORDER_ID);
    expect(res.set).toHaveBeenCalledWith(
      expect.objectContaining({
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'attachment; filename="invoice-INV-000042.pdf"',
        'Content-Length': String(pdf.length),
      }),
    );
    expect(file).toBeInstanceOf(StreamableFile);
  });
});
