const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: "*" },
    transports: ['websocket', 'polling']
});

app.get('/', (req, res) => {
    console.log('>>> Запрос лобби (/)');
    res.sendFile(path.join(__dirname, 'public', 'lobby.html'));
});

app.get('/game', (req, res) => {
    console.log('>>> Запрос игры (/game)');
    res.sendFile(path.join(__dirname, 'public', 'game.html'));
});

app.use(express.static(path.join(__dirname, 'public'), { index: false }));

let players = {};
let bullets = {};
let bulletId = 0;
let explosions = [];

let MAP_WIDTH = 1200;
let MAP_HEIGHT = 800;


const spawnPoints = [
    { rx: 0.05, ry: 0.05 },  
    { rx: 0.95, ry: 0.05 },  
    { rx: 0.05, ry: 0.95 },  
    { rx: 0.95, ry: 0.95 }   
];

const maps = [
    [
        { rx: 0.15, ry: 0.10, rw: 0.05, rh: 0.30 },
        { rx: 0.15, ry: 0.60, rw: 0.05, rh: 0.30 },
        { rx: 0.35, ry: 0.10, rw: 0.05, rh: 0.30 },
        { rx: 0.35, ry: 0.60, rw: 0.05, rh: 0.30 },
        { rx: 0.55, ry: 0.10, rw: 0.05, rh: 0.30 },
        { rx: 0.55, ry: 0.60, rw: 0.05, rh: 0.30 },
        { rx: 0.75, ry: 0.10, rw: 0.05, rh: 0.30 },
        { rx: 0.75, ry: 0.60, rw: 0.05, rh: 0.30 },
        { rx: 0.25, ry: 0.45, rw: 0.50, rh: 0.05 }
    ],
    [
        { rx: 0.45, ry: 0.10, rw: 0.10, rh: 0.35 },
        { rx: 0.45, ry: 0.55, rw: 0.10, rh: 0.35 },
        { rx: 0.10, ry: 0.45, rw: 0.35, rh: 0.10 },
        { rx: 0.55, ry: 0.45, rw: 0.35, rh: 0.10 },
        { rx: 0.20, ry: 0.20, rw: 0.15, rh: 0.15 },
        { rx: 0.65, ry: 0.20, rw: 0.15, rh: 0.15 },
        { rx: 0.20, ry: 0.65, rw: 0.15, rh: 0.15 },
        { rx: 0.65, ry: 0.65, rw: 0.15, rh: 0.15 }
    ],
    [
        { rx: 0.30, ry: 0.30, rw: 0.08, rh: 0.08 },  
        { rx: 0.62, ry: 0.30, rw: 0.08, rh: 0.08 },  
        { rx: 0.30, ry: 0.62, rw: 0.08, rh: 0.08 },  
        { rx: 0.62, ry: 0.62, rw: 0.08, rh: 0.08 },  
        { rx: 0.46, ry: 0.46, rw: 0.08, rh: 0.08 },  
        { rx: 0.10, ry: 0.45, rw: 0.10, rh: 0.04 }, 
        { rx: 0.80, ry: 0.45, rw: 0.10, rh: 0.04 }, 
        { rx: 0.45, ry: 0.10, rw: 0.04, rh: 0.10 },  
        { rx: 0.45, ry: 0.80, rw: 0.04, rh: 0.10 }   
    ]
];

let currentMapIndex = 0;
let currentMap = maps[currentMapIndex];
let spawnIndex = 0;

function getObstacles() {
    return currentMap.map(o => ({
        x: o.rx * MAP_WIDTH,
        y: o.ry * MAP_HEIGHT,
        w: o.rw * MAP_WIDTH,
        h: o.rh * MAP_HEIGHT
    }));
}

let obstacles = getObstacles();


function isPointInObstacle(x, y) {
    for (let obs of obstacles) {
        if (x + 20 > obs.x && x - 20 < obs.x + obs.w &&
            y + 20 > obs.y && y - 20 < obs.y + obs.h) {
            return true;
        }
    }
    return false;
}


function isPointNearPlayer(x, y, excludeId) {
    for (let id in players) {
        if (id === excludeId || !players[id].alive) continue;
        let dist = Math.hypot(x - players[id].x, y - players[id].y);
        if (dist < 150) return true; 
    }
    return false;
}

function getSafeSpawn(excludeId) {
    for (let attempt = 0; attempt < spawnPoints.length; attempt++) {
        let sp = spawnPoints[(spawnIndex + attempt) % spawnPoints.length];
        let x = sp.rx * MAP_WIDTH;
        let y = sp.ry * MAP_HEIGHT;
        
        if (!isPointInObstacle(x, y) && !isPointNearPlayer(x, y, excludeId)) {
            spawnIndex = (spawnIndex + attempt + 1) % spawnPoints.length;
            return { x, y };
        }
    }
    
    let sp = spawnPoints[spawnIndex % spawnPoints.length];
    spawnIndex++;
    return { x: sp.rx * MAP_WIDTH, y: sp.ry * MAP_HEIGHT };
}

function isValidNumber(val, min, max) {
    return typeof val === 'number' && !isNaN(val) && val >= min && val <= max;
}

function isValidString(val, maxLen) {
    return typeof val === 'string' && val.length <= maxLen;
}

io.on('connection', (socket) => {
    console.log('Клиент подключился:', socket.id);

    socket.on('joinGame', (data) => {
        if (players[socket.id]) return;

        let name = 'Игрок';
        let color = '#4a7c2c';
        
        if (data && isValidString(data.name, 20)) name = data.name;
        if (data && isValidString(data.color, 7)) {
            const validColors = ['#4a7c2c', '#c0392b', '#2980b9', '#8e44ad', '#e67e22'];
            if (validColors.includes(data.color)) color = data.color;
        }

        let spawn = getSafeSpawn(socket.id);
        
        players[socket.id] = {
            x: spawn.x,
            y: spawn.y,
            angle: 0,
            turretAngle: 0,
            color: color,
            hp: 100,
            kills: 0,
            alive: true,
            name: name,
            lastShot: 0
        };

        console.log(`Игрок ${name} (${color}) зашёл в игру на (${Math.round(spawn.x)}, ${Math.round(spawn.y)})`);

        socket.emit('init', {
            id: socket.id,
            players: players,
            obstacles: obstacles,
            mapSize: { width: MAP_WIDTH, height: MAP_HEIGHT },
            currentMap: currentMapIndex
        });
        
        socket.broadcast.emit('updatePlayers', players);
    });

    socket.on('setMapSize', (data) => {
        if (data && isValidNumber(data.width, 800, 3840) && isValidNumber(data.height, 600, 2160)) {
            MAP_WIDTH = data.width;
            MAP_HEIGHT = data.height;
            obstacles = getObstacles();
            io.emit('updateObstacles', obstacles);
        }
    });

    socket.on('move', (data) => {
        if (!players[socket.id] || !players[socket.id].alive) return;
        if (!data || !isValidNumber(data.x, 0, MAP_WIDTH) || !isValidNumber(data.y, 0, MAP_HEIGHT)) return;

        if (data.x < 30 || data.x > MAP_WIDTH - 30 || 
            data.y < 30 || data.y > MAP_HEIGHT - 30) {
            return;
        }

        for (let obs of obstacles) {
            if (data.x + 20 > obs.x && data.x - 20 < obs.x + obs.w &&
                data.y + 20 > obs.y && data.y - 20 < obs.y + obs.h) {
                return;
            }
        }

        for (let id in players) {
            if (id === socket.id || !players[id].alive) continue;
            let other = players[id];
            if (Math.hypot(data.x - other.x, data.y - other.y) < 50) return;
        }

        players[socket.id].x = data.x;
        players[socket.id].y = data.y;
        if (isValidNumber(data.angle, -Math.PI * 2, Math.PI * 2)) {
            players[socket.id].angle = data.angle;
        }
        
        io.emit('updatePlayers', players);
    });

    socket.on('aim', (data) => {
        if (!players[socket.id] || !players[socket.id].alive) return;
        if (!data || !isValidNumber(data.angle, -Math.PI * 2, Math.PI * 2)) return;
        players[socket.id].turretAngle = data.angle;
        io.emit('updatePlayers', players);
    });

    socket.on('shoot', () => {
        if (!players[socket.id] || !players[socket.id].alive) return;
        let p = players[socket.id];
        let now = Date.now();
        if (now - p.lastShot < 500) return;
        p.lastShot = now;
        
        let speed = 8;
        bullets[bulletId++] = {
            x: p.x + Math.cos(p.turretAngle) * 35,
            y: p.y + Math.sin(p.turretAngle) * 35,
            dx: Math.cos(p.turretAngle) * speed,
            dy: Math.sin(p.turretAngle) * speed,
            prevX: p.x + Math.cos(p.turretAngle) * 35,
            prevY: p.y + Math.sin(p.turretAngle) * 35,
            bounces: 3,
            ownerId: socket.id,
            color: p.color
        };
    });

    socket.on('changeMap', () => {
        if (!players[socket.id]) return;
        
        currentMapIndex = (currentMapIndex + 1) % maps.length;
        currentMap = maps[currentMapIndex];
        obstacles = getObstacles();
        
        for (let playerId in players) {
            let spawn = getSafeSpawn(playerId);
            players[playerId].x = spawn.x;
            players[playerId].y = spawn.y;
            players[playerId].hp = 100;
            players[playerId].alive = true;
            players[playerId].angle = 0;
            players[playerId].turretAngle = 0;
        }
        
        io.emit('mapChanged', { mapIndex: currentMapIndex, obstacles: obstacles });
        io.emit('updatePlayers', players);
        io.emit('newRound');
    });

    socket.on('disconnect', () => {
        console.log('Клиент отключился:', socket.id);
        delete players[socket.id];
        io.emit('updatePlayers', players);
    });
});

setInterval(() => {
    for (let id in bullets) {
        let b = bullets[id];
        b.prevX = b.x;
        b.prevY = b.y;
        b.x += b.dx;
        b.y += b.dy;

        let hitWall = false;
        if (b.x <= 0) { b.dx = Math.abs(b.dx); b.x = 0; hitWall = true; }
        if (b.x >= MAP_WIDTH) { b.dx = -Math.abs(b.dx); b.x = MAP_WIDTH; hitWall = true; }
        if (b.y <= 0) { b.dy = Math.abs(b.dy); b.y = 0; hitWall = true; }
        if (b.y >= MAP_HEIGHT) { b.dy = -Math.abs(b.dy); b.y = MAP_HEIGHT; hitWall = true; }
        if (hitWall) b.bounces--;

        for (let obs of obstacles) {
            if (b.x > obs.x && b.x < obs.x + obs.w && b.y > obs.y && b.y < obs.y + obs.h) {
                let obsCenterX = obs.x + obs.w / 2;
                let obsCenterY = obs.y + obs.h / 2;
                let prevDx = b.prevX - obsCenterX;
                let prevDy = b.prevY - obsCenterY;
                let overlapX = (obs.w / 2) - Math.abs(prevDx);
                let overlapY = (obs.h / 2) - Math.abs(prevDy);
                if (overlapX < overlapY) {
                    b.dx = -b.dx;
                    b.x = b.prevX < obsCenterX ? obs.x - 1 : obs.x + obs.w + 1;
                } else {
                    b.dy = -b.dy;
                    b.y = b.prevY < obsCenterY ? obs.y - 1 : obs.y + obs.h + 1;
                }
                b.bounces--;
                break;
            }
        }

        for (let pId in players) {
            let p = players[pId];
            if (!p.alive) continue;
            
            let dist = Math.hypot(b.x - p.x, b.y - p.y);
            if (dist < 25 && b.ownerId !== pId) {
                p.hp -= 25;
                if (p.hp <= 0) {
                    p.alive = false;
                    if (players[b.ownerId]) {
                        players[b.ownerId].kills++;
                    }
                    explosions.push({ x: p.x, y: p.y, radius: 10, maxRadius: 100, color: p.color });
                    
                    io.emit('gameOver', { 
                        winnerId: b.ownerId,
                        loserId: pId,
                        winnerName: players[b.ownerId].name,
                        loserName: p.name
                    });
                    
                    io.emit('updatePlayers', players);
                } else {
                    io.emit('playerHit', { targetId: pId, hp: p.hp });
                }
                delete bullets[id];
                break;
            }
        }
        if (b.bounces <= 0) delete bullets[id];
    }

    let playerIds = Object.keys(players).filter(id => players[id].alive);
    for (let i = 0; i < playerIds.length; i++) {
        for (let j = i + 1; j < playerIds.length; j++) {
            let p1 = players[playerIds[i]];
            let p2 = players[playerIds[j]];
            if (Math.hypot(p1.x - p2.x, p1.y - p2.y) < 50) {
                let cx = (p1.x + p2.x) / 2;
                let cy = (p1.y + p2.y) / 2;
                for (let bid in bullets) {
                    if (Math.hypot(bullets[bid].x - cx, bullets[bid].y - cy) < 100) {
                        delete bullets[bid];
                    }
                }
                explosions.push({ x: cx, y: cy, radius: 5, maxRadius: 60 });
            }
        }
    }

    for (let i = explosions.length - 1; i >= 0; i--) {
        explosions[i].radius += 3;
        if (explosions[i].radius >= explosions[i].maxRadius) explosions.splice(i, 1);
    }

    io.emit('updateBullets', bullets);
    io.emit('updateExplosions', explosions);
}, 1000 / 60);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log('========================================');
    console.log('Сервер запущен на http://localhost:3000');
    console.log('Лобби: http://localhost:3000/');
    console.log('Игра:  http://localhost:3000/game');
    console.log('========================================');
});