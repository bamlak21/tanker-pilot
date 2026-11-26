import { Worker } from 'node:worker_threads';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plan } from '@tankerpilot/shared';
import { planRoutes, type PlannerInput } from './planner.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export async function runPlannerInWorker(input: PlannerInput): Promise<Plan> {
  // In vitest/ts-node or when worker file is .ts without compiled .js, fall back cleanly if worker fails to spawn
  const workerJsPath = path.join(__dirname, 'planner.worker.js');

  return new Promise((resolve) => {
    try {
      const worker = new Worker(workerJsPath, {
        workerData: {
          input: {
            ...input,
            matrix: {
              ids: input.matrix.ids,
              distancesMiles: input.matrix.distancesMiles,
              durationsMinutes: input.matrix.durationsMinutes,
              approximate: input.matrix.approximate,
            },
          },
        },
      });

      const timer = setTimeout(() => {
        worker.terminate().catch(() => {});
        resolve(planRoutes(input));
      }, (input.timeBudgetMs ?? 2000) + 3000);

      worker.on('message', (plan: Plan) => {
        clearTimeout(timer);
        resolve(plan);
      });

      worker.on('error', () => {
        clearTimeout(timer);
        resolve(planRoutes(input));
      });
    } catch {
      resolve(planRoutes(input));
    }
  });
}
