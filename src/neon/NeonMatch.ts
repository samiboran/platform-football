import Phaser from 'phaser';
import * as C from './config';
import { Atmosphere } from './atmosphere';

type Side = 1 | 2;

interface Vec {
  x: number;
  y: number;
}

/** Input for one frame — the same shape for the human and the AI. */
interface Intent {
  move: Vec; // -1..1
  shot: boolean; // pressed this frame
  slide: boolean; // pressed this frame
}

interface Player {
  side: Side;
  color: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: Vec;
  slideT: number; // >0 while sliding
  recoverT: number; // >0 while recovering from a slide
  cooldown: number;
  slideDir: Vec;
  shotBuffer: number; // >0 while a şut press is still "live"
  aim: Vec; // last stick direction, used for the shot
}

const len = (v: Vec): number => Math.hypot(v.x, v.y);
const norm = (v: Vec): Vec => {
  const l = len(v);
  return l > 1e-6 ? { x: v.x / l, y: v.y / l } : { x: 0, y: 0 };
};

/**
 * NEON — simplified futuristic version (Sami, 04.12.2026).
 * Top-down single-colour court, two players, only slide (kayma) and şut.
 * The ball takes the colour of whoever hit it last and drags a tennis-style
 * light beam behind it. Wide goals + slow players = you slide to save,
 * or meet the shot with a one-touch şut to send it straight back faster.
 */
export class NeonMatch extends Phaser.Scene {
  private p1!: Player;
  private p2!: Player;
  private ball = { x: 0, y: 0, vx: 0, vy: 0 };
  private ballOwner: Side | 0 = 0; // who hit it last (colour)
  private holder: Side | 0 = 0; // who has it at their feet
  private holdT = 0;
  private rally = 1;
  private trail: Vec[] = [];
  private score: Record<Side, number> = { 1: 0, 2: 0 };
  private timeLeft = C.MATCH_SECONDS;
  private hitstop = 0;
  private serveT = 0;
  private ended = false;
  private lastToucher: Side | 0 = 0;
  private touchLock = 0; // short window where the hitter can't re-trap their own shot

  private atmos!: Atmosphere;
  private gCourt!: Phaser.GameObjects.Graphics;
  private gTrail!: Phaser.GameObjects.Graphics;
  private gActors!: Phaser.GameObjects.Graphics;
  private gUi!: Phaser.GameObjects.Graphics;
  private scoreText!: Phaser.GameObjects.Text;
  private timeText!: Phaser.GameObjects.Text;
  private bannerText!: Phaser.GameObjects.Text;

  // input
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private joyId: number | null = null;
  private joyBase: Vec = { x: 140, y: 430 };
  private joyVec: Vec = { x: 0, y: 0 };
  private touchShot = false;
  private touchSlide = false;
  private isTouch = false;

  // AI
  private aiThink = 0;
  private aiTarget: Vec = { x: C.AI_HOME_X, y: C.COURT_MID_Y };
  private aiHoldFor = 0;

  constructor() {
    super('NeonMatch');
  }

  create(): void {
    this.cameras.main.setBackgroundColor(C.BG_COLOR);
    this.gCourt = this.add.graphics().setDepth(-2);
    this.atmos = new Atmosphere(this);
    this.gTrail = this.add.graphics().setDepth(2).setBlendMode(Phaser.BlendModes.ADD);
    this.gActors = this.add.graphics().setDepth(3);
    this.gUi = this.add.graphics().setDepth(10);
    this.drawCourt();

    const font = '"Orbitron", "Segoe UI", system-ui, sans-serif';
    this.scoreText = this.add.text(C.GAME_W / 2, 24, '', { fontFamily: font, fontSize: '28px', color: '#ffffff' }).setOrigin(0.5).setDepth(11);
    this.timeText = this.add.text(C.GAME_W / 2, 50, '', { fontFamily: font, fontSize: '13px', color: '#21e6ff' }).setOrigin(0.5).setDepth(11);
    this.bannerText = this.add.text(C.GAME_W / 2, C.COURT_MID_Y, '', { fontFamily: font, fontSize: '56px', color: '#ffffff' }).setOrigin(0.5).setDepth(12).setAlpha(0);
    this.bannerText.setShadow(0, 0, '#ffffff', 18, true, true);
    this.scoreText.setShadow(0, 0, '#9d7bff', 12, true, true);

    this.p1 = this.makePlayer(1);
    this.p2 = this.makePlayer(2);
    this.setupInput();
    this.resetPositions(1);
    if (new URLSearchParams(location.search).has('debug')) (window as unknown as { __neon: NeonMatch }).__neon = this;
  }

  // ------------------------------------------------------------------ setup

  private makePlayer(side: Side): Player {
    return {
      side,
      color: side === 1 ? C.P1_COLOR : C.P2_COLOR,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      facing: { x: side === 1 ? 1 : -1, y: 0 },
      slideT: 0,
      recoverT: 0,
      cooldown: 0,
      slideDir: { x: 0, y: 0 },
      shotBuffer: 0,
      aim: { x: 0, y: 0 },
    };
  }

  /** Kick-off: ball waits in front of the side that serves. */
  private resetPositions(serve: Side): void {
    for (const p of [this.p1, this.p2]) {
      p.x = p.side === 1 ? C.COURT_LEFT + 110 : C.COURT_RIGHT - 110;
      p.y = C.COURT_MID_Y;
      p.vx = p.vy = 0;
      p.slideT = p.recoverT = p.cooldown = p.shotBuffer = 0;
      p.facing = { x: p.side === 1 ? 1 : -1, y: 0 };
    }
    const sx = serve === 1 ? (C.COURT_LEFT + C.MID_X) / 2 : (C.MID_X + C.COURT_RIGHT) / 2;
    this.ball = { x: sx, y: C.COURT_MID_Y, vx: 0, vy: 0 };
    this.ballOwner = 0;
    this.holder = 0;
    this.lastToucher = 0;
    this.rally = 1;
    this.trail = [];
  }

  private setupInput(): void {
    const kb = this.input.keyboard!;
    this.keys = kb.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,J,K,SPACE,SHIFT,Z,X') as Record<string, Phaser.Input.Keyboard.Key>;
    this.input.mouse?.disableContextMenu();
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (p.wasTouch) this.isTouch = true;
      if (!p.wasTouch) {
        if (p.rightButtonDown()) this.touchSlide = true;
        else this.touchShot = true;
        return;
      }
      if (Phaser.Math.Distance.Between(p.x, p.y, C.BTN_SHOT.x, C.BTN_SHOT.y) < C.BTN_SHOT.r + 14) this.touchShot = true;
      else if (Phaser.Math.Distance.Between(p.x, p.y, C.BTN_SLIDE.x, C.BTN_SLIDE.y) < C.BTN_SLIDE.r + 14) this.touchSlide = true;
      else if (p.x < C.GAME_W * 0.5 && this.joyId === null) {
        this.joyId = p.id;
        this.joyBase = { x: p.x, y: p.y };
        this.joyVec = { x: 0, y: 0 };
      }
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (p.id !== this.joyId) return;
      const d = { x: p.x - this.joyBase.x, y: p.y - this.joyBase.y };
      const l = len(d);
      if (l > C.JOY_RADIUS) {
        // drag the base along so the thumb never runs out of stick
        this.joyBase.x = p.x - (d.x / l) * C.JOY_RADIUS;
        this.joyBase.y = p.y - (d.y / l) * C.JOY_RADIUS;
      }
      this.joyVec = { x: Phaser.Math.Clamp(d.x / C.JOY_RADIUS, -1, 1), y: Phaser.Math.Clamp(d.y / C.JOY_RADIUS, -1, 1) };
      if (len(this.joyVec) < 0.18) this.joyVec = { x: 0, y: 0 };
    });
    const up = (p: Phaser.Input.Pointer): void => {
      if (p.id === this.joyId) {
        this.joyId = null;
        this.joyVec = { x: 0, y: 0 };
      }
    };
    this.input.on('pointerup', up);
    this.input.on('pointerupoutside', up);
  }

  private humanIntent(): Intent {
    const k = this.keys;
    let mx = (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0);
    let my = (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0);
    if (this.joyId !== null) {
      mx = this.joyVec.x;
      my = this.joyVec.y;
    }
    const jd = Phaser.Input.Keyboard.JustDown;
    const shot = this.touchShot || jd(k.J) || jd(k.SPACE) || jd(k.Z);
    const slide = this.touchSlide || jd(k.K) || jd(k.SHIFT) || jd(k.X);
    this.touchShot = this.touchSlide = false;
    const m = { x: mx, y: my };
    return { move: len(m) > 1 ? norm(m) : m, shot, slide };
  }

  // ------------------------------------------------------------------ AI

  /** Where will the ball cross x = lineX? null if it isn't coming. */
  private predictY(lineX: number): number | null {
    const b = this.ball;
    if (Math.abs(b.vx) < 1 || (lineX - b.x) / b.vx < 0) return null;
    let t = (lineX - b.x) / b.vx;
    let y = b.y + b.vy * t;
    const top = C.COURT_TOP + C.BALL_RADIUS;
    const bot = C.COURT_BOTTOM - C.BALL_RADIUS;
    const h = bot - top;
    // unfold wall bounces
    let rel = (y - top) % (2 * h);
    if (rel < 0) rel += 2 * h;
    y = rel <= h ? top + rel : bot - (rel - h);
    t = Math.max(t, 0);
    return y;
  }

  private aiIntent(dt: number): Intent {
    const me = this.p2;
    const b = this.ball;
    const intent: Intent = { move: { x: 0, y: 0 }, shot: false, slide: false };
    this.aiThink -= dt;
    const incoming = b.vx > 60 && this.holder !== 2;

    if (this.aiThink <= 0) {
      this.aiThink = C.AI_REACTION_S;
      if (this.holder === 2) {
        this.aiTarget = { x: me.x, y: me.y };
      } else if (incoming) {
        const lineX = Math.min(Math.max(me.x, C.MID_X + 60), C.AI_HOME_X);
        const py = this.predictY(lineX);
        this.aiTarget = { x: lineX, y: py ?? C.COURT_MID_Y };
      } else if (b.x > C.MID_X) {
        this.aiTarget = { x: b.x + 14, y: b.y }; // loose ball in my half: go get it
      } else {
        this.aiTarget = { x: C.AI_HOME_X, y: Phaser.Math.Linear(C.COURT_MID_Y, b.y, 0.5) };
      }
    }

    const to = { x: this.aiTarget.x - me.x, y: this.aiTarget.y - me.y };
    if (len(to) > 6) intent.move = norm(to);

    // Holding: wait a moment, then aim somewhere and shoot.
    if (this.holder === 2) {
      this.aiHoldFor -= dt;
      intent.move = { x: 0, y: 0 };
      if (this.aiHoldFor <= 0) {
        me.aim = norm({ x: -1, y: Phaser.Math.FloatBetween(-1.4, 1.4) });
        intent.shot = true;
      }
      return intent;
    }

    const dBall = Math.hypot(b.x - me.x, b.y - me.y);
    if (incoming && dBall < C.SHOT_REACH * 1.6 && Math.random() < C.AI_SHOT_CHANCE * dt * 12) {
      me.aim = norm({ x: -1, y: Phaser.Math.FloatBetween(-1.1, 1.1) });
      intent.shot = true;
    }
    // Out of reach in time? Slide at it.
    if (incoming && dBall < C.AI_SLIDE_TRIGGER_DIST && len(to) > 70 && me.cooldown <= 0) {
      const tSlide = { x: this.aiTarget.x - me.x, y: this.aiTarget.y - me.y };
      intent.move = norm(tSlide);
      intent.slide = true;
    }
    return intent;
  }

  // ------------------------------------------------------------------ simulation

  update(_t: number, dtMs: number): void {
    const dt = Math.min(dtMs / 1000, 1 / 30);
    if (this.ended) {
      const i = this.humanIntent();
      if (i.shot || i.slide) this.scene.restart();
      this.render();
      return;
    }
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      this.render();
      return;
    }
    if (this.serveT > 0) {
      this.serveT -= dt;
      if (this.serveT <= 0) this.bannerText.setAlpha(0);
      this.render();
      return;
    }

    this.timeLeft -= dt;
    if (this.timeLeft <= 0) {
      this.endMatch();
      return;
    }

    const i1 = this.humanIntent();
    if (len(i1.move) > 0.2) this.p1.aim = { ...i1.move };
    else this.p1.aim = { x: 0, y: 0 };
    const i2 = this.aiIntent(dt);

    this.stepPlayer(this.p1, i1, dt);
    this.stepPlayer(this.p2, i2, dt);
    this.stepBall(dt);
    this.render();
  }

  private stepPlayer(p: Player, intent: Intent, dt: number): void {
    p.cooldown = Math.max(0, p.cooldown - dt);
    p.shotBuffer = Math.max(0, p.shotBuffer - dt);
    if (intent.shot) p.shotBuffer = C.SHOT_BUFFER_S;
    if (len(intent.move) > 0.2) p.facing = norm(intent.move);

    if (intent.slide && p.cooldown <= 0 && p.slideT <= 0 && p.recoverT <= 0 && this.holder !== p.side) {
      p.slideDir = len(intent.move) > 0.2 ? norm(intent.move) : { ...p.facing };
      p.slideT = C.SLIDE_TIME;
      p.cooldown = C.SLIDE_COOLDOWN;
    }

    if (p.slideT > 0) {
      p.slideT -= dt;
      p.vx = p.slideDir.x * C.SLIDE_SPEED;
      p.vy = p.slideDir.y * C.SLIDE_SPEED;
      if (p.slideT <= 0) p.recoverT = C.SLIDE_RECOVERY;
    } else if (p.recoverT > 0) {
      p.recoverT -= dt;
      p.vx *= 0.8;
      p.vy *= 0.8;
    } else {
      const tx = intent.move.x * C.PLAYER_SPEED;
      const ty = intent.move.y * C.PLAYER_SPEED;
      const a = C.PLAYER_ACCEL * dt;
      p.vx += Phaser.Math.Clamp(tx - p.vx, -a, a);
      p.vy += Phaser.Math.Clamp(ty - p.vy, -a, a);
    }

    p.x += p.vx * dt;
    p.y += p.vy * dt;
    const r = C.PLAYER_RADIUS;
    const minX = p.side === 1 ? C.COURT_LEFT + r : C.MID_X + r;
    const maxX = p.side === 1 ? C.MID_X - r : C.COURT_RIGHT - r;
    p.x = Phaser.Math.Clamp(p.x, minX, maxX);
    p.y = Phaser.Math.Clamp(p.y, C.COURT_TOP + r, C.COURT_BOTTOM - r);

    this.interact(p);
  }

  /** Ball ↔ player: one-touch şut, trap, slide catch or body bounce. */
  private interact(p: Player): void {
    const b = this.ball;
    const dx = b.x - p.x;
    const dy = b.y - p.y;
    const d = Math.hypot(dx, dy);
    const speed = Math.hypot(b.vx, b.vy);
    const ownSideBall = p.side === 1 ? b.x <= C.MID_X : b.x >= C.MID_X;

    // Holding: ball glued in front of the feet.
    if (this.holder === p.side) {
      const f = p.facing;
      b.x = p.x + f.x * (C.PLAYER_RADIUS + C.BALL_RADIUS + 2);
      b.y = p.y + f.y * (C.PLAYER_RADIUS + C.BALL_RADIUS + 2);
      b.vx = b.vy = 0;
      this.holdT += 1 / 60;
      if (p.shotBuffer > 0 || this.holdT > C.HOLD_MAX_S) {
        const auto = p.shotBuffer <= 0;
        this.kick(p, auto ? C.AUTO_KICK_SPEED_MULT : 1, false);
      }
      return;
    }
    if (!ownSideBall || this.holder !== 0) return;
    if (this.touchLock > 0 && this.lastToucher === p.side) return;

    // 1) One-touch şut — the rally weapon.
    if (p.shotBuffer > 0 && d < C.SHOT_REACH) {
      const coming = speed > 120 && (dx * b.vx + dy * b.vy) < 0;
      this.kick(p, 1, coming);
      return;
    }
    // 2) Slide catch.
    if (p.slideT > 0 && d < C.PLAYER_RADIUS + C.BALL_RADIUS + C.SLIDE_CATCH_REACH) {
      this.trap(p);
      p.slideT = 0;
      p.recoverT = C.SLIDE_RECOVERY;
      return;
    }
    // 3) Body contact.
    if (d < C.PLAYER_RADIUS + C.BALL_RADIUS) {
      if (speed <= C.TRAP_MAX_SPEED) {
        this.trap(p);
      } else {
        const n = norm({ x: dx, y: dy });
        const vn = b.vx * n.x + b.vy * n.y;
        b.vx = (b.vx - 2 * vn * n.x) * C.BODY_BOUNCE;
        b.vy = (b.vy - 2 * vn * n.y) * C.BODY_BOUNCE;
        b.x = p.x + n.x * (C.PLAYER_RADIUS + C.BALL_RADIUS + 1);
        b.y = p.y + n.y * (C.PLAYER_RADIUS + C.BALL_RADIUS + 1);
        this.rally = 1;
        this.flash(p.x, p.y, p.color, 0.5);
      }
    }
  }

  private trap(p: Player): void {
    this.holder = p.side;
    this.holdT = 0;
    this.rally = 1;
    this.ballOwner = p.side;
    this.flash(this.ball.x, this.ball.y, p.color, 0.6);
  }

  private kick(p: Player, mult: number, oneTouch: boolean): void {
    const fwd = p.side === 1 ? 1 : -1;
    let dir = len(p.aim) > 0.2 ? norm(p.aim) : { x: fwd, y: 0 };
    // keep the shot pointed at the other half, inside the cone
    const maxA = Phaser.Math.DegToRad(C.SHOT_MAX_ANGLE_DEG);
    let ang = Math.atan2(dir.y, dir.x * fwd);
    ang = Phaser.Math.Clamp(ang, -maxA, maxA);
    dir = { x: Math.cos(ang) * fwd, y: Math.sin(ang) };

    if (oneTouch) this.rally = Math.min(C.RALLY_MAX, this.rally + C.RALLY_STEP);
    else this.rally = 1;
    const s = C.SHOT_SPEED * this.rally * mult;
    this.ball.vx = dir.x * s;
    this.ball.vy = dir.y * s;
    this.holder = 0;
    this.ballOwner = p.side;
    this.lastToucher = p.side;
    this.touchLock = 0.25;
    p.shotBuffer = 0;
    this.hitstop = oneTouch ? C.HITSTOP_RALLY_S : C.HITSTOP_S;
    this.cameras.main.shake(C.SHAKE_MS, C.SHAKE_INTENSITY * (oneTouch ? 1.6 : 1));
    this.flash(this.ball.x, this.ball.y, p.color, 1);
    this.atmos.hit(p.color);
  }

  private stepBall(dt: number): void {
    this.touchLock = Math.max(0, this.touchLock - dt);
    const b = this.ball;
    if (this.holder === 0) {
      const f = Math.max(0, 1 - C.BALL_FRICTION * dt);
      b.vx *= f;
      b.vy *= f;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      const r = C.BALL_RADIUS;
      if (b.y < C.COURT_TOP + r) {
        b.y = C.COURT_TOP + r;
        b.vy = Math.abs(b.vy) * C.WALL_RESTITUTION;
      } else if (b.y > C.COURT_BOTTOM - r) {
        b.y = C.COURT_BOTTOM - r;
        b.vy = -Math.abs(b.vy) * C.WALL_RESTITUTION;
      }
      const inMouth = Math.abs(b.y - C.COURT_MID_Y) < C.GOAL_HALF;
      if (b.x < C.COURT_LEFT + r) {
        if (inMouth && b.x < C.COURT_LEFT - r) return this.goal(2);
        if (!inMouth) {
          b.x = C.COURT_LEFT + r;
          b.vx = Math.abs(b.vx) * C.WALL_RESTITUTION;
        }
      } else if (b.x > C.COURT_RIGHT - r) {
        if (inMouth && b.x > C.COURT_RIGHT + r) return this.goal(1);
        if (!inMouth) {
          b.x = C.COURT_RIGHT - r;
          b.vx = -Math.abs(b.vx) * C.WALL_RESTITUTION;
        }
      }
    }
    this.trail.push({ x: b.x, y: b.y });
    if (this.trail.length > C.TRAIL_POINTS) this.trail.shift();
  }

  private goal(scorer: Side): void {
    this.score[scorer]++;
    const color = scorer === 1 ? C.P1_COLOR : C.P2_COLOR;
    this.cameras.main.shake(260, 0.01);
    this.cameras.main.flash(180, (color >> 16) & 255, (color >> 8) & 255, color & 255);
    this.bannerText.setText('GOL').setColor(`#${color.toString(16).padStart(6, '0')}`).setAlpha(1);
    this.resetPositions(scorer === 1 ? 2 : 1);
    this.serveT = C.SERVE_DELAY_S;
    this.aiHoldFor = Phaser.Math.FloatBetween(C.AI_HOLD_MIN_S, C.AI_HOLD_MAX_S);
  }

  private endMatch(): void {
    this.ended = true;
    const s1 = this.score[1];
    const s2 = this.score[2];
    const txt = s1 > s2 ? 'KAZANDIN' : s1 < s2 ? 'KAYBETTİN' : 'BERABERE';
    const col = s1 >= s2 ? C.P1_COLOR : C.P2_COLOR;
    this.bannerText.setText(`${txt}\n${s1} - ${s2}`).setAlign('center').setColor(`#${col.toString(16).padStart(6, '0')}`).setAlpha(1);
    this.add
      .text(C.GAME_W / 2, C.COURT_MID_Y + 90, 'yeniden oynamak için ŞUT', { fontFamily: 'system-ui', fontSize: '18px', color: '#8fb4ff' })
      .setOrigin(0.5)
      .setDepth(12);
  }

  // ------------------------------------------------------------------ fx

  private flashes: { x: number; y: number; color: number; t: number; s: number }[] = [];

  private flash(x: number, y: number, color: number, s: number): void {
    this.flashes.push({ x, y, color, t: 0.25, s });
  }

  // ------------------------------------------------------------------ drawing

  /** Glow = a few strokes, wide+faint → thin+bright. Cheap on phones. */
  private glowLine(g: Phaser.GameObjects.Graphics, x1: number, y1: number, x2: number, y2: number, color: number, w: number, a = 1): void {
    for (const [mw, ma] of [[6, 0.07], [3, 0.16], [1, a]] as const) {
      g.lineStyle(w * mw, color, ma);
      g.lineBetween(x1, y1, x2, y2);
    }
  }

  private drawCourt(): void {
    const g = this.gCourt;
    const L = C.COURT_LEFT;
    const R = C.COURT_RIGHT;
    const T = C.COURT_TOP;
    const B = C.COURT_BOTTOM;
    g.fillStyle(C.COURT_COLOR, 1).fillRect(L, T, R - L, B - T);
    // faint tech grid
    g.lineStyle(1, C.COURT_LINE, 0.05);
    for (let x = L + 40; x < R; x += 40) g.lineBetween(x, T, x, B);
    for (let y = T + 38; y < B; y += 38) g.lineBetween(L, y, R, y);
    // outer lines
    this.glowLine(g, L, T, R, T, C.COURT_LINE, 2, 0.8);
    this.glowLine(g, L, B, R, B, C.COURT_LINE, 2, 0.8);
    const gt = C.COURT_MID_Y - C.GOAL_HALF;
    const gb = C.COURT_MID_Y + C.GOAL_HALF;
    for (const [x, col] of [[L, C.P1_COLOR], [R, C.P2_COLOR]] as const) {
      this.glowLine(g, x, T, x, gt, C.COURT_LINE, 2, 0.8);
      this.glowLine(g, x, gb, x, B, C.COURT_LINE, 2, 0.8);
      // goal mouth glows in the owner's colour
      this.glowLine(g, x, gt, x, gb, col, 3, 1);
      const dir = x === L ? -1 : 1;
      g.fillStyle(col, 0.08).fillRect(x === L ? x - 18 : x, gt, 18, gb - gt);
      g.fillStyle(col, 1).fillCircle(x, gt, 4).fillCircle(x, gb, 4);
      void dir;
    }
    // midline + centre ring (tennis-net feel)
    this.glowLine(g, C.MID_X, T, C.MID_X, B, 0xffffff, 2, 0.9);
    g.lineStyle(2, C.COURT_LINE, 0.35).strokeCircle(C.MID_X, C.COURT_MID_Y, 64);
    // service-box style lines in each half
    g.lineStyle(1, C.COURT_LINE, 0.25);
    g.lineBetween(L + 140, T, L + 140, B);
    g.lineBetween(R - 140, T, R - 140, B);
  }

  /** Top-down cyber athlete: holo base, armoured shoulders, helmet + visor. */
  private drawPlayer(g: Phaser.GameObjects.Graphics, p: Player): void {
    const r = C.PLAYER_RADIUS;
    const f = p.facing;
    const side = { x: -f.y, y: f.x };
    // slide afterimages
    if (p.slideT > 0) {
      for (let i = 1; i <= 4; i++) {
        g.fillStyle(p.color, 0.14 * (5 - i)).fillCircle(p.x - p.slideDir.x * i * 13, p.y - p.slideDir.y * i * 13, r * (1 - i * 0.13));
      }
    }
    // holo base
    g.fillStyle(p.color, 0.08).fillCircle(p.x, p.y, r + 12);
    g.lineStyle(1, p.color, 0.5).strokeCircle(p.x, p.y, r + 8);
    // thrusters behind when moving
    const moving = Math.hypot(p.vx, p.vy) > 40;
    if (moving) {
      const back = norm({ x: -p.vx, y: -p.vy });
      for (const s of [-1, 1]) {
        const tx = p.x + back.x * (r * 0.9) + side.x * s * r * 0.45;
        const ty = p.y + back.y * (r * 0.9) + side.y * s * r * 0.45;
        g.fillStyle(p.color, 0.5).fillCircle(tx, ty, 3);
        g.fillStyle(p.color, 0.2).fillCircle(tx + back.x * 6, ty + back.y * 6, 4);
      }
    }
    // shoulders (capsule across the body)
    const sx = side.x * r * 0.85;
    const sy = side.y * r * 0.85;
    const th = r * 0.95;
    g.lineStyle(th + 4, p.color, 1).lineBetween(p.x - sx, p.y - sy, p.x + sx, p.y + sy);
    g.fillStyle(p.color, 1).fillCircle(p.x - sx, p.y - sy, (th + 4) / 2).fillCircle(p.x + sx, p.y + sy, (th + 4) / 2);
    g.lineStyle(th, C.ARMOR_COLOR, 1).lineBetween(p.x - sx, p.y - sy, p.x + sx, p.y + sy);
    g.fillStyle(C.ARMOR_COLOR, 1).fillCircle(p.x - sx, p.y - sy, th / 2).fillCircle(p.x + sx, p.y + sy, th / 2);
    // shoulder lights
    g.fillStyle(p.color, 1).fillCircle(p.x - sx * 1.05, p.y - sy * 1.05, 2.5).fillCircle(p.x + sx * 1.05, p.y + sy * 1.05, 2.5);
    // helmet
    const hr = r * 0.58;
    g.fillStyle(C.ARMOR_COLOR, 1).fillCircle(p.x, p.y, hr);
    g.lineStyle(2, p.color, 1).strokeCircle(p.x, p.y, hr);
    // visor
    const a = Math.atan2(f.y, f.x);
    g.lineStyle(4, 0xffffff, 0.95);
    g.beginPath();
    g.arc(p.x, p.y, hr - 3, a - 0.75, a + 0.75);
    g.strokePath();
    g.lineStyle(7, p.color, 0.35);
    g.beginPath();
    g.arc(p.x, p.y, hr - 3, a - 0.8, a + 0.8);
    g.strokePath();
    // slide cooldown ring
    if (p.cooldown > 0) {
      g.lineStyle(2, 0xffffff, 0.35);
      g.beginPath();
      g.arc(p.x, p.y, r + 14, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - p.cooldown / C.SLIDE_COOLDOWN));
      g.strokePath();
    }
  }

  private render(): void {
    this.atmos.update(this.game.loop.delta / 1000);
    const ballColor = this.ballOwner === 1 ? C.P1_COLOR : this.ballOwner === 2 ? C.P2_COLOR : C.NEUTRAL_BALL;
    const speed = Math.hypot(this.ball.vx, this.ball.vy);

    // beam
    const gt = this.gTrail;
    gt.clear();
    const n = this.trail.length;
    if (n > 1 && speed > 80) {
      const k = Phaser.Math.Clamp(speed / (C.SHOT_SPEED * C.RALLY_MAX), 0, 1);
      const wMax = Phaser.Math.Linear(C.TRAIL_WIDTH_MIN, C.TRAIL_WIDTH_MAX, k);
      for (let i = 1; i < n; i++) {
        const t = i / (n - 1);
        const a = this.trail[i - 1];
        const b = this.trail[i];
        gt.lineStyle(wMax * t * 2.2, ballColor, 0.1 * t);
        gt.lineBetween(a.x, a.y, b.x, b.y);
        gt.lineStyle(wMax * t, ballColor, 0.55 * t);
        gt.lineBetween(a.x, a.y, b.x, b.y);
        gt.lineStyle(Math.max(1, wMax * t * 0.3), 0xffffff, 0.8 * t);
        gt.lineBetween(a.x, a.y, b.x, b.y);
      }
    }

    const g = this.gActors;
    g.clear();
    // players sorted by y so the lower one draws on top
    for (const p of [this.p1, this.p2].sort((a, b) => a.y - b.y)) this.drawPlayer(g, p);
    // ball
    const bx = this.ball.x;
    const by = this.ball.y;
    g.fillStyle(ballColor, 0.15).fillCircle(bx, by, C.BALL_RADIUS + 9);
    g.fillStyle(ballColor, 0.35).fillCircle(bx, by, C.BALL_RADIUS + 4);
    g.fillStyle(0xffffff, 1).fillCircle(bx, by, C.BALL_RADIUS);
    g.lineStyle(2, ballColor, 1).strokeCircle(bx, by, C.BALL_RADIUS);

    // flashes
    const dt = this.game.loop.delta / 1000;
    this.flashes = this.flashes.filter((f) => (f.t -= dt) > 0);
    for (const f of this.flashes) {
      const k = 1 - f.t / 0.25;
      g.lineStyle(3, f.color, (1 - k) * f.s).strokeCircle(f.x, f.y, 12 + k * 40 * f.s);
    }

    // UI
    this.scoreText.setText(`${this.score[1]}   ${this.score[2]}`);
    const s = Math.max(0, Math.ceil(this.timeLeft));
    this.timeText.setText(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
    const u = this.gUi;
    u.clear();
    u.fillStyle(0x04040c, 0.75).fillRect(C.GAME_W / 2 - 86, 4, 172, 54);
    u.lineStyle(1, C.COURT_LINE, 0.6).strokeRect(C.GAME_W / 2 - 86, 4, 172, 54);
    u.fillStyle(C.P1_COLOR, 1).fillRect(C.GAME_W / 2 - 86, 4, 4, 54);
    u.fillStyle(C.P2_COLOR, 1).fillRect(C.GAME_W / 2 + 82, 4, 4, 54);
    if (this.rally > 1.001 && this.holder === 0) {
      u.fillStyle(ballColor, 0.9).fillRect(C.GAME_W / 2 - 60, 60, 120 * ((this.rally - 1) / (C.RALLY_MAX - 1)), 3);
    }
    if (this.isTouch) {
      u.lineStyle(2, 0xffffff, 0.25).strokeCircle(this.joyBase.x, this.joyBase.y, C.JOY_RADIUS);
      u.fillStyle(0xffffff, 0.2).fillCircle(this.joyBase.x + this.joyVec.x * C.JOY_RADIUS, this.joyBase.y + this.joyVec.y * C.JOY_RADIUS, 26);
      u.lineStyle(3, C.P1_COLOR, 0.7).strokeCircle(C.BTN_SHOT.x, C.BTN_SHOT.y, C.BTN_SHOT.r);
      u.lineStyle(3, 0xffffff, this.p1.cooldown > 0 ? 0.2 : 0.55).strokeCircle(C.BTN_SLIDE.x, C.BTN_SLIDE.y, C.BTN_SLIDE.r);
    }
  }
}
