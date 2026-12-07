(() => {
  "use strict";

  const canvas = document.querySelector("#game");
  const ctx = canvas.getContext("2d");
  const $ = id => document.getElementById(id);

  const hud = $("hud");
  const controls = $("touchControls");
  const screens = {
    menu: $("menu"),
    pause: $("pause"),
    over: $("gameOver")
  };

  const game = {
    mode: "menu",
    width: 0,
    height: 0,
    dpr: 1,
    lastTime: 0,
    time: 0,
    score: 0,
    wave: 1,
    spawnLeft: 0,
    spawnTimer: 0,
    shake: 0,
    player: null,
    enemies: [],
    bullets: [],
    pickups: [],
    particles: [],
    obstacles: [],
    audio: null
  };

  const input = {
    move: { x: 0, y: 0 },
    aim: { x: 1, y: 0 },
    aimActive: false,
    fire: false,
    keys: new Set(),
    mouseAim: null
  };

  const rand = (min, max) => min + Math.random() * (max - min);
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const distance = (x, y) => Math.hypot(x, y);

  function normalize(x, y) {
    const length = Math.hypot(x, y) || 1;
    return { x: x / length, y: y / length };
  }

  function resize() {
    game.dpr = Math.min(window.devicePixelRatio || 1, 2);
    game.width = window.innerWidth;
    game.height = window.innerHeight;

    canvas.width = Math.round(game.width * game.dpr);
    canvas.height = Math.round(game.height * game.dpr);
    ctx.setTransform(game.dpr, 0, 0, game.dpr, 0, 0);

    const w = game.width;
    const h = game.height;

    game.obstacles = [
      { x: w * 0.27, y: h * 0.25, w: 70, h: 35 },
      { x: w * 0.68, y: h * 0.30, w: 44, h: 82 },
      { x: w * 0.43, y: h * 0.67, w: 88, h: 34 },
      { x: w * 0.79, y: h * 0.70, w: 62, h: 34 },
      { x: w * 0.15, y: h * 0.69, w: 38, h: 70 }
    ];

    if (game.player) {
      game.player.x = clamp(game.player.x, 30, game.width - 30);
      game.player.y = clamp(game.player.y, 30, game.height - 30);
    }
  }

  function createPlayer() {
    return {
      x: game.width / 2,
      y: game.height / 2,
      radius: 14,
      speed: 220,
      hp: 100,
      maxHp: 100,
      invulnerable: 0,
      dashTime: 0,
      dashCooldown: 0,
      ammo: 12,
      magazine: 12,
      reserve: 72,
      reloadTime: 0,
      fireCooldown: 0,
      weaponLevel: 1,
      rapidTime: 0,
      angle: 0
    };
  }

  function showScreen(name) {
    for (const [key, element] of Object.entries(screens)) {
      element.classList.toggle("hidden", key !== name);
    }

    hud.classList.toggle("hidden", game.mode === "menu");
    controls.classList.toggle("hidden", game.mode !== "playing");
  }

  function startGame() {
    game.score = 0;
    game.wave = 1;
    game.time = 0;
    game.shake = 0;
    game.enemies = [];
    game.bullets = [];
    game.pickups = [];
    game.particles = [];
    game.player = createPlayer();

    startWave();
    game.mode = "playing";
    showScreen(null);
    updateHud();
    playSound(520, 0.08, "triangle");
  }

  function startWave() {
    game.spawnLeft = 4 + game.wave * 2;
    game.spawnTimer = 0.7;
  }

  function pauseGame() {
    if (game.mode !== "playing") return;
    game.mode = "paused";
    showScreen("pause");
  }

  function resumeGame() {
    if (game.mode !== "paused") return;
    game.mode = "playing";
    showScreen(null);
    game.lastTime = performance.now();
  }

  function endGame() {
    game.mode = "over";
    $("finalScore").textContent = game.score;
    showScreen("gameOver");
    playSound(120, 0.35, "sawtooth");
  }

  function updateHud() {
    const player = game.player;
    if (!player) return;

    $("wave").textContent = game.wave;
    $("score").textContent = game.score;
    $("ammo").textContent = player.reloadTime > 0
      ? "RELOADING"
      : `${player.ammo} / ${player.reserve}`;

    $("health").style.width =
      `${100 * player.hp / player.maxHp}%`;

    $("health").style.background =
      player.hp < 30 ? "#ff4d91" : "#54f5e5";
  }

  // Circle-to-rectangle collision for players and enemies.
  function circleHitsBox(x, y, radius, box) {
    const closestX = clamp(x, box.x, box.x + box.w);
    const closestY = clamp(y, box.y, box.y + box.h);
    return (x - closestX) ** 2 + (y - closestY) ** 2 < radius ** 2;
  }

  function isBlocked(x, y, radius) {
    if (
      x < radius + 10 ||
      y < radius + 10 ||
      x > game.width - radius - 10 ||
      y > game.height - radius - 10
    ) {
      return true;
    }

    return game.obstacles.some(box =>
      circleHitsBox(x, y, radius, box)
    );
  }

  function moveCircle(entity, dx, dy) {
    if (!isBlocked(entity.x + dx, entity.y, entity.radius)) {
      entity.x += dx;
    }

    if (!isBlocked(entity.x, entity.y + dy, entity.radius)) {
      entity.y += dy;
    }
  }

  function spawnEnemy() {
    const side = Math.floor(Math.random() * 4);

    const x = side === 0
      ? 28
      : side === 1
        ? game.width - 28
        : rand(30, game.width - 30);

    const y = side === 2
      ? 28
      : side === 3
        ? game.height - 28
        : rand(30, game.height - 30);

    const roll = Math.random();

    const type = game.wave >= 3 && roll < 0.24
      ? "ranged"
      : game.wave >= 2 && roll < 0.52
        ? "rusher"
        : "chaser";

    const stats = {
      chaser: {
        radius: 13,
        hp: 35 + game.wave * 4,
        speed: 78 + game.wave * 2,
        color: "#ff4d91"
      },
      ranged: {
        radius: 14,
        hp: 48 + game.wave * 5,
        speed: 54 + game.wave,
        color: "#b47cff"
      },
      rusher: {
        radius: 10,
        hp: 24 + game.wave * 3,
        speed: 135 + game.wave * 3,
        color: "#ffad4d"
      }
    }[type];

    game.enemies.push({
      x,
      y,
      ...stats,
      maxHp: stats.hp,
      type,
      fireCooldown: rand(0.5, 1.6),
      hitFlash: 0
    });
  }

  function shootPlayer() {
    const player = game.player;

    if (
      player.reloadTime > 0 ||
      player.fireCooldown > 0 ||
      player.ammo <= 0
    ) {
      if (
        player.ammo <= 0 &&
        player.reserve > 0 &&
        player.reloadTime <= 0
      ) {
        reload();
      }
      return;
    }

    player.ammo--;
    player.fireCooldown = player.rapidTime > 0
      ? 0.09
      : Math.max(0.12, 0.23 - player.weaponLevel * 0.025);

    const angles = player.weaponLevel >= 3
      ? [player.angle - 0.07, player.angle + 0.07]
      : [player.angle];

    for (const angle of angles) {
      game.bullets.push({
        x: player.x + Math.cos(angle) * 18,
        y: player.y + Math.sin(angle) * 18,
        vx: Math.cos(angle) * 520,
        vy: Math.sin(angle) * 520,
        radius: 4,
        life: 1.25,
        damage: 22 + player.weaponLevel * 5,
        friendly: true
      });
    }

    createParticles(
      player.x + Math.cos(player.angle) * 20,
      player.y + Math.sin(player.angle) * 20,
      "#ffe18a",
      3
    );

    playSound(360 + player.weaponLevel * 60, 0.045, "square");
  }

  function reload() {
    const player = game.player;

    if (
      !player ||
      player.reloadTime > 0 ||
      player.ammo >= player.magazine ||
      player.reserve <= 0
    ) {
      return;
    }

    player.reloadTime = 1.05;
    playSound(180, 0.07, "triangle");
  }

  function dash() {
    const player = game.player;
    if (!player || player.dashCooldown > 0) return;

    let direction = normalize(input.move.x, input.move.y);

    if (!input.move.x && !input.move.y) {
      direction = {
        x: Math.cos(player.angle),
        y: Math.sin(player.angle)
      };
    }

    player.dashCooldown = 1.5;
    player.dashTime = 0.16;
    player.invulnerable = Math.max(player.invulnerable, 0.25);

    moveCircle(player, direction.x * 105, direction.y * 105);
    createParticles(player.x, player.y, "#54f5e5", 12);
    playSound(240, 0.12, "sawtooth");
  }

  function damagePlayer(amount) {
    const player = game.player;

    if (player.invulnerable > 0 || game.mode !== "playing") return;

    player.hp -= amount;
    player.invulnerable = 0.65;
    game.shake = 8;

    createParticles(player.x, player.y, "#ff4d91", 12);
    playSound(90, 0.15, "sawtooth");

    if (player.hp <= 0) {
      player.hp = 0;
      endGame();
    }
  }

  function createParticles(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const angle = rand(0, Math.PI * 2);
      const speed = rand(35, 190);

      game.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: rand(0.18, 0.5),
        maxLife: 0.5,
        color,
        radius: rand(1.5, 3.5)
      });
    }
  }

  function damageEnemy(enemy, amount) {
    enemy.hp -= amount;
    enemy.hitFlash = 0.08;

    createParticles(enemy.x, enemy.y, enemy.color, 3);

    if (enemy.hp > 0) return;

    game.score += enemy.type === "ranged"
      ? 160
      : enemy.type === "rusher"
        ? 120
        : 100;

    if (Math.random() < 0.24) {
      const roll = Math.random();
      const type = roll < 0.42
        ? "health"
        : roll < 0.82
          ? "ammo"
          : "weapon";

      game.pickups.push({
        x: enemy.x,
        y: enemy.y,
        radius: 11,
        type,
        life: 14
      });
    }

    createParticles(enemy.x, enemy.y, enemy.color, 11);
    game.enemies.splice(game.enemies.indexOf(enemy), 1);
    playSound(130, 0.08, "triangle");
  }

  function shootEnemy(enemy, player) {
    const angle = Math.atan2(player.y - enemy.y, player.x - enemy.x);

    game.bullets.push({
      x: enemy.x + Math.cos(angle) * enemy.radius,
      y: enemy.y + Math.sin(angle) * enemy.radius,
      vx: Math.cos(angle) * 220,
      vy: Math.sin(angle) * 220,
      radius: 5,
      life: 3,
      damage: 12,
      friendly: false
    });

    playSound(220, 0.035, "triangle");
  }

  function update(dt) {
    if (game.mode !== "playing") return;

    game.time += dt;
    const player = game.player;

    let moveX = input.move.x;
    let moveY = input.move.y;

    if (input.keys.has("w") || input.keys.has("arrowup")) moveY--;
    if (input.keys.has("s") || input.keys.has("arrowdown")) moveY++;
    if (input.keys.has("a") || input.keys.has("arrowleft")) moveX--;
    if (input.keys.has("d") || input.keys.has("arrowright")) moveX++;

    const movement = normalize(moveX, moveY);

    if (moveX || moveY) {
      const dashBoost = player.dashTime > 0 ? 3.3 : 1;

      moveCircle(
        player,
        movement.x * player.speed * dashBoost * dt,
        movement.y * player.speed * dashBoost * dt
      );
    }

    player.invulnerable = Math.max(0, player.invulnerable - dt);
    player.dashCooldown = Math.max(0, player.dashCooldown - dt);
    player.dashTime = Math.max(0, player.dashTime - dt);
    player.fireCooldown = Math.max(0, player.fireCooldown - dt);
    player.rapidTime = Math.max(0, player.rapidTime - dt);

    if (player.reloadTime > 0) {
      player.reloadTime -= dt;

      if (player.reloadTime <= 0) {
        const amount = Math.min(
          player.magazine - player.ammo,
          player.reserve
        );

        player.ammo += amount;
        player.reserve -= amount;
        player.reloadTime = 0;
      }
    }

    if (input.aimActive && distance(input.aim.x, input.aim.y) > 0.12) {
      player.angle = Math.atan2(input.aim.y, input.aim.x);
    } else if (input.mouseAim) {
      player.angle = Math.atan2(
        input.mouseAim.y - player.y,
        input.mouseAim.x - player.x
      );
    } else if (moveX || moveY) {
      player.angle = Math.atan2(moveY, moveX);
    }

    if (input.fire || input.aimActive || input.keys.has(" ")) {
      shootPlayer();
    }

    game.spawnTimer -= dt;

    if (game.spawnLeft > 0 && game.spawnTimer <= 0) {
      spawnEnemy();
      game.spawnLeft--;
      game.spawnTimer = Math.max(0.28, 1.05 - game.wave * 0.035);
    }

    if (game.spawnLeft === 0 && game.enemies.length === 0) {
      game.wave++;
      player.hp = Math.min(player.maxHp, player.hp + 10);
      player.reserve = Math.min(120, player.reserve + 12);

      if (game.wave % 2 === 0) {
        player.weaponLevel = Math.min(4, player.weaponLevel + 1);
      }

      startWave();
      playSound(700, 0.18, "sine");
    }

    updateEnemies(dt);
    updateBullets(dt);
    updatePickups(dt);
    updateParticles(dt);

    game.shake = Math.max(0, game.shake - dt * 30);
    updateHud();
  }

  function updateEnemies(dt) {
    const player = game.player;

    for (const enemy of [...game.enemies]) {
      enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);

      const dx = player.x - enemy.x;
      const dy = player.y - enemy.y;
      const d = Math.hypot(dx, dy) || 1;

      let vx = dx / d;
      let vy = dy / d;

      if (enemy.type === "ranged") {
        if (d < 175) {
          vx = -vx;
          vy = -vy;
        } else if (d < 245) {
          vx = 0;
          vy = 0;
        }

        enemy.fireCooldown -= dt;

        if (enemy.fireCooldown <= 0 && d < 430) {
          shootEnemy(enemy, player);
          enemy.fireCooldown = rand(1.15, 1.8);
        }
      }

      // Try to slide along cover when the direct path is blocked.
      if (
        isBlocked(
          enemy.x + vx * enemy.speed * dt,
          enemy.y + vy * enemy.speed * dt,
          enemy.radius
        )
      ) {
        const sideA = { x: -vy, y: vx };
        const sideB = { x: vy, y: -vx };

        const useSideB = isBlocked(
          enemy.x + sideA.x * enemy.speed * dt,
          enemy.y + sideA.y * enemy.speed * dt,
          enemy.radius
        );

        const side = useSideB ? sideB : sideA;
        vx = side.x;
        vy = side.y;
      }

      moveCircle(
        enemy,
        vx * enemy.speed * dt,
        vy * enemy.speed * dt
      );

      if (d < enemy.radius + player.radius + 2) {
        damagePlayer(enemy.type === "rusher" ? 18 : 12);
      }
    }
  }

  function updateBullets(dt) {
    for (const bullet of [...game.bullets]) {
      bullet.x += bullet.vx * dt;
      bullet.y += bullet.vy * dt;
      bullet.life -= dt;

      const hitsWall = game.obstacles.some(box =>
        bullet.x > box.x &&
        bullet.x < box.x + box.w &&
        bullet.y > box.y &&
        bullet.y < box.y + box.h
      );

      const outOfBounds =
        bullet.x < 0 ||
        bullet.y < 0 ||
        bullet.x > game.width ||
        bullet.y > game.height;

      if (bullet.life <= 0 || outOfBounds || hitsWall) {
        if (hitsWall) {
          createParticles(bullet.x, bullet.y, "#dce8f4", 3);
        }

        game.bullets.splice(game.bullets.indexOf(bullet), 1);
        continue;
      }

      if (bullet.friendly) {
        const enemy = game.enemies.find(item =>
          distance(item.x - bullet.x, item.y - bullet.y) <
          item.radius + bullet.radius
        );

        if (enemy) {
          damageEnemy(enemy, bullet.damage);
          game.bullets.splice(game.bullets.indexOf(bullet), 1);
        }
      } else if (
        distance(
          game.player.x - bullet.x,
          game.player.y - bullet.y
        ) < game.player.radius + bullet.radius
      ) {
        damagePlayer(bullet.damage);
        game.bullets.splice(game.bullets.indexOf(bullet), 1);
      }
    }
  }

  function updatePickups(dt) {
    const player = game.player;

    for (const item of [...game.pickups]) {
      item.life -= dt;

      if (
        distance(player.x - item.x, player.y - item.y) <
        player.radius + item.radius + 4
      ) {
        if (item.type === "health") {
          player.hp = Math.min(player.maxHp, player.hp + 25);
        } else if (item.type === "ammo") {
          player.reserve = Math.min(120, player.reserve + 24);
          player.rapidTime = 6;
        } else {
          player.weaponLevel = Math.min(4, player.weaponLevel + 1);
        }

        game.pickups.splice(game.pickups.indexOf(item), 1);
        createParticles(item.x, item.y, "#54f5e5", 8);
        playSound(650, 0.12, "sine");
      } else if (item.life <= 0) {
        game.pickups.splice(game.pickups.indexOf(item), 1);
      }
    }
  }

  function updateParticles(dt) {
    for (const particle of [...game.particles]) {
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vx *= 0.94;
      particle.vy *= 0.94;
      particle.life -= dt;

      if (particle.life <= 0) {
        game.particles.splice(game.particles.indexOf(particle), 1);
      }
    }
  }

  function draw() {
    ctx.setTransform(game.dpr, 0, 0, game.dpr, 0, 0);
    ctx.clearRect(0, 0, game.width, game.height);
    ctx.save();

    if (game.shake > 0) {
      ctx.translate(
        rand(-game.shake, game.shake),
        rand(-game.shake, game.shake)
      );
    }

    drawArena();

    for (const item of game.pickups) {
      if (item.type === "health") {
        ctx.fillStyle = "#54f5e5";
      } else if (item.type === "ammo") {
        ctx.fillStyle = "#ffe18a";
      } else {
        ctx.fillStyle = "#b47cff";
      }

      ctx.beginPath();
      ctx.arc(item.x, item.y, item.radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#101827";
      ctx.font = "bold 12px sans-serif";
      ctx.textAlign = "center";

      const label = item.type === "health"
        ? "+"
        : item.type === "ammo"
          ? "A"
          : "W";

      ctx.fillText(label, item.x, item.y + 4);
    }

    for (const bullet of game.bullets) {
      ctx.fillStyle = bullet.friendly ? "#fff0a6" : "#ff648f";
      ctx.shadowColor = ctx.fillStyle;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(bullet.x, bullet.y, bullet.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    for (const enemy of game.enemies) {
      drawEnemy(enemy);
    }

    for (const particle of game.particles) {
      ctx.globalAlpha = clamp(particle.life / particle.maxLife, 0, 1);
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    if (game.player) {
      drawPlayer(game.player);
    }

    ctx.restore();
    requestAnimationFrame(draw);
  }

  function drawArena() {
    ctx.fillStyle = "#0b1120";
    ctx.fillRect(0, 0, game.width, game.height);

    ctx.strokeStyle = "rgba(110,145,185,.07)";
    ctx.lineWidth = 1;

    for (let x = 0; x < game.width; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, game.height);
      ctx.stroke();
    }

    for (let y = 0; y < game.height; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(game.width, y);
      ctx.stroke();
    }

    ctx.strokeStyle = "#43516a";
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 10, game.width - 20, game.height - 20);

    for (const box of game.obstacles) {
      ctx.fillStyle = "#26344a";
      ctx.fillRect(box.x, box.y, box.w, box.h);
      ctx.strokeStyle = "#50627a";
      ctx.lineWidth = 2;
      ctx.strokeRect(box.x, box.y, box.w, box.h);
    }
  }

  function drawPlayer(player) {
    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.rotate(player.angle);

    const blinking =
      player.invulnerable > 0 &&
      Math.floor(game.time * 18) % 2 === 1;

    ctx.globalAlpha = blinking ? 0.4 : 1;
    ctx.fillStyle = "#54f5e5";
    ctx.shadowColor = "#54f5e5";
    ctx.shadowBlur = 16;

    ctx.beginPath();
    ctx.arc(0, 0, player.radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = "#dffffb";
    ctx.fillRect(2, -4, 20, 8);

    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function drawEnemy(enemy) {
    ctx.fillStyle = enemy.hitFlash > 0 ? "#ffffff" : enemy.color;
    ctx.shadowColor = enemy.color;
    ctx.shadowBlur = 12;

    ctx.beginPath();
    ctx.arc(enemy.x, enemy.y, enemy.radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;

    const barWidth = enemy.radius * 2.2;
    const barY = enemy.y - enemy.radius - 9;

    ctx.fillStyle = "#242b3a";
    ctx.fillRect(enemy.x - barWidth / 2, barY, barWidth, 4);

    ctx.fillStyle = "#ff557f";
    ctx.fillRect(
      enemy.x - barWidth / 2,
      barY,
      barWidth * clamp(enemy.hp / enemy.maxHp, 0, 1),
      4
    );
  }

  // Procedural Web Audio sound effects; no sound files are downloaded.
  function playSound(frequency, duration, type) {
    try {
      const AudioContextClass =
        window.AudioContext || window.webkitAudioContext;

      if (!AudioContextClass) return;

      if (!game.audio) {
        game.audio = new AudioContextClass();
      }

      if (game.audio.state === "suspended") {
        game.audio.resume();
      }

      const oscillator = game.audio.createOscillator();
      const gain = game.audio.createGain();

      oscillator.type = type;
      oscillator.frequency.value = frequency;

      gain.gain.setValueAtTime(0.055, game.audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(
        0.001,
        game.audio.currentTime + duration
      );

      oscillator.connect(gain);
      gain.connect(game.audio.destination);

      oscillator.start();
      oscillator.stop(game.audio.currentTime + duration);
    } catch (_) {
      // The game still works if audio is unavailable.
    }
  }

  function bindStick(id, inputName, isAimStick) {
    const pad = $(id);
    const knob = pad.querySelector(".knob");
    let activePointer = null;

    function updateStick(event) {
      const rect = pad.getBoundingClientRect();
      const dx = event.clientX - rect.left - rect.width / 2;
      const dy = event.clientY - rect.top - rect.height / 2;
      const max = rect.width * 0.32;
      const length = Math.hypot(dx, dy) || 1;
      const amount = Math.min(max, Math.hypot(dx, dy));
      const x = dx / length * amount;
      const y = dy / length * amount;

      knob.style.left = `calc(50% + ${x}px)`;
      knob.style.top = `calc(50% + ${y}px)`;

      input[inputName] = {
        x: x / max,
        y: y / max
      };

      if (isAimStick) {
        input.aimActive = Math.hypot(x, y) > 5;
      }
    }

    pad.addEventListener("pointerdown", event => {
      event.preventDefault();
      activePointer = event.pointerId;
      pad.setPointerCapture(activePointer);
      updateStick(event);
    });

    pad.addEventListener("pointermove", event => {
      if (event.pointerId === activePointer) {
        updateStick(event);
      }
    });

    function releaseStick(event) {
      if (event.pointerId !== activePointer) return;

      activePointer = null;
      input[inputName] = { x: 0, y: 0 };

      if (isAimStick) {
        input.aimActive = false;
      }

      knob.style.left = "50%";
      knob.style.top = "50%";
    }

    pad.addEventListener("pointerup", releaseStick);
    pad.addEventListener("pointercancel", releaseStick);
  }

  function bindHoldButton(id, onPress, onRelease) {
    const button = $(id);

    button.addEventListener("pointerdown", event => {
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      onPress();
    });

    button.addEventListener("pointerup", onRelease);
    button.addEventListener("pointercancel", onRelease);
  }

  bindStick("movePad", "move", false);
  bindStick("aimPad", "aim", true);

  bindHoldButton(
    "fireBtn",
    () => { input.fire = true; },
    () => { input.fire = false; }
  );

  $("dashBtn").addEventListener("pointerdown", event => {
    event.preventDefault();
    dash();
  });

  $("reloadBtn").addEventListener("pointerdown", event => {
    event.preventDefault();
    reload();
  });

  $("startBtn").addEventListener("click", startGame);
  $("againBtn").addEventListener("click", startGame);
  $("restartBtn").addEventListener("click", startGame);
  $("pauseBtn").addEventListener("click", pauseGame);
  $("resumeBtn").addEventListener("click", resumeGame);

  window.addEventListener("keydown", event => {
    const key = event.key.toLowerCase();
    input.keys.add(key);

    if (key === "escape") {
      if (game.mode === "playing") pauseGame();
      else if (game.mode === "paused") resumeGame();
    }

    if (key === "shift") dash();
    if (key === "r") reload();
  });

  window.addEventListener("keyup", event => {
    input.keys.delete(event.key.toLowerCase());
  });

  canvas.addEventListener("pointermove", event => {
    input.mouseAim = {
      x: event.clientX,
      y: event.clientY
    };
  });

  canvas.addEventListener("pointerdown", event => {
    if (event.pointerType === "mouse") {
      input.fire = true;
    }
  });

  canvas.addEventListener("pointerup", event => {
    if (event.pointerType === "mouse") {
      input.fire = false;
    }
  });

  window.addEventListener("contextmenu", event => {
    event.preventDefault();
  });

  window.addEventListener("resize", resize);

  function frame(now) {
    const dt = Math.min((now - game.lastTime) / 1000 || 0, 0.033);
    game.lastTime = now;
    update(dt);
    requestAnimationFrame(frame);
  }

  resize();
  showScreen("menu");
  requestAnimationFrame(draw);
  requestAnimationFrame(frame);
})();
