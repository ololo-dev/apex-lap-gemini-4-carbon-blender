import type { CarControls } from '../core/types.ts';

interface ControllableSession {
  setDemoMode(enabled: boolean): void;
  setManualControls(controls: CarControls): void;
  reset(): void;
  getState(): { readonly demoMode: boolean; readonly phase?: string };
}

type TouchAction = 'left' | 'right' | 'throttle' | 'brake' | 'boost';

const THROTTLE_KEYS = new Set(['KeyW', 'ArrowUp']);
const BRAKE_KEYS = new Set(['KeyS', 'ArrowDown', 'Space']);
const LEFT_KEYS = new Set(['KeyA', 'ArrowLeft']);
const RIGHT_KEYS = new Set(['KeyD', 'ArrowRight']);
const BOOST_KEYS = new Set(['ShiftLeft', 'ShiftRight', 'KeyB']);
const DRIVING_KEYS = new Set([
  ...THROTTLE_KEYS,
  ...BRAKE_KEYS,
  ...LEFT_KEYS,
  ...RIGHT_KEYS,
  ...BOOST_KEYS,
]);

const TOUCH_KEY_MAP: Record<TouchAction, string> = {
  left: 'TouchLeft',
  right: 'TouchRight',
  throttle: 'TouchThrottle',
  brake: 'TouchBrake',
  boost: 'TouchBoost',
};

THROTTLE_KEYS.add('TouchThrottle');
BRAKE_KEYS.add('TouchBrake');
LEFT_KEYS.add('TouchLeft');
RIGHT_KEYS.add('TouchRight');
BOOST_KEYS.add('TouchBoost');

export class InputController {
  private readonly sim: ControllableSession;
  private readonly target: EventTarget;
  private readonly touchRoot: HTMLElement | null;
  private readonly pressed = new Set<string>();
  private lastSteerDir: -1 | 0 | 1 = 0;
  private readonly onKeyDownBound: (ev: Event) => void;
  private readonly onKeyUpBound: (ev: Event) => void;
  private readonly onBlurBound: () => void;
  private readonly onPointerDownBound: (ev: Event) => void;
  private readonly onPointerUpBound: (ev: Event) => void;

  constructor(
    sim: ControllableSession,
    target: EventTarget = window,
    touchRoot: HTMLElement | null = null,
  ) {
    this.sim = sim;
    this.target = target;
    this.touchRoot = touchRoot;
    this.onKeyDownBound = (ev: Event) => this.handleKeyDown(ev as KeyboardEvent);
    this.onKeyUpBound = (ev: Event) => this.handleKeyUp(ev as KeyboardEvent);
    this.onBlurBound = () => this.clearKeys();
    this.onPointerDownBound = (ev: Event) => this.handleTouchPress(ev, true);
    this.onPointerUpBound = (ev: Event) => this.handleTouchPress(ev, false);

    this.target.addEventListener('keydown', this.onKeyDownBound);
    this.target.addEventListener('keyup', this.onKeyUpBound);
    this.target.addEventListener('blur', this.onBlurBound);

    if (this.touchRoot) {
      this.touchRoot.addEventListener('pointerdown', this.onPointerDownBound);
      this.touchRoot.addEventListener('pointerup', this.onPointerUpBound);
      this.touchRoot.addEventListener('pointercancel', this.onPointerUpBound);
      this.touchRoot.addEventListener('touchstart', this.onPointerDownBound, { passive: false });
      this.touchRoot.addEventListener('touchend', this.onPointerUpBound);
      this.touchRoot.addEventListener('touchcancel', this.onPointerUpBound);
    }
  }

  private handleTouchPress(ev: Event, isDown: boolean): void {
    const el = (ev.target as HTMLElement | null)?.closest?.('[data-touch]') as HTMLElement | null;
    if (!el) return;
    const action = el.dataset.touch as TouchAction | undefined;
    if (!action || !(action in TOUCH_KEY_MAP)) return;

    ev.preventDefault();
    const virtualCode = TOUCH_KEY_MAP[action];
    el.classList.toggle('touch-active', isDown);

    if (isDown) {
      if (this.sim.getState().demoMode) {
        this.sim.setDemoMode(false);
      }
      this.recordPress(virtualCode);
      this.syncControls();
    } else if (this.pressed.delete(virtualCode)) {
      this.syncControls();
    }
  }

  private handleKeyDown(ev: KeyboardEvent): void {
    const { code } = ev;
    if (ev.metaKey || ev.ctrlKey || ev.altKey) {
      return;
    }

    const state = this.sim.getState();
    if (code === 'KeyR' || (code === 'Enter' && state.phase === 'finished')) {
      this.pressed.clear();
      this.lastSteerDir = 0;
      if (code === 'KeyR') {
        this.sim.setDemoMode(false);
      }
      this.sim.reset();
      this.syncControls();
      return;
    }

    if (state.demoMode) {
      if (code === 'KeyM' || code === 'Escape' || DRIVING_KEYS.has(code)) {
        this.sim.setDemoMode(false);
        if (DRIVING_KEYS.has(code)) {
          ev.preventDefault();
          this.recordPress(code);
          this.syncControls();
        }
      }
      return;
    }

    if (code === 'KeyM') {
      this.pressed.clear();
      this.lastSteerDir = 0;
      this.syncControls();
      this.sim.setDemoMode(true);
      return;
    }

    if (DRIVING_KEYS.has(code)) {
      ev.preventDefault();
      this.recordPress(code);
      this.syncControls();
    }
  }

  private recordPress(code: string): void {
    this.pressed.add(code);
    if (LEFT_KEYS.has(code)) {
      this.lastSteerDir = -1;
    } else if (RIGHT_KEYS.has(code)) {
      this.lastSteerDir = 1;
    }
  }

  private handleKeyUp(ev: KeyboardEvent): void {
    if (this.pressed.delete(ev.code)) {
      this.syncControls();
    }
  }

  private clearKeys(): void {
    this.pressed.clear();
    this.lastSteerDir = 0;
    this.syncControls();
  }

  private syncControls(): void {
    this.sim.setManualControls(this.getControls());
  }

  getControls(): CarControls {
    const throttle = hasAny(this.pressed, THROTTLE_KEYS) ? 1 : 0;
    const brake = hasAny(this.pressed, BRAKE_KEYS) ? 1 : 0;
    const left = hasAny(this.pressed, LEFT_KEYS);
    const right = hasAny(this.pressed, RIGHT_KEYS);
    const boost = hasAny(this.pressed, BOOST_KEYS);
    let steer = 0;
    if (left && right) {
      steer = this.lastSteerDir;
    } else if (right) {
      steer = 1;
    } else if (left) {
      steer = -1;
    }
    return {
      throttle,
      brake,
      steer,
      boost,
    };
  }

  dispose(): void {
    this.target.removeEventListener('keydown', this.onKeyDownBound);
    this.target.removeEventListener('keyup', this.onKeyUpBound);
    this.target.removeEventListener('blur', this.onBlurBound);
    if (this.touchRoot) {
      this.touchRoot.removeEventListener('pointerdown', this.onPointerDownBound);
      this.touchRoot.removeEventListener('pointerup', this.onPointerUpBound);
      this.touchRoot.removeEventListener('pointercancel', this.onPointerUpBound);
      this.touchRoot.removeEventListener('touchstart', this.onPointerDownBound);
      this.touchRoot.removeEventListener('touchend', this.onPointerUpBound);
      this.touchRoot.removeEventListener('touchcancel', this.onPointerUpBound);
    }
  }
}

function hasAny(active: ReadonlySet<string>, candidates: ReadonlySet<string>): boolean {
  for (const key of candidates) {
    if (active.has(key)) return true;
  }
  return false;
}
