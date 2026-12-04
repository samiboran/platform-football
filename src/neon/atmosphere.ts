import Phaser from 'phaser';
import * as C from './config';

/**
 * Cyberpunk atmosphere for the single NEON court: night skyline with neon
 * windows behind the top wall, a katakana sign, light pillars at the sides,
 * slow energy pulses running along the floor grid, rain, scanlines and a
 * vignette. Everything is plain Graphics (no shaders) so phones stay at 60.
 */
export class Atmosphere {
  private readonly gPulse: Phaser.GameObjects.Graphics;
  private readonly gRain: Phaser.GameObjects.Graphics;
  private readonly sign: Phaser.GameObjects.Text;
  private drops: { x: number; y: number; v: number; l: number }[] = [];
  private pulses: { horiz: boolean; pos: number; t: number; color: number }[] = [];
  private pulseTimer = 0;
  private t = 0;
  private borderFlash = 0;
  private borderColor = 0xffffff;
  private readonly gBorder: Phaser.GameObjects.Graphics;

  constructor(scene: Phaser.Scene) {
    this.drawSkyline(scene.add.graphics().setDepth(-10));
    this.sign = scene.add
      .text(C.GAME_W - 200, 22, C.SIGN_TEXT, { fontFamily: '"Noto Sans JP", "Orbitron", sans-serif', fontSize: '15px', color: '#ff3d9a' })
      .setOrigin(0.5)
      .setDepth(-5)
      .setAlpha(0.9);
    this.sign.setShadow(0, 0, '#ff3d9a', 12, true, true);
    scene.add
      .text(190, 22, C.SIGN_TEXT_2, { fontFamily: '"Orbitron", sans-serif', fontSize: '12px', color: '#21e6ff' })
      .setOrigin(0.5)
      .setDepth(-5)
      .setAlpha(0.7)
      .setShadow(0, 0, '#21e6ff', 10, true, true);
    this.drawReflections(scene.add.graphics().setDepth(-1.5).setBlendMode(Phaser.BlendModes.ADD));
    this.gPulse = scene.add.graphics().setDepth(-1).setBlendMode(Phaser.BlendModes.ADD);
    this.gBorder = scene.add.graphics().setDepth(1).setBlendMode(Phaser.BlendModes.ADD);
    this.gRain = scene.add.graphics().setDepth(20).setBlendMode(Phaser.BlendModes.ADD);
    this.drawOverlay(scene.add.graphics().setDepth(30));
    for (let i = 0; i < C.RAIN_DROPS; i++) {
      this.drops.push({ x: Math.random() * C.GAME_W, y: Math.random() * C.GAME_H, v: Phaser.Math.Between(520, 900), l: Phaser.Math.Between(8, 18) });
    }
  }

  /** Court edge flares in the hitter's colour. */
  hit(color: number): void {
    this.borderColor = color;
    this.borderFlash = 1;
  }

  private drawSkyline(g: Phaser.GameObjects.Graphics): void {
    g.fillStyle(0x070a18, 1).fillRect(0, 0, C.GAME_W, C.COURT_TOP);
    // haze band
    g.fillStyle(0x3a1250, 0.35).fillRect(0, C.COURT_TOP - 22, C.GAME_W, 22);
    const rng = new Phaser.Math.RandomDataGenerator(['neon-skyline']);
    let x = 0;
    while (x < C.GAME_W) {
      const w = rng.between(26, 70);
      const h = rng.between(18, C.COURT_TOP - 2);
      const top = C.COURT_TOP - h;
      g.fillStyle(rng.pick([0x0b1026, 0x0e1430, 0x120c2a]), 1).fillRect(x, top, w - 2, h);
      // windows
      for (let wy = top + 4; wy < C.COURT_TOP - 3; wy += 5) {
        for (let wx = x + 3; wx < x + w - 5; wx += 5) {
          if (rng.frac() < 0.22) {
            g.fillStyle(rng.pick([0x21e6ff, 0xff3d9a, 0xffd23f, 0x8fb4ff]), rng.realInRange(0.35, 0.9)).fillRect(wx, wy, 2, 2);
          }
        }
      }
      // antenna light
      if (rng.frac() < 0.3) g.fillStyle(0xff2d55, 1).fillRect(x + w / 2, top - 4, 2, 4);
      x += w;
    }
    // side pillars
    for (const px of [0, C.COURT_RIGHT + 8]) {
      g.fillStyle(0x080b1c, 1).fillRect(px, C.COURT_TOP, C.COURT_LEFT - 8, C.GAME_H - C.COURT_TOP);
      for (let y = C.COURT_TOP + 20; y < C.GAME_H; y += 46) {
        g.fillStyle(0x21e6ff, 0.5).fillRect(px + 10, y, C.COURT_LEFT - 28, 2);
      }
    }
    g.fillStyle(0x080b1c, 1).fillRect(0, C.COURT_BOTTOM + 4, C.GAME_W, C.GAME_H - C.COURT_BOTTOM);
  }

  /** Wet floor: soft neon pools under the signs and in front of the goals. */
  private drawReflections(g: Phaser.GameObjects.Graphics): void {
    const pool = (x: number, y: number, w: number, h: number, color: number, a: number): void => {
      for (let i = 6; i >= 1; i--) g.fillStyle(color, a / 6).fillEllipse(x, y, (w * i) / 6, (h * i) / 6);
    };
    pool(C.COURT_LEFT + 30, C.COURT_MID_Y, 160, 380, C.P1_COLOR, 0.22);
    pool(C.COURT_RIGHT - 30, C.COURT_MID_Y, 160, 380, C.P2_COLOR, 0.22);
    pool(C.GAME_W - 200, C.COURT_TOP + 40, 260, 70, C.P2_COLOR, 0.16);
    pool(190, C.COURT_TOP + 40, 220, 60, C.P1_COLOR, 0.12);
    pool(C.MID_X, C.COURT_MID_Y, 260, 420, 0x9d7bff, 0.1);
  }

  private drawOverlay(g: Phaser.GameObjects.Graphics): void {
    // scanlines
    for (let y = 0; y < C.GAME_H; y += 3) g.fillStyle(0x000000, C.SCANLINE_ALPHA).fillRect(0, y, C.GAME_W, 1);
    // vignette (stacked frames, darker toward the edge)
    for (let i = 0; i < 10; i++) {
      g.lineStyle(14, 0x000000, 0.05 + i * 0.012).strokeRect(-i * 7, -i * 7, C.GAME_W + i * 14, C.GAME_H + i * 14);
    }
  }

  update(dt: number): void {
    this.t += dt;
    // sign flicker
    this.sign.setAlpha(Math.sin(this.t * 37) > 0.97 ? 0.25 : 0.9);

    // energy pulses along the floor grid
    this.pulseTimer -= dt;
    if (this.pulseTimer <= 0) {
      this.pulseTimer = Phaser.Math.FloatBetween(0.35, 0.9);
      const horiz = Math.random() < 0.5;
      const pos = horiz
        ? C.COURT_TOP + 38 * Phaser.Math.Between(1, 11)
        : C.COURT_LEFT + 40 * Phaser.Math.Between(1, 21);
      this.pulses.push({ horiz, pos, t: 0, color: Math.random() < 0.5 ? C.P1_COLOR : C.P2_COLOR });
    }
    const gp = this.gPulse;
    gp.clear();
    this.pulses = this.pulses.filter((p) => (p.t += dt * 0.6) < 1);
    for (const p of this.pulses) {
      const len = 70;
      if (p.horiz) {
        const x = Phaser.Math.Linear(C.COURT_LEFT - len, C.COURT_RIGHT, p.t);
        gp.lineStyle(2, p.color, 0.35).lineBetween(Math.max(C.COURT_LEFT, x), p.pos, Math.min(C.COURT_RIGHT, x + len), p.pos);
      } else {
        const y = Phaser.Math.Linear(C.COURT_TOP - len, C.COURT_BOTTOM, p.t);
        gp.lineStyle(2, p.color, 0.35).lineBetween(p.pos, Math.max(C.COURT_TOP, y), p.pos, Math.min(C.COURT_BOTTOM, y + len));
      }
    }

    // border flare
    const gb = this.gBorder;
    gb.clear();
    if (this.borderFlash > 0) {
      this.borderFlash = Math.max(0, this.borderFlash - dt * 3);
      gb.lineStyle(10, this.borderColor, 0.25 * this.borderFlash).strokeRect(C.COURT_LEFT, C.COURT_TOP, C.COURT_RIGHT - C.COURT_LEFT, C.COURT_BOTTOM - C.COURT_TOP);
    }

    // rain
    const gr = this.gRain;
    gr.clear();
    gr.lineStyle(1, 0x9fc8ff, C.RAIN_ALPHA);
    for (const d of this.drops) {
      d.y += d.v * dt;
      d.x += d.v * dt * 0.18;
      if (d.y > C.GAME_H) {
        d.y = -d.l;
        d.x = Math.random() * C.GAME_W;
      }
      gr.lineBetween(d.x, d.y, d.x - d.l * 0.18, d.y - d.l);
    }
  }
}
