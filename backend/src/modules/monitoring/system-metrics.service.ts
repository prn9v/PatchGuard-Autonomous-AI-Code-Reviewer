import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { QueueMonitor, type QueueState } from './queue-monitor.service';

const KEEP_MS = 14 * 24 * 3600 * 1_000;

export interface MetricSeries {
  name: string;
  points: { at: Date; value: number }[];
}

/** Stores how the queues were doing, for the charts on the analytics page. */
@Injectable()
export class SystemMetricsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly monitor: QueueMonitor,
  ) {}

  queues(): Promise<QueueState[]> {
    return this.monitor.read();
  }

  async record(now = new Date()): Promise<void> {
    const queues = await this.monitor.read();
    await this.prisma.systemMetric.createMany({
      data: queues.flatMap(({ name, workers, waiting, failed }) => [
        { metricName: `${name}.waiting`, metricValue: waiting, recordedAt: now },
        { metricName: `${name}.failed`, metricValue: failed, recordedAt: now },
        { metricName: `${name}.workers`, metricValue: workers, recordedAt: now },
      ]),
    });
    await this.prisma.systemMetric.deleteMany({ where: { recordedAt: { lt: new Date(now.getTime() - KEEP_MS) } } });
  }

  /** Averages of each hour of the last day. */
  async history(): Promise<MetricSeries[]> {
    const rows = await this.prisma.$queryRaw<{ name: string; at: Date; value: number }[]>`
      SELECT "metricName" AS "name", date_trunc('hour', "recordedAt") AS "at", avg("metricValue")::float8 AS "value"
      FROM "SystemMetric" WHERE "recordedAt" >= now() - interval '1 day'
      GROUP BY 1, 2 ORDER BY 1, 2`;
    const series = new Map<string, MetricSeries>();
    for (const { name, at, value } of rows) {
      const entry = series.get(name) ?? { name, points: [] };
      series.set(name, entry);
      entry.points.push({ at, value });
    }
    return [...series.values()];
  }
}
