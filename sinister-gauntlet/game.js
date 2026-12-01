/* global Phaser */
"use strict";

const MAZE = {
  tile: 64, speed: 235, goblinSpeed: 115, skeletonSpeed: 82,
  goal: 10, offer: 18, earliestKing: 60000, awakenAt: 110000,
  goblinCap: 5, goblinInterval: 6500, goblinChestDamage: 1,
  goblinChestCooldown: 1100, chestHp: 4, chestRespawn: 26000,
  skeletonCap: 3, skeletonInterval: 17000, skeletonWindup: 800,
  skeletonReload: 3100, skeletonArrowSpeed: 190, skeletonArrowDamage: 9,
  kingHp: 40, kingDamage: 18, kingSpeed: 340, kingDash: 280,
  kingStun: 1900, kingWindup: 950, repath: 350, invulnerable: 800,
  weapons: [
    { name: "Sword", damage: 2, range: 103, arc: .9, cooldown: 340, color: 0x9de7e0 },
    { name: "Axe", damage: 4, range: 113, arc: 1.85, cooldown: 800, color: 0xecc979 },
    { name: "Gold bow", damage: 4, cooldown: 480, color: 0xecc979 }
  ]
};

const MAZE_ROWS = [
  "#########################",
  "#########################",
  "##....####..C..####....##",
  "##.C..##.......####..C.##",
  "##.....#.#########.....##",
  "#####..#.....#####..#####",
  "##.......###.###.......##",
  "##.#####.#.....#.#####.##",
  "##...##........#.###...##",
  "##.C.##.....A....###.C.##",
  "##...##.##........##...##",
  "####.##.##.....##.##.####",
  "##......####.####....####",
  "##.#########.....###...##",
  "##....##...###...##....##",
  "##.C..##.#.......##..C.##",
  "##.......#..C..#.......##",
  "#########################",
  "#########################"
];

const mazeUi = Object.fromEntries([
  "health", "gold", "altar", "weapon", "boss", "message", "overlay",
  "overlay-title", "overlay-copy", "play", "health-fill", "altar-fill",
  "clock", "awakening", "phase-label", "cooldown-fill", "boss-health",
  "boss-hp", "boss-fill", "banner", "banner-kicker", "banner-title",
  "banner-copy", "interact", "sound", "pause", "restart"
].map(id => [id, document.getElementById(id)]));
const timeLabel = ms => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
};
const INTRO = mazeUi["overlay-copy"].innerHTML;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

class Maze extends Phaser.Scene {
  constructor() { super("Maze"); }

  preload() {
    this.load.spritesheet("dungeonTiles", "assets/tiles.png", {
      frameWidth: 32,
      frameHeight: 32
    });

    this.load.spritesheet("rogueSprites", "assets/rogues.png", {
      frameWidth: 32,
      frameHeight: 32
    });

    this.load.spritesheet("monsterSprites", "assets/monsters.png", {
      frameWidth: 32,
      frameHeight: 32
    });

    this.load.spritesheet("itemSprites", "assets/items.png", {
      frameWidth: 32,
      frameHeight: 32
    });
  }

  create() {
    this.prepareRun();
    this.makeTextures();
    this.createGroups();
    this.buildMap();
    this.createPlayer();
    this.bindPhysics();
    this.bindInput();
    this.cameras.main.setBounds(0, 0, this.cols * MAZE.tile, this.rows * MAZE.tile);
    this.cameras.main.startFollow(this.player, true, 1, 1);
    this.bars = this.add.graphics().setDepth(9);
    this.effects = this.add.graphics().setDepth(8);
    this.map = this.add.graphics().setScrollFactor(0).setDepth(30);
    this.mapTitle = this.add.text(1070, 18, "THE ALTAR MAZE", {
      fontFamily: "monospace", fontSize: "10px", color: "#a9abb9"
    }).setOrigin(1, 0).setScrollFactor(0).setDepth(31);
    this.mapHint = this.add.text(1070, 136, "GOLD CARRIERS = ORANGE", {
      fontFamily: "monospace", fontSize: "9px", color: "#c8a579"
    }).setOrigin(1, 0).setScrollFactor(0).setDepth(31);
    this.resizeHandler = () => { if (this.map.active) this.drawMinimap(); };
    this.scale.on("resize", this.resizeHandler);
    this.physics.world.pause();
    this.refreshHud();
    this.drawBars();
    this.drawMinimap();
    this.showHowTo();
    this.events.once("shutdown", () => {
      this.scale.off("resize", this.resizeHandler);
      window.removeEventListener("blur", this.blurHandler);
      document.removeEventListener("visibilitychange", this.visibilityHandler);
      this.input.keyboard.removeAllListeners();
      this.input.removeAllListeners();
    });
  }
  prepareRun() {
    Object.assign(this, {
      started: false, ended: false, pausedGame: false, health: 100, gold: 0,
      altarGold: 0, kingSummoned: false, aim: -Math.PI / 2, nextAttack: 0,
      weaponIndex: 0, invulnerableUntil: 0, playTime: 0, nextGoblin: 7000,
      nextSkeleton: 22000, king: null, pendingKing: null, respawns: [],
      messageUntil: 0, effectUntil: 0, bannerUntil: 0, kills: 0, chestsOpened: 0,
      intercepted: 0, tutorialCarrier: false, pointerAim: false, ritualWarned: false,
      lastAttack: null, actionCooldown: 340, warningShown: false
    });
    this.cols = MAZE_ROWS[0].length;
    this.rows = MAZE_ROWS.length;
    this.grid = MAZE_ROWS.map(row => row.padEnd(this.cols, "#").split(""));
    this.centerTiles = [];
    this.edgeTiles = [];
    this.chestTiles = [];
    this.altarCol = 0;
    this.altarRow = 0;
    this.physics.world.setBounds(0, 0, this.cols * MAZE.tile, this.rows * MAZE.tile);
    mazeUi.banner.hidden = true;
    mazeUi["boss-health"].hidden = true;
    mazeUi.interact.hidden = true;
  }
  createGroups() {
    this.walls = this.physics.add.staticGroup();
    this.chests = this.physics.add.staticGroup();
    this.coins = this.physics.add.staticGroup();
    this.heals = this.physics.add.staticGroup();
    this.goblins = this.physics.add.group();
    this.skeletons = this.physics.add.group();
    this.enemyShots = this.physics.add.group();
    this.playerShots = this.physics.add.group();
    this.kings = this.physics.add.group();
  }
  createPlayer() {
    const start = this.world(this.altarCol, this.altarRow + 2);
    this.player = this.physics.add.sprite(
      start.x,
      start.y,
      "rogueSprites",
      7
    ).setDepth(5);
    this.player.setCircle(13, 7, 7).setCollideWorldBounds(true).setBounce(0);
    this.playerLabel = this.add.text(start.x, start.y - 34, "YOU", {
      fontFamily: "monospace", fontSize: "11px", color: "#9de7e0",
      backgroundColor: "#12171c", padding: { x: 4, y: 2 }
    }).setOrigin(.5).setDepth(10);
  }
  bindPhysics() {
    for (const actor of [this.player, this.goblins, this.skeletons]) {
      this.physics.add.collider(actor, this.walls);
      this.physics.add.collider(actor, this.chests);
    }
    this.physics.add.overlap(this.player, this.coins, (a, b) => this.collectPlayer(a, b));
    this.physics.add.overlap(this.goblins, this.coins, (a, b) => this.collectGoblin(a, b));
    this.physics.add.overlap(this.player, this.heals, (_, heal) => {
      if (!this.started || this.ended || this.health === 100) return;
      this.health = Math.min(100, this.health + 16);
      this.floatText(heal.x, heal.y, "+16 HP", "#72dfd5");
      heal.destroy();
      this.tone(540, .1, "sine");
    });
    for (const group of [this.goblins, this.skeletons])
      this.physics.add.overlap(this.player, group, () => this.hurtPlayer(6, "monster"));
    this.physics.add.overlap(this.player, this.enemyShots, (a, b) => this.enemyArrowHit(a, b, true));
    this.physics.add.collider(this.enemyShots, this.walls, shot => this.destroyShot(shot));
    for (const group of [this.goblins, this.skeletons, this.chests, this.kings])
      this.physics.add.overlap(this.playerShots, group, (a, b) => this.arrowHit(a, b));
    this.physics.add.collider(this.playerShots, this.walls, shot => this.destroyShot(shot));
    this.physics.add.overlap(this.kings, this.walls, (a, b) => this.kingBreakWall(a, b));
    this.physics.add.overlap(this.player, this.kings, () => this.kingHitsPlayer());
  }
  bindInput() {
    this.keys = this.input.keyboard.addKeys({
      up: "W", down: "S", left: "A", right: "D", space: "SPACE",
      one: "ONE", two: "TWO", three: "THREE", summon: "E"
    });
    this.cursors = this.input.keyboard.createCursorKeys();
    this.input.keyboard.on("keydown-P", event => { if (!event.repeat) this.togglePause(); });
    this.input.keyboard.on("keydown-ESC", event => { if (!event.repeat) this.togglePause(); });
    this.input.keyboard.on("keydown-R", event => { if (!event.repeat) this.restartRun(); });
    this.input.mouse.disableContextMenu();
    this.input.on("pointermove", pointer => {
      if (this.started && !this.pausedGame && !this.ended) {
        this.pointerAim = true;
        this.aimAt(pointer);
      }
    });
    this.input.on("pointerdown", pointer => this.onPointerDown(pointer));
    mazeUi.play.onclick = () => this.onPlayClicked();
    mazeUi.pause.onclick = () => this.togglePause();
    mazeUi.restart.onclick = () => this.restartRun();
    mazeUi.sound.onclick = () => {
      this.game.registry.set("muted", !this.game.registry.get("muted"));
      this.initAudio();
      this.refreshHud();
    };
    document.querySelectorAll("[data-weapon]").forEach(button => {
      button.onclick = () => this.selectWeapon(Number(button.dataset.weapon));
    });
    this.blurHandler = () => {
      if (this.started && !this.ended && !this.pausedGame) this.togglePause();
    };
    this.visibilityHandler = () => { if (document.hidden) this.blurHandler(); };
    window.addEventListener("blur", this.blurHandler);
    document.addEventListener("visibilitychange", this.visibilityHandler);
  }
  onPlayClicked() {
    if (this.ended) this.restartRun();
    else if (this.pausedGame) this.togglePause();
    else this.begin();
  }

  onPointerDown(pointer) {
    if (!pointer.leftButtonDown() && pointer.button !== 0) return;
    this.pointerAim = true;
    this.aimAt(pointer);
    this.attack();
  }
  showHowTo() {
    mazeUi.overlay.hidden = false;
    mazeUi["overlay-title"].innerHTML = "Loot the maze.<br>Deny the ritual.";
    mazeUi["overlay-copy"].innerHTML = INTRO;
    mazeUi.play.textContent = "Enter the maze";
    this.notice("Find treasure. Watch for goblins carrying gold.", 100000);
  }
  makeTextures() {
    if (this.textures.exists("player")) return;
    const g = this.make.graphics({ x: 0, y: 0, add: false });
    const paint = (key, w, h, draw) => { g.clear(); draw(g); g.generateTexture(key, w, h); };
    this.paintActors(paint);
    this.paintProps(paint);
    this.paintKing(paint);
    g.destroy();
  }

  paintActors(paint) {
    paint("player", 40, 40, g => {
      g.fillStyle(0x080d16,.5).fillEllipse(20,34,32,10);
      g.fillStyle(0x3c6b7c).fillRect(10,15,20,18);
      g.fillStyle(0x72dfd5).fillRect(8,18,9,13).fillRect(15,11,16,16);
      g.fillStyle(0xc6e7df).fillRect(13,7,15,12);
      g.fillStyle(0x263c51).fillRect(11,4,19,7).fillRect(9,8,6,12);
      g.fillStyle(0x0e2236).fillRect(24,12,4,4);
      g.fillStyle(0xecc979).fillRect(11,26,18,3);
      g.fillStyle(0x15222d).fillRect(13,32,6,6).fillRect(24,32,6,6);
      g.fillStyle(0xe5f4e9).fillRect(6,20,3,9);
    });
    paint("goblin", 36, 36, g => {
      g.fillStyle(0x080d16,.5).fillEllipse(18,31,29,9);
      g.fillStyle(0x34583e).fillRect(8,17,20,14);
      g.fillStyle(0x82b85b).fillRect(7,6,22,17).fillTriangle(7,7,1,3,6,17).fillTriangle(29,7,35,3,30,17);
      g.fillStyle(0x182820).fillRect(10,11,5,4).fillRect(22,11,5,4);
      g.fillStyle(0xffd280).fillRect(11,12,3,2).fillRect(23,12,3,2);
      g.fillStyle(0xb3d18d).fillRect(13,20,11,3);
      g.fillStyle(0x897259).fillRect(8,25,20,4);
      g.fillStyle(0x26362c).fillRect(7,30,7,5).fillRect(23,30,7,5);
    });
    paint("skeleton", 36, 36, g => {
      g.fillStyle(0x080d16,.5).fillEllipse(18,31,29,9);
      g.fillStyle(0x6a526c).fillTriangle(18,7,3,33,32,33);
      g.fillStyle(0xd4d1bf).fillRoundedRect(8,4,21,19,4);
      g.fillStyle(0x2b2635).fillRect(11,10,5,5).fillRect(22,10,5,5).fillRect(17,17,4,4);
      g.fillStyle(0xd4d1bf).fillRect(15,24,6,10).fillRect(10,26,16,3);
      g.lineStyle(2,0xc69e72).strokeCircle(30,24,7);
    });
  }
  paintProps(paint) {
    paint("chest", 44, 34, g => {
      g.fillStyle(0x0e111a,.6).fillEllipse(22,29,43,10);
      g.fillStyle(0x5f4033).fillRect(2,6,40,24);
      g.fillStyle(0xa87744).fillRect(4,4,36,14);
      g.fillStyle(0xd2ad62).fillRect(3,4,4,26).fillRect(37,4,4,26).fillRect(2,16,40,3);
      g.fillStyle(0xffdc88).fillRect(18,14,8,10);
      g.fillStyle(0x503f37).fillRect(21,17,3,4);
    });
    paint("pillar", 64, 64, g => {
      g.fillStyle(0x131722).fillRect(0,0,64,64);
      g.fillStyle(0x303747).fillRect(1,1,62,53);
      g.fillStyle(0x3c4353).fillRect(2,2,60,5);
      g.fillStyle(0x262d3a).fillRect(1,34,62,20);
      g.lineStyle(2,0x1c2230).lineBetween(1,26,63,26).lineBetween(32,2,32,26).lineBetween(15,27,15,53);
      g.fillStyle(0x445044,.5).fillRect(4,44,10,4).fillRect(7,48,14,3);
      g.fillStyle(0x080c15,.3).fillRect(0,55,64,9);
    });
    paint("coin", 18, 18, g => {
      g.fillStyle(0x4b3b29).fillCircle(9,10,8);
      g.fillStyle(0xecc979).fillCircle(9,8,7);
      g.fillStyle(0xffe9a9).fillRect(7,3,3,9);
      g.lineStyle(1,0xa77d3d).strokeCircle(9,8,5);
    });
    paint("heal", 20, 24, g => {
      g.fillStyle(0xb5d2c8).fillRect(7,1,6,5);
      g.fillStyle(0x4d9c8e).fillRoundedRect(3,7,14,16,4);
      g.fillStyle(0x9df4c6).fillRect(8,10,4,11).fillRect(5,13,10,4);
    });
    paint("arrow", 28, 10, g => {
      g.lineStyle(2,0xf7dca1).lineBetween(1,5,23,5);
      g.fillStyle(0xffefce).fillTriangle(28,5,20,0,20,10);
      g.lineStyle(2,0xa7d6cd).lineBetween(2,1,7,5).lineBetween(2,9,7,5);
    });
  }
  paintKing(paint) {
    paint("king", 80, 88, g => {
      g.fillStyle(0x090b12,.6).fillEllipse(40,77,76,19);
      g.fillStyle(0x65405c).fillTriangle(40,22,2,80,77,80);
      g.fillStyle(0x3c8052).fillRect(13,32,54,41);
      g.fillStyle(0x82b85b).fillRect(20,17,42,30);
      g.fillStyle(0xecc979).fillRect(17,11,47,8).fillTriangle(17,13,14,0,32,13).fillTriangle(33,13,40,0,47,13).fillTriangle(49,13,67,0,63,13);
      g.fillStyle(0x13291f).fillRect(25,28,10,6).fillRect(48,28,10,6);
      g.fillStyle(0xff996e).fillRect(28,29,5,3).fillRect(50,29,5,3);
      g.fillStyle(0xefe2af).fillTriangle(26,40,30,50,33,40).fillTriangle(49,40,52,50,56,40);
      g.fillStyle(0xecc979).fillRect(13,61,54,7);
      g.fillStyle(0x233a2e).fillRect(16,74,16,9).fillRect(51,74,16,9);
      g.fillStyle(0x7d8992).fillRect(5,38,10,23).fillRect(65,38,10,23);
    });
  }
  buildMap() {
    const floor = this.add.graphics().setDepth(-1);
    floor.fillStyle(0x1c222d).fillRect(0, 0, this.cols * MAZE.tile, this.rows * MAZE.tile);
    for (let row = 0; row < this.rows; row++) {
      for (let col = 0; col < this.cols; col++) {
        if (this.grid[row][col] !== "#") {
          const tileFrame = 0;
          this.add.image(
            col * MAZE.tile + MAZE.tile / 2,
            row * MAZE.tile + MAZE.tile / 2,
            "dungeonTiles",
            tileFrame
          )
            .setDisplaySize(MAZE.tile, MAZE.tile)
            .setDepth(0);
        }
        this.placeCell(col, row, floor);
      }
    }
    // Two approachable chests teach the loop before the outer maze.
    for (const [col,row] of [[10,8],[14,10]]) {
      if (this.grid[row][col] !== "#" && !this.chestAt(col,row)) this.spawnChest(col,row);
    }
    for (const [col,row] of [[3,3],[20,3],[3,15],[20,15]]) {
      const p=this.world(col,row);
      floor.fillStyle(0xecc979,.035).fillCircle(p.x,p.y,110);
    }
    this.collectCenterTiles();
  }
  placeCell(col, row, floor) {
    const cell = this.grid[row][col];
    if (cell === "#") {
      this.placeWall(col, row);
      return;
    }
    if (this.isEdgeTile(col, row)) this.edgeTiles.push({ col, row });
    if (cell === "A") this.placeAltar(col, row, floor);
    if (cell === "C") this.spawnChest(col, row);
  }

  placeWall(col, row) {
    const spot = this.world(col, row);
  
    const wall = this.walls.create(
      spot.x,
      spot.y,
      "dungeonTiles",
      17,
    );
  
    wall.setDisplaySize(MAZE.tile, MAZE.tile);
    wall.kind = "wall";
    wall.col = col;
    wall.row = row;
    wall.body.setSize(MAZE.tile, MAZE.tile);
    wall.refreshBody();
  }

  isEdgeTile(col, row) {
    return col <= 2 || row <= 2 || col >= this.cols - 3 || row >= this.rows - 3;
  }

  placeAltar(col, row, floor) {
    const spot = this.world(col, row);
    this.altarCol = col; this.altarRow = row;
    const altar = this.add.graphics().setDepth(1);

    // Red altar glow and circles
    altar.fillStyle(0xff3333, 0.06).fillCircle(spot.x, spot.y, 130);
    altar.lineStyle(2, 0xff3333).strokeCircle(spot.x, spot.y, 53);
    altar.lineStyle(1, 0xcc2222).strokeCircle(spot.x, spot.y, 64);

    // Red altar base
    altar.fillStyle(0x661111).fillRect(spot.x - 24, spot.y - 24, 48, 48);
    altar.lineStyle(2, 0xff3333).strokeRect(spot.x - 24, spot.y - 24, 48, 48);

    // Tile sprite 17.o
    this.add.image(spot.x, spot.y, "dungeonTiles", 16 * 17 + 14)
      .setDisplaySize(48, 48)
      .setDepth(2);

    this.altarLabel = this.add.text(spot.x, spot.y + 76, "THE ALTAR", {
      fontFamily: "monospace",
      fontSize: "11px",
      color: "#ff3333",
      letterSpacing: 2
    }).setOrigin(.5).setDepth(2);
  }
  collectCenterTiles() {
    for (let row = 0; row < this.rows; row++) {
      for (let col = 0; col < this.cols; col++) {
        if (this.grid[row][col] === "#") continue;
        const nearAltar = Math.max(Math.abs(col - this.altarCol), Math.abs(row - this.altarRow)) <= 2;
        if (nearAltar) this.centerTiles.push({ col, row });
      }
    }
  }

  world(col, row) {
    return { x: (col + 0.5) * MAZE.tile, y: (row + 0.5) * MAZE.tile };
  }

  tileOf(x, y) {
    return {
      col: Phaser.Math.Clamp(Math.floor(x / MAZE.tile), 0, this.cols - 1),
      row: Phaser.Math.Clamp(Math.floor(y / MAZE.tile), 0, this.rows - 1)
    };
  }

  wallAt(col, row) {
    return this.walls.getChildren().find(wall => wall.active && wall.col === col && wall.row === row) || null;
  }

  chestAt(col, row) {
    return this.chests.getChildren().find(chest => chest.active && chest.col === col && chest.row === row) || null;
  }

  begin() {
    if (this.started || this.ended) return;
    this.started = true;
    mazeUi.overlay.hidden = true;
    this.physics.world.resume();
    this.initAudio();
    this.notice("Hold click to swing toward your cursor. Start with the nearby chests.", 7000);
    document.querySelector("canvas").setAttribute("tabindex", "0");
    document.querySelector("canvas").focus();
    this.input.keyboard.resetKeys();
  }
  restartRun() { this.scene.restart(); }

  togglePause() {
    if (!this.started || this.ended) return;
    this.pausedGame = !this.pausedGame;
    this.player.setVelocity(0);
    this.input.activePointer.isDown = false;
    this.input.keyboard.resetKeys();
    if (this.pausedGame) {
      this.physics.world.pause();
      this.showOverlay("Take a breath.", "The maze is paused. P or Escape also resumes your run.", "Resume run");
    } else {
      this.physics.world.resume();
      mazeUi.overlay.hidden = true;
      document.querySelector("canvas").focus();
    }
    mazeUi.pause.textContent = this.pausedGame ? "Resume (P)" : "Pause (P)";
  }
  aimAt(pointer) {
    const point = this.cameras.main.getWorldPoint(pointer.x, pointer.y);

    this.aim = Phaser.Math.Angle.Between(
        this.player.x,
        this.player.y,
        point.x,
        point.y
    );

    this.player.setFlipX(point.x > this.player.x);
  }

  spawnChest(col, row) {
    const spot = this.world(col,row);
    const chest = this.chests.create(
      spot.x,
      spot.y,
      "dungeonTiles",
      289
    ).setDepth(2).setDisplaySize(48, 48);
    Object.assign(chest,{kind:"chest",col,row,hp:MAZE.chestHp,maxHp:MAZE.chestHp});
    chest.body.setSize(40,28); chest.refreshBody();
    if (!this.chestTiles.some(t=>t.col===col&&t.row===row)) this.chestTiles.push({col,row});
    return chest;
  }
  dropGold(x, y, amount) {
    for (let i=0;i<amount;i++) {
      const a=i*Math.PI*2/amount, r=amount===1?0:15;
      const px=x+Math.cos(a)*r,py=y+Math.sin(a)*r;
      const tile=this.tileOf(px,py);
      const safe=this.grid[tile.row][tile.col]!=="#";
      this.coins.create(safe?px:x,safe?py:y,"coin").setDepth(2);
    }
  }
  damageChest(chest, amount) {
    if (!chest || !chest.active) return;
    chest.hp-=amount;
    this.hitFeedback(chest,amount);
    if(chest.hp<=0) this.destroyChest(chest);
  }
  destroyChest(chest) {
    if (!chest || !chest.active) return;
    const {x,y,col,row}=chest;
    chest.destroy();
    this.dropGold(x,y,4);
    this.chestsOpened++;
    if(this.chestsOpened%3===0) this.heals.create(x,y,"heal").setDepth(3);
    this.respawns.push({col,row,at:this.playTime+MAZE.chestRespawn});
    this.tone(160,.08,"triangle");
  }
  spawnGoblin(x, y) {
    if(x===undefined) {
      const tiles=this.edgeTiles.filter(t=>{
        const p=this.world(t.col,t.row);
        return Phaser.Math.Distance.Between(p.x,p.y,this.player.x,this.player.y)>300;
      });
      const tile=Phaser.Utils.Array.GetRandom(tiles.length?tiles:this.edgeTiles);
      ({x,y}=this.world(tile.col,tile.row));
    }
    const goblin=this.goblins.create(x,y,"monsterSprites",2)
      .setDepth(4)
      .setDisplaySize(48,48);
    Object.assign(goblin,{kind:"goblin",hp:4,maxHp:4,carried:0,nextRepath:0,step:null,nextChestHit:0,stunnedUntil:0});
    goblin.setCircle(12,6,6).setCollideWorldBounds(true).setBounce(0);
    goblin.marker=this.add.text(x,y-27,"● TO ALTAR",{
      fontFamily:"monospace",fontSize:"10px",color:"#ffcc7e",backgroundColor:"#32271fe8",padding:{x:3,y:2}
    }).setOrigin(.5).setDepth(10).setVisible(false);
    goblin.on("destroy",()=>{if(goblin.marker&&goblin.marker.active)goblin.marker.destroy();});
    return goblin;
  }
  spawnSkeleton(x, y) {
    if(x===undefined) {
      const tile=Phaser.Utils.Array.GetRandom(this.edgeTiles);
      ({x,y}=this.world(tile.col,tile.row));
    }
    const skeleton=this.skeletons.create(x,y,"monsterSprites",68)
      .setDepth(4)
      .setDisplaySize(48,48);
    Object.assign(skeleton,{kind:"skeleton",hp:4,maxHp:4,nextRepath:0,step:null,
      nextShot:this.playTime+MAZE.skeletonWindup+1600,stunnedUntil:0});
    skeleton.setCircle(12,6,6).setCollideWorldBounds(true).setBounce(0);
    return skeleton;
  }
  collectPlayer(a, b) {
    const coin=a.texture&&a.texture.key==="coin"?a:b;
    if(!this.started||this.ended||this.pausedGame||!coin.active)return;
    coin.destroy();this.gold++;
    this.tone(640+(this.gold%4)*90,.035,"sine");
    if(this.gold===MAZE.offer&&!this.kingSummoned)
      this.notice("18 gold! Return to the purple altar. E challenges a weaker King.",6000);
  }
  collectGoblin(a, b) {
    const goblin=a.kind==="goblin"?a:b,coin=goblin===a?b:a;
    if(!this.started||this.ended||this.pausedGame||!coin.active||!goblin.active||goblin.carried)return;
    coin.destroy();goblin.carried=1;goblin.step=null;
    goblin.marker.setVisible(true);
    if(!this.tutorialCarrier) {
      this.tutorialCarrier=true;
      this.notice("That goblin is carrying gold to the altar. Intercept it to recover the coin.",6500);
    }
  }
  selectWeapon(index) {
    if(index<0||index>2)return;
    this.weaponIndex=index;
    this.refreshHud();
    // Switching never clears the previous weapon's recovery.
  }
  attack() {
    if(!this.canAct())return false;
    const w=MAZE.weapons[this.weaponIndex];
    if(this.weaponIndex===2&&this.gold<1) {
      if(this.playTime>=(this.emptyNotice||0)){
        this.notice("No gold for the bow. Switch to sword (1) or axe (2).");
        this.emptyNotice=this.playTime+1800;
      }
      return false;
    }
    this.nextAttack=this.playTime+w.cooldown;
    this.actionCooldown=w.cooldown;
    this.lastAttack={x:this.player.x,y:this.player.y,aim:this.aim,index:this.weaponIndex};
    this.effectUntil=this.playTime+160;
    this.tone(this.weaponIndex===1?110:240,.065,"triangle");
    if(this.weaponIndex===2) {
      this.gold--;
      const shot=this.playerShots.create(this.player.x+Math.cos(this.aim)*24,
        this.player.y+Math.sin(this.aim)*24,"arrow").setDepth(7).setRotation(this.aim);
      shot.kind="player-arrow";shot.damage=w.damage;shot.expires=this.playTime+1700;
      shot.body.setSize(22,12);
      this.physics.velocityFromRotation(this.aim,600,shot.body.velocity);
      return true;
    }
    for(const target of [...this.chests.getChildren(),...this.goblins.getChildren(),
      ...this.skeletons.getChildren(),...this.kings.getChildren()]) {
      if(!target.active)continue;
      const distance=Phaser.Math.Distance.Between(this.player.x,this.player.y,target.x,target.y);
      const angle=Phaser.Math.Angle.Between(this.player.x,this.player.y,target.x,target.y);
      if(distance<=w.range+(target.kind==="king"?23:12)
        &&Math.abs(Phaser.Math.Angle.Wrap(angle-this.aim))<=w.arc
        &&this.lineClear(this.player.x,this.player.y,target.x,target.y)) this.damageTarget(target,w.damage);
    }
    return true;
  }
  canAct() {
    return this.started && !this.ended && !this.pausedGame && this.playTime >= this.nextAttack;
  }

  damageTarget(target, amount) {
    if(!target.active||this.ended)return;
    if(target.kind==="chest")this.damageChest(target,amount);
    else if(target.kind==="king")this.damageKing(target,amount);
    else this.damageMonster(target,amount);
  }
  destroyShot(shot) {
    if (shot.active) shot.destroy();
  }

  enemyArrowHit(a, b, hurtsPlayer) {
    const shot = a.kind === "enemy-arrow" ? a : b;
    if (!shot.active) return;
    this.destroyShot(shot);
    if (hurtsPlayer) this.hurtPlayer(MAZE.skeletonArrowDamage, "skeleton arrow");
  }

  damageMonster(target, amount) {
    if(!target.active||this.ended)return;
    target.hp-=amount;
    this.hitFeedback(target,amount);
    if(target.hp>0) {
      target.stunnedUntil=this.playTime+140;target.step=null;
      const a=Phaser.Math.Angle.Between(this.player.x,this.player.y,target.x,target.y);
      this.physics.velocityFromRotation(a,150,target.body.velocity);
      return;
    }
    if(target.kind==="goblin"&&target.carried) {
      this.dropGold(target.x,target.y,target.carried);this.intercepted++;
      this.floatText(target.x,target.y-12,"RECOVERED", "#ecc979");
    }
    this.kills++;
    target.destroy();
  }
  damageKing(king, amount) {
    if(!king.active||this.ended)return;
    king.hp-=amount;this.hitFeedback(king,amount);
    if(king.hp<=0){king.destroy();this.king=null;this.finish(true);}
  }
  hurtPlayer(amount, source = "monster") {
    if(!this.started||this.ended||this.pausedGame||this.playTime<this.invulnerableUntil)return false;
    this.health=Math.max(0,this.health-amount);
    this.invulnerableUntil=this.playTime+MAZE.invulnerable;
    this.player.setTint(0xff7c86);
    this.floatText(this.player.x,this.player.y-25,"-"+amount+" HP","#ff939b");
    if(!reducedMotion)this.cameras.main.shake(110,.004);
    this.tone(78,.12,"sawtooth");
    this.notice("Hit by "+source+". Keep moving; green potions restore health.",2200);
    this.refreshHud();
    if(this.health<=0)this.finish(false);
    return true;
  }
  summonKing(reason = "time") {
    if(this.king&&this.king.active)return this.king;
    const spot=this.world(this.altarCol,this.altarRow);
    const king=this.kings.create(
      spot.x,
      spot.y-24,
      "monsterSprites",
      5
    ).setDepth(6).setDisplaySize(112, 112);
    const hp=reason==="offering"?28:reason==="ritual"?52:MAZE.kingHp;
    Object.assign(king,{kind:"king",hp,maxHp:hp,state:"recover",
      stateUntil:this.playTime+1800,charging:false,lockX:spot.x,lockY:spot.y-24,
      reason,stunUntil:0,dashUntil:0});
    king.setCollideWorldBounds(true).setBounce(0);
    king.body.setSize(52,58).setOffset(14,27);
    this.king=king;this.kingSummoned=true;this.pendingKing=null;
    this.banner("THE KING HAS RISEN",reason==="offering"?"Your offering weakened him. Dodge the charge, then strike.":"Dodge the charge. Strike while he recovers.",1600,"BOSS ENCOUNTER");
    this.notice("The King locks his charge direction. Step aside, then attack during recovery.",6500);
    this.tone(65,.35,"sawtooth");
    return king;
  }
  kingHitsPlayer() {
    if(!this.king||!this.king.active)return;
    this.hurtPlayer(this.king.charging?MAZE.kingDamage:8,"Goblin King");
    if(this.king.charging)this.recoverKing(this.king);
  }
  kingBreakWall(a, b) {
    const wall=a.kind==="wall"?a:b,king=a.kind==="king"?a:b;
    if(!king||!king.charging||!wall.active)return;
    // Keep the outer boundary intact; interior walls become new routes.
    if(wall.col<2||wall.row<2||wall.col>=this.cols-2||wall.row>=this.rows-2)return;
    this.grid[wall.row][wall.col]=".";
    this.floatText(wall.x,wall.y,"CRASH","#b4b7c8");
    wall.destroy();
    if(!reducedMotion)this.cameras.main.shake(70,.002);
  }
  nextStep(fromCol, fromRow, toCol, toRow) {
    if (fromCol === toCol && fromRow === toRow) return null;
    const key = (col, row) => row * this.cols + col;
    const previous = new Map();
    const seen = new Set([key(fromCol, fromRow)]);
    const queue = [[fromCol, fromRow]];
    while (queue.length) {
      const [col, row] = queue.shift();
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nextCol = col + dc;
        const nextRow = row + dr;
        if (nextCol < 0 || nextRow < 0 || nextCol >= this.cols || nextRow >= this.rows) continue;
        const id = key(nextCol, nextRow);
        if (seen.has(id) || this.grid[nextRow][nextCol] === "#") continue;
        previous.set(id, [col, row]);
        if (nextCol === toCol && nextRow === toRow) {
          return this.firstStep(previous, fromCol, fromRow, nextCol, nextRow);
        }
        seen.add(id);
        queue.push([nextCol, nextRow]);
      }
    }
    return null;
  }

  firstStep(previous, fromCol, fromRow, goalCol, goalRow) {
    const key = (col, row) => row * this.cols + col;
    let step = [goalCol, goalRow];
    let parent = previous.get(key(goalCol, goalRow));
    while (parent && (parent[0] !== fromCol || parent[1] !== fromRow)) {
      step = parent;
      parent = previous.get(key(parent[0], parent[1]));
    }
    return { col: step[0], row: step[1] };
  }

  steer(actor, goalCol, goalRow, speed) {
    const here=this.tileOf(actor.x,actor.y);
    if(actor.step) {
      const p=this.world(actor.step.col,actor.step.row);
      if(Phaser.Math.Distance.Between(actor.x,actor.y,p.x,p.y)<5) {
        actor.body.reset(p.x,p.y);actor.step=null;
      }
    }
    if(!actor.step) {
      const center=this.world(here.col,here.row);
      actor.step=Phaser.Math.Distance.Between(actor.x,actor.y,center.x,center.y)>7
        ? here : this.nextStep(here.col,here.row,goalCol,goalRow);
    }
    if(!actor.step){actor.setVelocity(0);return;}
    const p=this.world(actor.step.col,actor.step.row);
    const dx=p.x-actor.x,dy=p.y-actor.y;
    if(Math.abs(dx)>Math.abs(dy))actor.setVelocity(Math.sign(dx)*speed,0);
    else actor.setVelocity(0,Math.sign(dy)*speed);
    actor.setFlipX(actor.body.velocity.x<0);
  }
  nearestIn(actor, sprites) {
    let best = null;
    let bestDistance = Infinity;
    for (const sprite of sprites) {
      if (!sprite.active) continue;
      const distance = Phaser.Math.Distance.Between(actor.x, actor.y, sprite.x, sprite.y);
      if (distance < bestDistance) {
        best = sprite;
        bestDistance = distance;
      }
    }
    return best;
  }

  nearestChest(actor) {
    return this.nearestIn(actor, this.chests.getChildren());
  }

  nearestCoin(actor) {
    return this.nearestIn(actor, this.coins.getChildren());
  }

  chestInReach(goblin) {
    const chest = this.nearestChest(goblin);
    if (!chest) return null;
    const distance = Phaser.Math.Distance.Between(goblin.x, goblin.y, chest.x, chest.y);
    return distance < 40 ? chest : null;
  }

  strikeChest(goblin) {
    const chest = this.chestInReach(goblin);
    if (!chest || this.playTime < goblin.nextChestHit) return false;
    this.damageChest(chest, MAZE.goblinChestDamage);
    goblin.nextChestHit = this.playTime + MAZE.goblinChestCooldown;
    goblin.setVelocity(0);
    return true;
  }

  updateGoblins() {
    for(const goblin of this.goblins.getChildren()) {
      if(!goblin.active)continue;
      goblin.marker.setPosition(goblin.x,goblin.y-29);
      if(this.playTime<goblin.stunnedUntil)continue;
      if(goblin.carried)this.haulCoin(goblin);else this.seekLoot(goblin);
    }
  }
  haulCoin(goblin) {
    const altar = this.world(this.altarCol, this.altarRow);
    if (Phaser.Math.Distance.Between(goblin.x, goblin.y, altar.x, altar.y) < 36) {
      this.depositCoin(goblin);
      return;
    }
    this.steer(goblin, this.altarCol, this.altarRow, MAZE.goblinSpeed);
  }

  depositCoin(goblin) {
    if(!goblin.carried)return;
    goblin.carried=0;goblin.step=null;goblin.setVelocity(0);goblin.marker.setVisible(false);
    if(this.kingSummoned)return;
    this.altarGold=Math.min(MAZE.goal,this.altarGold+1);
    const p=this.world(this.altarCol,this.altarRow);
    this.floatText(p.x,p.y-20,"RITUAL +1","#d7a2ec");
    if(this.altarGold>=7&&!this.ritualWarned){
      this.ritualWarned=true;this.notice("The ritual is nearly full. Intercept gold carriers!",5000);
    }
    if(this.altarGold>=MAZE.goal&&this.playTime>=MAZE.earliestKing)this.requestKing("ritual");
  }
  seekLoot(goblin) {
    if (this.strikeChest(goblin)) return;
    const goal = this.nearestCoin(goblin) || this.nearestChest(goblin);
    if (!goal) {
      goblin.setVelocity(0);
      return;
    }
    const tile = this.tileOf(goal.x, goal.y);
    this.steer(goblin, tile.col, tile.row, MAZE.goblinSpeed);
  }

  shootSkeletonArrow(skeleton) {
    const angle = Phaser.Math.Angle.Between(skeleton.x, skeleton.y, this.player.x, this.player.y);
    const shot = this.enemyShots.create(
      skeleton.x + Math.cos(angle) * 30,
      skeleton.y + Math.sin(angle) * 30,
      "arrow"
    ).setRotation(angle).setDepth(7);
    shot.kind = "enemy-arrow";
    shot.expires = this.playTime + 3000;
    shot.setTint(0xff5353);
    shot.body.setSize(18, 8);
    this.physics.velocityFromRotation(angle, MAZE.skeletonArrowSpeed, shot.body.velocity);
  }

  updateSkeletons() {
    const tile=this.tileOf(this.player.x,this.player.y);
    for(const skeleton of this.skeletons.getChildren()) {
      if(!skeleton.active||this.playTime<skeleton.stunnedUntil)continue;
      const distance=Phaser.Math.Distance.Between(skeleton.x,skeleton.y,this.player.x,this.player.y);
      const sees=distance<480&&this.lineClear(skeleton.x,skeleton.y,this.player.x,this.player.y);
      if(sees&&this.playTime>=skeleton.nextShot-MAZE.skeletonWindup) {
        skeleton.setVelocity(0);
        if(this.playTime>=skeleton.nextShot) {
          this.shootSkeletonArrow(skeleton);
          skeleton.nextShot=this.playTime+MAZE.skeletonReload;
        }
      } else {
        if(!sees)skeleton.nextShot=Math.max(skeleton.nextShot,this.playTime+MAZE.skeletonWindup);
        if(sees&&distance<230)skeleton.setVelocity(0);
        else this.steer(skeleton,tile.col,tile.row,MAZE.skeletonSpeed);
      }
    }
  }
  updateKing() {
    const king=this.king;if(!king||!king.active)return;
    if(king.state==="recover") {
      king.setVelocity(0);king.charging=false;
      if(this.playTime>=king.stateUntil)this.beginKingDash(king);
    } else if(king.state==="windup") {
      king.setVelocity(0);
      if(this.playTime>=king.stateUntil) {
        king.state="charge";king.charging=true;
        king.dashUntil=this.playTime+MAZE.kingDash/MAZE.kingSpeed*1000;
        this.physics.velocityFromRotation(king.chargeAngle,MAZE.kingSpeed,king.body.velocity);
      }
    } else if(this.playTime>=king.dashUntil) this.recoverKing(king);
  }
  beginKingDash(king) {
    king.chargeAngle=Phaser.Math.Angle.Between(king.x,king.y,this.player.x,this.player.y);
    king.lockX=king.x+Math.cos(king.chargeAngle)*MAZE.kingDash;
    king.lockY=king.y+Math.sin(king.chargeAngle)*MAZE.kingDash;
    king.state="windup";king.stateUntil=this.playTime+MAZE.kingWindup;
    king.charging=false;king.setVelocity(0);
    this.tone(130,.16,"triangle");
  }
  updateRespawns() {
    this.respawns=this.respawns.filter(spot=>{
      if(this.playTime<spot.at)return true;
      const p=this.world(spot.col,spot.row);
      const occupied=[this.player,...this.goblins.getChildren(),...this.skeletons.getChildren(),...this.kings.getChildren()]
        .some(a=>a.active&&Phaser.Math.Distance.Between(a.x,a.y,p.x,p.y)<60);
      if(occupied)return true;
      if(!this.chestAt(spot.col,spot.row))this.spawnChest(spot.col,spot.row);
      return false;
    });
  }
  drawBars() {
    this.bars.clear();
    const targets=[...this.goblins.getChildren(),...this.skeletons.getChildren(),...this.chests.getChildren()];
    for(const target of targets) {
      if(!target.active||target.hp===target.maxHp)continue;
      const y=target.y-24;
      this.bars.fillStyle(0x11131b).fillRect(target.x-17,y,34,4);
      this.bars.fillStyle(target.kind==="chest"?0xecc979:0xe28287)
        .fillRect(target.x-16,y+1,32*Math.max(0,target.hp/target.maxHp),2);
    }
    const p=this.player,w=MAZE.weapons[this.weaponIndex];
    this.bars.lineStyle(2,0x163e43,.8).strokeCircle(p.x,p.y,23);
    this.bars.lineStyle(2,0x72dfd5,.9).beginPath();
    const progress=Phaser.Math.Clamp(1-(this.nextAttack-this.playTime)/this.actionCooldown,0,1);
    this.bars.arc(p.x,p.y,23,-Math.PI/2,-Math.PI/2+Math.PI*2*progress).strokePath();
    this.bars.lineStyle(2,w.color,.65).lineBetween(p.x+Math.cos(this.aim)*24,p.y+Math.sin(this.aim)*24,
      p.x+Math.cos(this.aim)*43,p.y+Math.sin(this.aim)*43);
    const king=this.king;
    if(king&&king.active&&king.state==="windup") {
      this.bars.lineStyle(32,0xf07883,.16).lineBetween(king.x,king.y,king.lockX,king.lockY);
      this.bars.lineStyle(2,0xf89191,.9).lineBetween(king.x,king.y,king.lockX,king.lockY).strokeCircle(king.lockX,king.lockY,22);
    }
    if(king&&king.active&&king.state==="recover") {
      this.bars.lineStyle(2,0xecc979,.65).strokeCircle(king.x,king.y,48);
    }
    for(const s of this.skeletons.getChildren()) {
      if(s.active&&this.playTime>=s.nextShot-MAZE.skeletonWindup)
        this.bars.lineStyle(1,0xf07883,.65).strokeCircle(s.x,s.y,23);
    }
    this.effects.clear();
    if(this.lastAttack&&this.playTime<this.effectUntil) {
      const a=this.lastAttack,weapon=MAZE.weapons[a.index];
      if(a.index<2){
        const fade=(this.effectUntil-this.playTime)/160;
        this.effects.fillStyle(weapon.color,fade*.16).slice(a.x,a.y,weapon.range,a.aim-weapon.arc,a.aim+weapon.arc,false).fillPath();
        this.effects.lineStyle(a.index===1?7:4,weapon.color,fade).beginPath()
          .arc(a.x,a.y,weapon.range-9,a.aim-weapon.arc,a.aim+weapon.arc).strokePath();
      }
    }
  }
  notice(text, duration = 3200) {
    mazeUi.message.textContent = text;
    this.messageUntil = this.playTime + duration;
  }

  refreshHud() {
    mazeUi.health.textContent=this.health+" / 100";
    mazeUi["health-fill"].style.width=this.health+"%";
    document.body.classList.toggle("low-health",this.health<=30);
    mazeUi.gold.textContent=this.gold+" / "+MAZE.offer;
    mazeUi.altar.textContent=this.altarGold+" / "+MAZE.goal;
    mazeUi["altar-fill"].style.width=Math.min(100,this.altarGold/MAZE.goal*100)+"%";
    mazeUi.clock.textContent=timeLabel(this.playTime);
    const weapon=MAZE.weapons[this.weaponIndex],ready=this.playTime>=this.nextAttack;
    mazeUi.weapon.textContent=weapon.name.toUpperCase()+(this.weaponIndex===2&&this.gold<1?" · NO GOLD":ready?" READY":" · RECOVERING");
    mazeUi["cooldown-fill"].style.width=Phaser.Math.Clamp(1-(this.nextAttack-this.playTime)/this.actionCooldown,0,1)*100+"%";
    document.querySelectorAll("[data-weapon]").forEach(button=>{
      const selected=Number(button.dataset.weapon)===this.weaponIndex;
      button.classList.toggle("selected",selected);button.setAttribute("aria-pressed",String(selected));
    });
    const muted=!!this.game.registry.get("muted");
    mazeUi.sound.textContent=muted?"Sound off":"Sound on";
    mazeUi.sound.setAttribute("aria-pressed",String(!muted));
    mazeUi.pause.disabled=!this.started||this.ended;
    mazeUi.pause.textContent=this.pausedGame?"Resume (P)":"Pause (P)";
    if(this.king&&this.king.active) {
      mazeUi["boss-health"].hidden=false;
      mazeUi["boss-hp"].textContent=Math.max(0,this.king.hp)+" / "+this.king.maxHp;
      mazeUi["boss-fill"].style.width=Math.max(0,this.king.hp/this.king.maxHp)*100+"%";
      mazeUi.boss.textContent=this.king.state==="windup"?"Charge incoming. Step out of the red line.":"Dodge the charge. Strike during the King's recovery.";
      mazeUi["phase-label"].textContent="THE KING IS";
      mazeUi.awakening.textContent=this.king.state==="recover"?"EXPOSED":this.king.state==="windup"?"AIMING":"CHARGING";
    } else {
      mazeUi["boss-health"].hidden=true;
      mazeUi["phase-label"].textContent=this.pendingKing?"RITUAL COMPLETES IN":"KING AWAKENS IN";
      mazeUi.awakening.textContent=timeLabel((this.pendingKing?this.pendingKing.at:MAZE.awakenAt)-this.playTime);
      mazeUi.boss.textContent=this.pendingKing?"The King is waking at the altar. Make room."
        :this.gold>=MAZE.offer?"Return to the altar. E offers 18 gold for a weaker King."
        :"Break chests. Gather 18 gold. Intercept goblin carriers.";
    }
    const altar=this.world(this.altarCol,this.altarRow);
    const near=Phaser.Math.Distance.Between(this.player.x,this.player.y,altar.x,altar.y)<95;
    mazeUi.interact.hidden=!this.started||this.ended||this.kingSummoned||!near;
    if(near)mazeUi.interact.textContent=this.gold<MAZE.offer?"ALTAR · Bring 18 gold to weaken the King"
      :this.playTime<MAZE.earliestKing?"Altar awakens in "+timeLabel(MAZE.earliestKing-this.playTime)+" · Keep your 18 gold"
      :"E · OFFER 18 GOLD & CHALLENGE A WEAKER KING";
    if(this.playTime>=this.bannerUntil)mazeUi.banner.hidden=true;
  }
  showOverlay(title, copy, button) {
    mazeUi["overlay-title"].textContent = title;
    mazeUi["overlay-copy"].textContent = copy;
    mazeUi.play.textContent = button;
    mazeUi.overlay.hidden = false;
  }

  finish(won) {
    if(this.ended)return;
    this.ended=true;this.player.setVelocity(0);this.physics.world.pause();
    mazeUi.banner.hidden=true;mazeUi.interact.hidden=true;
    this.refreshHud();
    this.showOverlay(won?"The King has fallen.":"Lost in the gauntlet.",
      (won?"The maze is yours. ":"Try intercepting carriers and attacking after the King's charge. ")+
      timeLabel(this.playTime)+" elapsed · "+this.chestsOpened+" chests opened · "+
      this.intercepted+" carriers intercepted · "+this.kills+" monsters defeated.",
      "Run it again");
    this.notice(won?"Victory. The ritual is broken.":"Run ended. Press R to try again.",100000);
    this.tone(won?740:95,.3,"triangle");
  }
  update(_, delta) {
    if(!this.started||this.ended||this.pausedGame)return;
    this.playTime+=Math.min(delta,50);
    this.movePlayer();
    [this.keys.one,this.keys.two,this.keys.three].forEach((key,i)=>{
      if(Phaser.Input.Keyboard.JustDown(key))this.selectWeapon(i);
    });
    if(this.pointerAim&&this.input.activePointer.isDown)this.aimAt(this.input.activePointer);
    if(this.keys.space.isDown||(this.input.activePointer.isDown&&this.input.activePointer.leftButtonDown()))this.attack();
    if(Phaser.Input.Keyboard.JustDown(this.keys.summon))this.tryOffering();
    this.spawnActors();
    this.updateGoblins();this.updateSkeletons();this.updateKing();
    this.updateProgression();this.updateRespawns();this.expireShots();
    this.refreshIdleMessage();this.drawBars();this.drawMinimap();this.refreshHud();
  }
  movePlayer() {
    const x=Number(this.keys.right.isDown||this.cursors.right.isDown)-Number(this.keys.left.isDown||this.cursors.left.isDown);
    const y=Number(this.keys.down.isDown||this.cursors.down.isDown)-Number(this.keys.up.isDown||this.cursors.up.isDown);
    const vector=new Phaser.Math.Vector2(x,y).normalize().scale(MAZE.speed);
    this.player.setVelocity(vector.x,vector.y);
    if((x||y)&&(!this.pointerAim||this.keys.space.isDown))this.aim=Math.atan2(y,x);
    this.playerLabel.setPosition(this.player.x,this.player.y-35);
    if(this.playTime>=this.invulnerableUntil)this.player.clearTint().setAlpha(1);
    else this.player.setAlpha(Math.floor(this.playTime/80)%2?.5:1);
  }
  spawnActors() {
    const goblinCap=this.kingSummoned?3:this.playTime<45000?3:MAZE.goblinCap;
    if(this.playTime>=this.nextGoblin&&this.goblins.countActive()<goblinCap) {
      this.spawnGoblin();this.nextGoblin=this.playTime+MAZE.goblinInterval;
    }
    const skeletonCap=this.kingSummoned?1:this.playTime<50000?1:MAZE.skeletonCap;
    if(this.playTime>=this.nextSkeleton&&this.skeletons.countActive()<skeletonCap) {
      this.spawnSkeleton();this.nextSkeleton=this.playTime+MAZE.skeletonInterval;
    }
  }
  expireShots() {
    for(const shot of [...this.enemyShots.getChildren(),...this.playerShots.getChildren()])
      if(shot.active&&this.playTime>=shot.expires)shot.destroy();
  }
  refreshIdleMessage() {
    if(this.playTime<=this.messageUntil)return;
    mazeUi.message.textContent=this.kingSummoned
      ?"Free melee: 1 sword / 2 axe. Gold bow: 3. Dodge the red charge line."
      :"Gold carriers run to the altar. Stop them to recover their treasure.";
  }
  lineClear(x1,y1,x2,y2) {
    const n=Math.max(1,Math.ceil(Phaser.Math.Distance.Between(x1,y1,x2,y2)/14));
    for(let i=1;i<=n;i++){
      const t=this.tileOf(x1+(x2-x1)*i/n,y1+(y2-y1)*i/n);
      if(this.grid[t.row][t.col]==="#")return false;
    }
    return true;
  }

  arrowHit(a,b) {
    const shot=a.kind==="player-arrow"?a:b,target=shot===a?b:a;
    if(!shot.active||!target.active)return;
    const damage=shot.damage;shot.destroy();this.damageTarget(target,damage);
  }

  tryOffering() {
    if(!this.started||this.ended||this.pausedGame||this.kingSummoned)return false;
    const p=this.world(this.altarCol,this.altarRow);
    if(Phaser.Math.Distance.Between(this.player.x,this.player.y,p.x,p.y)>95) {
      this.notice("Offer gold at the central purple altar.");return false;
    }
    if(this.gold<MAZE.offer){this.notice("The offering needs 18 gold. Break chests or intercept carriers.");return false;}
    if(this.playTime<MAZE.earliestKing){this.notice("The altar accepts an offering after 1:00. Keep exploring.");return false;}
    this.gold-=MAZE.offer;this.requestKing("offering");return true;
  }

  requestKing(reason) {
    if(this.kingSummoned||this.playTime<MAZE.earliestKing)return false;
    this.kingSummoned=true;this.pendingKing={reason,at:this.playTime+4500};
    this.banner("THE KING IS WAKING",reason==="offering"?"Your offering weakens him. Move away from the altar."
      :reason==="ritual"?"The goblins completed their ritual. An empowered King is coming."
      :"The dungeon stirs. Move away from the central altar.",4500,"WARNING · CENTRAL ALTAR");
    this.notice("The King arrives at the central altar in 4 seconds. Make room.",4500);
    this.tone(100,.3,"sawtooth");return true;
  }

  updateProgression() {
    if(this.pendingKing&&this.playTime>=this.pendingKing.at)this.summonKing(this.pendingKing.reason);
    if(this.kingSummoned)return;
    if(this.playTime>=MAZE.earliestKing&&this.altarGold>=MAZE.goal)this.requestKing("ritual");
    else if(this.playTime>=MAZE.awakenAt)this.requestKing("time");
    else if(this.playTime>=MAZE.awakenAt-15000&&!this.warningShown){
      this.warningShown=true;this.notice("The King wakes in 15 seconds. Prepare at the central altar.",5500);
    }
  }

  recoverKing(king) {
    king.state="recover";king.stateUntil=this.playTime+MAZE.kingStun;
    king.charging=false;king.setVelocity(0);
  }

  banner(title,copy,duration,kicker="THE ALTAR RUN") {
    mazeUi["banner-title"].textContent=title;mazeUi["banner-copy"].textContent=copy;
    mazeUi["banner-kicker"].textContent=kicker;mazeUi.banner.hidden=false;
    this.bannerUntil=this.playTime+duration;
  }

  hitFeedback(target,amount) {
    const {x,y}=target;
    target.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
    this.time.delayedCall(90,()=>{if(target.active)target.clearTint();});
    this.floatText(x,y-23,String(amount),"#fff1ce");
    const mark=this.add.graphics().setDepth(12);
    mark.lineStyle(2,0xfff1ce).lineBetween(x-14,y-14,x-7,y-7)
      .lineBetween(x+14,y-14,x+7,y-7).lineBetween(x-14,y+14,x-7,y+7).lineBetween(x+14,y+14,x+7,y+7);
    this.tweens.add({targets:mark,alpha:0,duration:160,onComplete:()=>mark.destroy()});
    this.tone(330,.035,"square");
  }

  floatText(x,y,text,color) {
    const label=this.add.text(x,y,text,{fontFamily:"monospace",fontSize:"12px",fontStyle:"bold",
      color,stroke:"#14141e",strokeThickness:3}).setOrigin(.5).setDepth(15);
    this.tweens.add({targets:label,y:y-25,alpha:0,duration:700,onComplete:()=>label.destroy()});
  }

  drawMinimap() {
    const g=this.map,scale=5,left=this.scale.width-this.cols*scale-24,top=34;
    this.mapTitle.setX(this.scale.width-24);
    this.mapHint.setX(this.scale.width-24);
    g.clear().fillStyle(0x10131d,.94).fillRect(left-7,top-7,this.cols*scale+14,this.rows*scale+14);
    g.lineStyle(1,0x4d465c).strokeRect(left-7,top-7,this.cols*scale+14,this.rows*scale+14);
    for(let r=0;r<this.rows;r++)for(let c=0;c<this.cols;c++){
      g.fillStyle(this.grid[r][c]==="#"?0x303646:0x555467)
        .fillRect(left+c*scale,top+r*scale,scale-1,scale-1);
    }
    const dot=(x,y,color,size=3)=>{
      const t=this.tileOf(x,y);g.fillStyle(color).fillRect(left+t.col*scale,top+t.row*scale,size,size);
    };
    for(const chest of this.chests.getChildren())if(chest.active)dot(chest.x,chest.y,0xecc979);
    for(const goblin of this.goblins.getChildren())if(goblin.active&&goblin.carried)dot(goblin.x,goblin.y,0xf4976b);
    const altar=this.world(this.altarCol,this.altarRow);dot(altar.x,altar.y,0xc795e8,5);
    if(this.king&&this.king.active)dot(this.king.x,this.king.y,0xff7181,6);
    dot(this.player.x,this.player.y,0x8ff5e5,4);
  }

  initAudio() {
    if(!this.game.registry.get("audio")){
      try{const Context=window.AudioContext||window.webkitAudioContext;
        if(Context)this.game.registry.set("audio",new Context());}catch(_){}
    }
    const audio=this.game.registry.get("audio");
    if(audio&&audio.state==="suspended")audio.resume().catch(()=>{});
  }

  tone(frequency,duration,type) {
    const audio=this.game.registry.get("audio");
    if(!audio||audio.state!=="running"||this.game.registry.get("muted"))return;
    const oscillator=audio.createOscillator(),gain=audio.createGain(),at=audio.currentTime;
    oscillator.type=type;oscillator.frequency.setValueAtTime(frequency,at);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(25,frequency*.6),at+duration);
    gain.gain.setValueAtTime(.018,at);gain.gain.exponentialRampToValueAtTime(.001,at+duration);
    oscillator.connect(gain);gain.connect(audio.destination);oscillator.start(at);oscillator.stop(at+duration);
    oscillator.onended=()=>{oscillator.disconnect();gain.disconnect();};
  }

}

window.MAZE = MAZE;
window.game = new Phaser.Game({
  type: Phaser.AUTO,
  width: 1100,
  height: 670,
  parent: "game",
  backgroundColor: "#262329",
  physics: { default: "arcade", arcade: { debug: false } },
  scale: { mode: Phaser.Scale.RESIZE, autoCenter: Phaser.Scale.NO_CENTER },
  scene: Maze,
  render: { antialias: false },
  audio: { noAudio: true }
});
