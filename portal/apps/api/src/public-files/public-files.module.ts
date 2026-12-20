import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { PublicFilesController } from './public-files.controller';
import { PublicFilesService } from './public-files.service';

@Module({
  imports: [AuditModule],
  controllers: [PublicFilesController],
  providers: [PublicFilesService],
})
export class PublicFilesModule {}
