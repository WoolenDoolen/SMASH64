/* global Phaser */
"use strict";

const MAZE = {
  tile: 64, speed: 235, goblinSpeed: 115, archerSpeed: 82,
  goal: 10, offer: 30, earliestKing: 60000, awakenAt: 110000,
  goblinCap: 5, goblinInterval: 4500, goblinChestDamage: 1,
  goblinChestCooldown: 1100, chestHp: 4, chestRespawn: 26000,
  archerCap: 3, archerInterval: 10000, archerWindup: 800,
  archerArrowWidth: 18, archerArrowHeight: 8,
  archerReload: 3100, archerArrowSpeed: 190, archerArrowDamage: 9,
  kingHp: 40, kingDamage: 18, kingSpeed: 340, kingDash: 280,
  kingStun: 1900, kingWindup: 950, repath: 350, invulnerable: 800,
  weapons: [
    { name: "Sword", damage: 2, range: 103, arc: .9, cooldown: 340, color: 0x9de7e0 },
    { name: "Axe", damage: 4, range: 113, arc: 1.85, cooldown: 800, color: 0xecc979 },
    { name: "Gold bow", damage: 4, cooldown: 480, color: 0xecc979 }
  ]
};

// Each sheet has its own column count. Use cell coordinates and crop the
// transparent margins so the sprite origin is the center of the visible art.
const ART_CELL = 32;
const TILE_SCALE = MAZE.tile / ART_CELL;
const SHEETS = {
  tiles: {
    floor: [0, 6], looseStone: [2, 6], cryptFloor: [0, 15], bones: [2, 15],
    wall: [0, 1], wallFace: [1, 1], brick: [0, 2], brickFace: [1, 2],
    slateA: [1, 12], slateB: [2, 12], slateC: [3, 12],
    altar: [14, 16], chest: [0, 17, 4, 6, 24, 20]
  },
  rogues: { player: [0, 1, 6, 1, 22, 30] },
  monsters: {
    goblin: [2, 0, 6, 13, 16, 16],
    goblinBow: [5, 0, 8, 15, 15, 16],
    skeletonSword: [0, 4, 4, 3, 21, 27],
    skeletonBow: [1, 4, 6, 2, 20, 29],
    king: [4, 0, 1, 1, 26, 31]
  },
  items: { coin: [0, 24, 13, 16, 6, 6], potion: [4, 19, 11, 9, 10, 16] }
};

const ALTAR_FLOORS = ["slateA", "slateB", "slateC"];

const MAZE_ROWS = [
  "#########################",
  "#########################",
  "##.....###..C..###.....##",
  "##..C..###.....###..C..##",
  "##.....................##",
  "##.....####...####.....##",
  "##.###.##.......##.###.##",
  "##.###.#.#.....#.#.###.##",
  "##...#....C........#...##",
  "##.C.#......A......#.C.##",
  "##...###......C..###...##",
  "####.#...#.....#...#.####",
  "####.#.##.......##.#.####",
  "##......####.####......##",
  "##...#..##.....##..#...##",
  "##.C.................C.##",
  "##......##..C..##......##",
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
    for (const sheet of Object.keys(SHEETS)) {
      if (!this.textures.exists(sheet)) this.load.image(sheet, `assets/${sheet}.png`);
    }
  }

  create() {
    this.prepareRun();
    if (!this.prepareArt()) return;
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
    this.kingSpawnSound = new Audio("assets/message.wav");
    this.kingSpawnSound.volume = 0.7;
    this.kingSpawnSound.muted = !!this.game.registry.get("muted");
    this.resumeKingVoice = false;
    this.events.once("shutdown", () => {
      this.kingSpawnSound.pause();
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
      weaponIndex: 0, invulnerableUntil: 0, playTime: 0, nextGoblin: 3000,
      nextArcher: 5000, nextArcherFrame: "skeletonBow", king: null, pendingKing: null, respawns: [],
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
    this.altarRow = this.grid.findIndex(row => row.includes("A"));
    this.altarCol = this.grid[this.altarRow].indexOf("A");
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
    this.archers = this.physics.add.group();
    this.enemyShots = this.physics.add.group();
    this.playerShots = this.physics.add.group();
    this.kings = this.physics.add.group();
  }
  createPlayer() {
    const start = this.world(this.altarCol, this.altarRow + 2);
    this.player = this.physics.add.sprite(start.x, start.y, "rogues", "player")
      .setScale(TILE_SCALE).setDepth(5);
    this.player.setCircle(7, 4, 8).setCollideWorldBounds(true).setBounce(0);
    this.playerLabel = this.add.text(start.x, start.y - 34, "YOU", {
      fontFamily: "monospace", fontSize: "11px", color: "#9de7e0",
      backgroundColor: "#12171c", padding: { x: 4, y: 2 }
    }).setOrigin(.5).setDepth(10);
  }
  bindPhysics() {
    for (const actor of [this.player, this.goblins, this.archers]) {
      this.physics.add.collider(actor, this.walls);
      this.physics.add.collider(actor, this.chests);
    }
    this.physics.add.overlap(this.player, this.coins, (_, coin) => this.collectPlayer(coin));
    this.physics.add.overlap(this.goblins, this.coins, (a, b) => this.collectGoblin(a, b));
    this.physics.add.overlap(this.player, this.heals, (_, heal) => {
      if (!this.started || this.ended || this.health === 100) return;
      this.health = Math.min(100, this.health + 16);
      this.floatText(heal.x, heal.y, "+16 HP", "#72dfd5");
      heal.destroy();
      this.tone(540, .1, "sine");
    });
    for (const group of [this.goblins, this.archers])
      this.physics.add.overlap(this.player, group, () => this.hurtPlayer(6, "monster"));
    this.physics.add.overlap(this.player, this.enemyShots, (a, b) => this.enemyArrowHit(a, b, true));
    this.physics.add.collider(this.enemyShots, this.walls, shot => this.destroyShot(shot));
    for (const group of [this.goblins, this.archers, this.chests, this.kings])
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
      const muted = !this.game.registry.get("muted");
      this.game.registry.set("muted", muted);
      this.kingSpawnSound.muted = muted;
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
  prepareArt() {
    for (const [sheet, frames] of Object.entries(SHEETS)) {
      if (!this.textures.exists(sheet)) {
        const error = document.getElementById("load-error");
        error.textContent = `Could not load assets/${sheet}.png. Check the game files and reload.`;
        error.hidden = false;
        mazeUi.play.disabled = true;
        return false;
      }
      const texture = this.textures.get(sheet);
      for (const [name, [col, row, x = 0, y = 0, w = ART_CELL, h = ART_CELL]] of Object.entries(frames)) {
        if (!texture.has(name)) texture.add(name, 0, col * ART_CELL + x, row * ART_CELL + y, w, h);
      }
    }
    if (!this.textures.exists("arrow")) {
      const g = this.make.graphics({ add: false });
      g.lineStyle(2,0xf7dca1).lineBetween(1,5,23,5);
      g.fillStyle(0xffefce).fillTriangle(28,5,20,0,20,10);
      g.lineStyle(2,0xa7d6cd).lineBetween(2,1,7,5).lineBetween(2,9,7,5);
      g.generateTexture("arrow", 28, 10);
      g.destroy();
    }
    return true;
  }
  inAltarRoom(col, row) {
    return Math.max(Math.abs(col - this.altarCol), Math.abs(row - this.altarRow)) <= 2;
  }
  placeFloor(col, row) {
    const spot = this.world(col, row);
    const accent = (col * 7 + row * 11 + col * row) % 5 === 1;
    let frame = accent ? "looseStone" : "floor";
    if (row >= 13) frame = accent ? "bones" : "cryptFloor";
    if (this.inAltarRoom(col, row)) frame = ALTAR_FLOORS[(col + 2 * row) % ALTAR_FLOORS.length];
    this.add.image(spot.x, spot.y, "tiles", frame).setScale(TILE_SCALE).setDepth(0);
  }
  buildMap() {
    const floor = this.add.graphics().setDepth(-1);
    floor.fillStyle(0x1c222d).fillRect(0, 0, this.cols * MAZE.tile, this.rows * MAZE.tile);
    for (let row = 0; row < this.rows; row++) {
      for (let col = 0; col < this.cols; col++) {
        if (this.grid[row][col] !== "#") this.placeFloor(col, row);
        this.placeCell(col, row, floor);
      }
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

  wallFrame(col, row) {
    const below = this.grid[row + 1];
    const exposed = below && below[col] !== "#";
    if (row <= 5) return exposed ? "brickFace" : "brick";
    return exposed ? "wallFace" : "wall";
  }

  placeWall(col, row) {
    const spot = this.world(col, row);
    const wall = this.walls.create(spot.x, spot.y, "tiles", this.wallFrame(col, row)).setScale(TILE_SCALE);
    wall.kind = "wall";
    wall.col = col;
    wall.row = row;
    wall.refreshBody();
  }

  isEdgeTile(col, row) {
    return col <= 2 || row <= 2 || col >= this.cols - 3 || row >= this.rows - 3;
  }

  placeAltar(col, row, floor) {
    const spot = this.world(col, row);
    const altar = this.add.graphics().setDepth(1);

    // Red altar glow and circles
    altar.fillStyle(0xff3333, 0.06).fillCircle(spot.x, spot.y, 130);
    altar.lineStyle(2, 0xff3333).strokeCircle(spot.x, spot.y, 53);
    altar.lineStyle(1, 0xcc2222).strokeCircle(spot.x, spot.y, 64);

    // Red altar base
    altar.fillStyle(0x661111).fillRect(spot.x - 24, spot.y - 24, 48, 48);
    altar.lineStyle(2, 0xff3333).strokeRect(spot.x - 24, spot.y - 24, 48, 48);

    this.add.image(spot.x, spot.y, "tiles", "altar")
      .setScale(TILE_SCALE)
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
        if (this.inAltarRoom(col, row)) this.centerTiles.push({ col, row });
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
      this.resumeKingVoice = !this.kingSpawnSound.paused;
      this.kingSpawnSound.pause();
      this.physics.world.pause();
      this.showOverlay("Take a breath.", "The maze is paused. P or Escape also resumes your run.", "Resume run");
    } else {
      if (this.resumeKingVoice) this.kingSpawnSound.play().catch(() => {});
      this.resumeKingVoice = false;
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
    const chest = this.chests.create(spot.x, spot.y, "tiles", "chest").setDepth(2).setScale(TILE_SCALE);
    Object.assign(chest,{kind:"chest",col,row,hp:MAZE.chestHp,maxHp:MAZE.chestHp});
    chest.refreshBody();
    chest.body.setSize(40, 28);
    if (!this.chestTiles.some(t=>t.col===col&&t.row===row)) this.chestTiles.push({col,row});
    return chest;
  }
  dropGold(x, y, amount) {
    for (let i=0;i<amount;i++) {
      const a=i*Math.PI*2/amount, r=amount===1?0:15;
      const px=x+Math.cos(a)*r,py=y+Math.sin(a)*r;
      const tile=this.tileOf(px,py);
      const safe=this.grid[tile.row][tile.col]!=="#";
      this.coins.create(safe?px:x,safe?py:y,"items","coin").setDepth(2).setScale(TILE_SCALE).refreshBody();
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
    if(this.chestsOpened%3===0) this.heals.create(x,y,"items","potion").setDepth(3).setScale(TILE_SCALE).refreshBody();
    this.respawns.push({col,row,at:this.playTime+MAZE.chestRespawn});
    this.tone(160,.08,"triangle");
  }
  freeEdgeSpawn(minPlayerDistance) {
    const actors = [this.player, ...this.goblins.getChildren(), ...this.archers.getChildren()];
    if (this.king) actors.push(this.king);
    const open = this.edgeTiles.filter(({ col, row }) => {
      const spot = this.world(col, row);
      return !this.chestAt(col, row) && actors.every(actor =>
        Phaser.Math.Distance.Between(actor.x, actor.y, spot.x, spot.y) >=
          (actor === this.player ? minPlayerDistance : MAZE.tile));
    });
    if (!open.length) return null;
    const tile = Phaser.Utils.Array.GetRandom(open);
    return this.world(tile.col, tile.row);
  }
  spawnGoblin(x, y) {
    if (x === undefined) {
      const spot = this.freeEdgeSpawn(300);
      if (!spot) return null;
      ({ x, y } = spot);
    }
    const goblin = this.goblins.create(x, y, "monsters", "goblin").setDepth(4).setScale(TILE_SCALE);
    Object.assign(goblin,{kind:"goblin",hp:4,maxHp:4,carried:0,nextRepath:0,step:null,nextChestHit:0,stunnedUntil:0});
    goblin.setCircle(6, 2, 2).setCollideWorldBounds(true).setBounce(0);
    goblin.marker=this.add.text(x,y-27,"● TO ALTAR",{
      fontFamily:"monospace",fontSize:"10px",color:"#ffcc7e",backgroundColor:"#32271fe8",padding:{x:3,y:2}
    }).setOrigin(.5).setDepth(10).setVisible(false);
    goblin.on("destroy",()=>{if(goblin.marker&&goblin.marker.active)goblin.marker.destroy();});
    return goblin;
  }
  spawnArcher(x, y) {
    if (x === undefined) {
      const spot = this.freeEdgeSpawn(MAZE.tile);
      if (!spot) return null;
      ({ x, y } = spot);
    }
    const frame = this.nextArcherFrame;
    this.nextArcherFrame = frame === "skeletonBow" ? "goblinBow" : "skeletonBow";
    const archer = this.archers.create(x, y, "monsters", frame).setDepth(4);
    archer.setScale(frame === "goblinBow" ? TILE_SCALE : TILE_SCALE * 0.875);
    Object.assign(archer,{kind:"archer",hp:4,maxHp:4,nextRepath:0,step:null,
      nextShot:this.playTime+MAZE.archerWindup+1600,stunnedUntil:0});
    archer.setCircle(6, archer.width / 2 - 6, archer.height / 2 - 6).setCollideWorldBounds(true).setBounce(0);
    return archer;
  }
  collectPlayer(coin) {
    if(!this.started||this.ended||this.pausedGame||!coin.active)return;
    coin.destroy();this.gold++;
    this.tone(640+(this.gold%4)*90,.035,"sine");
    if(this.gold===MAZE.offer&&!this.kingSummoned)
      this.notice(`${MAZE.offer} gold! Return to the central altar. E challenges a weaker King.`,6000);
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
      this.floatText(this.player.x,this.player.y-25,"-1 GOLD","#ecc979");
      const shot=this.playerShots.create(this.player.x+Math.cos(this.aim)*24,
        this.player.y+Math.sin(this.aim)*24,"arrow").setDepth(7).setRotation(this.aim);
      shot.kind="player-arrow";shot.damage=w.damage;shot.expires=this.playTime+1700;
      shot.body.setSize(22,12);
      this.physics.velocityFromRotation(this.aim,600,shot.body.velocity);
      return true;
    }
    for(const target of [...this.chests.getChildren(),...this.goblins.getChildren(),
      ...this.archers.getChildren(),...this.kings.getChildren()]) {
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
    const source = shot.source;
    this.destroyShot(shot);
    if (hurtsPlayer) this.hurtPlayer(MAZE.archerArrowDamage, source);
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
    const king = this.kings.create(spot.x, spot.y, "monsters", "king")
      .setDepth(6).setScale(TILE_SCALE * 1.5);
    const hp=reason==="offering"?28:reason==="ritual"?52:MAZE.kingHp;
    Object.assign(king,{kind:"king",hp,maxHp:hp,state:"recover",
      stateUntil:this.playTime+1800,charging:false,lockX:spot.x,lockY:spot.y,
      reason,stunUntil:0,dashUntil:0});
    king.setCollideWorldBounds(true).setBounce(0);
    // Preserve the original 60 × 60 world-space collision box with the larger source art.
    king.body.setSize(20, 20);
    this.king=king;this.kingSummoned=true;this.pendingKing=null;
    if (!this.game.registry.get("muted")) {
      this.kingSpawnSound.currentTime = 0;
      this.kingSpawnSound.play().catch(() => {});
    }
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
    this.placeFloor(wall.col, wall.row);
    const wallAbove = this.wallAt(wall.col, wall.row - 1);
    if (wallAbove) wallAbove.setFrame(this.wallFrame(wallAbove.col, wallAbove.row));
    this.floatText(wall.x,wall.y,"CRASH","#b4b7c8");
    wall.destroy();
    if(!reducedMotion)this.cameras.main.shake(70,.002);
  }
  nextStep(fromCol, fromRow, toCol, toRow, avoidChests = false) {
    // A player can stand partly inside a chest tile. Approach from an open neighbor.
    const reach = avoidChests && this.chestAt(toCol, toRow) ? 1 : 0;
    const atGoal = (col, row) => Math.abs(col - toCol) + Math.abs(row - toRow) <= reach;
    if (atGoal(fromCol, fromRow)) return null;
    const key = (col, row) => row * this.cols + col;
    const previous = new Map();
    const seen = new Set([key(fromCol, fromRow)]);
    if (avoidChests) {
      for (const chest of this.chests.getChildren()) {
        if (chest.active) seen.add(key(chest.col, chest.row));
      }
    }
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
        if (atGoal(nextCol, nextRow)) {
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
    const avoidChests = actor.kind === "archer";
    if (avoidChests && actor.step && this.chestAt(actor.step.col, actor.step.row)) actor.step = null;
    if(actor.step) {
      const p=this.world(actor.step.col,actor.step.row);
      if(Phaser.Math.Distance.Between(actor.x,actor.y,p.x,p.y)<5) {
        actor.body.reset(p.x,p.y);actor.step=null;
      }
    }
    if(!actor.step) {
      const center=this.world(here.col,here.row);
      actor.step=Phaser.Math.Distance.Between(actor.x,actor.y,center.x,center.y)>7
        ? here : this.nextStep(here.col,here.row,goalCol,goalRow,avoidChests);
    }
    if(!actor.step){actor.setVelocity(0);return;}
    const p=this.world(actor.step.col,actor.step.row);
    const dx=p.x-actor.x,dy=p.y-actor.y;
    if(Math.abs(dx)>Math.abs(dy))actor.setVelocity(Math.sign(dx)*speed,0);
    else actor.setVelocity(0,Math.sign(dy)*speed);
    if (actor.body.velocity.x) {
      actor.setFlipX(actor.kind === "archer" ? actor.body.velocity.x > 0 : actor.body.velocity.x < 0);
    }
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

  shootArcherArrow(archer) {
    const angle = Phaser.Math.Angle.Between(archer.x, archer.y, this.player.x, this.player.y);
    const shot = this.enemyShots.create(
      archer.x + Math.cos(angle) * 30,
      archer.y + Math.sin(angle) * 30,
      "arrow"
    ).setRotation(angle).setDepth(7);
    shot.kind = "enemy-arrow";
    shot.source = archer.frame.name === "goblinBow" ? "goblin arrow" : "skeleton arrow";
    shot.expires = this.playTime + 3000;
    shot.setTint(0xff5353);
    shot.body.setSize(MAZE.archerArrowWidth, MAZE.archerArrowHeight);
    this.physics.velocityFromRotation(angle, MAZE.archerArrowSpeed, shot.body.velocity);
  }

  hasArrowLane(archer) {
    const { x, y } = this.player;
    const halfW = MAZE.archerArrowWidth / 2, halfH = MAZE.archerArrowHeight / 2;
    const first = this.tileOf(Math.min(archer.x, x) - halfW, Math.min(archer.y, y) - halfH);
    const last = this.tileOf(Math.max(archer.x, x) + halfW, Math.max(archer.y, y) + halfH);
    const path = new Phaser.Geom.Line(archer.x, archer.y, x, y);
    // Arcade arrows keep an axis-aligned body. Expand each wall by the bolt's half-size.
    const wall = new Phaser.Geom.Rectangle(0, 0, MAZE.tile + 2 * halfW, MAZE.tile + 2 * halfH);
    for (let row = first.row; row <= last.row; row++) {
      for (let col = first.col; col <= last.col; col++) {
        if (this.grid[row][col] !== "#") continue;
        wall.setPosition(col * MAZE.tile - halfW, row * MAZE.tile - halfH);
        if (Phaser.Geom.Intersects.LineToRectangle(path, wall)) return false;
      }
    }
    return true;
  }
  updateArchers() {
    const tile=this.tileOf(this.player.x,this.player.y);
    for(const archer of this.archers.getChildren()) {
      if(!archer.active||this.playTime<archer.stunnedUntil)continue;
      const distance=Phaser.Math.Distance.Between(archer.x,archer.y,this.player.x,this.player.y);
      const sees=distance<480&&this.hasArrowLane(archer);
      if (sees) archer.setFlipX(this.player.x > archer.x);
      if(sees&&this.playTime>=archer.nextShot-MAZE.archerWindup) {
        archer.setVelocity(0);
        if(this.playTime>=archer.nextShot) {
          this.shootArcherArrow(archer);
          archer.nextShot=this.playTime+MAZE.archerReload;
        }
      } else {
        if(!sees)archer.nextShot=Math.max(archer.nextShot,this.playTime+MAZE.archerWindup);
        if(sees&&distance<230)archer.setVelocity(0);
        else this.steer(archer,tile.col,tile.row,MAZE.archerSpeed);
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
      const occupied=[this.player,...this.goblins.getChildren(),...this.archers.getChildren(),...this.kings.getChildren()]
        .some(a=>a.active&&Phaser.Math.Distance.Between(a.x,a.y,p.x,p.y)<60);
      if(occupied)return true;
      if(!this.chestAt(spot.col,spot.row))this.spawnChest(spot.col,spot.row);
      return false;
    });
  }
  drawBars() {
    this.bars.clear();
    const targets=[...this.goblins.getChildren(),...this.archers.getChildren(),...this.chests.getChildren()];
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
    for(const s of this.archers.getChildren()) {
      if(s.active&&this.playTime>=s.nextShot-MAZE.archerWindup)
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
        :this.gold>=MAZE.offer?`Return to the altar. E offers ${MAZE.offer} gold for a weaker King.`
        :`Break chests. Gather ${MAZE.offer} gold. Intercept goblin carriers.`;
    }
    const altar=this.world(this.altarCol,this.altarRow);
    const near=Phaser.Math.Distance.Between(this.player.x,this.player.y,altar.x,altar.y)<95;
    mazeUi.interact.hidden=!this.started||this.ended||this.kingSummoned||!near;
    if(near)mazeUi.interact.textContent=this.gold<MAZE.offer?`ALTAR · Bring ${MAZE.offer} gold to weaken the King`
      :this.playTime<MAZE.earliestKing?"Altar awakens in "+timeLabel(MAZE.earliestKing-this.playTime)+` · Keep your ${MAZE.offer} gold`
      :`E · OFFER ${MAZE.offer} GOLD & CHALLENGE A WEAKER KING`;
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
    this.kingSpawnSound.pause();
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
    this.updateGoblins();this.updateArchers();this.updateKing();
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
    const archerCap=this.kingSummoned?1:this.playTime<42000?1:MAZE.archerCap;
    if(this.playTime>=this.nextArcher&&this.archers.countActive()<archerCap) {
      this.spawnArcher();this.nextArcher=this.playTime+MAZE.archerInterval;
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
      this.notice("Offer gold at the central altar.");return false;
    }
    if(this.gold<MAZE.offer){this.notice(`The offering needs ${MAZE.offer} gold. Break chests or intercept carriers.`);return false;}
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
  type: location.protocol === "file:" ? Phaser.CANVAS : Phaser.AUTO,
  loader: { imageLoadType: "HTMLImageElement", crossOrigin: null },
  width: 1100,
  height: 670,
  parent: "game",
  backgroundColor: "#262329",
  physics: { default: "arcade", arcade: { debug: false } },
  scale: { mode: Phaser.Scale.RESIZE, autoCenter: Phaser.Scale.NO_CENTER },
  scene: Maze,
  render: { pixelArt: true, roundPixels: true },
  audio: { noAudio: true }
});
