import { parentPort, workerData } from 'node:worker_threads';
import type { PlannerInput } from './planner.js';
import { planRoutes } from './planner.js';

interface SerializedMatrix {
  ids: string[];
  distancesMiles: number[][];
  durationsMinutes: number[][];
  approximate: boolean;
}

interface WorkerPayload {
  input: Omit<PlannerInput, 'matrix'> & { matrix: SerializedMatrix };
}

const payload = workerData as WorkerPayload;
const indexById = new Map(payload.input.matrix.ids.map((id, idx) => [id, idx]));

const plan = planRoutes({
  ...payload.input,
  matrix: {
    ...payload.input.matrix,
    indexById,
  },
});

parentPort?.postMessage(plan);
