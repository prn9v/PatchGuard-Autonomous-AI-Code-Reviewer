import { Module } from '@nestjs/common';
import { MonitoringModule } from '../monitoring/monitoring.module';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';

@Module({ imports: [MonitoringModule], controllers: [AnalyticsController], providers: [AnalyticsService] })
export class AnalyticsModule {}
