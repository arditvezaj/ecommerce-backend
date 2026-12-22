import { Injectable, NotFoundException } from '@nestjs/common';
import type { ContentPage } from '@prisma/client';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import type { AuditLogInput } from '../audit-logs/audit-log.types';
import { cleanTranslations } from '../common/i18n/clean-translations';
import { localized } from '../common/i18n/localize';
import { err } from '../common/i18n/translate';
import { bulkResult } from '../common/utils/bulk';
import { PrismaService } from '../prisma/prisma.service';
import type {
  CreateFaqDto,
  CreatePageDto,
  UpdateFaqDto,
  UpdatePageDto,
} from './content.dto';

const FAQ_TEXT = ['question', 'answer', 'topic'] as const;
const PAGE_TEXT = ['title', 'body'] as const;
const FAQ_ORDER = [
  { displayOrder: 'asc' as const },
  { createdAt: 'asc' as const },
];

const presentPage = (page: ContentPage) => ({
  ...page,
  published: Boolean(page.publishedAt),
});

/** Questions & answers, and legal or information pages. */
@Injectable()
export class ContentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditLogsService,
  ) {}

  // ----------------------------------------------------------------- store

  async publicFaqs() {
    const rows = await this.prisma.faqItem.findMany({
      where: { active: true },
      orderBy: FAQ_ORDER,
    });
    return rows.map((row) => {
      const { id, question, answer, topic } = localized(row, FAQ_TEXT);
      return { id, question, answer, topic };
    });
  }

  async publicPages() {
    const rows = await this.prisma.contentPage.findMany({
      where: { publishedAt: { not: null } },
      orderBy: { slug: 'asc' },
    });
    return rows.map((row) => {
      const { slug, title, version, updatedAt } = localized(row, PAGE_TEXT);
      return { slug, title, version, updatedAt };
    });
  }

  async publicPage(slug: string) {
    const row = await this.prisma.contentPage.findFirst({
      where: { slug, publishedAt: { not: null } },
    });
    if (!row) throw new NotFoundException(err('page.notFound'));
    const { title, body, version, updatedAt } = localized(row, PAGE_TEXT);
    return { slug, title, body, version, updatedAt };
  }

  // ----------------------------------------------------------------- staff

  faqs() {
    return this.prisma.faqItem.findMany({ orderBy: FAQ_ORDER });
  }

  async createFaq(dto: CreateFaqDto, audit: AuditLogInput) {
    const faq = await this.prisma.faqItem.create({
      data: {
        ...dto,
        translations: cleanTranslations(dto.translations, FAQ_TEXT),
      },
    });
    await this.log(audit, 'create', 'faq', faq.id, faq.question);
    return faq;
  }

  async updateFaq(id: string, dto: UpdateFaqDto, audit: AuditLogInput) {
    await this.faq(id);
    const faq = await this.prisma.faqItem.update({
      where: { id },
      data: {
        ...dto,
        translations: cleanTranslations(dto.translations, FAQ_TEXT),
      },
    });
    await this.log(audit, 'update', 'faq', id, faq.question);
    return faq;
  }

  async deleteFaq(id: string, audit: AuditLogInput) {
    const faq = await this.faq(id);
    await this.prisma.faqItem.delete({ where: { id } });
    await this.log(audit, 'delete', 'faq', id, faq.question);
    return bulkResult([id], [id]);
  }

  async pages() {
    const rows = await this.prisma.contentPage.findMany({
      orderBy: { slug: 'asc' },
    });
    return rows.map(presentPage);
  }

  async page(id: string) {
    const page = await this.prisma.contentPage.findUnique({ where: { id } });
    if (!page) throw new NotFoundException(err('page.notFound'));
    return presentPage(page);
  }

  async createPage(dto: CreatePageDto, audit: AuditLogInput) {
    const { published, ...data } = dto;
    const page = await this.prisma.contentPage.create({
      data: {
        ...data,
        translations: cleanTranslations(dto.translations, PAGE_TEXT),
        publishedAt: published ? new Date() : null,
      },
    });
    await this.log(audit, 'create', 'page', page.id, page.slug);
    return presentPage(page);
  }

  /**
   * A changed text of a page customers can already see gets the next version,
   * so the app can ask them to accept the new terms.
   */
  async updatePage(id: string, dto: UpdatePageDto, audit: AuditLogInput) {
    const current = await this.page(id);
    const { published, ...data } = dto;
    const changed =
      (dto.body !== undefined && dto.body !== current.body) ||
      (dto.title !== undefined && dto.title !== current.title);
    const page = await this.prisma.contentPage.update({
      where: { id },
      data: {
        ...data,
        translations: cleanTranslations(dto.translations, PAGE_TEXT),
        version: changed && current.publishedAt ? { increment: 1 } : undefined,
        publishedAt:
          published === undefined
            ? undefined
            : published
              ? (current.publishedAt ?? new Date())
              : null,
      },
    });
    await this.log(audit, 'update', 'page', id, page.slug);
    return presentPage(page);
  }

  async deletePage(id: string, audit: AuditLogInput) {
    const page = await this.page(id);
    await this.prisma.contentPage.delete({ where: { id } });
    await this.log(audit, 'delete', 'page', id, page.slug);
    return bulkResult([id], [id]);
  }

  private async faq(id: string) {
    const faq = await this.prisma.faqItem.findUnique({ where: { id } });
    if (!faq) throw new NotFoundException(err('faq.notFound'));
    return faq;
  }

  private log(
    audit: AuditLogInput,
    action: string,
    entity: string,
    targetId: string,
    targetLabel: string,
  ) {
    return this.audit.write({
      ...audit,
      action,
      module: 'content',
      targetId,
      targetLabel,
      metadata: { entity },
    });
  }
}
