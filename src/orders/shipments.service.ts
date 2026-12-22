import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { ShipmentStatus } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import { err } from '../common/i18n/translate';
import { awardOrderPoints } from '../loyalty/loyalty-ledger';
import { STRIPE_PROVIDER } from '../payments/order-payments.service';
import { PrismaService } from '../prisma/prisma.service';
import { CustomerNotifierService } from '../push/customer-notifier.service';
import type {
  CreateShipmentDto,
  UpdateShipmentDto,
} from './dto/order-operations.dto';
import { assertApproved, isPaid, lockOrder } from './order-effects';
import { queueOrderEmail } from './order-mail-queue';
import { ORDER_INCLUDE, presentOrder } from './order.presenter';
import { mergeQuantities } from './refunds.service';

/** Parcels of an order. One order can ship in several, each with its tracking. */
@Injectable()
export class ShipmentsService {
  private readonly logger = new Logger(ShipmentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
    private readonly notifier: CustomerNotifierService,
  ) {}

  async create(
    orderId: string,
    dto: CreateShipmentDto,
    actorId: string,
    audit: AuditLogInput,
  ) {
    const { order, shipment } = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const current = await tx.order.findUnique({
        where: { id: orderId },
        include: { items: true, customer: { select: { email: true } } },
      });
      if (!current) throw new NotFoundException(err('order.notFound'));
      assertApproved(current);
      if (
        !['PENDING', 'PROCESSING', 'SHIPPED'].includes(current.status) ||
        (current.paymentProvider === STRIPE_PROVIDER && !isPaid(current))
      )
        throw new ConflictException(err('shipment.orderClosed'));

      const left = new Map(
        current.items.map((item) => [
          item.id,
          Math.max(
            0,
            item.quantity - item.shippedQuantity - item.refundedQuantity,
          ),
        ]),
      );
      const lines = dto.items
        ? mergeQuantities(dto.items)
        : [...left]
            .filter(([, quantity]) => quantity > 0)
            .map(([orderItemId, quantity]) => ({ orderItemId, quantity }));
      if (!lines.length)
        throw new ConflictException(err('shipment.nothingLeft'));
      for (const line of lines) {
        const item = current.items.find((row) => row.id === line.orderItemId);
        if (!item) throw new BadRequestException(err('order.itemNotFound'));
        const open = left.get(item.id) ?? 0;
        if (line.quantity > open) {
          throw new BadRequestException(
            err('shipment.tooMany', { name: item.name, count: open }),
          );
        }
        left.set(item.id, open - line.quantity);
        await tx.orderItem.update({
          where: { id: item.id },
          data: { shippedQuantity: { increment: line.quantity } },
        });
      }
      const complete = [...left.values()].every((quantity) => quantity === 0);
      const created = await tx.shipment.create({
        data: {
          orderId,
          carrier: dto.carrier?.trim() || null,
          trackingNumber: dto.trackingNumber?.trim() || null,
          trackingUrl: dto.trackingUrl,
          note: dto.note,
          createdById: actorId,
          items: { create: lines },
        },
      });
      const updated = await tx.order.update({
        where: { id: orderId },
        data: {
          status: complete ? 'SHIPPED' : 'PROCESSING',
          fulfillmentStatus: complete ? 'FULFILLED' : 'PARTIAL',
          timeline: {
            create: {
              status: complete ? 'SHIPPED' : 'PARTIALLY_SHIPPED',
              note:
                [created.carrier, created.trackingNumber]
                  .filter(Boolean)
                  .join(' ') || undefined,
              actorId,
              metadata: { shipmentId: created.id },
            },
          },
        },
        include: ORDER_INCLUDE,
      });
      await queueOrderEmail(
        tx,
        { ...updated, customer: current.customer },
        'order-shipped',
        created.id,
      );
      await this.audit.write(
        {
          ...audit,
          action: 'update',
          module: 'orders',
          targetId: orderId,
          targetLabel: current.number,
          metadata: { shipmentId: created.id, complete },
        },
        tx,
      );
      return { order: updated, shipment: created };
    });

    this.tell(
      order,
      shipment.trackingNumber
        ? {
            key: 'orderShippedTracked',
            params: {
              number: order.number,
              carrier: shipment.carrier ?? '',
              tracking: shipment.trackingNumber,
            },
          }
        : { key: 'orderShipped', params: { number: order.number } },
    );
    return presentOrder(order);
  }

  /** Corrects tracking, or marks a parcel delivered or failed. */
  async update(
    orderId: string,
    shipmentId: string,
    dto: UpdateShipmentDto,
    actorId: string,
    audit: AuditLogInput,
  ) {
    const { order, delivered } = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const shipment = await tx.shipment.findFirst({
        where: { id: shipmentId, orderId },
        include: { items: true },
      });
      if (!shipment) throw new NotFoundException(err('shipment.notFound'));
      const status = dto.status?.toUpperCase() as ShipmentStatus | undefined;
      // A failed parcel came back, so its units can be shipped again.
      const reopened = status === 'FAILED' && shipment.status !== 'FAILED';
      if (shipment.status === 'FAILED' && status && status !== 'FAILED')
        throw new ConflictException(err('shipment.orderClosed'));
      if (reopened) {
        for (const line of shipment.items) {
          await tx.orderItem.update({
            where: { id: line.orderItemId },
            data: { shippedQuantity: { decrement: line.quantity } },
          });
        }
      }
      await tx.shipment.update({
        where: { id: shipmentId },
        data: {
          carrier: dto.carrier?.trim(),
          trackingNumber: dto.trackingNumber?.trim(),
          trackingUrl: dto.trackingUrl,
          note: dto.note,
          status,
          deliveredAt:
            status === 'DELIVERED'
              ? (shipment.deliveredAt ?? new Date())
              : undefined,
        },
      });

      const current = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        include: {
          items: true,
          shipments: true,
          customer: { select: { email: true } },
        },
      });
      const open = !['DELIVERED', 'CANCELLED', 'REFUNDED'].includes(
        current.status,
      );
      const allDelivered =
        open &&
        current.items.every(
          (item) =>
            item.shippedQuantity + item.refundedQuantity >= item.quantity,
        ) &&
        current.shipments.every((row) => row.status !== 'SHIPPED');
      const nextStatus = allDelivered
        ? ('DELIVERED' as const)
        : reopened && open
          ? ('PROCESSING' as const)
          : undefined;
      const updated = await tx.order.update({
        where: { id: orderId },
        data: nextStatus
          ? {
              status: nextStatus,
              deliveredAt: allDelivered ? new Date() : undefined,
              fulfillmentStatus: reopened
                ? current.items.some((item) => item.shippedQuantity > 0)
                  ? 'PARTIAL'
                  : 'UNFULFILLED'
                : 'FULFILLED',
              timeline: {
                create: {
                  status: allDelivered ? 'DELIVERED' : 'SHIPMENT_FAILED',
                  note: dto.note,
                  actorId,
                  metadata: { shipmentId },
                },
              },
            }
          : {},
        include: ORDER_INCLUDE,
      });
      if (allDelivered) {
        await queueOrderEmail(
          tx,
          { ...updated, customer: current.customer },
          'order-delivered',
        );
        await awardOrderPoints(tx, orderId);
      }
      await this.audit.write(
        {
          ...audit,
          action: 'update',
          module: 'orders',
          targetId: orderId,
          targetLabel: current.number,
          metadata: { shipmentId, status: dto.status },
        },
        tx,
      );
      return { order: updated, delivered: allDelivered };
    });
    if (delivered)
      this.tell(order, {
        key: 'orderDelivered',
        params: { number: order.number },
      });
    return presentOrder(order);
  }

  private tell(
    order: { id: string; customerId: string | null; status: string },
    text: Parameters<CustomerNotifierService['notify']>[1]['text'],
  ) {
    if (!order.customerId) return;
    this.notifier
      .notify(order.customerId, {
        text,
        module: 'orders',
        targetId: order.id,
        data: { orderId: order.id, status: order.status.toLowerCase() },
      })
      .catch((error: unknown) =>
        this.logger.warn(`Shipment notification failed: ${String(error)}`),
      );
  }
}
