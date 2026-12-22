import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export interface Job {
  name: string;
  everyMs: number;
  run: () => Promise<unknown>;
}

const TICK_MS = 60_000;

/**
 * Recurring background work (digests, reminders, alerts). Services call
 * `register` in onModuleInit. Before each run the job is claimed in
 * Postgres, so with several API instances only one of them runs it.
 * BACKGROUND_JOBS_ENABLED=false turns all of them off on an instance.
 */
@Injectable()
export class JobsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(JobsService.name);
  private readonly jobs: Job[] = [];
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;

  constructor(private readonly prisma: PrismaService) {}

  register(job: Job) {
    this.jobs.push(job);
  }

  onApplicationBootstrap() {
    if (
      process.env.SKIP_PRISMA_CONNECT === 'true' ||
      process.env.BACKGROUND_JOBS_ENABLED === 'false'
    )
      return;
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.timer.unref();
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }

  private tick() {
    if (this.running) return;
    this.running = this.runDue().finally(() => (this.running = undefined));
  }

  /** Runs every job that is due; one failing job does not stop the others. */
  async runDue(now = new Date()) {
    for (const job of this.jobs) {
      try {
        if (await this.claim(job, now)) await job.run();
      } catch (error) {
        this.logger.error(
          `Job ${job.name} failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  private async claim(job: Job, now: Date) {
    const due = new Date(now.getTime() - job.everyMs);
    const updated = await this.prisma.scheduledJob.updateMany({
      where: { name: job.name, lastRunAt: { lte: due } },
      data: { lastRunAt: now },
    });
    if (updated.count) return true;
    try {
      await this.prisma.scheduledJob.create({
        data: { name: job.name, lastRunAt: now },
      });
      return true;
    } catch (error) {
      // The row exists: it ran recently, or another instance claimed it.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        return false;
      throw error;
    }
  }
}
