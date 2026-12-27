import type { BaseCheckpointSaver } from '@langchain/langgraph-checkpoint';
import { PostgresSaver } from '@langchain/langgraph-checkpoint-postgres';
import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Pool } from 'pg';
import type { AppConfig } from '../../../config/configuration';
import { APP_CONFIG } from '../../../shared/constants/injection-tokens';

/** Checkpoints have their own PostgreSQL schema. Prisma manages only `public` and does not see it. */
export const CHECKPOINT_SCHEMA = 'langgraph';

/** Persists the LangGraph state after every step, in the application's PostgreSQL database. */
@Injectable()
export class CheckpointService implements OnModuleDestroy {
  private readonly logger = new Logger(CheckpointService.name);
  private readonly pool: Pool;
  private readonly postgres: PostgresSaver;
  private ready?: Promise<void>;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.pool = new Pool({ connectionString: config.databaseUrl, max: 5, connectionTimeoutMillis: 5_000 });
    // An idle connection that breaks must not end the process.
    this.pool.on('error', (error) => this.logger.warn(`Checkpoint connection lost: ${error.message}`));
    this.postgres = new PostgresSaver(this.pool, undefined, { schema: CHECKPOINT_SCHEMA });
  }

  /** Creates the tables on first use. */
  async saver(): Promise<BaseCheckpointSaver> {
    this.ready ??= this.setup();
    try {
      await this.ready;
    } catch (error) {
      this.ready = undefined;
      throw error;
    }
    return this.postgres;
  }

  async deleteThread(threadId: string): Promise<void> {
    await this.saver();
    await this.postgres.deleteThread(threadId);
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  private async setup(): Promise<void> {
    // Several workers may start at once, and CREATE … IF NOT EXISTS is not safe against that.
    const lock = await this.pool.connect();
    try {
      await lock.query(`SELECT pg_advisory_lock(hashtext('patchguard-langgraph-setup'))`);
      await this.postgres.setup();
    } finally {
      await lock.query(`SELECT pg_advisory_unlock(hashtext('patchguard-langgraph-setup'))`).catch(() => undefined);
      lock.release();
    }
  }
}
