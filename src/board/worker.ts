/**
 * Routing runs here, off the main thread, so a large board never blocks
 * scrolling or input. The worker is stateless: scene in, plan out.
 */

import { planBoard, type PlanOptions } from './plan';
import type { BoardPlan, Scene } from './types';

export interface PlanRequest {
  id: number;
  scene: Scene;
  options?: PlanOptions;
}

export interface PlanResponse {
  id: number;
  plan?: BoardPlan;
  error?: string;
}

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<PlanRequest>) => void) | null;
  postMessage(msg: PlanResponse): void;
};

scope.onmessage = (e) => {
  const { id, scene, options } = e.data;
  try {
    scope.postMessage({ id, plan: planBoard(scene, options) });
  } catch (err) {
    scope.postMessage({ id, error: String(err) });
  }
};
