import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'crypto';
import { normalizePhoneE164, phoneDigitsForSmsGateway } from '@sperger/shared';
import { AuthUser } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';

const MAX_BODY = 612;
const DEFAULT_TEMPLATES = [
  { name: 'Rückruf', body: 'Sperger Spedition: Bitte um Rückruf.' },
  { name: 'Verzögerung', body: 'Sperger Spedition: Ihre Sendung verzögert sich. Wir melden uns.' },
  { name: 'Abholung bereit', body: 'Sperger Spedition: Die Ware steht zur Abholung bereit.' },
];

@Injectable()
export class SmsService {
  private readonly logger = new Logger(SmsService.name);

  constructor(
    private prisma: PrismaService,
    private config: ConfigService,
    private audit: AuditService,
  ) {}

  status() {
    const token = this.apiToken();
    return {
      enabled: this.enabled(),
      configured: Boolean(token),
      apiBase: this.apiBase(),
      webhookPath: '/api/sms/webhook',
    };
  }

  webhookInfo() {
    const secret = this.webhookSecret();
    return {
      urlPath: '/api/sms/webhook',
      header: 'X-Sms-Webhook-Secret',
      configured: Boolean(secret),
      secret: secret || null,
    };
  }

  async listContacts(user: AuthUser) {
    return this.prisma.smsContact.findMany({
      where: { organizationId: user.organizationId },
      orderBy: { name: 'asc' },
    });
  }

  async createContact(user: AuthUser, data: { name: string; phone: string; note?: string }) {
    const phone = this.requirePhone(data.phone);
    const name = String(data.name || '').trim();
    if (!name) throw new BadRequestException('Name fehlt');
    const row = await this.prisma.smsContact.create({
      data: {
        organizationId: user.organizationId,
        name,
        phone,
        note: data.note?.trim() || null,
      },
    });
    await this.audit.log(user.id, 'sms.contact.create', 'SmsContact', row.id, { name, phone });
    return row;
  }

  async updateContact(
    user: AuthUser,
    id: string,
    data: { name?: string; phone?: string; note?: string | null },
  ) {
    await this.requireContact(user, id);
    const row = await this.prisma.smsContact.update({
      where: { id },
      data: {
        ...(data.name != null ? { name: String(data.name).trim() } : {}),
        ...(data.phone != null ? { phone: this.requirePhone(data.phone) } : {}),
        ...(data.note !== undefined ? { note: data.note?.trim() || null } : {}),
      },
    });
    return row;
  }

  async deleteContact(user: AuthUser, id: string) {
    await this.requireContact(user, id);
    await this.prisma.smsContact.delete({ where: { id } });
    await this.audit.log(user.id, 'sms.contact.delete', 'SmsContact', id);
    return { ok: true };
  }

  async listTemplates(user: AuthUser) {
    await this.ensureDefaultTemplates(user.organizationId);
    return this.prisma.smsTemplate.findMany({
      where: { organizationId: user.organizationId },
      orderBy: { name: 'asc' },
    });
  }

  async createTemplate(user: AuthUser, data: { name: string; body: string }) {
    const name = String(data.name || '').trim();
    const body = this.requireBody(data.body);
    if (!name) throw new BadRequestException('Name fehlt');
    const row = await this.prisma.smsTemplate.create({
      data: { organizationId: user.organizationId, name, body },
    });
    await this.audit.log(user.id, 'sms.template.create', 'SmsTemplate', row.id, { name });
    return row;
  }

  async updateTemplate(user: AuthUser, id: string, data: { name?: string; body?: string }) {
    await this.requireTemplate(user, id);
    return this.prisma.smsTemplate.update({
      where: { id },
      data: {
        ...(data.name != null ? { name: String(data.name).trim() } : {}),
        ...(data.body != null ? { body: this.requireBody(data.body) } : {}),
      },
    });
  }

  async deleteTemplate(user: AuthUser, id: string) {
    await this.requireTemplate(user, id);
    await this.prisma.smsTemplate.delete({ where: { id } });
    await this.audit.log(user.id, 'sms.template.delete', 'SmsTemplate', id);
    return { ok: true };
  }

  async listMessages(user: AuthUser) {
    return this.prisma.smsMessage.findMany({
      where: { organizationId: user.organizationId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async sendFromUser(
    user: AuthUser,
    data: { phone?: string; contactId?: string; text?: string; templateId?: string },
  ) {
    const phone = await this.resolvePhone(user.organizationId, data.phone, data.contactId);
    const text = await this.resolveText(user.organizationId, data.text, data.templateId);
    return this.dispatch({
      organizationId: user.organizationId,
      phone,
      text,
      source: 'portal',
      createdById: user.id,
    });
  }

  assertWebhookSecret(headerSecret?: string, bearer?: string) {
    const expected = this.webhookSecret();
    if (!expected) throw new ServiceUnavailableException('SMS-Webhook ist nicht konfiguriert');
    const got = String(headerSecret || bearer || '').trim();
    const a = Buffer.from(got);
    const b = Buffer.from(expected);
    if (!got || a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new UnauthorizedException('Webhook-Secret ungültig');
    }
  }

  async sendFromWebhook(data: { to?: string; phone?: string; text?: string; message?: string }) {
    const organizationId = await this.defaultOrganizationId();
    const phone = this.requirePhone(data.to || data.phone || '');
    const text = this.requireBody(data.text || data.message || '');
    return this.dispatch({
      organizationId,
      phone,
      text,
      source: 'webhook',
      createdById: null,
    });
  }

  private async dispatch(opts: {
    organizationId: string;
    phone: string;
    text: string;
    source: string;
    createdById: string | null;
  }) {
    if (!this.enabled()) throw new ServiceUnavailableException('SMS ist deaktiviert');
    const result = await this.sendViaLinkMobility(opts.phone, opts.text);
    const row = await this.prisma.smsMessage.create({
      data: {
        organizationId: opts.organizationId,
        toPhone: opts.phone,
        body: opts.text,
        status: result.ok ? 'sent' : 'failed',
        transferId: result.transferId || null,
        error: result.error || null,
        source: opts.source,
        createdById: opts.createdById,
      },
    });
    if (opts.createdById) {
      await this.audit.log(opts.createdById, 'sms.send', 'SmsMessage', row.id, {
        to: opts.phone,
        source: opts.source,
        ok: result.ok,
      });
    }
    if (!result.ok) {
      throw new BadRequestException(result.error || 'SMS-Versand fehlgeschlagen');
    }
    return {
      ok: true,
      id: row.id,
      phone: opts.phone,
      transferId: result.transferId || null,
      method: 'linkmobility-api',
    };
  }

  private async sendViaLinkMobility(phone: string, text: string) {
    const token = this.apiToken();
    const digits = phoneDigitsForSmsGateway(phone);
    if (!token || !digits) {
      return { ok: false, error: 'sms_api_not_configured' };
    }
    try {
      const res = await fetch(`${this.apiBase()}/rest/smsmessaging/text`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          recipientAddressList: [digits],
          messageContent: text,
          contentCategory: 'informational',
          test: false,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        statusCode?: number;
        statusMessage?: string;
        transferId?: string;
      } | null;
      const status = Number(json?.statusCode || 0);
      const ok = res.status === 200 && (status === 2000 || status === 2001);
      if (!ok) {
        this.logger.warn(
          `Link Mobility SMS fehlgeschlagen http=${res.status} status=${status} ${json?.statusMessage || ''}`,
        );
      }
      return {
        ok,
        error: ok ? null : `sms_api_${status || res.status}`,
        transferId: json?.transferId || '',
      };
    } catch (err: any) {
      this.logger.warn(`Link Mobility SMS Fehler: ${err?.message || err}`);
      return { ok: false, error: 'sms_api_unreachable', transferId: '' };
    }
  }

  private async resolvePhone(organizationId: string, phone?: string, contactId?: string) {
    if (contactId) {
      const contact = await this.prisma.smsContact.findFirst({
        where: { id: contactId, organizationId },
      });
      if (!contact) throw new NotFoundException('Kontakt nicht gefunden');
      return contact.phone;
    }
    return this.requirePhone(phone || '');
  }

  private async resolveText(organizationId: string, text?: string, templateId?: string) {
    if (text?.trim()) return this.requireBody(text);
    if (templateId) {
      const tpl = await this.prisma.smsTemplate.findFirst({
        where: { id: templateId, organizationId },
      });
      if (!tpl) throw new NotFoundException('Vorlage nicht gefunden');
      return this.requireBody(tpl.body);
    }
    throw new BadRequestException('SMS-Text fehlt');
  }

  private requirePhone(raw: string) {
    const phone = normalizePhoneE164(raw);
    if (!phone) throw new BadRequestException('Ungültige Telefonnummer');
    return phone;
  }

  private requireBody(raw: string) {
    const text = String(raw || '').trim();
    if (!text) throw new BadRequestException('SMS-Text fehlt');
    if (text.length > MAX_BODY) {
      throw new BadRequestException(`SMS zu lang (max. ${MAX_BODY} Zeichen)`);
    }
    return text;
  }

  private async requireContact(user: AuthUser, id: string) {
    const row = await this.prisma.smsContact.findFirst({
      where: { id, organizationId: user.organizationId },
    });
    if (!row) throw new NotFoundException('Kontakt nicht gefunden');
    return row;
  }

  private async requireTemplate(user: AuthUser, id: string) {
    const row = await this.prisma.smsTemplate.findFirst({
      where: { id, organizationId: user.organizationId },
    });
    if (!row) throw new NotFoundException('Vorlage nicht gefunden');
    return row;
  }

  private async ensureDefaultTemplates(organizationId: string) {
    const count = await this.prisma.smsTemplate.count({ where: { organizationId } });
    if (count > 0) return;
    await this.prisma.smsTemplate.createMany({
      data: DEFAULT_TEMPLATES.map((t) => ({ organizationId, ...t })),
    });
  }

  private async defaultOrganizationId() {
    const slug = this.config.get<string>('SMS_ORGANIZATION_SLUG')?.trim();
    const org = slug
      ? await this.prisma.organization.findUnique({ where: { slug } })
      : await this.prisma.organization.findFirst({ where: { active: true }, orderBy: { createdAt: 'asc' } });
    if (!org) throw new ServiceUnavailableException('Keine Organisation für SMS');
    return org.id;
  }

  private enabled() {
    const flag = String(this.config.get('LINKMOBILITY_SMS_ENABLED') ?? '1').trim().toLowerCase();
    return !['0', 'false', 'off', 'no'].includes(flag);
  }

  private apiToken() {
    return String(this.config.get('LINKMOBILITY_ACCESS_TOKEN') || '').trim();
  }

  private apiBase() {
    return String(this.config.get('LINKMOBILITY_API_BASE') || 'https://api.linkmobility.eu').replace(
      /\/$/,
      '',
    );
  }

  private webhookSecret() {
    return String(this.config.get('SMS_WEBHOOK_SECRET') || '').trim();
  }
}
