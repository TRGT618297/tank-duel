const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const socket = io({ transports: ['websocket'] });

let myId = null;
let players = {};
let bullets = {};
let obstacles = [];
let explosions = [];
let myTankAlive = true;
let currentMapIndex = 0;
let mouseAngle = 0;
let gameOver = false;
let isWinner = false;

const keys = {};

const sounds = {
    shoot: new Audio('/sounds/shoot.mp3'),
    hit: new Audio('/sounds/hit.mp3'),
    explosion: new Audio('/sounds/explosion.mp3')
};
for (let key in sounds) {
    sounds[key].volume = 0.3;
    sounds[key].preload = 'auto';
}

const urlParams = new URLSearchParams(window.location.search);
const playerName = urlParams.get('name') || 'Игрок';
const playerColor = urlParams.get('color') || '#4a7c2c';

function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    socket.emit('setMapSize', { width: canvas.width, height: canvas.height });
}

window.addEventListener('resize', resizeCanvas);
resizeCanvas();

canvas.addEventListener('mousemove', (e) => {
    if (gameOver || !myId || !players[myId]) return;
    let myTank = players[myId];
    mouseAngle = Math.atan2(e.clientY - myTank.y, e.clientX - myTank.x);
    socket.emit('aim', { angle: mouseAngle });
});

canvas.addEventListener('mousedown', (e) => {
    if (e.button === 0 && !gameOver && myTankAlive) {
        socket.emit('shoot');
        sounds.shoot.play().catch(() => {});
    }
});

document.addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (e.code === 'Space' && !gameOver && myTankAlive) {
        socket.emit('shoot');
        sounds.shoot.play().catch(() => {});
    }
});
document.addEventListener('keyup', (e) => keys[e.code] = false);

document.getElementById('backToLobby').addEventListener('click', () => {
    socket.disconnect();
    window.location.href = '/?t=' + Date.now();
});

document.getElementById('btnRematch').addEventListener('click', () => {
    document.getElementById('resultScreen').classList.remove('show');
    gameOver = false;
    isWinner = false;
    socket.emit('joinGame', { name: playerName, color: playerColor });
});

document.getElementById('btnChangeMap').addEventListener('click', () => {
    document.getElementById('resultScreen').classList.remove('show');
    gameOver = false;
    isWinner = false;
    socket.emit('changeMap');
});

document.getElementById('btnLobby').addEventListener('click', () => {
    window.location.href = '/?t=' + Date.now();
});

socket.emit('joinGame', { name: playerName, color: playerColor });

socket.on('init', (data) => {
    myId = data.id;
    players = data.players;
    obstacles = data.obstacles;
    currentMapIndex = data.currentMap;
    myTankAlive = true;
    gameOver = false;
    isWinner = false;
    localPlayer = null; // Сбрасываем при инициализации
    renderHearts(100);
    renderScoreboard();
    updateMapInfo();
});

let localPlayer = null;

socket.on('updatePlayers', (data) => { 
    players = data; 
    if (myId && players[myId]) {
        if (!localPlayer) {
            localPlayer = { ...players[myId] };
        }
        localPlayer.angle = players[myId].angle;
        localPlayer.turretAngle = players[myId].turretAngle;
        localPlayer.alive = players[myId].alive;
        localPlayer.hp = players[myId].hp;
    }
    renderScoreboard();
});
socket.on('updateBullets', (data) => { bullets = data; });
socket.on('updateObstacles', (data) => { obstacles = data; });
socket.on('updateExplosions', (data) => { explosions = data; });
socket.on('updateScoreboard', (data) => { players = data; renderScoreboard(); });

socket.on('mapChanged', (data) => {
    currentMapIndex = data.mapIndex;
    obstacles = data.obstacles;
    updateMapInfo();
});

socket.on('newRound', () => {
    console.log('Новый раунд начался');
});

socket.on('playerHit', (data) => {
    if (data.targetId === myId) {
        sounds.hit.play().catch(() => {});
        renderHearts(data.hp);
        if (data.hp <= 0) myTankAlive = false;
    }
});

socket.on('tankDestroyed', (data) => {
    if (data.playerId === myId) {
        sounds.explosion.play().catch(() => {});
    }
});

socket.on('gameOver', (data) => {
    gameOver = true;
    let resultScreen = document.getElementById('resultScreen');
    let resultTitle = document.getElementById('resultTitle');
    let resultMessage = document.getElementById('resultMessage');
    let btnChangeMap = document.getElementById('btnChangeMap');
    
    if (data.winnerId === myId) {
        resultTitle.textContent = 'ПОБЕДА!';
        resultTitle.className = 'win';
        resultMessage.textContent = `Ты уничтожил ${data.loserName}!`;
        isWinner = true;
        btnChangeMap.style.display = 'block';
    } else if (data.loserId === myId) {
        resultTitle.textContent = 'ПОРАЖЕНИЕ';
        resultTitle.className = 'lose';
        resultMessage.textContent = `${data.winnerName} уничтожил тебя!`;
        isWinner = false;
        btnChangeMap.style.display = 'none';
    } else {
        resultTitle.textContent = 'ИГРА ОКОНЧЕНА';
        resultTitle.className = '';
        resultMessage.textContent = `${data.winnerName} победил!`;
        isWinner = false;
        btnChangeMap.style.display = 'none';
    }
    
    resultScreen.classList.add('show');
});

const tankSpeed = 2.5;
const rotationSpeed = 0.03;

function update() {
    if (!myId || !players[myId] || !players[myId].alive || gameOver) return;

    // Инициализируем локальную копию если нужно
    if (!localPlayer) {
        localPlayer = { ...players[myId] };
    }

    let newX = localPlayer.x;
    let newY = localPlayer.y;
    let moved = false;

    if (keys['ArrowLeft'] || keys['KeyA']) { localPlayer.angle -= rotationSpeed; moved = true; }
    if (keys['ArrowRight'] || keys['KeyD']) { localPlayer.angle += rotationSpeed; moved = true; }
    if (keys['ArrowUp'] || keys['KeyW']) {
        newX += Math.cos(localPlayer.angle) * tankSpeed;
        newY += Math.sin(localPlayer.angle) * tankSpeed;
        moved = true;
    }
    if (keys['ArrowDown'] || keys['KeyS']) {
        newX -= Math.cos(localPlayer.angle) * tankSpeed;
        newY -= Math.sin(localPlayer.angle) * tankSpeed;
        moved = true;
    }

    if (moved) {
        let canMove = true;
        if (newX < 30 || newX > canvas.width - 30 || newY < 30 || newY > canvas.height - 30) {
            canMove = false;
        }
        if (canMove) {
            for (let obs of obstacles) {
                if (newX + 20 > obs.x && newX - 20 < obs.x + obs.w &&
                    newY + 20 > obs.y && newY - 20 < obs.y + obs.h) {
                    canMove = false;
                    break;
                }
            }
        }
        if (canMove) {
            for (let id in players) {
                if (id === myId || !players[id].alive) continue;
                if (Math.hypot(newX - players[id].x, newY - players[id].y) < 50) {
                    canMove = false;
                    break;
                }
            }
        }
        if (canMove) {
            localPlayer.x = newX;
            localPlayer.y = newY;
            socket.emit('move', { x: localPlayer.x, y: localPlayer.y, angle: localPlayer.angle });
        }
    }
}

function updateMapInfo() {
    document.getElementById('mapInfo').textContent = `Карта: ${currentMapIndex + 1}`;
}

function renderHearts(hp) {
    const heartsDiv = document.getElementById('hearts');
    const fullHearts = Math.max(0, Math.ceil(hp / 25));
    heartsDiv.innerHTML = '❤️'.repeat(fullHearts) + '🖤'.repeat(4 - fullHearts);
}

function renderScoreboard() {
    const list = document.getElementById('scoreList');
    const sorted = Object.values(players).sort((a, b) => b.kills - a.kills);
    list.innerHTML = sorted.map(p => `
        <div class="score-row">
            <span class="score-name">
                <span class="color-dot" style="background:${p.color}"></span>
                ${p.name}
            </span>
            <span><b>${p.kills}</b></span>
        </div>
    `).join('');
}

function drawObstacles() {
    ctx.fillStyle = '#555';
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 2;
    for (let obs of obstacles) {
        ctx.fillRect(obs.x, obs.y, obs.w, obs.h);
        ctx.strokeRect(obs.x, obs.y, obs.w, obs.h);
    }
}

function drawTank(tank, isMe) {
    let drawTank = isMe && localPlayer ? localPlayer : tank;
    if (!drawTank.alive) return;

    ctx.save();
    ctx.translate(drawTank.x, drawTank.y);
    ctx.rotate(drawTank.angle);
    ctx.fillStyle = '#2d2d2d';
    ctx.fillRect(-30, -22, 60, 8);
    ctx.fillRect(-30, 14, 60, 8);
    ctx.fillStyle = drawTank.color;
    ctx.fillRect(-28, -14, 56, 28);
    if (isMe) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.strokeRect(-28, -14, 56, 28);
    }
    ctx.restore();

    ctx.save();
    ctx.translate(drawTank.x, drawTank.y);
    ctx.rotate(drawTank.turretAngle || 0);
    
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(35, 0);
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#1a1a1a';
    ctx.stroke();
    
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fillStyle = '#1a1a1a';
    ctx.fill();
    
    ctx.restore();

    ctx.fillStyle = '#fff';
    ctx.font = '12px Arial';
    ctx.textAlign = 'center';
    ctx.fillText(drawTank.name, drawTank.x, drawTank.y - 35);
}

function drawBullets() {
    for (let id in bullets) {
        let b = bullets[id];
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(Math.atan2(b.dy, b.dx));
        ctx.fillStyle = '#ffeb3b';
        ctx.fillRect(-8, -2, 16, 4);
        ctx.restore();
    }
}

function drawExplosions() {
    for (let e of explosions) {
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.radius, 0, Math.PI * 2);
        let alpha = 1 - e.radius / e.maxRadius;
        ctx.fillStyle = `rgba(255, ${Math.max(0, 150 - e.radius)}, 0, ${alpha})`;
        ctx.fill();
        ctx.strokeStyle = '#ffeb3b';
        ctx.lineWidth = 3;
        ctx.stroke();

        for (let i = 0; i < 8; i++) {
            let angle = (Math.PI * 2 / 8) * i;
            let px = e.x + Math.cos(angle) * e.radius * 0.7;
            let py = e.y + Math.sin(angle) * e.radius * 0.7;
            ctx.beginPath();
            ctx.arc(px, py, 3, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(255, 200, 0, ${alpha})`;
            ctx.fill();
        }
    }
}

function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = '#333';
    ctx.lineWidth = 1;
    for (let x = 0; x < canvas.width; x += 40) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke();
    }
    for (let y = 0; y < canvas.height; y += 40) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke();
    }

    drawObstacles();
    drawExplosions();
    drawBullets();

    for (let id in players) {
        drawTank(players[id], id === myId);
    }
}

function gameLoop() {
    update();
    draw();
    requestAnimationFrame(gameLoop);
}

gameLoop();