import Phaser from 'phaser';
import { GAME_H, GAME_W, BG_COLOR } from './config';
import { NeonMatch } from './NeonMatch';

/** NEON entry (served at /platform-football/neon/). Waits for the web
 * fonts so the Orbitron/katakana texts don't render in a fallback face. */
const start = (): void => {
  new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    width: GAME_W,
    height: GAME_H,
    backgroundColor: BG_COLOR,
    antialias: true,
    disableContextMenu: true,
    input: { activePointers: 3 },
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    scene: [NeonMatch],
  });
};
const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
Promise.race([fonts ? fonts.ready : Promise.resolve(), new Promise((r) => setTimeout(r, 1500))]).then(start);
