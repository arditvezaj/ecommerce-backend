import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { GiftCard, Prisma } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import { INTL_LOCALE, resolveLocale } from '../common/i18n/locale';
import { err, t } from '../common/i18n/translate';
import { toNumber } from '../common/utils/number';
import {
  collectionResponse,
  containsInsensitive,
  toSkipTake,
} from '../common/utils/pagination';
import { resolveOrderBy } from '../common/utils/sort';
import { MailService } from '../mail/mail.service';
import { buildSimpleEmail } from '../mail/simple-email';
import { PrismaService } from '../prisma/prisma.service';
import type {
  CreateGiftCardDto,
  GiftCardQueryDto,
  UpdateGiftCardDto,
} from './gift-card.dto';
import { generateGiftCardCode, hashGiftCardCode } from './gift-card-ledger';

const present = ({ codeHash: _, ...card }: GiftCard) => ({
  ...card,
  initialBalance: toNumber(card.initialBalance),
  balance: toNumber(card.balance),
});

@Injectable()
export class GiftCardsService {
  private readonly logger = new Logger(GiftCardsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
    private readonly mail: MailService,
  ) {}

  async list(query: GiftCardQueryDto) {
    const search = containsInsensitive(query.search);
    const where: Prisma.GiftCardWhereInput = {
      active: query.active,
      OR: search
        ? [
            { last4: search },
            { recipientEmail: search },
            { recipientName: search },
          ]
        : undefined,
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.giftCard.findMany({
        where,
        orderBy: resolveOrderBy(query, {
          createdAt: 'createdAt',
          balance: 'balance',
          expiresAt: 'expiresAt',
        }),
        ...toSkipTake(query),
      }),
      this.prisma.giftCard.count({ where }),
    ]);
    return collectionResponse(rows.map(present), total, query);
  }

  async get(id: string) {
    const card = await this.prisma.giftCard.findUnique({
      where: { id },
      include: { transactions: { orderBy: { createdAt: 'desc' } } },
    });
    if (!card) throw new NotFoundException(err('giftCard.notFound'));
    const { transactions, ...row } = card;
    return {
      ...present(row),
      transactions: transactions.map((entry) => ({
        ...entry,
        amount: toNumber(entry.amount),
      })),
    };
  }

  /** The full `code` is in this answer only; afterwards just its last 4 letters are known. */
  async create(dto: CreateGiftCardDto, audit: AuditLogInput) {
    const code = generateGiftCardCode();
    const card = await this.prisma.giftCard.create({
      data: {
        codeHash: hashGiftCardCode(code),
        last4: code.slice(-4),
        initialBalance: dto.amount,
        balance: dto.amount,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
        recipientEmail: dto.recipientEmail?.toLowerCase().trim(),
        recipientName: dto.recipientName?.trim(),
        message: dto.message?.trim(),
        createdById: audit.actorId,
        transactions: { create: { amount: dto.amount, note: 'Issued' } },
      },
    });
    await this.audit.write({
      ...audit,
      action: 'create',
      module: 'coupons',
      targetId: card.id,
      targetLabel: `Gift card …${card.last4}`,
      metadata: { entity: 'gift-card', amount: dto.amount },
    });
    return { ...present(card), code, emailed: await this.email(card, code) };
  }

  async update(id: string, dto: UpdateGiftCardDto, audit: AuditLogInput) {
    await this.get(id);
    const card = await this.prisma.giftCard.update({
      where: { id },
      data: {
        active: dto.active,
        expiresAt:
          dto.expiresAt === undefined
            ? undefined
            : dto.expiresAt
              ? new Date(dto.expiresAt)
              : null,
      },
    });
    await this.audit.write({
      ...audit,
      action: 'update',
      module: 'coupons',
      targetId: id,
      targetLabel: `Gift card …${card.last4}`,
      metadata: { entity: 'gift-card', active: card.active },
    });
    return this.get(id);
  }

  private async email(card: GiftCard, code: string) {
    if (!card.recipientEmail || !this.mail.configured) return false;
    const settings = await this.prisma.appSettings.findUnique({
      where: { singleton: true },
    });
    const locale = resolveLocale(settings?.defaultLocale);
    const store = settings?.storeName ?? 'AG Market';
    const amount = new Intl.NumberFormat(INTL_LOCALE[locale], {
      style: 'currency',
      currency: settings?.currency ?? 'EUR',
    }).format(toNumber(card.initialBalance));
    try {
      await this.mail.send({
        to: card.recipientEmail,
        ...buildSimpleEmail({
          locale,
          storeName: store,
          customerName: card.recipientName ?? '',
          subject: t('email.giftCard.subject', { store }, locale),
          paragraphs: [
            ...(card.message ? [card.message] : []),
            t('email.giftCard.body', { amount }, locale),
          ],
          rows: [
            { label: t('email.label.code', {}, locale), value: code },
            ...(card.expiresAt
              ? [
                  {
                    label: t('email.label.validUntil', {}, locale),
                    value: new Intl.DateTimeFormat(INTL_LOCALE[locale], {
                      dateStyle: 'medium',
                    }).format(card.expiresAt),
                  },
                ]
              : []),
          ],
        }),
      });
      return true;
    } catch (error) {
      this.logger.warn(
        `Gift card email failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }
}
