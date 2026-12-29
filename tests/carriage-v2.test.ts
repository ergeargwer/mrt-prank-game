import { describe, expect, it } from 'vitest';
import {
  CAR_DIMENSIONS,
  createMrtScene,
  DOOR_CLEAR_HEIGHT,
  DOOR_CLEAR_WIDTH,
  SEAT_DEPTH,
} from '../src/scene/MrtScene';
import { brushedSteelTexture } from '../src/scene/carriageTextures';

describe('carriage v2 phase 1', () => {
  it('exports the intended dimensions', () => {
    expect(DOOR_CLEAR_WIDTH).toBe(1.5);
    expect(DOOR_CLEAR_HEIGHT).toBe(1.86);
    expect(SEAT_DEPTH).toBe(0.535);
    expect(CAR_DIMENSIONS).toEqual({ length: 12.8, width: 2.9, height: 2.38 });
  });

  it('preserves advertising slots and static colliders in Node', () => {
    expect(brushedSteelTexture()).toBeNull();
    const carriage = createMrtScene();
    expect(carriage.adDesignIds()).toHaveLength(14);
    expect(carriage.staticColliders).toHaveLength(18);
    expect(() => carriage.setDoorOpen01(1)).not.toThrow();
    carriage.dispose();
  });
});
