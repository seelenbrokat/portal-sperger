import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Res,
  UnauthorizedException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { SkipThrottle } from '@nestjs/throttler';
import { memoryStorage } from 'multer';
import { UserRole } from '@prisma/client';
import { IsNumber, IsOptional, IsString, Max, Min, MinLength } from 'class-validator';
import { Type } from 'class-transformer';
import type { Response } from 'express';
import { CurrentUser, AuthUser, Roles } from '../auth/auth.types';
import { RolesGuard } from '../auth/roles.guard';
import { Public } from '../auth/public.decorator';
import { PublicFilesService } from './public-files.service';

class InitUploadDto {
  @IsString()
  @MinLength(1)
  fileName!: string;

  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(20 * 1024 * 1024 * 1024)
  size!: number;

  @IsOptional()
  @IsString()
  contentType?: string;
}

@Controller('public-files')
@SkipThrottle()
@UseGuards(RolesGuard)
export class PublicFilesController {
  constructor(private service: PublicFilesService) {}

  @Get('limits')
  @Roles(UserRole.ORG_ADMIN, UserRole.MANDANT_DISPATCHER)
  limits() {
    return this.service.limits();
  }

  @Get()
  @Roles(UserRole.ORG_ADMIN, UserRole.MANDANT_DISPATCHER)
  list() {
    return this.service.listAll();
  }

  @Post(':folder/:fileName/download-link')
  @Roles(UserRole.ORG_ADMIN, UserRole.MANDANT_DISPATCHER)
  downloadLink(
    @CurrentUser() user: AuthUser,
    @Param('folder') folder: string,
    @Param('fileName') fileName: string,
  ) {
    return this.service.createDownloadLink(user, folder, decodeURIComponent(fileName));
  }

  /**
   * Browser-Download (auch große Dateien): mit Login-Header ODER kurzlebigem Token `t`.
   */
  @Public()
  @Get(':folder/:fileName/download')
  download(
    @CurrentUser() user: AuthUser | undefined,
    @Param('folder') folder: string,
    @Param('fileName') fileName: string,
    @Query('t') token: string | undefined,
    @Res() res: Response,
  ) {
    const decoded = decodeURIComponent(fileName);
    if (!token?.trim() && !user) {
      throw new UnauthorizedException('Nicht angemeldet');
    }
    const { stream, fileName: safeName, sizeBytes } = this.service.openDownload(
      user || null,
      folder,
      decoded,
      token,
    );
    const headerName = safeName.replace(/["\r\n]/g, '');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${headerName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`,
    );
    res.setHeader('Cache-Control', 'private, no-store');
    if (sizeBytes > 0) res.setHeader('Content-Length', String(sizeBytes));
    stream.on('error', (err) => {
      if (!res.headersSent) {
        res.status(404).json({ message: 'Datei nicht lesbar', statusCode: 404 });
      } else {
        res.destroy(err);
      }
    });
    stream.pipe(res);
  }

  @Post('uploads')
  @Roles(UserRole.ORG_ADMIN, UserRole.MANDANT_DISPATCHER)
  init(@CurrentUser() user: AuthUser, @Body() dto: InitUploadDto) {
    return this.service.initUpload(user, dto);
  }

  @Get('uploads/:id')
  @Roles(UserRole.ORG_ADMIN, UserRole.MANDANT_DISPATCHER)
  status(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.status(user, id);
  }

  @Post('uploads/:id/chunks/:index')
  @Roles(UserRole.ORG_ADMIN, UserRole.MANDANT_DISPATCHER)
  @UseInterceptors(
    FileInterceptor('chunk', {
      storage: memoryStorage(),
      limits: { fileSize: 9 * 1024 * 1024 }, // 8 MB chunk + overhead
    }),
  )
  saveChunk(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('index', ParseIntPipe) index: number,
    @UploadedFile() chunk: Express.Multer.File,
  ) {
    return this.service.saveChunk(user, id, index, chunk);
  }

  @Post('uploads/:id/complete')
  @Roles(UserRole.ORG_ADMIN, UserRole.MANDANT_DISPATCHER)
  complete(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.complete(user, id);
  }
}
