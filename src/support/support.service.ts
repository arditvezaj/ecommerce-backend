import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Prisma, TicketStatus } from '@prisma/client';
import { resolveLocale } from '../common/i18n/locale';
import { err, t } from '../common/i18n/translate';
import { StorageService } from '../common/storage/storage.service';
import { bestEffort } from '../common/utils/best-effort';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { resolveOrderBy } from '../common/utils/sort';
import { MailService } from '../mail/mail.service';
import { buildSimpleEmail } from '../mail/simple-email';
import { PrismaService } from '../prisma/prisma.service';
import { CustomerNotifierService } from '../push/customer-notifier.service';
import { StaffNotifierService } from '../push/staff-notifier.service';
import type {
  CreateTicketDto,
  SupportMessageDto,
} from '../store/account/account.dto';
import type { AuthenticatedCustomer } from '../store/common/store.types';
import { nextSequenceValue } from '../store/invoices/invoices.service';
import type { TicketQueryDto, UpdateTicketDto } from './support.dto';

const MESSAGES = { messages: { orderBy: { createdAt: 'asc' as const } } };

/** Conversations between customers (app) and staff (panel). */
@Injectable()
export class SupportService {
  private readonly logger = new Logger(SupportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly notifier: CustomerNotifierService,
    private readonly staff: StaffNotifierService,
    private readonly mail: MailService,
  ) {}

  // ------------------------------------------------------------- customers

  async listFor(customerId: string) {
    const rows = await this.prisma.supportTicket.findMany({
      where: { customerId },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
    return rows.map(({ assignedToId: _, ...row }) => presentStatus(row));
  }

  async getFor(customerId: string, id: string) {
    const ticket = await this.prisma.supportTicket.findFirst({
      where: { id, customerId },
      include: MESSAGES,
    });
    if (!ticket) throw new NotFoundException(err('ticket.notFound'));
    const { assignedToId: _, messages, ...row } = ticket;
    return {
      ...presentStatus(row),
      messages: messages.map(({ staffId, ...message }) => ({
        ...message,
        fromStaff: Boolean(staffId),
      })),
    };
  }

  async open(customer: AuthenticatedCustomer, dto: CreateTicketDto) {
    const images = this.storage.assertUploaded(dto.images);
    if (dto.orderId) {
      const order = await this.prisma.order.findFirst({
        where: { id: dto.orderId, customerId: customer.id },
        select: { id: true },
      });
      if (!order) throw new NotFoundException(err('order.notFound'));
    }
    const ticket = await this.prisma.$transaction(async (tx) =>
      tx.supportTicket.create({
        data: {
          number: `SUP-${String(await nextSequenceValue(tx, 'support')).padStart(6, '0')}`,
          customerId: customer.id,
          orderId: dto.orderId,
          subject: dto.subject.trim(),
          messages: { create: { body: dto.message.trim(), images } },
        },
      }),
    );
    this.alertStaff(customer, ticket);
    return this.getFor(customer.id, ticket.id);
  }

  /** A new message reopens the conversation. */
  async writeFor(
    customer: AuthenticatedCustomer,
    id: string,
    dto: SupportMessageDto,
  ) {
    await this.getFor(customer.id, id);
    const images = this.storage.assertUploaded(dto.images);
    const ticket = await this.prisma.supportTicket.update({
      where: { id },
      data: {
        status: 'OPEN',
        messages: { create: { body: dto.message.trim(), images } },
      },
    });
    this.alertStaff(customer, ticket);
    return this.getFor(customer.id, id);
  }

  // ----------------------------------------------------------------- staff

  async list(query: TicketQueryDto) {
    const search = containsInsensitive(query.search);
    const where: Prisma.SupportTicketWhereInput = {
      status: query.status?.toUpperCase() as TicketStatus | undefined,
      assignedToId: query.assignedToId,
      customerId: query.customerId,
      OR: search
        ? [
            { number: search },
            { subject: search },
            { customer: { name: search } },
            { customer: { email: search } },
          ]
        : undefined,
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.supportTicket.findMany({
        where,
        include: {
          customer: { select: { id: true, name: true, email: true } },
        },
        orderBy: resolveOrderBy(
          query,
          { updatedAt: 'updatedAt', createdAt: 'createdAt', status: 'status' },
          'updatedAt',
        ),
        ...toSkipTake(query),
      }),
      this.prisma.supportTicket.count({ where }),
    ]);
    return collectionResponse(rows.map(presentStatus), total, query);
  }

  async get(id: string) {
    const ticket = await this.prisma.supportTicket.findUnique({
      where: { id },
      include: {
        customer: {
          select: { id: true, name: true, email: true, phone: true },
        },
        ...MESSAGES,
      },
    });
    if (!ticket) throw new NotFoundException(err('ticket.notFound'));
    const order = ticket.orderId
      ? await this.prisma.order.findUnique({
          where: { id: ticket.orderId },
          select: { id: true, number: true },
        })
      : null;
    return { ...presentStatus(ticket), order };
  }

  async reply(id: string, message: string, staffId: string) {
    await this.get(id);
    const author = await this.prisma.user.findUniqueOrThrow({
      where: { id: staffId },
      select: { id: true, name: true },
    });
    const body = message.trim();
    const ticket = await this.prisma.supportTicket.update({
      where: { id },
      data: {
        status: 'WAITING_CUSTOMER',
        messages: {
          create: { body, staffId: author.id, staffName: author.name },
        },
      },
      include: {
        customer: {
          select: {
            name: true,
            email: true,
            status: true,
            pushTokens: { take: 1, select: { locale: true } },
          },
        },
      },
    });
    await bestEffort(this.logger, `Notification for ${ticket.number}`, () =>
      this.notifier.notify(ticket.customerId, {
        text: { key: 'supportReply', params: { subject: ticket.subject } },
        module: 'support',
        targetId: id,
        data: { ticketId: id },
      }),
    );
    // Not awaited: staff should not wait for the mail server.
    if (this.mail.configured && ticket.customer.status === 'ACTIVE')
      void bestEffort(this.logger, `Email for ${ticket.number}`, () =>
        this.emailReply(ticket, body),
      );
    return this.get(id);
  }

  async update(id: string, dto: UpdateTicketDto) {
    await this.get(id);
    await this.prisma.supportTicket.update({
      where: { id },
      data: {
        status: dto.status?.toUpperCase() as TicketStatus | undefined,
        assignedToId: dto.assignedToId,
      },
    });
    return this.get(id);
  }

  // -------------------------------------------------------------- internals

  private async emailReply(
    ticket: {
      number: string;
      customer: {
        name: string;
        email: string;
        pushTokens: Array<{ locale: string | null }>;
      };
    },
    body: string,
  ) {
    const settings = await this.prisma.appSettings.findUnique({
      where: { singleton: true },
    });
    const locale = resolveLocale(
      ticket.customer.pushTokens[0]?.locale,
      settings?.defaultLocale,
    );
    await this.mail.send({
      to: ticket.customer.email,
      ...buildSimpleEmail({
        locale,
        storeName: settings?.storeName ?? 'AG Market',
        customerName: ticket.customer.name,
        subject: t('email.support.subject', { number: ticket.number }, locale),
        paragraphs: [body],
      }),
    });
  }

  private alertStaff(
    customer: AuthenticatedCustomer,
    ticket: { id: string; subject: string },
  ) {
    void this.staff.notify({
      text: {
        key: 'supportTicket',
        params: { customer: customer.name, subject: ticket.subject },
      },
      module: 'support',
      targetId: ticket.id,
      audience: { module: 'support', action: 'update' },
    });
  }
}

const presentStatus = <T extends { status: TicketStatus }>(ticket: T) => ({
  ...ticket,
  status: ticket.status.toLowerCase(),
});
