import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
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
import { CurrentUser, AuthUser, Roles } from '../auth/auth.types';
import { RolesGuard } from '../auth/roles.guard';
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
@Roles(UserRole.ORG_ADMIN, UserRole.MANDANT_DISPATCHER)
export class PublicFilesController {
  constructor(private service: PublicFilesService) {}

  @Get('limits')
  limits() {
    return this.service.limits();
  }

  @Get()
  list() {
    return this.service.listInbound();
  }

  @Post('uploads')
  init(@CurrentUser() user: AuthUser, @Body() dto: InitUploadDto) {
    return this.service.initUpload(user, dto);
  }

  @Get('uploads/:id')
  status(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.status(user, id);
  }

  @Post('uploads/:id/chunks/:index')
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
  complete(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.complete(user, id);
  }
}
