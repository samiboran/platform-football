/**
 * NEON — all tuning for the futuristic simplified version (Sami, 04.12.2026).
 * Top-down court, two players, only "kayma" (slide) and "şut". No energy,
 * no specials, no countries. Every number lives here.
 */

// ---- screen / court -------------------------------------------------------
export const GAME_W = 960;
export const GAME_H = 540;
export const COURT_LEFT = 40;
export const COURT_RIGHT = 920;
export const COURT_TOP = 56;
export const COURT_BOTTOM = 512;
export const MID_X = (COURT_LEFT + COURT_RIGHT) / 2;
export const COURT_MID_Y = (COURT_TOP + COURT_BOTTOM) / 2;
/** Goal mouth = this share of the back wall (wide goals). */
export const GOAL_SHARE = 0.7;
export const GOAL_HALF = ((COURT_BOTTOM - COURT_TOP) * GOAL_SHARE) / 2;

// ---- colours --------------------------------------------------------------
export const BG_COLOR = 0x04040c;
export const COURT_COLOR = 0x0d0b24;
export const COURT_LINE = 0x9d7bff;
export const P1_COLOR = 0x21e6ff; // cyan
export const P2_COLOR = 0xff3d9a; // magenta
export const NEUTRAL_BALL = 0xffffff;
export const ARMOR_COLOR = 0x141228;

// ---- player ---------------------------------------------------------------
export const PLAYER_RADIUS = 22;
/** Deliberately slower than the ball: reaching a wide-goal shot is the game. */
export const PLAYER_SPEED = 250;
export const PLAYER_ACCEL = 2600;
/** How close the ball must be (centre to centre) for a şut to connect. */
export const SHOT_REACH = 54;
/** A şut pressed slightly early still fires when the ball arrives. */
export const SHOT_BUFFER_S = 0.16;

// ---- slide (kayma) ----------------------------------------------------------
export const SLIDE_SPEED = 860;
export const SLIDE_TIME = 0.2;
export const SLIDE_RECOVERY = 0.22;
export const SLIDE_COOLDOWN = 0.9;
/** Extra reach while sliding — a slide that meets the ball catches it. */
export const SLIDE_CATCH_REACH = 40;

// ---- ball -----------------------------------------------------------------
export const BALL_RADIUS = 9;
export const SHOT_SPEED = 640;
/** One-touch return (hit the incoming ball straight back) speeds the rally up. */
export const RALLY_STEP = 0.09;
export const RALLY_MAX = 1.9;
/** Shots aim inside this cone around "straight at the opponent's goal". */
export const SHOT_MAX_ANGLE_DEG = 62;
export const BALL_FRICTION = 0.12; // per second, fraction of speed lost
export const WALL_RESTITUTION = 0.92;
/** Ball faster than this bounces off a body that isn't shooting/sliding. */
export const TRAP_MAX_SPEED = 820;
export const BODY_BOUNCE = 0.45;
/** Held ball auto-kicks after this long (no stalling). */
export const HOLD_MAX_S = 1.4;
export const AUTO_KICK_SPEED_MULT = 0.6;
/** After a goal the ball waits on the conceding side. */
export const SERVE_DELAY_S = 0.9;

// ---- beam (tennis-style light trail) ---------------------------------------
export const TRAIL_POINTS = 22;
export const TRAIL_WIDTH_MIN = 4;
export const TRAIL_WIDTH_MAX = 16;

// ---- feel -------------------------------------------------------------------
export const HITSTOP_S = 0.05;
export const HITSTOP_RALLY_S = 0.08;
export const SHAKE_MS = 90;
export const SHAKE_INTENSITY = 0.004;

// ---- match -------------------------------------------------------------------
export const MATCH_SECONDS = 120;

// ---- AI -----------------------------------------------------------------------
export const AI_REACTION_S = 0.16;
export const AI_SHOT_CHANCE = 0.78;
export const AI_HOLD_MIN_S = 0.25;
export const AI_HOLD_MAX_S = 0.7;
export const AI_SLIDE_TRIGGER_DIST = 230;
export const AI_HOME_X = COURT_RIGHT - 90;

// ---- touch controls -------------------------------------------------------------
export const JOY_RADIUS = 62;
export const BTN_SHOT = { x: 860, y: 430, r: 62 };
export const BTN_SLIDE = { x: 730, y: 470, r: 48 };

// ---- cyberpunk atmosphere (single court for now) -----------------------------
export const SIGN_TEXT = 'ネオ・サッカー  24H';
export const SIGN_TEXT_2 = 'NEO-ARENA 07';
export const RAIN_DROPS = 70;
export const RAIN_ALPHA = 0.22;
export const SCANLINE_ALPHA = 0.12;
