import { wrapAngle } from './circuit.ts';
import type { CarState, GhostPose } from './types.ts';

interface GhostSample extends GhostPose {
  readonly time: number;
}

export class GhostTracker {
  private currentSamples: GhostSample[] = [];
  private bestSamples: readonly GhostSample[] | null = null;
  private bestLapDuration: number | null = null;
  private originClock = 0;

  reset(): void {
    this.currentSamples = [];
    this.bestSamples = null;
    this.bestLapDuration = null;
    this.originClock = 0;
  }

  anchorStartLine(currentLapClock: number, car: CarState): void {
    this.originClock = currentLapClock;
    this.currentSamples = [
      {
        time: 0,
        x: car.x,
        z: car.z,
        heading: car.heading,
        wheelSteerAngle: car.wheelSteerAngle,
        wheelSpinAngle: car.wheelSpinAngle,
      },
    ];
  }

  recordSample(currentLapClock: number, car: CarState): void {
    const relTime = Math.max(0, currentLapClock - this.originClock);
    const prev = this.currentSamples[this.currentSamples.length - 1];
    if (prev && relTime <= prev.time && this.currentSamples.length > 0 && relTime === 0) {
      this.currentSamples[0] = {
        time: 0,
        x: car.x,
        z: car.z,
        heading: car.heading,
        wheelSteerAngle: car.wheelSteerAngle,
        wheelSpinAngle: car.wheelSpinAngle,
      };
      return;
    }
    this.currentSamples.push({
      time: relTime,
      x: car.x,
      z: car.z,
      heading: car.heading,
      wheelSteerAngle: car.wheelSteerAngle,
      wheelSpinAngle: car.wheelSpinAngle,
    });
  }

  onLapCompleted(officialLapDuration: number, carAtLine?: CarState): void {
    if (
      this.currentSamples.length >= 2 &&
      (this.bestLapDuration === null || officialLapDuration < this.bestLapDuration)
    ) {
      this.bestLapDuration = officialLapDuration;
      this.bestSamples = this.currentSamples;
    }
    this.originClock = 0;
    this.currentSamples = carAtLine
      ? [
          {
            time: 0,
            x: carAtLine.x,
            z: carAtLine.z,
            heading: carAtLine.heading,
            wheelSteerAngle: carAtLine.wheelSteerAngle,
            wheelSpinAngle: carAtLine.wheelSpinAngle,
          },
        ]
      : [];
  }

  getPoseAtTime(lapClockSeconds: number): GhostPose | null {
    const samples = this.bestSamples;
    if (!samples || samples.length === 0 || lapClockSeconds < 0) {
      return null;
    }
    const last = samples[samples.length - 1]!;
    if (lapClockSeconds > last.time + 0.15) {
      return null;
    }
    if (lapClockSeconds <= samples[0]!.time || samples.length === 1) {
      const first = samples[0]!;
      return {
        x: first.x,
        z: first.z,
        heading: first.heading,
        wheelSteerAngle: first.wheelSteerAngle,
        wheelSpinAngle: first.wheelSpinAngle,
      };
    }
    if (lapClockSeconds >= last.time) {
      return {
        x: last.x,
        z: last.z,
        heading: last.heading,
        wheelSteerAngle: last.wheelSteerAngle,
        wheelSpinAngle: last.wheelSpinAngle,
      };
    }

    let lo = 0;
    let hi = samples.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (samples[mid]!.time <= lapClockSeconds) {
        lo = mid;
      } else {
        hi = mid;
      }
    }

    const s0 = samples[lo]!;
    const s1 = samples[hi]!;
    const span = s1.time - s0.time;
    const w = span > 1e-9 ? (lapClockSeconds - s0.time) / span : 0;

    return {
      x: s0.x + (s1.x - s0.x) * w,
      z: s0.z + (s1.z - s0.z) * w,
      heading: s0.heading + wrapAngle(s1.heading - s0.heading) * w,
      wheelSteerAngle: s0.wheelSteerAngle + (s1.wheelSteerAngle - s0.wheelSteerAngle) * w,
      wheelSpinAngle: s0.wheelSpinAngle + (s1.wheelSpinAngle - s0.wheelSpinAngle) * w,
    };
  }
}
