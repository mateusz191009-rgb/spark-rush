/** Spark Rush — entry point.
 *
 *  Responsive: two REAL layouts, not one scaled canvas. Landscape uses a
 *  1280x720 design space (grid left, heat bar docked right, HUD bottom).
 *  Portrait uses 720x1280 (grid+meter top, feature panels mid, thumb-sized
 *  controls bottom) — every element is re-positioned by layout(), which
 *  runs on resize/rotation. */

import { Application, Container, Graphics, Sprite, Text, Texture, Ticker } from "pixi.js";
import { getTexture, loadAssetManifest } from "./assets/AssetManifest";
import { sfx } from "./audio/SoundEngine";
import { freeSpinsConfig, gameConfig, heatLevelInfo } from "./config";
import { CascadeController } from "./core/CascadeController";
import { FreeSpinsController } from "./core/FreeSpinsController";
import { GameState } from "./core/GameState";
import { HeatMeterController } from "./core/HeatMeterController";
import { MaxWinController } from "./core/MaxWinController";
import { SpinController } from "./core/SpinController";
import { createAdapter, modeCost } from "./stakeEngine/StakeEngineAdapter";
import { easeOutBack, timeScale, tween } from "./tween";
import { BigWinView } from "./ui/BigWinView";
import { EffectsLayer, ScreenShake } from "./ui/EffectsLayer";
import { FreeSpinsIntro } from "./ui/FreeSpinsIntro";
import { HeatMeterView } from "./ui/HeatMeterView";
import { mountHelpScreen, openHelpScreen } from "./ui/HelpScreen";
import { SlotGrid } from "./ui/SlotGrid";
import { SpinButton } from "./ui/SpinButton";
import { WinCounterView } from "./ui/WinCounterView";

// Play_Grid frame geometry, measured from the sliced texture
// (assets/ui/grid_frame_6x5.png, 1301x983): inner lattice x 103..1190,
// y 150..893 → 6 x 5 cells.
const FRAME = { w: 1301, h: 983, innerX: 103, innerY: 150,
                innerW: 1087, innerH: 743 };
const CELL_W = 100;
const CELL_H = 88;
const SCALE_X = (CELL_W * 6) / FRAME.innerW;
const SCALE_Y = (CELL_H * 5) / FRAME.innerH;
const NATIVE_COLUMN_CENTERS = [195, 380, 562.5, 740, 914.5, 1095.5];
const COLUMN_CENTERS = NATIVE_COLUMN_CENTERS.map(
  (c) => (c - FRAME.innerX) * SCALE_X);

async function boot(): Promise<void> {
  const host = document.getElementById("game")!;
  const app = new Application();
  await app.init({
    background: "#050505",
    resizeTo: window,
    antialias: true,
    // render at device pixels (capped at 2x for perf) — without this the
    // canvas is upscaled CSS pixels and looks soft on hi-DPI displays
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    autoDensity: true,
  });
  host.innerHTML = ""; // drop stale canvases (dev hot reloads / double boot)
  host.appendChild(app.canvas);

  await loadAssetManifest();
  mountHelpScreen();

  const state = new GameState();
  const adapter = createAdapter();
  // live design-space dimensions (landscape default, portrait when rotated)
  const view = { w: 1280, h: 720 };

  const root = new Container();
  app.stage.addChild(root);

  // ------------------------------------------------- backgrounds (crossfade)
  const makeBackground = (name: string): Sprite | null => {
    const texture: Texture | undefined = getTexture(name);
    if (!texture) return null;
    const sprite = new Sprite(texture);
    sprite.anchor.set(0.5);
    root.addChild(sprite);
    return sprite;
  };
  const baseBg = makeBackground("base_game_bg");
  const fsBg = makeBackground("free_spins_bg");
  if (fsBg) fsBg.alpha = 0;
  const vignette = new Graphics();
  root.addChild(vignette);

  // ------------------------------------------- drifting heat orbs (ambience)
  const glowTexture = getTexture("fire_glow");
  const orbs: { sprite: Sprite; seed: number }[] = [];
  if (glowTexture) {
    for (let i = 0; i < 3; i++) {
      const orb = new Sprite(glowTexture);
      orb.anchor.set(0.5);
      orb.blendMode = "add";
      orb.alpha = 0.055;
      orb.scale.set(1.6 + i * 0.7);
      root.addChild(orb);
      orbs.push({ sprite: orb, seed: i * 2.1 });
    }
  }
  let heatIntensity = 0;
  let bottomFire: Sprite | null = null;
  if (glowTexture) {
    bottomFire = new Sprite(glowTexture);
    bottomFire.anchor.set(0.5);
    bottomFire.blendMode = "add";
    bottomFire.scale.set(3.4, 1.1);
    bottomFire.alpha = 0.05;
    root.addChild(bottomFire);
  }
  const ambientFx = new EffectsLayer();
  root.addChild(ambientFx);

  // ----------------------------------------------- camera (shake + zoom)
  const layoutState = { baseX: 0, baseY: 0, scale: 1 };
  const camera = { zoom: 1 };
  const applyCamera = (dx = 0, dy = 0) => {
    const s = layoutState.scale * camera.zoom;
    root.scale.set(s);
    root.position.set(
      layoutState.baseX + (view.w * layoutState.scale * (1 - camera.zoom)) / 2 + dx,
      layoutState.baseY + (view.h * layoutState.scale * (1 - camera.zoom)) / 2 + dy,
    );
  };
  const shake = new ScreenShake(applyCamera);
  /** quick zoom punch on big hits */
  const punchZoom = (amount: number) => {
    void tween(280, (t) => {
      camera.zoom = 1 + amount * (1 - t);
      applyCamera();
    });
  };
  /** slow push-in while sweat mode holds its breath */
  const setSweatZoom = (on: boolean) => {
    const from = camera.zoom;
    const to = on ? 1.028 : 1;
    void tween(on ? 700 : 240, (t) => {
      camera.zoom = from + (to - from) * t;
      applyCamera();
    });
  };

  const playArea = new Container();
  root.addChild(playArea);

  const frameW = FRAME.w * SCALE_X;
  const frameH = FRAME.h * SCALE_Y;
  const gridLocalX = FRAME.innerX * SCALE_X;
  const gridLocalY = FRAME.innerY * SCALE_Y;

  const frameTexture = getTexture("grid_frame_6x5");
  if (frameTexture) {
    const frame = new Sprite(frameTexture);
    frame.scale.set(SCALE_X, SCALE_Y);
    frame.eventMode = "none";
    playArea.addChild(frame);
  }

  const gridFx = new EffectsLayer();
  const grid = new SlotGrid(CELL_W, CELL_H, {
    effects: gridFx,
    onImpact: (intensity) => shake.shake(intensity),
    onSweat: (active) => {
      sfx.duck(active);      // the world holds its breath…
      setSweatZoom(active);  // …and leans in
    },
    columnCenters: COLUMN_CENTERS,
  });
  grid.position.set(gridLocalX, gridLocalY);
  gridFx.position.set(gridLocalX, gridLocalY);
  playArea.addChild(grid);

  let framePulse: Sprite | null = null;
  if (frameTexture) {
    framePulse = new Sprite(frameTexture);
    framePulse.scale.set(SCALE_X, SCALE_Y);
    framePulse.blendMode = "add";
    framePulse.alpha = 0.05;
    framePulse.eventMode = "none";
    playArea.addChild(framePulse);
  }

  const meterHeight = frameH - 6;
  const heatMeter = new HeatMeterView(meterHeight);
  heatMeter.position.set(frameW + 14, 3);
  playArea.addChild(heatMeter);
  const playAreaW = frameW + 14 + heatMeter.meterPixelWidth;

  playArea.addChild(gridFx); // bursts above the frame, never clipped
  const heatFx = new EffectsLayer();
  playArea.addChild(heatFx);
  heatMeter.attachEffects(heatFx, (intensity) => shake.shake(intensity));

  // ---------------------------------------------------------------- logo
  let logo: Sprite | Text;
  const logoTexture = getTexture("spark_rush_logo");
  if (logoTexture) {
    const sprite = new Sprite(logoTexture);
    sprite.anchor.set(0.5);
    logo = sprite;
  } else {
    logo = new Text({
      text: "SPARK RUSH",
      style: { fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
               fontSize: 30, fill: 0xffffff, letterSpacing: 5 },
    });
    (logo as Text).anchor.set(0.5);
  }
  root.addChild(logo);

  // ------------------------------------------------------- free spins UI
  const fsCounter = new Text({
    text: "",
    style: { fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
             fontSize: 21, fill: 0xffd34d, letterSpacing: 2,
             dropShadow: { color: 0xff6b00, blur: 8, distance: 0, alpha: 0.8 } },
  });
  fsCounter.anchor.set(0.5, 0);
  root.addChild(fsCounter);

  // --------------------------------------------- feature panels: buy + boost
  const spinCostText = () =>
    `${(state.get().bet * (state.get().ante ? modeCost("ante") : 1)).toFixed(2)}`;

  const makePanelButton = () => {
    const button = new Container();
    const bg = new Graphics();
    button.addChild(bg);
    button.eventMode = "static";
    button.cursor = "pointer";
    root.addChild(button);
    return { button, bg };
  };

  const buy = makePanelButton();
  const buyTitle = new Text({
    text: "BUY BONUS",
    style: { fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
             fontSize: 17, fill: 0xffd34d, letterSpacing: 1 },
  });
  buyTitle.position.set(14, 12);
  const buyPrice = new Text({
    text: "",
    style: { fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
             fontSize: 19, fill: 0xffffff },
  });
  buyPrice.position.set(14, 40);
  buy.button.addChild(buyTitle, buyPrice);

  const boost = makePanelButton();
  const boostTitle = new Text({
    text: "FORGE BOOST",
    style: { fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
             fontSize: 16, fill: 0xff9d3d, letterSpacing: 1 },
  });
  boostTitle.position.set(14, 10);
  const boostDesc = new Text({
    text: "2x BONUS CHANCE",
    style: { fontFamily: "Segoe UI, sans-serif", fontWeight: "700",
             fontSize: 12, fill: 0xbfc7d4 },
  });
  boostDesc.position.set(14, 36);
  const boostState = new Text({
    text: "OFF",
    style: { fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
             fontSize: 17, fill: 0x8d97a8 },
  });
  boostState.position.set(14, 58);
  boost.button.addChild(boostTitle, boostDesc, boostState);

  const redrawPanels = () => {
    const idle = state.get().phase === "idle";
    const ante = state.get().ante;
    buy.bg.clear()
      .roundRect(0, 0, 158, 74, 12)
      .fill({ color: 0x120a04, alpha: 0.92 })
      .stroke({ color: idle ? 0xffd34d : 0x554a2a, width: 2 });
    buyPrice.text = `${(state.get().bet * modeCost("bonus")).toFixed(2)} ${state.get().currency}`;
    buy.button.alpha = idle ? 1 : 0.55;
    boost.bg.clear()
      .roundRect(0, 0, 158, 84, 12)
      .fill({ color: ante ? 0x2a1404 : 0x120a04, alpha: 0.92 })
      .stroke({ color: ante ? 0xff7a1a : 0x3a3a44, width: 2 });
    boostState.text = ante ? `ON  —  ${spinCostText()} / SPIN` : "OFF";
    boostState.style.fill = ante ? 0xffd34d : 0x8d97a8;
    boost.button.alpha = idle ? 1 : 0.55;
  };

  // ------------------------------------------------------------- HUD boxes
  const makeValueBox = (label: string) => {
    const box = new Container();
    const caption = new Text({
      text: label,
      style: { fontFamily: "Segoe UI, sans-serif", fontWeight: "700",
               fontSize: 12, fill: 0x8d97a8, letterSpacing: 2 },
    });
    const value = new Text({
      text: "",
      style: { fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
               fontSize: 22, fill: 0xffffff },
    });
    value.position.set(0, 16);
    box.addChild(caption, value);
    root.addChild(box);
    return { box, value };
  };

  const balance = makeValueBox("BALANCE");
  const bet = makeValueBox("BET");
  // bet +/- inside the bet box
  const betLevels: number[] = gameConfig.betLevels;
  const changeBet = (direction: 1 | -1) => {
    if (state.get().phase !== "idle") return;
    sfx.uiClick();
    const index = betLevels.indexOf(state.get().bet);
    const next = Math.max(0, Math.min(betLevels.length - 1, index + direction));
    state.set({ bet: betLevels[next] });
  };
  const makeBetButton = (glyph: string, x: number, onTap: () => void) => {
    const button = new Container();
    button.addChild(
      new Graphics().circle(0, 0, 16).fill({ color: 0x1c1c22 })
        .stroke({ color: 0xffd34d, width: 1.5 }));
    const text = new Text({
      text: glyph,
      style: { fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
               fontSize: 19, fill: 0xffd34d },
    });
    text.anchor.set(0.5);
    button.addChild(text);
    button.position.set(x, 28);
    button.eventMode = "static";
    button.cursor = "pointer";
    button.on("pointertap", onTap);
    bet.box.addChild(button);
  };
  makeBetButton("−", -34, () => changeBet(-1));
  makeBetButton("+", 196, () => changeBet(1));

  const winCounter = new WinCounterView(250);
  root.addChild(winCounter);

  const fsIntro = new FreeSpinsIntro(view.w, view.h);
  const bigWin = new BigWinView(view.w, view.h);

  const toast = new Text({
    text: "",
    style: { fontFamily: "Segoe UI, sans-serif", fontWeight: "700",
             fontSize: 18, fill: 0xff6b6b },
  });
  toast.anchor.set(0.5);
  toast.alpha = 0;
  const showToast = (message: string) => {
    toast.text = message;
    toast.alpha = 1;
    void tween(2600, (t) => (toast.alpha = 1 - t));
    if (state.get().autoSpin) state.set({ autoSpin: false });
  };

  // controllers
  const formatCents = (cents: number) =>
    `${state.centsToCurrency(cents).toFixed(2)}`;
  const cascade = new CascadeController(grid, gridFx, {
    formatCents,
    onBigHit: punchZoom,
  });
  const heat = new HeatMeterController(heatMeter, state);
  const freeSpins = new FreeSpinsController(fsIntro, fsCounter, state);
  const maxWin = new MaxWinController(bigWin, state);
  const spinController = new SpinController({
    adapter, state, cascade, heat, freeSpins, maxWin, winCounter, bigWin,
    onError: showToast,
    // scatters fly to the heat bar's SPARK RUSH crest
    scatterCollectTarget: () => grid.toLocal(heatMeter.toGlobal(
      { x: heatMeter.meterPixelWidth * 0.45, y: meterHeight * 0.05 })),
  });

  const spinButton = new SpinButton(46, () => {
    sfx.uiClick();
    void spinController.spin();
  });
  root.addChild(spinButton);

  // ------------------------------------------------------------ auto spin
  const autoButton = new Container();
  const autoBg = new Graphics();
  const autoLabel = new Text({
    text: "AUTO",
    style: { fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
             fontSize: 13, fill: 0x8d97a8, letterSpacing: 1 },
  });
  autoLabel.anchor.set(0.5);
  autoButton.addChild(autoBg, autoLabel);
  autoButton.eventMode = "static";
  autoButton.cursor = "pointer";
  autoButton.on("pointertap", () => {
    sfx.uiClick();
    state.set({ autoSpin: !state.get().autoSpin });
  });
  root.addChild(autoButton);
  const redrawAuto = () => {
    const on = state.get().autoSpin;
    autoBg.clear()
      .circle(0, 0, 30)
      .fill({ color: on ? 0xff7a1a : 0x1c1c22 })
      .stroke({ color: on ? 0xffd34d : 0x555560, width: 2 });
    autoLabel.text = on ? "STOP" : "AUTO";
    autoLabel.style.fill = on ? 0x140901 : 0x8d97a8;
  };
  // ------------------------------------------------------------ turbo
  const turboButton = new Container();
  const turboBg = new Graphics();
  const turboLabel = new Text({
    text: "⚡",
    style: { fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
             fontSize: 20, fill: 0x8d97a8 },
  });
  turboLabel.anchor.set(0.5);
  turboButton.addChild(turboBg, turboLabel);
  turboButton.eventMode = "static";
  turboButton.cursor = "pointer";
  turboButton.on("pointertap", () => {
    sfx.uiClick();
    state.set({ turbo: !state.get().turbo });
  });
  root.addChild(turboButton);
  const redrawTurbo = () => {
    const on = state.get().turbo;
    turboBg.clear()
      .circle(0, 0, 24)
      .fill({ color: on ? 0xffd34d : 0x1c1c22 })
      .stroke({ color: on ? 0xffe9a8 : 0x555560, width: 2 });
    turboLabel.style.fill = on ? 0x140901 : 0x8d97a8;
  };

  let autoTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleAutoSpin = () => {
    if (autoTimer !== null) return;
    autoTimer = setTimeout(() => {
      autoTimer = null;
      const s = state.get();
      if (!s.autoSpin || s.phase !== "idle") return;
      if (s.bet * (s.ante ? modeCost("ante") : 1) > s.balance) {
        state.set({ autoSpin: false });
        return;
      }
      void spinController.spin();
    }, 700);
  };

  // ---------------------------------------------- buy confirmation dialog
  const buyConfirm = new Container();
  buyConfirm.visible = false;
  buyConfirm.eventMode = "static";
  const openBuyConfirm = () => {
    if (state.get().phase !== "idle") return;
    sfx.uiClick();
    state.set({ autoSpin: false });
    buyConfirm.removeChildren().forEach((c) => c.destroy({ children: true }));
    const dim = new Graphics()
      .rect(0, 0, view.w, view.h)
      .fill({ color: 0x000000, alpha: 0.8 });
    buyConfirm.addChild(dim);
    const panel = new Container();
    panel.position.set(view.w / 2, view.h / 2);
    const cost = state.get().bet * modeCost("bonus");
    panel.addChild(new Graphics()
      .roundRect(-250, -130, 500, 260, 16)
      .fill({ color: 0x140901 })
      .stroke({ color: 0xff7a1a, width: 3 }));
    const title = new Text({
      text: "BUY FORGE FREE SPINS",
      style: { fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
               fontSize: 26, fill: 0xff7a1a, letterSpacing: 2 },
    });
    title.anchor.set(0.5);
    title.position.set(0, -84);
    const detail = new Text({
      text: `Guaranteed ${freeSpinsConfig.awards[0].spinsAwarded}+ Free Spins`
        + `\nCost: ${cost.toFixed(2)} ${state.get().currency}`,
      style: { fontFamily: "Segoe UI, sans-serif", fontWeight: "700",
               fontSize: 19, fill: 0xffffff, align: "center", lineHeight: 28 },
    });
    detail.anchor.set(0.5);
    detail.position.set(0, -22);
    panel.addChild(title, detail);
    const makeDialogButton = (label: string, x: number, color: number,
                              onTap: () => void) => {
      const button = new Container();
      button.addChild(new Graphics()
        .roundRect(-86, -26, 172, 52, 10)
        .fill({ color })
        .stroke({ color: 0xffd34d, width: 2 }));
      const text = new Text({
        text: label,
        style: { fontFamily: "Segoe UI, sans-serif", fontWeight: "900",
                 fontSize: 19, fill: label === "CONFIRM" ? 0x140901 : 0xd7dde8 },
      });
      text.anchor.set(0.5);
      button.addChild(text);
      button.position.set(x, 72);
      button.eventMode = "static";
      button.cursor = "pointer";
      button.on("pointertap", onTap);
      panel.addChild(button);
    };
    makeDialogButton("CANCEL", -110, 0x1c1c22, () => {
      sfx.uiClick();
      buyConfirm.visible = false;
    });
    makeDialogButton("CONFIRM", 110, 0xff7a1a, () => {
      sfx.uiClick();
      buyConfirm.visible = false;
      void spinController.spin("bonus");
    });
    buyConfirm.addChild(panel);
    panel.scale.set(0.7);
    buyConfirm.visible = true;
    void tween(220, (t) => panel.scale.set(0.7 + 0.3 * t), easeOutBack);
  };
  buy.button.on("pointertap", openBuyConfirm);
  boost.button.on("pointertap", () => {
    if (state.get().phase !== "idle") return;
    sfx.uiClick();
    state.set({ ante: !state.get().ante });
  });

  // ------------------------------------------------- help + mute buttons
  const makeCircleButton = (glyph: string, onTap: () => void) => {
    const button = new Container();
    button.addChild(
      new Graphics().circle(0, 0, 16).fill({ color: 0x1c1c22 })
        .stroke({ color: 0x8d97a8, width: 1.5 }));
    const text = new Text({
      text: glyph,
      style: { fontFamily: "Georgia, serif", fontWeight: "900",
               fontSize: 16, fill: 0x8d97a8 },
    });
    text.anchor.set(0.5);
    button.addChild(text);
    button.eventMode = "static";
    button.cursor = "pointer";
    button.on("pointertap", onTap);
    root.addChild(button);
    return { button, text };
  };
  const helpButton = makeCircleButton("i", () => {
    sfx.uiClick();
    openHelpScreen();
  });
  const muteButton = makeCircleButton("♪", () => {
    sfx.unlock();
    const muted = sfx.toggleMute();
    muteButton.text.text = muted ? "✕" : "♪";
  });

  let demoBadge: Text | null = null;
  if (adapter.mode === "demo") {
    demoBadge = new Text({
      text: "DEMO — FUN PLAY, NO REAL MONEY",
      style: { fontFamily: "Segoe UI, sans-serif", fontWeight: "700",
               fontSize: 11, fill: 0x6a7280, letterSpacing: 1 },
    });
    root.addChild(demoBadge);
  }

  root.addChild(toast, fsIntro, bigWin, buyConfirm);

  // ------------------------------------------------------ state bindings
  const fitText = (text: Text, maxWidth: number) => {
    text.scale.set(1);
    if (text.width > maxWidth) text.scale.set(maxWidth / text.width);
  };
  let wasInFreeSpins = false;
  state.subscribe((s) => {
    balance.value.text = `${s.balance.toFixed(2)} ${s.currency}`;
    fitText(balance.value, 225);
    bet.value.text = `${s.bet.toFixed(2)} ${s.currency}`;
    fitText(bet.value, 150);
    spinButton.setEnabled(s.phase === "idle");
    winCounter.setCurrency(s.currency);
    heatIntensity = heatLevelInfo(s.heatCascadeIndex).animationIntensity;
    sfx.setHeatIntensity(heatIntensity);
    redrawPanels();
    fitText(buyPrice, 130);
    fitText(boostState, 132);
    redrawAuto();
    redrawTurbo();
    timeScale.factor = s.turbo ? 1.9 : 1;
    if (s.maxWinReached && s.autoSpin) state.set({ autoSpin: false });
    if (s.autoSpin && s.phase === "idle") scheduleAutoSpin();
    if (s.inFreeSpins !== wasInFreeSpins) {
      wasInFreeSpins = s.inFreeSpins;
      sfx.setFreeSpins(s.inFreeSpins);
      ambientFx.setEmberField({ x: 0, y: 0, w: view.w, h: view.h },
                              s.inFreeSpins ? 16 : 6);
      if (baseBg && fsBg) {
        const target = s.inFreeSpins ? 1 : 0;
        const start = fsBg.alpha;
        void tween(600, (t) => (fsBg.alpha = start + (target - start) * t));
      }
    }
  });

  // --------------------------------------------------------- authenticate
  try {
    const auth = await adapter.authenticate();
    state.set({
      balance: auth.balance,
      currency: auth.currency,
      bet: gameConfig.defaultBet,
    });
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Authentication failed");
  }

  // audio unlock on first gesture (browser policy)
  const unlockAudio = () => sfx.unlock();
  window.addEventListener("pointerdown", unlockAudio, { once: false });
  window.addEventListener("keydown", (event) => {
    sfx.unlock();
    if (event.code === "Space") {
      event.preventDefault();
      void spinController.spin();
    }
  });

  // ------------------------------------------------------------ ambience
  let ambientTime = 0;
  let lastJetAt = 0;
  Ticker.shared.add((ticker) => {
    ambientTime += ticker.deltaMS / 1000;
    // OVERHEAT: at x50 the cabinet itself keeps erupting until heat resets
    if (state.get().heatMultiplier >= 50 && ambientTime - lastJetAt > 1.3) {
      lastJetAt = ambientTime;
      // heatFx lives inside playArea → local frame-corner coordinates
      void heatFx.eruption(Math.random() < 0.5 ? 26 : frameW - 26,
                           frameH - 6, 200);
      shake.shake(2.2);
    }
    for (const { sprite, seed } of orbs) {
      sprite.position.set(
        view.w * (0.5 + 0.42 * Math.sin(ambientTime * 0.11 + seed * 2.6)),
        view.h * (0.45 + 0.3 * Math.sin(ambientTime * 0.07 + seed * 1.7)),
      );
      sprite.alpha = 0.045 + 0.02 * Math.sin(ambientTime * 0.5 + seed);
    }
    if (framePulse) {
      framePulse.alpha = 0.045 + 0.035 * Math.sin(ambientTime * 2.1)
        + heatIntensity * 0.12;
    }
    if (bottomFire) {
      bottomFire.position.set(view.w / 2, view.h + 60);
      bottomFire.alpha = 0.05 + heatIntensity * 0.3
        + Math.sin(ambientTime * 7.3) * 0.02 * (0.3 + heatIntensity);
      bottomFire.scale.set(
        3.4 + Math.sin(ambientTime * 3.7) * 0.15,
        1.1 + heatIntensity * 0.8);
    }
  });

  // ---------------------------------------------------- responsive layout
  const coverBackground = (sprite: Sprite | null) => {
    if (!sprite) return;
    const cover = Math.max(view.w / sprite.texture.width,
                           view.h / sprite.texture.height);
    sprite.scale.set(cover);
    sprite.position.set(view.w / 2, view.h / 2);
  };

  const layout = () => {
    const rw = app.screen.width;
    const rh = app.screen.height;
    const portrait = rh > rw * 1.15;
    // adaptive design space: extend the long axis to the device aspect so
    // the scene fills edge-to-edge (no letterbox bars on tall phones or
    // wide monitors); HUD anchors are view-relative so they follow.
    if (portrait) {
      view.w = 720;
      view.h = Math.min(1680, Math.max(1280, Math.round(720 * rh / rw)));
    } else {
      view.h = 720;
      view.w = Math.min(1780, Math.max(1280, Math.round(720 * rw / rh)));
    }

    coverBackground(baseBg);
    coverBackground(fsBg);
    vignette.clear().rect(0, 0, view.w, view.h)
      .fill({ color: 0x000000, alpha: 0.34 });
    ambientFx.setEmberField({ x: 0, y: 0, w: view.w, h: view.h },
                            state.get().inFreeSpins ? 16 : 6);
    fsIntro.resize(view.w, view.h);
    bigWin.resize(view.w, view.h);

    if (portrait) {
      const paScale = (view.w - 14) / playAreaW;
      playArea.scale.set(paScale);
      // distribute the free vertical space: play block leans toward the
      // top, the WIN panel owns the middle, controls anchor to the bottom
      const panelsH = 84;
      const hudTop = view.h - 190;
      const blockH = frameH * paScale + 18 + panelsH + 26 + 58;
      const playTop = 104 + Math.max(0, (hudTop - 104 - blockH) * 0.42);
      playArea.position.set((view.w - playAreaW * paScale) / 2, playTop);
      const playBottom = playTop + frameH * paScale;

      logo.scale.set(logoTexture ? 96 / logoTexture.height : 0.8);
      logo.position.set(72, 58);
      fsCounter.position.set(view.w / 2, 10);
      toast.position.set(view.w / 2, 96);

      buy.button.position.set(view.w / 2 - 168, playBottom + 18);
      boost.button.position.set(view.w / 2 + 10, playBottom + 18);
      const panelsBottom = playBottom + 18 + panelsH;
      winCounter.position.set(
        view.w / 2 - 125,
        panelsBottom + Math.max(22, (hudTop - panelsBottom - 58) * 0.5));

      const hudY = view.h - 186;
      balance.box.position.set(26, hudY);
      bet.box.position.set(60, hudY + 78);
      spinButton.position.set(view.w - 92, hudY + 92);
      spinButton.scale.set(1.3);
      autoButton.position.set(view.w - 92, hudY - 10);
      turboButton.position.set(view.w - 92, hudY - 86);
      helpButton.button.position.set(view.w - 34, 30);
      muteButton.button.position.set(view.w - 76, 30);
      demoBadge?.position.set(14, view.h - 22);
    } else {
      playArea.scale.set(1);
      playArea.position.set(
        (view.w - playAreaW) / 2, 30);

      logo.scale.set(logoTexture ? 150 / logoTexture.height : 1);
      logo.position.set(86, 88);
      fsCounter.position.set(view.w / 2, 4);
      toast.position.set(view.w / 2, 44);

      buy.button.position.set(18, 300);
      boost.button.position.set(18, 408);

      const hudY = 660;
      balance.box.position.set(48, hudY);
      bet.box.position.set(330, hudY);
      winCounter.position.set(586, hudY - 2);
      spinButton.position.set(view.w - 105, hudY + 24);
      spinButton.scale.set(1);
      autoButton.position.set(view.w - 196, hudY + 24);
      turboButton.position.set(view.w - 196, hudY - 40);
      helpButton.button.position.set(view.w - 34, 30);
      muteButton.button.position.set(view.w - 76, 30);
      demoBadge?.position.set(14, view.h - 22);
    }

    const scale = Math.min(app.screen.width / view.w,
                           app.screen.height / view.h);
    layoutState.scale = scale;
    layoutState.baseX = (app.screen.width - view.w * scale) / 2;
    layoutState.baseY = (app.screen.height - view.h * scale) / 2;
    applyCamera();
  };
  layout();
  app.renderer.on("resize", layout);
  // belt & braces: drive the renderer resize ourselves too — resizeTo's
  // queued resize can lag behind orientation changes on some browsers
  window.addEventListener("resize", () => setTimeout(() => {
    app.renderer.resize(window.innerWidth, window.innerHeight);
    layout();
  }, 60));
}

void boot();
