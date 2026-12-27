import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { SYSTEM_METRICS_QUEUE } from '../../shared/constants/monitoring';
import { QueueMonitor } from './queue-monitor.service';
import { SystemMetricsProcessor } from './system-metrics.processor';
import { SystemMetricsService } from './system-metrics.service';

@Module({
  imports: [BullModule.registerQueue({ name: SYSTEM_METRICS_QUEUE })],
  providers: [QueueMonitor, SystemMetricsService, SystemMetricsProcessor],
  exports: [QueueMonitor, SystemMetricsService],
})
export class MonitoringModule {}
