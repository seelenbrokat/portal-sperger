import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { IsOptional, IsString, MinLength } from 'class-validator';
import { CurrentUser, AuthUser, Roles } from '../auth/auth.types';
import { RolesGuard } from '../auth/roles.guard';
import { Public } from '../auth/public.decorator';
import { SmsService } from './sms.service';

class ContactDto {
  @IsString()
  @MinLength(1)
  name!: string;

  @IsString()
  @MinLength(5)
  phone!: string;

  @IsOptional()
  @IsString()
  note?: string;
}

class ContactPatchDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  note?: string;
}

class TemplateDto {
  @IsString()
  @MinLength(1)
  name!: string;

  @IsString()
  @MinLength(1)
  body!: string;
}

class TemplatePatchDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  body?: string;
}

class SendDto {
  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  contactId?: string;

  @IsOptional()
  @IsString()
  text?: string;

  @IsOptional()
  @IsString()
  templateId?: string;
}

class WebhookDto {
  @IsOptional()
  @IsString()
  to?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  text?: string;

  @IsOptional()
  @IsString()
  message?: string;
}

@Controller('sms')
export class SmsController {
  constructor(private service: SmsService) {}

  @Get('status')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ORG_ADMIN, UserRole.MANDANT_DISPATCHER)
  status() {
    return this.service.status();
  }

  @Get('webhook-info')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ORG_ADMIN)
  webhookInfo() {
    return this.service.webhookInfo();
  }

  @Get('contacts')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ORG_ADMIN, UserRole.MANDANT_DISPATCHER)
  contacts(@CurrentUser() user: AuthUser) {
    return this.service.listContacts(user);
  }

  @Post('contacts')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ORG_ADMIN, UserRole.MANDANT_DISPATCHER)
  createContact(@CurrentUser() user: AuthUser, @Body() dto: ContactDto) {
    return this.service.createContact(user, dto);
  }

  @Patch('contacts/:id')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ORG_ADMIN, UserRole.MANDANT_DISPATCHER)
  updateContact(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: ContactPatchDto) {
    return this.service.updateContact(user, id, dto);
  }

  @Delete('contacts/:id')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ORG_ADMIN, UserRole.MANDANT_DISPATCHER)
  deleteContact(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.deleteContact(user, id);
  }

  @Get('templates')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ORG_ADMIN, UserRole.MANDANT_DISPATCHER)
  templates(@CurrentUser() user: AuthUser) {
    return this.service.listTemplates(user);
  }

  @Post('templates')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ORG_ADMIN, UserRole.MANDANT_DISPATCHER)
  createTemplate(@CurrentUser() user: AuthUser, @Body() dto: TemplateDto) {
    return this.service.createTemplate(user, dto);
  }

  @Patch('templates/:id')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ORG_ADMIN, UserRole.MANDANT_DISPATCHER)
  updateTemplate(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: TemplatePatchDto,
  ) {
    return this.service.updateTemplate(user, id, dto);
  }

  @Delete('templates/:id')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ORG_ADMIN, UserRole.MANDANT_DISPATCHER)
  deleteTemplate(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.deleteTemplate(user, id);
  }

  @Get('messages')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ORG_ADMIN, UserRole.MANDANT_DISPATCHER)
  messages(@CurrentUser() user: AuthUser) {
    return this.service.listMessages(user);
  }

  @Post('send')
  @UseGuards(RolesGuard)
  @Roles(UserRole.ORG_ADMIN, UserRole.MANDANT_DISPATCHER)
  send(@CurrentUser() user: AuthUser, @Body() dto: SendDto) {
    return this.service.sendFromUser(user, dto);
  }

  /**
   * Externer SMS-Versand.
   * Auth: Header X-Sms-Webhook-Secret oder Authorization: Bearer <SMS_WEBHOOK_SECRET>
   */
  @Public()
  @Post('webhook')
  webhook(
    @Headers('x-sms-webhook-secret') headerSecret: string | undefined,
    @Headers('authorization') authorization: string | undefined,
    @Body() dto: WebhookDto,
  ) {
    const bearer = authorization?.toLowerCase().startsWith('bearer ')
      ? authorization.slice(7).trim()
      : undefined;
    this.service.assertWebhookSecret(headerSecret, bearer);
    return this.service.sendFromWebhook(dto);
  }
}
