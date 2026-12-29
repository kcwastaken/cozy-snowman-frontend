console.log("🚨🚨🚨 MAIN.JS: FULL LOBBY & SPA RACE MAP MERGED 🚨🚨🚨");
// ==========================================
// 0. MULTIPLAYER LOBBY, UI & SYNC SYSTEM
// ==========================================
const socket = io('https://snowman-multiplayer-api.onrender.com');
let currentRoomId = null;
let currentPassword = ""; 
const deletedBalls = new Set(); 
let lobbyAnimationId; 

// --- UI Navigation Logic ---
const mainMenu = document.getElementById('main-menu');
const lobbyScreen = document.getElementById('lobby-screen');
let playerNickname = "SnowBuilder"; 
let isInGame = false; 
let isHost = false; 
let currentGameMode = 'lobby'; 
let environmentMeshes = []; 
let endRace = null;

document.getElementById('btn-play').addEventListener('click', () => {
    const inputName = document.getElementById('nicknameInput').value.trim();
    if (inputName !== "") playerNickname = inputName;
    mainMenu.style.display = 'none';
    lobbyScreen.style.display = 'block';
});

document.getElementById('btn-back').addEventListener('click', () => {
    lobbyScreen.style.display = 'none';
    mainMenu.style.display = 'block';
});

// --- Hosting & Joining ---
document.getElementById('hostBtn').addEventListener('click', () => {
    const name = document.getElementById('hostName').value;
    const pass = document.getElementById('hostPass').value;
    currentPassword = pass; 
    if(name && pass) socket.emit('create_room', { serverName: name, password: pass });
    else alert("Please enter a lobby name and password.");
});

document.getElementById('joinBtn').addEventListener('click', () => {
    const roomId = document.getElementById('joinId').value.trim().toUpperCase();
    const pass = document.getElementById('joinPass').value;
    currentPassword = pass; 
    if(roomId && pass) socket.emit('join_room', { roomId: roomId, password: pass });
    else alert("Please enter the Room ID and password.");
});

socket.on('room_created', (data) => {
    currentRoomId = data.roomId;
    document.getElementById('room-info-id').textContent = data.roomId;
    document.getElementById('room-info-pass').textContent = currentPassword;
    document.getElementById('room-info').style.display = 'block';
    lobbyScreen.style.display = 'none'; 
    isInGame = true; 
    isHost = true; 
    document.getElementById('host-controls').style.display = 'block'; 
});

socket.on('room_joined', (data) => {
    currentRoomId = data.roomId;
    alert(`Successfully joined ${data.serverName}!`);
    lobbyScreen.style.display = 'none'; 
    isInGame = true; 
    snowballs.forEach(b => { scene.remove(b); }); snowballs = [];
    props.forEach(p => { scene.remove(p); }); props = [];
});

socket.on('join_error', (msg) => { alert(`Connection failed: ${msg}`); });

// --- Dropped connections: rejoin the room automatically ---
const netBanner = document.createElement('div');
netBanner.style.cssText = 'display:none;position:fixed;top:80px;left:50%;transform:translateX(-50%);z-index:3000;background:#b3202a;color:#fff;font:bold 16px sans-serif;padding:8px 18px;border-radius:20px;white-space:nowrap';
document.body.appendChild(netBanner);
function showNet(text) { netBanner.textContent = text; netBanner.style.display = text ? 'block' : 'none'; }

let myLastId = null;
socket.on('disconnect', () => { if (currentRoomId) showNet('Reconnecting…'); });
socket.on('connect', () => {
    // a new connection gets a new id, so take our own snowballs with us
    snowballs.forEach(b => { if (b.userData.owner === myLastId) b.userData.owner = socket.id; });
    myLastId = socket.id;
    if (currentRoomId) rejoinRoom();
});
function rejoinRoom() {
    if (!socket.connected) return;
    socket.emit('rejoin_room', { roomId: currentRoomId, password: currentPassword, isHost }, (answer) => {
        if (!answer.ok) {
            showNet('Room not found. Waiting for the host…');
            setTimeout(rejoinRoom, 3000);
            return;
        }
        showNet('');
        snowballs.filter(b => b.userData.owner === socket.id).forEach(b => broadcastSync(b, true));
        if (!isHost) socket.emit('request_state', { roomId: currentRoomId });
        // catch up if the race started or ended while we were away
        if (answer.race && currentGameMode !== 'race') onStartGame(answer.race);
        else if (!answer.race && currentGameMode === 'race') executeLobbyReset();
    });
}

const lastNetworkUpdates = {}; 
function broadcastSync(obj, force = false) {
    if (!currentRoomId || !obj.userData) return;
    const id = obj.userData.id;
    const now = Date.now();
    if (!force && lastNetworkUpdates[id] && now - lastNetworkUpdates[id] < 30) return;
    lastNetworkUpdates[id] = now;

    socket.emit('sync_object', {
        roomId: currentRoomId,
        id: id,
        isProp: obj.userData.isProp,
        type: obj.userData.type, 
        owner: obj.userData.owner, 
        ownerName: obj.userData.ownerName, 
        x: obj.position.x, y: obj.position.y, z: obj.position.z,
        scale: obj.scale.x,
        level: obj.userData.level || 1,
        isStacked: obj.userData.isStacked || false,
        stackedOn: obj.userData.stackedOn ? obj.userData.stackedOn.userData.id : null,
        attachedTo: obj.userData.attachedTo ? obj.userData.attachedTo.userData.id : null,
        rotX: obj.rotation.x, rotY: obj.rotation.y, rotZ: obj.rotation.z
    });
}

socket.on('request_world_state', () => {
    // Balls go twice so a stacked ball can find a base that arrived after it
    snowballs.forEach(b => broadcastSync(b, true));
    snowballs.forEach(b => broadcastSync(b, true));
    props.forEach(p => broadcastSync(p, true));
});

socket.on('sync_object', (data) => {
    if (data.type === 'racer') return; 
    if (deletedBalls.has(data.id)) return; 

    let obj = data.isProp ? props.find(p => p.userData.id === data.id) : snowballs.find(b => b.userData.id === data.id);
    
    if (!obj) {
        if (data.isProp) { obj = createProp(data.type || 'coal', data.x, data.z, data.id); } 
        else { obj = spawnChunkLocal(data.x, data.z, data.id, data.owner, data.ownerName); } 
    }

    if (obj) {
        if (!data.isProp && data.owner && obj.userData.owner !== socket.id) obj.userData.owner = data.owner;
        if (data.isProp) {
            let parent = data.attachedTo ? snowballs.find(b => b.userData.id === data.attachedTo) : scene;
            if (parent && obj.parent !== parent) {
                if (data.attachedTo) parent.add(obj); else parent.attach(obj);
                obj.userData.attachedTo = data.attachedTo ? parent : null;
            }
            if (obj.userData.attachedTo) {
                obj.position.set(data.x, data.y, data.z);
                obj.scale.set(data.scale, data.scale, data.scale);
            } else {
                obj.userData.targetPos.set(data.x, data.y, data.z);
                obj.scale.set(1, 1, 1); 
            }
            obj.rotation.set(data.rotX, data.rotY, data.rotZ);
        } else {
            obj.userData.targetPos.set(data.x, data.y, data.z);
            if (obj.userData.level !== data.level) {
                obj.userData.level = data.level;
                updateBallAppearance(obj);
            }
            obj.userData.isStacked = data.isStacked;
            
            if (data.stackedOn) {
                let parent = snowballs.find(b => b.userData.id === data.stackedOn);
                if (parent) obj.userData.stackedOn = parent;
            } else {
                obj.userData.stackedOn = null;
            }
        }
    }
});

socket.on('remove_ball', (data) => {
    deletedBalls.add(data.id);
    const index = snowballs.findIndex(b => b.userData.id === data.id);
    if (index > -1) {
        const b = snowballs[index];
        scene.remove(b);
        if (b.userData.visualMesh) { b.userData.visualMesh.geometry.dispose(); b.userData.visualMesh.material.dispose(); }
        snowballs.splice(index, 1);
    }
});

// ==========================================
// 0.5 GAME STATE & MINI-GAME MANAGER
// ==========================================
const gameSelector = document.getElementById('game-selector-screen');

function validateSnowmen() {
    let mySnowman = false;
    let partnerSnowman = false;

    snowballs.forEach(ball => {
        if (ball.userData.level > 1 || ball.userData.stackedOn) {
            if (ball.userData.owner === socket.id || ball.userData.owner === 'local') mySnowman = true;
            else partnerSnowman = true;
        }
    });
    return mySnowman && partnerSnowman; 
}

function getSnowmanParts(baseBall) {
    if (!baseBall) return [];
    let parts = [baseBall];
    let added = true;
    while(added) {
        added = false;
        snowballs.forEach(b => {
            if (b.userData.isStacked && parts.includes(b.userData.stackedOn) && !parts.includes(b)) {
                parts.push(b); added = true;
            }
        });
    }
    props.forEach(p => {
        if (p.userData.attachedTo && parts.includes(p.userData.attachedTo)) {
            parts.push(p);
        }
    });
    return parts;
}

function executeLobbyReset() {
    if (currentGameMode === 'lobby') return;
    if (endRace) { endRace(); endRace = null; }
    currentGameMode = 'lobby';
    document.getElementById('host-controls').style.display = isHost ? 'block' : 'none';
    document.getElementById('room-info').style.display = isHost ? 'block' : 'none';
    document.body.appendChild(renderer.domElement);
    animate();
}

document.getElementById('btn-open-game-selector').addEventListener('click', () => {
    if (validateSnowmen()) gameSelector.style.display = 'block';
    else alert("Both players must build a snowman first!");
});

document.getElementById('btn-cancel-game').addEventListener('click', () => { gameSelector.style.display = 'none'; });

// 🚨 LAP SELECTION UI 🚨
const lapSelectionDiv = document.createElement('div');
lapSelectionDiv.id = 'lap-selector';
lapSelectionDiv.style.position = 'absolute';
lapSelectionDiv.style.top = '50%'; 
lapSelectionDiv.style.left = '50%';
lapSelectionDiv.style.transform = 'translate(-50%, -50%)';
lapSelectionDiv.style.background = 'rgba(0,0,0,0.85)';
lapSelectionDiv.style.padding = '30px';
lapSelectionDiv.style.borderRadius = '15px';
lapSelectionDiv.style.color = 'white';
lapSelectionDiv.style.fontFamily = 'sans-serif';
lapSelectionDiv.style.textAlign = 'center';
lapSelectionDiv.style.display = 'none';
lapSelectionDiv.style.zIndex = '2000';
lapSelectionDiv.innerHTML = `
    <h2 style="margin-top:0; color:#4caf50;">RACE SETTINGS</h2>
    <p>Select Number of Laps (1-10):</p>
    <input type="number" id="lap-input" min="1" max="10" value="3" style="font-size:24px; width:80%; margin-bottom:20px; text-align:center; padding:5px;">
    <br>
    <button id="btn-start-race-confirm" style="font-size:20px; padding:10px 20px; background:#4caf50; color:white; border:none; border-radius:5px; cursor:pointer;">Start Race</button>
`;
document.body.appendChild(lapSelectionDiv);

document.getElementById('btn-start-race-confirm').addEventListener('click', () => {
    let laps = parseInt(document.getElementById('lap-input').value);
    if(isNaN(laps) || laps < 1) laps = 1;
    if(laps > 10) laps = 10;
    socket.emit('start_game', { roomId: currentRoomId, mode: 'race', laps: laps });
    lapSelectionDiv.style.display = 'none';
    gameSelector.style.display = 'none';
    document.getElementById('host-controls').style.display = 'none';
});

['golf', 'race', 'fight'].forEach(game => {
    const btn = document.getElementById(`btn-${game}`);
    if (btn) {
        btn.addEventListener('click', () => {
            if (game === 'race') {
                lapSelectionDiv.style.display = 'block';
            } else {
                alert("This mini-game is coming soon!");
            }
        });
    }
});

// 🚨 SPA TRANSPORT LOGIC 
socket.on('start_game', onStartGame);
function onStartGame(data) {
    document.getElementById('host-controls').style.display = 'none';

    if (data.mode === 'race') {
        currentGameMode = 'race';
        document.getElementById('room-info').style.display = 'none';
        document.querySelectorAll('.ui-screen').forEach(el => el.style.display = 'none');
        cancelAnimationFrame(lobbyAnimationId);
        
        const oldCanvas = document.querySelector('canvas');
        if (oldCanvas) oldCanvas.remove();
        
        document.getElementById('instructions').style.display = 'block';
        initThreeJSRaceMap(data.laps || 3); 
        return;
    }
}

socket.on('reset_lobby', () => {
    executeLobbyReset();
});

// ==========================================
// 1. Setup Scene, Camera, and Renderer (LOBBY)
// ==========================================
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 5000); 
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap; 
document.body.appendChild(renderer.domElement);
let lobbyFX;

// ==========================================
// 1.5 NAME TAG SYSTEM
// ==========================================
function createNameTag(text) {
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 64;
    const ctx = canvas.getContext('2d');
    
    ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
    ctx.beginPath(); ctx.roundRect(0, 0, 256, 64, 32); ctx.fill();
    
    ctx.font = 'bold 32px Arial';
    ctx.fillStyle = 'white';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 32);
    
    const texture = new THREE.CanvasTexture(canvas);
    const spriteMat = new THREE.SpriteMaterial({ map: texture, depthTest: false });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.scale.set(2.5, 0.6, 1);
    sprite.renderOrder = 999; 
    return sprite;
}

// ==========================================
// 2. AUDIO & LIGHTING (LOBBY)
// ==========================================
let seed = 42;
function sRandom() { let x = Math.sin(seed++) * 10000; return x - Math.floor(x); }

const windSound = new Audio('assets/wind.mp3'); windSound.loop = true; windSound.volume = 0.3;
const crunchSound = new Audio('assets/crunch.mp3'); crunchSound.loop = true; crunchSound.volume = 0.5;
const thumpSound = new Audio('assets/thump.mp3'); thumpSound.volume = 0.8;
window.addEventListener('click', () => { if (windSound.paused) windSound.play().catch(e => {}); }, { once: true });

const ambientLight = new THREE.HemisphereLight(0xcfe2ff, 0x8a97b0, 0.65);
scene.add(ambientLight);

const sunGroup = new THREE.Group();
const sunMesh = new THREE.Mesh(new THREE.SphereGeometry(3, 32, 32), new THREE.MeshBasicMaterial({ color: 0xffffee }));
sunGroup.add(sunMesh);
const glowMesh = new THREE.Mesh(
    new THREE.SphereGeometry(4.5, 32, 32),
    new THREE.MeshBasicMaterial({ color: 0xffaa44, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending })
);
sunGroup.add(glowMesh);
sunGroup.position.set(-32, 44, -130);
scene.add(sunGroup);

const directionalLight = new THREE.DirectionalLight(0xffe9cc, 0.75);
directionalLight.position.set(-40, 45, -25); 
directionalLight.castShadow = true; 
directionalLight.shadow.camera.left = -60; directionalLight.shadow.camera.right = 60;
directionalLight.shadow.camera.top = 60; directionalLight.shadow.camera.bottom = -60;
directionalLight.shadow.bias = -0.0005;
directionalLight.shadow.mapSize.width = 2048; directionalLight.shadow.mapSize.height = 2048;
scene.add(directionalLight);

const particleCount = 2000;
const snowGeo = new THREE.BufferGeometry();
const snowPos = new Float32Array(particleCount * 3);
for(let i = 0; i < particleCount * 3; i++) snowPos[i] = (sRandom() - 0.5) * 150; 
snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
const snowMat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.15, transparent: true, opacity: 0.8 });
const snowParticles = new THREE.Points(snowGeo, snowMat);
snowParticles.position.y = 10; 
scene.add(snowParticles);

// ==========================================
// 3. TERRAIN & DYNAMIC LOBBY GENERATION
// ==========================================
const floorWidth = 150; const floorLength = 800; 
const floorWidthSegs = 60; const floorLengthSegs = 320;
const floorGeometry = new THREE.PlaneGeometry(floorWidth, floorLength, floorWidthSegs, floorLengthSegs); 
const floorMaterial = SnowGFX.snowMaterial(24, 128, 0.7);
const floor = new THREE.Mesh(floorGeometry, floorMaterial);
floor.rotation.x = -Math.PI / 2; floor.position.y = 0; floor.receiveShadow = true; scene.add(floor);

function carveSnow(worldPos, radius) {
    const localX = worldPos.x; const localY = -worldPos.z; 
    let modified = false; const positions = floorGeometry.attributes.position;
    const maxDepth = radius * 0.4; const ridgeMaxHeight = radius * 0.15; const bounds = radius * 2.0;
    for (let i = 0; i < positions.count; i++) {
        let dx = positions.getX(i) - localX; let dy = positions.getY(i) - localY;
        if (Math.abs(dx) > bounds || Math.abs(dy) > bounds) continue;
        let dist = Math.sqrt(dx * dx + dy * dy); let normalizedDist = dist / radius;
        let currentZ = positions.getZ(i);
        if (normalizedDist < 0.9) {
            let targetZ = -(Math.cos(normalizedDist * (Math.PI / 2)) * maxDepth);
            if (targetZ < currentZ) { positions.setZ(i, targetZ); modified = true; }
        } else if (normalizedDist < 1.6) {
            let ridgeHeight = Math.sin(((normalizedDist - 0.9) / 0.7) * Math.PI) * ridgeMaxHeight;
            if (ridgeHeight > currentZ && currentZ > -0.05) { positions.setZ(i, ridgeHeight); modified = true; }
        }
    }
    if (modified) { positions.needsUpdate = true; floorGeometry.computeVertexNormals(); }
}

function healSnow() {
    const positions = floorGeometry.attributes.position; let modified = false; const healRate = 0.003; 
    for (let i = 0; i < positions.count; i++) {
        let currentZ = positions.getZ(i);
        if (currentZ !== 0) {
            positions.setZ(i, currentZ > 0 ? Math.max(0, currentZ - healRate) : Math.min(0, currentZ + healRate));
            modified = true;
        }
    }
    if (modified) { positions.needsUpdate = true; floorGeometry.computeVertexNormals(); }
}

const animatableLeaves = []; const obstacles = []; const clouds = [];
const mountainGeo = new THREE.ConeGeometry(20, 50, 4);
const mountainMat = new THREE.MeshLambertMaterial({ color: 0x4a6b8a, flatShading: true });
const cloudGeo = new THREE.DodecahedronGeometry(6, 0);
const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, transparent: true, opacity: 0.8 });

function createTree(x, z, type = 'snowy_pine') {
    const group = new THREE.Group();

    if (type === 'snowy_pine' || type === 'pine') {
        const pineTree = SnowGFX.tree();
        const leaves = [pineTree.children[1], pineTree.children[2]];
        const windOffset = sRandom() * Math.PI * 2;
        leaves.forEach(f => {
            f.userData = { originalRotX: 0, originalRotZ: 0, windOffset };
            animatableLeaves.push(f);
        });
        group.add(pineTree);
    } else {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.4, 2, 5), new THREE.MeshStandardMaterial({ color: 0x4a3728, flatShading: true }));
        trunk.position.y = 0; trunk.castShadow = true; group.add(trunk);
        let leaves = type === 'banana' ? 
            new THREE.Mesh(new THREE.CylinderGeometry(1.5, 0.1, 1, 4), new THREE.MeshStandardMaterial({ color: 0x4C9A2A, flatShading: true })) :
            new THREE.Mesh(new THREE.DodecahedronGeometry(1.5), new THREE.MeshStandardMaterial({ color: 0x2D5A27, flatShading: true }));
        leaves.position.y = type === 'banana' ? 1.2 : 1.8; leaves.castShadow = true;
        leaves.userData = { originalRotX: leaves.rotation.x, originalRotZ: leaves.rotation.z, windOffset: sRandom() * Math.PI * 2 };
        animatableLeaves.push(leaves); group.add(leaves);
    }

    group.position.set(x, 0, z); 
    scene.add(group); 
    obstacles.push({ x: x, z: z, radius: type === 'snowy_pine' ? 2.0 : 1.2 });
    environmentMeshes.push(group); 
}

function createRock(x, z, scale) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(scale), new THREE.MeshStandardMaterial({ color: 0x777777, flatShading: true, roughness: 0.8 }));
    rock.position.set(x, -scale * 0.3, z); rock.castShadow = true; 
    scene.add(rock); 
    obstacles.push({ x: x, z: z, radius: scale * 0.9 });
    environmentMeshes.push(rock); 
}

function buildLobbyEnvironment() {
    environmentMeshes.forEach(mesh => scene.remove(mesh));
    environmentMeshes = []; obstacles.length = 0; clouds.length = 0; animatableLeaves.length = 0;

    const skyColor = 0x759fcc;
    scene.background = new THREE.Color(skyColor); 
    scene.fog = new THREE.FogExp2(skyColor, 0.012);
    sunMesh.material.color.setHex(0xffffee); sunMesh.material.fog = false; glowMesh.material.fog = false; 
    glowMesh.material.color.setHex(0xffaa44);
    sunGroup.position.set(-32, 44, -130);

    for (let i = 0; i < 40; i++) {
        const mountain = new THREE.Mesh(mountainGeo, mountainMat);
        const angle = (i / 40) * Math.PI * 2;
        const radius = 140 + sRandom() * 30;
        mountain.position.set(Math.cos(angle) * radius, -10 + sRandom() * 15, Math.sin(angle) * radius);
        mountain.rotation.y = sRandom() * Math.PI;
        const scale = 0.5 + sRandom() * 1.5;
        mountain.scale.set(scale, scale, scale);
        scene.add(mountain);
        environmentMeshes.push(mountain);
    }

    for (let i = 0; i < 20; i++) {
        const cloudGroup = new THREE.Group();
        const blobs = 3 + Math.floor(sRandom() * 3);
        for (let j = 0; j < blobs; j++) {
            const blob = new THREE.Mesh(cloudGeo, cloudMat);
            blob.position.set((sRandom() - 0.5) * 10, (sRandom() - 0.5) * 5, (sRandom() - 0.5) * 10);
            const scale = 0.5 + sRandom() * 0.8; blob.scale.set(scale, scale, scale);
            cloudGroup.add(blob);
        }
        cloudGroup.position.set((sRandom() - 0.5) * 300, 45 + sRandom() * 25, (sRandom() - 0.5) * 300);
        cloudGroup.userData.speed = 0.02 + sRandom() * 0.05;
        scene.add(cloudGroup); clouds.push(cloudGroup);
        environmentMeshes.push(cloudGroup);
    }

    createTree(8, -6, 'snowy_pine'); 
    createTree(-10, -12, 'snowy_pine'); 
    createTree(-12, 10, 'snowy_pine');
    createTree(15, 12, 'snowy_pine'); 
    createTree(3, -20, 'snowy_pine');
    const spots = [];
    for (let i = 0; i < 900 && spots.length < 240; i++) {
        const x = (sRandom() - 0.5) * 144, z = (sRandom() - 0.5) * 230;
        if (Math.hypot(x, z) < 24) continue;                    // keep the building area open
        if (z < 0 && Math.abs(x - z * 0.25) < 7) continue;      // a clearing towards the sun
        if (spots.some(p => Math.hypot(p.x - x, p.z - z) < 4)) continue;
        const size = 0.8 + sRandom() * 0.8;
        spots.push({ x, z, s: size });
        obstacles.push({ x, z, radius: 1.4 * size });
    }
    const woods = SnowGFX.forest(spots);
    scene.add(woods);
    environmentMeshes.push(woods);

    createRock(12, 5, 2.0); createRock(-15, -5, 1.5); createRock(0, 15, 2.5); createRock(-8, 18, 1.2);
}

buildLobbyEnvironment();
camera.position.z = 8; camera.position.y = 3;

// ==========================================
// 4. PROPS & GAME STATE
// ==========================================
let props = []; let snowballs = []; let draggedItem = null;       
const raycaster = new THREE.Raycaster(); const mouse = new THREE.Vector2(); let frameCounter = 0; 

function createProp(type, x, z, givenId = null) {
    let mesh;
    if (type === 'carrot') {
        const geo = new THREE.ConeGeometry(0.12, 0.8, 8); geo.rotateX(Math.PI / 2); 
        mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xff6600, flatShading: true }));
    } else if (type === 'coal') {
        mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(0.12), new THREE.MeshStandardMaterial({ color: 0x222222, flatShading: true }));
    } else if (type === 'stick') {
        const geo = new THREE.CylinderGeometry(0.05, 0.05, 1.8, 5); geo.rotateX(Math.PI / 2); geo.rotateZ((Math.random() - 0.5) * 2); 
        mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x4a3728, flatShading: true }));
    } else {
        mesh = SnowGFX.accessory(type);
        if (['tophat', 'santa', 'beanie'].includes(type)) mesh.rotation.x = -Math.PI / 2; // hats sit upright
    }
    mesh.position.set(x, 0.1, z); mesh.castShadow = true;
    mesh.userData = { id: givenId || 'prop_' + Math.random().toString(36).substr(2,9), isProp: true, type: type, attachedTo: null, targetPos: new THREE.Vector3(x, 0.1, z) };
    scene.add(mesh); props.push(mesh); return mesh;
}
createProp('carrot', 2, 2); createProp('coal', 2.5, 2.5); createProp('coal', 2.8, 2.2);
createProp('coal', 3.1, 2.6); createProp('coal', 3.4, 2.4); 
createProp('stick', -3, 1); createProp('stick', -3.5, 1.5);
createProp('stick', 4, -2); createProp('carrot', -2, -4);
// wardrobe: one of each for both players
['tophat', 'santa', 'beanie', 'glasses', 'bowtie', 'mitten'].forEach((type, i) => {
    createProp(type, -3.6 + i * 1.45, 3.0);
    createProp(type, -3.3 + i * 1.45, 1.6);
});
for (let i = 0; i < 6; i++) createProp('button', -1 + i * 0.4, 3.7);

function updateBallAppearance(group) {
    let level = group.userData.level;
    group.userData.targetScale = Math.min(0.3 + (level * 0.15), 1.5); 
    const mesh = group.userData.visualMesh; mesh.geometry.dispose(); 
    mesh.geometry = SnowGFX.lumpyBall(level);
    mesh.material.needsUpdate = true;
}

function spawnChunkLocal(x, z, givenId = null, givenOwner = null, givenOwnerName = null) {
    const group = new THREE.Group(); 
    const mat = SnowGFX.snowMaterial(2, 1, 0.12);
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat); 
    mesh.userData.isSnowballMesh = true; mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh);
    
    const ownerId = givenOwner || (socket ? socket.id : 'local');
    
    let finalOwnerName = givenOwnerName; 
    if (!finalOwnerName) {
        finalOwnerName = (ownerId === 'local' || ownerId === socket.id) ? playerNickname : 'Partner';
    }
    
    const nameTag = createNameTag(finalOwnerName);
    nameTag.position.y = 1.5;
    group.add(nameTag);

    const scarf = SnowGFX.scarf();
    scarf.visible = false;
    group.add(scarf);

    group.userData = { 
        id: givenId || ('ball_' + Math.random().toString(36).substr(2, 9)),
        owner: ownerId, 
        ownerName: finalOwnerName, 
        nameTag: nameTag,
        scarf: scarf,
        level: 1, targetScale: 0.45, rollDistance: 0, isStacked: false, stackedOn: null,
        targetPos: new THREE.Vector3(x, 0, z), lastTrailPos: new THREE.Vector3(x, 0, z), visualMesh: mesh 
    }; 
    group.scale.set(0.01, 0.01, 0.01); group.position.set(x, 0, z);
    scene.add(group); snowballs.push(group); updateBallAppearance(group); 
    return group;
}

function unstackFrom(base) {
    snowballs.forEach(sb => {
        if (sb.userData.stackedOn === base) { sb.userData.isStacked = false; sb.userData.stackedOn = null; broadcastSync(sb, true); }
    });
}

function spawnChunk(x, z) {
    let newBall = spawnChunkLocal(x, z);
    broadcastSync(newBall, true);
}

const keys = { ArrowLeft: false, ArrowRight: false, ArrowUp: false, ArrowDown: false, w: false, a: false, s: false, d: false };
const keyName = (e) => (e.key.length === 1 ? e.key.toLowerCase() : e.key);
window.addEventListener('keydown', (e) => { if (keys.hasOwnProperty(keyName(e))) keys[keyName(e)] = true; });
window.addEventListener('keyup', (e) => { if (keys.hasOwnProperty(keyName(e))) keys[keyName(e)] = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    if (lobbyFX) lobbyFX.resize();
});

// ==========================================
// 5. INTERACTION (Drag, Drop, Decorate)
// ==========================================
window.addEventListener('pointerdown', (event) => {
    if (!isInGame || currentGameMode === 'race' || currentGameMode === 'race_countdown') return;
    if (event.target !== renderer.domElement) return;

    mouse.x = (event.clientX / window.innerWidth) * 2 - 1; mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(mouse, camera);
    
    const intersects = raycaster.intersectObjects([...snowballs, ...props], true);
    
    if (intersects.length > 0) {
        let hitObj = intersects[0].object;
        
        if (hitObj.userData.isProp) {
            if (hitObj.userData.attachedTo && currentRoomId) {
                let parentOwner = hitObj.userData.attachedTo.userData.owner;
                if (parentOwner !== socket.id && parentOwner !== 'local') return;
            }

            draggedItem = hitObj;
            if (draggedItem.userData.attachedTo) { 
                scene.attach(draggedItem); draggedItem.userData.attachedTo = null; broadcastSync(draggedItem, true); 
            }
        } else if (hitObj.userData.isSnowballMesh) {
            let ballGroup = hitObj.parent;
            if (currentRoomId && ballGroup.userData.owner !== socket.id && ballGroup.userData.owner !== 'local') return;

            draggedItem = ballGroup; draggedItem.userData.isStacked = false; draggedItem.userData.stackedOn = null;
        }
        if (draggedItem) draggedItem.userData.targetPos.y = draggedItem.position.y + 1.5; 
    } else {
        const floorIntersects = raycaster.intersectObject(floor);
        if (floorIntersects.length > 0) spawnChunk(floorIntersects[0].point.x, floorIntersects[0].point.z);
    }
});

window.addEventListener('pointermove', (event) => {
    if (draggedItem) {
        mouse.x = (event.clientX / window.innerWidth) * 2 - 1; mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;
        raycaster.setFromCamera(mouse, camera);
        if (draggedItem.userData.isProp) {
            const ballIntersects = raycaster.intersectObjects(snowballs, true).filter(h => h.object.userData.isSnowballMesh);
            if (ballIntersects.length > 0) { draggedItem.userData.targetPos.copy(ballIntersects[0].point); broadcastSync(draggedItem); return; }
        }
        const floorIntersects = raycaster.intersectObject(floor);
        if (floorIntersects.length > 0) {
            draggedItem.userData.targetPos.x = floorIntersects[0].point.x; draggedItem.userData.targetPos.z = floorIntersects[0].point.z;
            if (draggedItem.userData.isProp) draggedItem.userData.targetPos.y = 0.5; 
            broadcastSync(draggedItem);
        }
    }
});

window.addEventListener('pointerup', () => {
    if (draggedItem) {
        let interactionComplete = false;
        
        if (draggedItem.userData.isProp) {
            raycaster.setFromCamera(mouse, camera);
            const ballIntersects = raycaster.intersectObjects(snowballs, true).filter(h => h.object.userData.isSnowballMesh);
            if (ballIntersects.length > 0) {
                const hit = ballIntersects[0]; const hitBallGroup = hit.object.parent; 
                if (!currentRoomId || hitBallGroup.userData.owner === socket.id || hitBallGroup.userData.owner === 'local') {
                    draggedItem.position.copy(hit.point);
                    if (hit.face) {
                        const normal = hit.face.normal.clone(); normal.transformDirection(hit.object.matrixWorld); 
                        draggedItem.lookAt(draggedItem.position.clone().add(normal));
                    }
                    hitBallGroup.attach(draggedItem); draggedItem.userData.attachedTo = hitBallGroup;
                    interactionComplete = true; thumpSound.currentTime = 0; thumpSound.play().catch(e=>{});
                }
            }
        } else {
            for (let i = 0; i < snowballs.length; i++) {
                let targetBall = snowballs[i];
                if (targetBall !== draggedItem && !getSnowmanParts(draggedItem).includes(targetBall)) {
                    let dist = draggedItem.position.distanceTo(targetBall.position);
                    if (dist < draggedItem.scale.x + targetBall.scale.x) {
                        if (currentRoomId && targetBall.userData.owner !== socket.id && targetBall.userData.owner !== 'local') continue;

                        let heightDiff = draggedItem.position.y - targetBall.position.y;
                        if (heightDiff > targetBall.scale.x * 0.5 && draggedItem.userData.level <= targetBall.userData.level) {
                            draggedItem.userData.isStacked = true; draggedItem.userData.stackedOn = targetBall; 
                            draggedItem.userData.targetPos.x = targetBall.position.x; draggedItem.userData.targetPos.z = targetBall.position.z;
                            draggedItem.userData.targetPos.y = targetBall.position.y + (targetBall.scale.x * 0.85) + (draggedItem.userData.targetScale * 0.65);
                            interactionComplete = true; thumpSound.currentTime = 0; thumpSound.play().catch(e=>{}); break;
                        } else {
                            targetBall.userData.level += draggedItem.userData.level; updateBallAppearance(targetBall);
                            props.forEach(prop => {
                                if (prop.userData.attachedTo === draggedItem) {
                                    scene.attach(prop); prop.userData.attachedTo = null; prop.userData.targetPos.set(targetBall.position.x, 0.1, targetBall.position.z); broadcastSync(prop, true);
                                }
                            });
                            unstackFrom(draggedItem);
                            scene.remove(draggedItem); draggedItem.userData.visualMesh.geometry.dispose(); draggedItem.userData.visualMesh.material.dispose();
                            snowballs = snowballs.filter(ball => ball !== draggedItem);
                            if (currentRoomId) socket.emit('remove_ball', { roomId: currentRoomId, id: draggedItem.userData.id });
                            broadcastSync(targetBall, true); interactionComplete = true; break; 
                        }
                    }
                }
            }
        }
        if (!interactionComplete) draggedItem.userData.targetPos.y = draggedItem.userData.isProp ? 0.1 : draggedItem.scale.x * 0.6; 
        broadcastSync(draggedItem, true); draggedItem = null;
    }
});

// ==========================================
// 6. ANIMATION LOOP (LOBBY)
// ==========================================
function animate() {
    lobbyAnimationId = requestAnimationFrame(animate); 
    const time = Date.now() * 0.001; frameCounter++;

    animatableLeaves.forEach((leaf) => {
        leaf.rotation.x = leaf.userData.originalRotX + Math.sin(time * 1.5 + leaf.userData.windOffset) * 0.05;
        leaf.rotation.z = leaf.userData.originalRotZ + Math.cos(time * 1.2 + leaf.userData.windOffset) * 0.03;
    });

    const positions = snowParticles.geometry.attributes.position.array;
    for (let i = 1; i < particleCount * 3; i += 3) { positions[i] -= 0.05; if (positions[i] < -20) positions[i] = 20; }
    snowParticles.geometry.attributes.position.needsUpdate = true;
    
    if (frameCounter % 12 === 0) healSnow();

    clouds.forEach(cloud => {
        cloud.position.x -= cloud.userData.speed;
        if (cloud.position.x < -180) { cloud.position.x = 180; cloud.position.z = (Math.random() - 0.5) * 300; }
    });

    let isRolling = false;

    if (snowballs.length > 0) {
        let activeBall = null;
        for (let i = snowballs.length - 1; i >= 0; i--) { 
            if (!snowballs[i].userData.isStacked && snowballs[i].userData.owner === socket.id) { activeBall = snowballs[i]; break; } 
        }

        if (activeBall && activeBall !== draggedItem) {
            let moveSpeed = 0.08; 
            let moved = false;
            
            let forwardVector = new THREE.Vector3(0, 0, -1);
            let rightVector = new THREE.Vector3(1, 0, 0);

            if (currentGameMode !== 'race_countdown' && currentGameMode !== 'game_over') {
                if (keys.ArrowLeft || keys.a) { activeBall.userData.targetPos.addScaledVector(rightVector, -moveSpeed); moved = true; }
                if (keys.ArrowRight || keys.d) { activeBall.userData.targetPos.addScaledVector(rightVector, moveSpeed); moved = true; }
                if (keys.ArrowUp || keys.w) { activeBall.userData.targetPos.addScaledVector(forwardVector, moveSpeed); moved = true; }
                if (keys.ArrowDown || keys.s) { activeBall.userData.targetPos.addScaledVector(forwardVector, -moveSpeed); moved = true; }
            }

            if (moved) isRolling = true;

            for (let obs of obstacles) {
                let dx = activeBall.userData.targetPos.x - obs.x; let dz = activeBall.userData.targetPos.z - obs.z;
                let distToObs = Math.sqrt(dx * dx + dz * dz); let minDist = obs.radius + activeBall.scale.x;
                if (distToObs < minDist) {
                    let overlap = minDist - distToObs; activeBall.userData.targetPos.x += (dx / distToObs) * overlap; activeBall.userData.targetPos.z += (dz / distToObs) * overlap;
                    if (activeBall.userData.level > 1) {
                        thumpSound.currentTime = 0; thumpSound.play().catch(e=>{});
                        props.forEach(prop => {
                            if (prop.userData.attachedTo === activeBall) {
                                scene.attach(prop); prop.userData.attachedTo = null;
                                prop.userData.targetPos.set(activeBall.position.x + (Math.random() * 4 - 2), 0.1, activeBall.position.z + (Math.random() * 4 - 2));
                                broadcastSync(prop, true);
                            }
                        });
                        snowballs.forEach(sb => { if (sb.userData.stackedOn === activeBall) { sb.userData.isStacked = false; sb.userData.stackedOn = null; broadcastSync(sb, true); } });
                        
                        let previousLevel = activeBall.userData.level; activeBall.userData.level = 1; updateBallAppearance(activeBall); activeBall.userData.rollDistance = 0; 
                        broadcastSync(activeBall, true);
                        for(let p = 0; p < Math.min(4, Math.floor(previousLevel / 2)); p++) spawnChunk(activeBall.position.x - (dx / distToObs) * 2 + (Math.random() - 0.5) * 4, activeBall.position.z - (dz / distToObs) * 2 + (Math.random() - 0.5) * 4);
                        // The newest ball is the one you steer, so move yours back to the end
                        snowballs.push(snowballs.splice(snowballs.indexOf(activeBall), 1)[0]);
                    }
                }
            }

            if (moved) {
                let distMoved = Math.sqrt(Math.pow(activeBall.userData.targetPos.x - activeBall.position.x, 2) + Math.pow(activeBall.userData.targetPos.z - activeBall.position.z, 2));
                activeBall.userData.rollDistance += distMoved;
                activeBall.userData.visualMesh.rotation.z -= (activeBall.userData.targetPos.x - activeBall.position.x) * 0.5;
                activeBall.userData.visualMesh.rotation.x += (activeBall.userData.targetPos.z - activeBall.position.z) * 0.5;

                if (activeBall.position.distanceTo(activeBall.userData.lastTrailPos) > 0.1 && floor.visible) { carveSnow(activeBall.position, activeBall.scale.x); activeBall.userData.lastTrailPos.copy(activeBall.position); }
                if (activeBall.userData.rollDistance > 2.0) { activeBall.userData.level += 1; activeBall.userData.rollDistance = 0; updateBallAppearance(activeBall); }

                for (let i = snowballs.length - 1; i >= 0; i--) {
                    let targetBall = snowballs[i];
                    if (targetBall !== activeBall && targetBall !== draggedItem && !targetBall.userData.isStacked) {
                        if (currentRoomId && targetBall.userData.owner !== socket.id && targetBall.userData.owner !== 'local') continue;

                        if (activeBall.position.distanceTo(targetBall.position) < activeBall.scale.x + targetBall.scale.x) {
                            activeBall.userData.level += targetBall.userData.level; updateBallAppearance(activeBall);
                            unstackFrom(targetBall);
                            props.forEach(prop => {
                                if (prop.userData.attachedTo === targetBall) {
                                    scene.attach(prop); prop.userData.attachedTo = null; prop.userData.targetPos.set(targetBall.position.x, targetBall.position.y + 0.1, targetBall.position.z); broadcastSync(prop, true);
                                }
                            });
                            scene.remove(targetBall); targetBall.userData.visualMesh.geometry.dispose(); targetBall.userData.visualMesh.material.dispose();
                            snowballs.splice(i, 1);
                            if (currentRoomId) socket.emit('remove_ball', { roomId: currentRoomId, id: targetBall.userData.id });
                        }
                    }
                }
                broadcastSync(activeBall);
            }
        }
    }

    if (isRolling) { if (crunchSound.paused) crunchSound.play().catch(e=>{}); } else { if (!crunchSound.paused) crunchSound.pause(); }

    snowballs.forEach(ballGroup => {
        ballGroup.userData.scarf.visible = ballGroup.userData.isStacked;
        const currentScale = ballGroup.scale.x; const targetScale = ballGroup.userData.targetScale;
        const newScale = currentScale + (targetScale - currentScale) * 0.1; 
        ballGroup.scale.set(newScale, newScale, newScale);

        if (ballGroup.userData.nameTag) {
            ballGroup.userData.nameTag.visible = !ballGroup.userData.isStacked;
            ballGroup.userData.nameTag.position.y = 1.0 + (newScale * 0.8);
        }

        if (ballGroup.userData.isStacked) {
            let support = ballGroup.userData.stackedOn;
            if (support && snowballs.includes(support)) {
                ballGroup.userData.targetPos.x = support.position.x; ballGroup.userData.targetPos.z = support.position.z;
                ballGroup.userData.targetPos.y = support.position.y + (support.scale.x * 0.85) + (newScale * 0.65);
            }
        } else if (ballGroup !== draggedItem) { 
            let groundHeight = 0; 
            ballGroup.userData.targetPos.y = groundHeight + (newScale * 0.6); 
        }
        
        ballGroup.position.lerp(ballGroup.userData.targetPos, 0.15); 
    });

    // Stacked balls ride rigidly on their base, so the head never trails behind while rolling
    snowballs.forEach(head => {
        const base = head.userData.isStacked && head.userData.stackedOn;
        if (!base || !snowballs.includes(base) || head === draggedItem) return;
        head.position.x = base.position.x;
        head.position.z = base.position.z;
        // seat the scarf exactly where the two balls meet
        const r = head.scale.x, R = base.scale.x, d = head.position.y - base.position.y;
        const drop = Math.min(0.9, Math.max(0, (r * r + d * d - R * R) / (2 * d * r)));
        const fit = (Math.sqrt(1 - drop * drop) + 0.05) / 0.74;
        head.userData.scarf.scale.setScalar(fit);
        head.userData.scarf.position.y = 0.68 * fit - drop;
        // name tag sits above the head, not across its face
        const top = head.position.y + head.scale.x - base.position.y;
        base.userData.nameTag.position.y = top / base.scale.x + 0.5;
    });

    props.forEach(prop => {
        if (!prop.userData.attachedTo && prop !== draggedItem) prop.position.lerp(prop.userData.targetPos, 0.15);
        else if (prop === draggedItem) prop.position.lerp(prop.userData.targetPos, 0.3);
    });
    lobbyFX = lobbyFX || SnowGFX.effects(renderer, scene, camera, sunGroup, 4);
    lobbyFX.render();
}
animate();


// ==========================================
// 7. RACE MAP WRAPPER (SPA ARCHITECTURE)
// ==========================================
function initThreeJSRaceMap(totalLaps = 3) {
    console.log(`🏁 INITIALIZING RACE MAP FOR ${totalLaps} LAPS...`);
    
    // 🚨 GAME STATE VARIABLES FOR LAPS
    let currentLap = 1;
    let hasCrossedHalfway = false;
    let raceFinished = false;

    // 🚨 DYNAMIC UI: Create Speedometer
    const speedo = document.createElement('div');
    speedo.id = 'speedometer';
    speedo.style.position = 'absolute';
    speedo.style.bottom = '40px';
    speedo.style.right = '40px';
    speedo.style.color = '#ffffff';
    speedo.style.fontFamily = 'monospace, sans-serif';
    speedo.style.fontSize = '36px';
    speedo.style.fontWeight = 'bold';
    speedo.style.textShadow = '2px 2px 0 #000, -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000';
    speedo.style.zIndex = '1000';
    speedo.style.display = 'none'; 
    document.body.appendChild(speedo);

    // 🚨 DYNAMIC UI: Create Lap Counter
    const lapCounter = document.createElement('div');
    lapCounter.id = 'lap-counter';
    lapCounter.style.position = 'absolute';
    lapCounter.style.top = '20px';
    lapCounter.style.left = '50%';
    lapCounter.style.transform = 'translateX(-50%)';
    lapCounter.style.color = '#ffffff';
    lapCounter.style.fontFamily = 'monospace, sans-serif';
    lapCounter.style.fontSize = '40px';
    lapCounter.style.fontWeight = 'bold';
    lapCounter.style.whiteSpace = 'nowrap';
    lapCounter.style.textShadow = '2px 2px 0 #000, -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000';
    lapCounter.style.zIndex = '1000';
    lapCounter.style.display = 'none'; 
    lapCounter.innerText = `LAP ${currentLap} / ${totalLaps}`;
    document.body.appendChild(lapCounter);

    // ==========================================
    // SCENE, CAMERA, RENDERER
    // ==========================================
    const raceScene = new THREE.Scene();
    const skyColor = 0x90bce8; 
    raceScene.background = new THREE.Color(skyColor);
    raceScene.fog = new THREE.FogExp2(skyColor, 0.0012); 

    const raceCamera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 5000);

    const raceRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    raceRenderer.setSize(window.innerWidth, window.innerHeight);
    raceRenderer.shadowMap.enabled = true;
    raceRenderer.shadowMap.type = THREE.PCFSoftShadowMap;
    document.body.appendChild(raceRenderer.domElement);

    // ==========================================
    // LIGHTING 
    // ==========================================
    const ambientLight = new THREE.HemisphereLight(0xdcebff, 0x8a97b0, 0.7);
    raceScene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 0.85);
    dirLight.position.set(200, 300, -200);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 2048; 
    dirLight.shadow.mapSize.height = 2048; 
    dirLight.shadow.camera.left = -800;
    dirLight.shadow.camera.right = 800;
    dirLight.shadow.camera.top = 800;
    dirLight.shadow.camera.bottom = -800;
    raceScene.add(dirLight);

    const sunMesh = new THREE.Mesh(
        new THREE.SphereGeometry(25, 32, 32), 
        new THREE.MeshBasicMaterial({ color: 0xfff4d1, fog: false })
    );
    sunMesh.position.set(-260, 380, -1400);
    raceScene.add(sunMesh);

    // ==========================================
    // TERRAIN
    // ==========================================
    const groundGeo = new THREE.PlaneGeometry(4000, 4000, 100, 100);
    const positions = groundGeo.attributes.position;
    for (let i = 0; i < positions.count; i++) {
        positions.setZ(i, (Math.random() * 2.5)); 
    }
    groundGeo.computeVertexNormals(); 

    const groundMat = SnowGFX.snowMaterial(220, 220, 0.7);
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    raceScene.add(ground);

    // ==========================================
    // THE ULTIMATE RACING CIRCUIT
    // ==========================================
    const trackWidth = 40; 
    const baseHeight = 6; 
    
    const curvePoints = [
        new THREE.Vector3(0, baseHeight, 400),
        new THREE.Vector3(0, baseHeight, 0),          
        new THREE.Vector3(0, baseHeight, -400),
        new THREE.Vector3(0, baseHeight + 25, -700),
        new THREE.Vector3(0, baseHeight + 50, -1000), 
        new THREE.Vector3(100, baseHeight + 45, -1300),
        new THREE.Vector3(400, baseHeight + 30, -1500),
        new THREE.Vector3(700, baseHeight + 15, -1200),
        new THREE.Vector3(400, baseHeight, -1000),
        new THREE.Vector3(0, baseHeight, -1000),      
        new THREE.Vector3(-400, baseHeight, -1000),
        new THREE.Vector3(-800, baseHeight, -800),    
        new THREE.Vector3(-400, baseHeight, -500),    
        new THREE.Vector3(-800, baseHeight, -200),    
        new THREE.Vector3(-400, baseHeight, 100),     
        new THREE.Vector3(-800, baseHeight, 400),     
        new THREE.Vector3(-1000, baseHeight, 700),    
        new THREE.Vector3(-1100, baseHeight, 1000),   
        new THREE.Vector3(-700, baseHeight + 5, 1250), 
        new THREE.Vector3(-200, baseHeight + 15, 1200), 
        new THREE.Vector3(300, baseHeight + 55, 1150), 
        new THREE.Vector3(700, baseHeight + 100, 1100),
        new THREE.Vector3(1050, baseHeight + 85, 600), 
        new THREE.Vector3(600, baseHeight + 70, 150),
        new THREE.Vector3(150, baseHeight + 55, 600),
        new THREE.Vector3(600, baseHeight + 40, 900),
        new THREE.Vector3(900, baseHeight + 25, 600),
        new THREE.Vector3(600, baseHeight + 10, 300),  
        new THREE.Vector3(500, baseHeight, 500),      
        new THREE.Vector3(250, baseHeight, 750),      
        new THREE.Vector3(0, baseHeight, 800)         
    ];
    
    const trackCurve = new THREE.CatmullRomCurve3(curvePoints, true, 'centripetal', 0.5);
    
    const segments = 1200; 
    const trackGeo = new THREE.BufferGeometry();
    const vertices = [];
    const indices = [];
    
    for(let i=0; i<=segments; i++) {
        const u = i / segments;
        const pt = trackCurve.getPointAt(u);
        const tangent = trackCurve.getTangentAt(u).normalize();
        
        const up = new THREE.Vector3(0, 1, 0);
        const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
        
        const lt = pt.clone().addScaledVector(right, trackWidth / 2);
        const rt = pt.clone().addScaledVector(right, -trackWidth / 2);
        const lb = lt.clone(); lb.y -= 2.5; 
        const rb = rt.clone(); rb.y -= 2.5;
        
        vertices.push(lt.x, lt.y, lt.z);
        vertices.push(rt.x, rt.y, rt.z);
        vertices.push(lb.x, lb.y, lb.z);
        vertices.push(rb.x, rb.y, rb.z);
    }

    for(let i=0; i<segments; i++) {
        const v = i * 4;
        const lt = v, rt = v+1, lb = v+2, rb = v+3;
        const nlt = v+4, nrt = v+5, nlb = v+6, nrb = v+7;
        
        indices.push(lt, nlt, rt);
        indices.push(rt, nlt, nrt);
        indices.push(lb, rb, nrb);
        indices.push(lb, nrb, nlb);
        indices.push(lb, lt, nlt);
        indices.push(lb, nlt, nlb);
        indices.push(rt, rb, nrb);
        indices.push(rt, nrb, nrt);
    }

    trackGeo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    trackGeo.setIndex(indices);
    trackGeo.computeVertexNormals();
    
    const trackMat = new THREE.MeshStandardMaterial({ 
        color: 0xddeeff, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.95
    });
    const track = new THREE.Mesh(trackGeo, trackMat);
    track.receiveShadow = true;
    track.castShadow = true;
    raceScene.add(track);

    const pillarGeo = new THREE.CylinderGeometry(2.5, 2.5, 1); 
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.9 });
    for(let i = 0; i <= segments; i += 20) { 
        const u = i / segments;
        const pt = trackCurve.getPointAt(u);
        if (pt.y > baseHeight + 5) {
            const height = pt.y - 2.5; 
            const pillar = new THREE.Mesh(pillarGeo, concreteMat);
            pillar.scale.y = height;
            pillar.position.set(pt.x, height / 2, pt.z);
            pillar.castShadow = true;
            pillar.receiveShadow = true;
            raceScene.add(pillar);
        }
    }

    // ==========================================
    // SMART SAFETY RAILINGS & INVISIBLE WALLS 
    // ==========================================
    const railMatWhite = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2, metalness: 0.1 });
    const railMatRed = new THREE.MeshStandardMaterial({ color: 0xcc0000, roughness: 0.2, metalness: 0.1 });
    
    const leftRailPoints = [];
    const rightRailPoints = [];
    let railColorToggle = 0;
    
    for(let i = 0; i <= segments; i++) {
        const u = i / segments;
        const pt = trackCurve.getPointAt(u);
        const tangent = trackCurve.getTangentAt(u).normalize();
        const up = new THREE.Vector3(0, 1, 0);
        const right = new THREE.Vector3().crossVectors(tangent, up).normalize();

        const topL = pt.clone().addScaledVector(right, (trackWidth / 2) - 1.5);
        topL.y += 3.5;
        const topR = pt.clone().addScaledVector(right, -(trackWidth / 2) + 1.5);
        topR.y += 3.5;

        leftRailPoints.push(topL);
        rightRailPoints.push(topR);

        if (i % 8 === 0) {
            const postMat = (railColorToggle % 2 === 0) ? railMatWhite : railMatRed;
            railColorToggle++;

            const baseL = pt.clone().addScaledVector(right, (trackWidth / 2) - 0.2);
            const baseR = pt.clone().addScaledVector(right, -(trackWidth / 2) + 0.2);

            const distL = baseL.distanceTo(topL);
            const postGeoL = new THREE.CylinderGeometry(0.3, 0.3, distL, 6);
            const postL = new THREE.Mesh(postGeoL, postMat);
            postL.position.copy(baseL).add(topL).multiplyScalar(0.5); 
            postL.lookAt(topL); 
            postL.rotateX(Math.PI / 2); 
            postL.castShadow = true;
            raceScene.add(postL);

            const distR = baseR.distanceTo(topR);
            const postGeoR = new THREE.CylinderGeometry(0.3, 0.3, distR, 6);
            const postR = new THREE.Mesh(postGeoR, postMat);
            postR.position.copy(baseR).add(topR).multiplyScalar(0.5);
            postR.lookAt(topR);
            postR.rotateX(Math.PI / 2);
            postR.castShadow = true;
            raceScene.add(postR);
        }
    }

    const leftCurve = new THREE.CatmullRomCurve3(leftRailPoints, true);
    const rightCurve = new THREE.CatmullRomCurve3(rightRailPoints, true);

    const leftVisualTube = new THREE.Mesh(new THREE.TubeGeometry(leftCurve, segments, 0.6, 6, true), railMatWhite);
    leftVisualTube.castShadow = true;
    raceScene.add(leftVisualTube);
    
    const rightVisualTube = new THREE.Mesh(new THREE.TubeGeometry(rightCurve, segments, 0.6, 6, true), railMatWhite);
    rightVisualTube.castShadow = true;
    raceScene.add(rightVisualTube);

    // ==========================================
    // HOLOGRAPHIC CHECKPOINTS
    // ==========================================
    const interactiveItems = [];
    
    const textureLoader = new THREE.TextureLoader();
    const logoTexture = textureLoader.load('image_62a77e.png'); 
    
    const cpRingGeo = new THREE.TorusGeometry(18, 1.5, 16, 64);
    const cpRingMat = new THREE.MeshStandardMaterial({ 
        color: 0xffaa00, 
        emissive: 0xffaa00, 
        emissiveIntensity: 0.5,
        transparent: true,
        opacity: 0.5
    });

    const cpLogoGeo = new THREE.CircleGeometry(8, 32);
    const cpLogoMat = new THREE.MeshBasicMaterial({
        map: logoTexture,
        color: 0xffffff,
        transparent: true,
        opacity: 0.8,
        side: THREE.DoubleSide,
        depthWrite: false
    });

    for (let t = 0.05; t < 0.95; t += 0.08) {
        const pt = trackCurve.getPointAt(t);
        const tangent = trackCurve.getTangentAt(t).normalize();
        
        const cpGroup = new THREE.Group();
        
        const ring = new THREE.Mesh(cpRingGeo, cpRingMat);
        const logo = new THREE.Mesh(cpLogoGeo, cpLogoMat);
        
        cpGroup.add(ring);
        cpGroup.add(logo);

        cpGroup.position.copy(pt);
        const baseY = pt.y + 18; 
        cpGroup.position.y = baseY;
        
        const lookPos = pt.clone().add(tangent);
        lookPos.y = baseY;
        cpGroup.lookAt(lookPos);
        
        cpGroup.userData = { baseY: baseY };
        
        raceScene.add(cpGroup);
        interactiveItems.push(cpGroup);
    }

    function createFlag(pos, angleOffset) {
        const flagGroup = new THREE.Group();
        
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 15), new THREE.MeshStandardMaterial({color: 0x333333}));
        pole.position.y = 7.5;
        pole.castShadow = true;
        flagGroup.add(pole);

        const flagColor = Math.random() > 0.5 ? 0xffcc00 : 0xff6600;
        const banner = new THREE.Mesh(new THREE.BoxGeometry(6, 4, 0.2), new THREE.MeshStandardMaterial({color: flagColor}));
        banner.position.set(3, 12, 0); 
        banner.castShadow = true;
        flagGroup.add(banner);

        flagGroup.position.copy(pos);
        flagGroup.rotation.y = angleOffset;
        raceScene.add(flagGroup);
    }

    for(let i = 0; i <= segments; i += 25) {
        const u = i / segments;
        const pt = trackCurve.getPointAt(u);
        if (pt.y < baseHeight + 1) { 
            const tangent = trackCurve.getTangentAt(u).normalize();
            const up = new THREE.Vector3(0, 1, 0);
            const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
            
            if (Math.random() > 0.3) {
                const leftPos = pt.clone().addScaledVector(right, (trackWidth / 2) + 5);
                leftPos.y = 0; 
                createFlag(leftPos, Math.atan2(tangent.x, tangent.z));
            }
            if (Math.random() > 0.3) {
                const rightPos = pt.clone().addScaledVector(right, -(trackWidth / 2) - 5);
                rightPos.y = 0;
                createFlag(rightPos, Math.atan2(-tangent.x, -tangent.z));
            }
        }
    }

    // ==========================================
    // START LINE (Green Slab) & ARCH 
    // ==========================================
    const startLineGeo = new THREE.BoxGeometry(trackWidth + 0.4, 2.8, 5);
    const startLineMat = new THREE.MeshStandardMaterial({ color: 0x4caf50 }); 
    const startLine = new THREE.Mesh(startLineGeo, startLineMat);
    startLine.position.set(0, baseHeight, 0); // This places it precisely at Z = 0, X = 0
    startLine.receiveShadow = true;
    raceScene.add(startLine);

    const archGroup = new THREE.Group();
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x888888, metalness: 0.7, roughness: 0.3 });
    
    const leftPillar = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 45), metalMat);
    leftPillar.position.set(-trackWidth/2 - 2, 22.5 + baseHeight, 0);
    leftPillar.castShadow = true;
    
    const rightPillar = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 45), metalMat);
    rightPillar.position.set(trackWidth/2 + 2, 22.5 + baseHeight, 0);
    rightPillar.castShadow = true;
    
    const boardGeo = new THREE.BoxGeometry(trackWidth + 10, 6, 2.5);
    const boardMat = new THREE.MeshStandardMaterial({ color: 0xffaa00, roughness: 0.4 });
    const board = new THREE.Mesh(boardGeo, boardMat);
    board.position.set(0, 42 + baseHeight, 0);
    board.castShadow = true;

    archGroup.add(leftPillar, rightPillar, board);

    const lightBox = new THREE.Mesh(new THREE.BoxGeometry(12, 3, 2), new THREE.MeshStandardMaterial({ color: 0x222222 }));
    lightBox.position.set(0, 37 + baseHeight, 0.2); 
    archGroup.add(lightBox);

    const lights = [];
    const lightGeo = new THREE.CylinderGeometry(1, 1, 0.5, 16);
    lightGeo.rotateX(Math.PI / 2);

    for(let i = 0; i < 4; i++) {
        const lightMat = new THREE.MeshStandardMaterial({ color: 0x333333, emissive: 0x000000, emissiveIntensity: 0 });
        const lightBulb = new THREE.Mesh(lightGeo, lightMat);
        lightBulb.position.set(-4.2 + (i * 2.8), 37 + baseHeight, 1.2);
        archGroup.add(lightBulb);
        lights.push(lightBulb);
    }
    raceScene.add(archGroup);

    // ==========================================
    // GRANDSTANDS
    // ==========================================
    function createGrandstand(side, roofColorHex, zOffset) { 
        const standGroup = new THREE.Group();
        const isLeft = side === -1; 
        
        const woodMat = new THREE.MeshStandardMaterial({ color: 0x6e4b33, roughness: 0.9 }); 
        const platformGeo = new THREE.BoxGeometry(20, 1, 70); 
        const platform = new THREE.Mesh(platformGeo, woodMat);
        platform.position.y = 8 + baseHeight; 
        platform.castShadow = true;
        platform.receiveShadow = true;
        standGroup.add(platform);

        const poleGeo = new THREE.CylinderGeometry(0.6, 0.6, 15);
        const polePositions = [ [-8, 4, -30], [8, 4, -30], [-8, 4, 30], [8, 4, 30], [-8, 4, 0], [8, 4, 0] ];
        polePositions.forEach(pos => {
            const pole = new THREE.Mesh(poleGeo, woodMat);
            pole.position.set(...pos);
            pole.castShadow = true;
            standGroup.add(pole);
        });

        const roofMat = new THREE.MeshStandardMaterial({ color: roofColorHex, roughness: 0.6 });
        const roofGeo = new THREE.BoxGeometry(24, 1, 74);
        const roof = new THREE.Mesh(roofGeo, roofMat);
        roof.position.set(0, 22 + baseHeight, 0);
        roof.rotation.z = isLeft ? -0.1 : 0.1; 
        roof.castShadow = true;
        standGroup.add(roof);

        const thinPoleGeo = new THREE.CylinderGeometry(0.3, 0.3, 14);
        const thinPoleMat = new THREE.MeshStandardMaterial({ color: 0x4a3728 });
        const roofPolePositions = [ [-9, 15 + baseHeight, -34], [9, 15 + baseHeight, -34], [-9, 15 + baseHeight, 34], [9, 15 + baseHeight, 34] ];
        roofPolePositions.forEach(pos => {
            const rp = new THREE.Mesh(thinPoleGeo, thinPoleMat);
            rp.position.set(...pos);
            rp.castShadow = true;
            standGroup.add(rp);
        });

        const chairMatRed = new THREE.MeshStandardMaterial({color: 0xaa0000});
        const chairMatBlue = new THREE.MeshStandardMaterial({color: 0x0044aa});
        const snMat = new THREE.MeshStandardMaterial({color: 0xffffff});
        const noseMat = new THREE.MeshStandardMaterial({color: 0xff6600});
        const eyeMat = new THREE.MeshStandardMaterial({color: 0x111111});

        for(let row = 0; row < 2; row++) {
            for(let col = 0; col < 10; col++) {
                const cx = isLeft ? (5 - row * 8) : (-5 + row * 8); 
                const cz = -30 + col * 6.5; 
                const mat = (col % 2 === 0) ? chairMatRed : chairMatBlue;
                
                const chairSeat = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.5, 3.5), mat);
                chairSeat.position.set(cx, 8.75 + baseHeight, cz);
                chairSeat.castShadow = true;
                
                const chairBack = new THREE.Mesh(new THREE.BoxGeometry(0.5, 3.5, 3.5), mat);
                chairBack.position.set(cx + (isLeft ? -1.75 : 1.75), 10 + baseHeight, cz); 
                chairBack.castShadow = true;
                standGroup.add(chairSeat, chairBack);

                const base = new THREE.Mesh(new THREE.SphereGeometry(1.4), snMat); base.position.set(cx, 10 + baseHeight, cz);
                const mid = new THREE.Mesh(new THREE.SphereGeometry(1.1), snMat); mid.position.set(cx, 11.8 + baseHeight, cz);
                const head = new THREE.Mesh(new THREE.SphereGeometry(0.8), snMat); head.position.set(cx, 13.2 + baseHeight, cz);
                
                const nose = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.8), noseMat);
                nose.rotation.z = isLeft ? -Math.PI / 2 : Math.PI / 2;
                nose.position.set(cx + (isLeft ? 0.8 : -0.8), 13.2 + baseHeight, cz); 
                
                const eyeGeo = new THREE.SphereGeometry(0.12);
                const eye1 = new THREE.Mesh(eyeGeo, eyeMat); eye1.position.set(cx + (isLeft ? 0.7 : -0.7), 13.4 + baseHeight, cz + 0.3);
                const eye2 = new THREE.Mesh(eyeGeo, eyeMat); eye2.position.set(cx + (isLeft ? 0.7 : -0.7), 13.4 + baseHeight, cz - 0.3);
                
                standGroup.add(base, mid, head, nose, eye1, eye2);
            }
        }
        standGroup.position.set(side * 48, 0, zOffset); 
        raceScene.add(standGroup);
    }

    createGrandstand(-1, 0xff3333, 80); 
    createGrandstand(-1, 0xff3333, 0); 
    createGrandstand(-1, 0xff3333, -80); 

    createGrandstand(1, 0x3366ff, 80);  
    createGrandstand(1, 0x3366ff, 0); 
    createGrandstand(1, 0x3366ff, -80);

    // Grandstands, posts, flags and pillars never move: draw each colour once
    SnowGFX.mergeStatic(raceScene, new Set([track, ground, sunMesh, ...lights, ...interactiveItems]));

    // ==========================================
    // MULTIPLAYER SETUP & PLAYER CONTROLS (SPA)
    // ==========================================
    
    function cloneSnowmanForRace(ownerId) {
        const container = new THREE.Group();
        const rollingBase = new THREE.Group(); 
        const staticParts = new THREE.Group(); 
        container.add(rollingBase);
        container.add(staticParts);

        const worth = b => getSnowmanParts(b).length * 1000 + b.userData.level;
        let baseBall = snowballs.filter(b => b.userData.owner === ownerId && !b.userData.isStacked)
            .sort((a, b) => worth(b) - worth(a))[0];
        
        if (!baseBall) {
            const snMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true });
            const fallbackBase = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 2), snMat);
            fallbackBase.castShadow = true; fallbackBase.receiveShadow = true;
            rollingBase.add(fallbackBase);
            return { container, rollingBase, radius: 1.5 };
        }

        const baseWorldPos = new THREE.Vector3();
        baseBall.getWorldPosition(baseWorldPos);
        const radius = baseBall.scale.x;

        const allParts = getSnowmanParts(baseBall); 

        allParts.forEach(part => {
            if (part.userData.isProp) {
                // Not part.clone(): it copies userData as JSON, and userData.attachedTo loops back to this prop
                let cloneMesh = new THREE.Mesh(part.geometry, part.material);
                let wp = new THREE.Vector3();
                let wq = new THREE.Quaternion();
                let ws = new THREE.Vector3();
                part.matrixWorld.decompose(wp, wq, ws);
                
                cloneMesh.position.copy(wp).sub(baseWorldPos);
                cloneMesh.quaternion.copy(wq);
                cloneMesh.scale.copy(ws);
                cloneMesh.castShadow = true;
                staticParts.add(cloneMesh);
            } else {
                let cloneMesh = part.userData.visualMesh.clone();
                let wp = new THREE.Vector3();
                part.getWorldPosition(wp);
                cloneMesh.position.copy(wp).sub(baseWorldPos);
                cloneMesh.scale.copy(part.scale);
                cloneMesh.castShadow = true;
                cloneMesh.receiveShadow = true;
                
                if (part === baseBall) rollingBase.add(cloneMesh);
                else staticParts.add(cloneMesh);
                if (part.userData.isStacked) {
                    const wrap = new THREE.Group();
                    wrap.add(part.userData.scarf.clone());
                    wrap.position.copy(cloneMesh.position);
                    wrap.scale.copy(part.scale);
                    staticParts.add(wrap);
                }
            }
        });

        return { container, rollingBase, radius };
    }

    let playerObj = null;
    const otherPlayers = {}; 

    function createRaceSnowman(name, ownerId) {
        const group = new THREE.Group();
        
        const reconstructed = cloneSnowmanForRace(ownerId);
        group.add(reconstructed.container);
        
        const canvas = document.createElement('canvas');
        canvas.width = 256; canvas.height = 64;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
        ctx.beginPath(); ctx.roundRect(0, 0, 256, 64, 32); ctx.fill();
        ctx.font = 'bold 32px Arial';
        ctx.fillStyle = 'white';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(name, 128, 32);
        const texture = new THREE.CanvasTexture(canvas);
        const spriteMat = new THREE.SpriteMaterial({ map: texture, depthTest: false });
        const sprite = new THREE.Sprite(spriteMat);
        sprite.scale.set(6, 1.5, 1);
        sprite.position.y = (reconstructed.radius * 2) + 3.0; 
        group.add(sprite);

        raceScene.add(group);
        return { group, container: reconstructed.container, rollingBase: reconstructed.rollingBase, radius: reconstructed.radius };
    }

    const spawnX = isHost ? -5 : 5;
    const myId = socket ? socket.id : 'local';
    playerObj = createRaceSnowman(playerNickname, myId); 
    playerObj.group.position.set(spawnX, baseHeight + 2.5, 15); 

    const onRacerSync = (data) => {
        if (data.id === socket.id || data.type !== 'racer') return;
        
        if (!otherPlayers[data.id]) {
            otherPlayers[data.id] = createRaceSnowman(data.ownerName || "Racer", data.id);
        }
        
        otherPlayers[data.id].group.position.lerp(new THREE.Vector3(data.x, data.y, data.z), 0.3);
        otherPlayers[data.id].group.rotation.set(data.rotX, data.rotY, data.rotZ);
    };

    const onPlayerLeft = (id) => {
        if (otherPlayers[id]) {
            raceScene.remove(otherPlayers[id].group);
            delete otherPlayers[id];
        }
    };

    let winnerBox = null;
    const onRaceWon = (data) => {
        if (winnerBox) return; // only the first finisher wins
        winnerBox = document.createElement('div');
        winnerBox.className = 'glass-panel';
        winnerBox.style.zIndex = '2000';
        winnerBox.style.background = 'rgba(0,0,0,0.7)';
        const title = document.createElement('h2');
        title.textContent = data.id === socket.id ? 'You win!' : `${data.name} wins!`;
        const back = document.createElement('button');
        back.className = 'menu-btn';
        back.textContent = 'Back to Lobby';
        back.addEventListener('click', () => socket.emit('return_to_lobby', { roomId: currentRoomId }));
        winnerBox.append(title, back);
        document.body.appendChild(winnerBox);
    };

    socket.on('sync_object', onRacerSync);
    socket.on('player_left', onPlayerLeft);
    socket.on('race_won', onRaceWon);

    // ==========================================
    // DYNAMIC FOREST
    // ==========================================
    const trackSamples = [];
    for (let t = 0; t <= 1; t += 0.002) trackSamples.push(trackCurve.getPoint(t));
    const raceSpots = [];
    for (let i = 0; i < 6000 && raceSpots.length < 650; i++) {
        // cluster most trees around the circuit, where they can be seen
        const near = trackSamples[Math.floor(Math.random() * trackSamples.length)];
        const x = near.x + (Math.random() - 0.5) * 600, z = near.z + (Math.random() - 0.5) * 600;
        if (trackSamples.some(p => Math.hypot(p.x - x, p.z - z) < 75)) continue;
        raceSpots.push({ x, z, s: 1.8 + Math.random() * 1.8 });
    }
    raceScene.add(SnowGFX.forest(raceSpots, false));

    const snowCount = 2000; 
    const raceSnowGeo = new THREE.BufferGeometry();
    const raceSnowPos = new Float32Array(snowCount * 3);
    for(let i = 0; i < snowCount * 3; i++) {
        raceSnowPos[i] = (Math.random() - 0.5) * 3000; 
    }
    raceSnowGeo.setAttribute('position', new THREE.BufferAttribute(raceSnowPos, 3));
    const raceSnowParticlesMat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.8, transparent: true, opacity: 0.8 });
    const raceSnowParticles = new THREE.Points(raceSnowGeo, raceSnowParticlesMat);
    raceScene.add(raceSnowParticles);

    // ==========================================
    // ANIMATION LOOP & PHYSICS
    // ==========================================
    const raceFX = SnowGFX.effects(raceRenderer, raceScene, raceCamera, sunMesh, 45);
    const clock = new THREE.Clock();
    // the track as 1200 points, used to keep the snowman on the road
    const road = [];
    for (let i = 0; i < segments; i++) {
        const forward = trackCurve.getTangentAt(i / segments).normalize();
        const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
        road.push({ point: trackCurve.getPointAt(i / segments), forward, right });
    }
    let trackIndex = -1;
    let countdownStep = 0;
    let raceFrameCount = 0;

    let currentSpeed = 0;
    const maxSpeed = 3.5;
    const acceleration = 0.04;
    const reverseAcceleration = 0.03;
    const friction = 0.02;

    const countdownDelay = setTimeout(() => {
        const timer = countdownTimer = setInterval(() => {
            if (countdownStep < 3) {
                lights[countdownStep].material.color.setHex(0xff0000);
                lights[countdownStep].material.emissive.setHex(0xff0000);
                lights[countdownStep].material.emissiveIntensity = 2;
            } else if (countdownStep === 3) {
                for(let i = 0; i < 3; i++) {
                    lights[i].material.emissiveIntensity = 0;
                    lights[i].material.color.setHex(0x333333);
                }
                lights[3].material.color.setHex(0x00ff00);
                lights[3].material.emissive.setHex(0x00ff00);
                lights[3].material.emissiveIntensity = 2.5;

                const uiText = document.getElementById('ui-text');
                uiText.style.display = 'block';
                uiText.style.color = '#4caf50';
                
                speedo.style.display = 'block'; 
                lapCounter.style.display = 'block'; 

                clearInterval(timer);
                setTimeout(() => { uiText.style.display = 'none'; }, 2000);
            }
            countdownStep++;
        }, 1000); 
    }, 2000);

    function animateRace() {
        raceAnimationId = requestAnimationFrame(animateRace);
        const time = clock.getElapsedTime();
        raceFrameCount++;

        interactiveItems.forEach((cp, index) => {
            cp.position.y = cp.userData.baseY + Math.sin(time * 2 + index) * 1.5; 
        });

        const positions = raceSnowParticles.geometry.attributes.position.array;
        for(let i = 1; i < snowCount * 3; i += 3) {
            positions[i] -= 0.4; 
            positions[i-1] += Math.sin(time + i) * 0.02; 
            if(positions[i] < baseHeight + 1) positions[i] = 100 + Math.random() * 50; 
        }
        raceSnowParticles.geometry.attributes.position.needsUpdate = true;

        if (playerObj) {
            let rotSpeed = 0.05;
            
            // 🚨 STEERING ALLOWED ALWAYS (Victory laps!)
            if (keys.ArrowLeft || keys.a) { playerObj.group.rotation.y += rotSpeed; }
            if (keys.ArrowRight || keys.d) { playerObj.group.rotation.y -= rotSpeed; }

            let direction = new THREE.Vector3(0, 0, -1).applyQuaternion(playerObj.group.quaternion);

            if (countdownStep >= 4) {
                if (keys.ArrowUp || keys.w) { 
                    currentSpeed += acceleration;
                    if (currentSpeed > maxSpeed) currentSpeed = maxSpeed;
                } else if (keys.ArrowDown || keys.s) { 
                    currentSpeed -= reverseAcceleration;
                    if (currentSpeed < -maxSpeed/2) currentSpeed = -maxSpeed/2;
                } else {
                    if (currentSpeed > 0) {
                        currentSpeed -= friction;
                        if (currentSpeed < 0) currentSpeed = 0;
                    } else if (currentSpeed < 0) {
                        currentSpeed += friction;
                        if (currentSpeed > 0) currentSpeed = 0;
                    }
                }

                // Drive. The rails are handled below by keeping the snowman inside the track.
                if (Math.abs(currentSpeed) > 0.01) {
                    playerObj.group.position.addScaledVector(direction, currentSpeed);
                    playerObj.rollingBase.rotation.x -= currentSpeed * 0.075;
                }

                speedo.innerText = Math.abs(Math.round(currentSpeed * 40)) + " km/h";

                // 🚨 CHECKPOINT / LAP LOGIC (FIXED: NOW CHECKS BOTH X & Z)
                if (!raceFinished) {
                    // Checkpoint is far back on the track so you can't cheat by reversing
                    if (playerObj.group.position.z < -1000) {
                        hasCrossedHalfway = true;
                    }

                    // To count a lap, you must be AT the start line (Z=0) AND inside the track width (X=0)
                    const isAtStartLine = hasCrossedHalfway && 
                                          Math.abs(playerObj.group.position.z) < 20 && 
                                          Math.abs(playerObj.group.position.x) < 50;

                    if (isAtStartLine) {
                        currentLap++;
                        hasCrossedHalfway = false; // Reset for the next lap

                        if (currentLap > totalLaps) {
                            raceFinished = true;
                            lapCounter.innerText = `RACE FINISHED!`;
                            lapCounter.style.color = '#ffd700'; // Make it gold!
                            socket.emit('race_won', { roomId: currentRoomId, id: socket.id, name: playerNickname });
                        } else {
                            lapCounter.innerText = `LAP ${currentLap} / ${totalLaps}`;
                        }
                    }
                }
            } 

            // Stay on the road: look up the nearest piece of track (much cheaper than ray casting)
            const pos = playerObj.group.position;
            let best = trackIndex, bestDist = Infinity;
            const reach = trackIndex < 0 ? road.length / 2 : 12; // search everything only once
            for (let o = -reach; o <= reach; o++) {
                const i = (Math.max(trackIndex, 0) + o + road.length) % road.length;
                const d = road[i].point.distanceToSquared(pos);
                if (d < bestDist) { bestDist = d; best = i; }
            }
            trackIndex = best;
            const { point, forward, right } = road[trackIndex];
            const side = (pos.x - point.x) * right.x + (pos.z - point.z) * right.z;
            const limit = trackWidth / 2 - 3.5 - playerObj.radius;
            if (Math.abs(side) > limit) {
                const push = side - Math.sign(side) * limit;
                pos.x -= right.x * push; pos.z -= right.z * push;
                currentSpeed *= 0.98;
            }
            const along = (pos.x - point.x) * forward.x + (pos.z - point.z) * forward.z;
            const slope = forward.y / Math.hypot(forward.x, forward.z);
            pos.y = point.y + along * slope + playerObj.radius;

            if (Math.abs(currentSpeed) > 0.01 || raceFrameCount % 6 === 0) {
                socket.emit('sync_object', {
                    roomId: currentRoomId, 
                    id: socket.id,
                    type: 'racer', 
                    ownerName: playerNickname, 
                    x: playerObj.group.position.x,
                    y: playerObj.group.position.y,
                    z: playerObj.group.position.z,
                    rotX: playerObj.group.rotation.x,
                    rotY: playerObj.group.rotation.y,
                    rotZ: playerObj.group.rotation.z
                });
            }

            let relativeCameraOffset = new THREE.Vector3(0, 10, 35); 
            let cameraOffset = relativeCameraOffset.applyMatrix4(playerObj.group.matrixWorld);
            raceCamera.position.lerp(cameraOffset, 0.1);
            
            let lookTarget = playerObj.group.position.clone().add(new THREE.Vector3(0, 3, 0));
            raceCamera.lookAt(lookTarget);
        }

        Object.values(otherPlayers).forEach(op => {
            if (!op.lastPos) op.lastPos = op.group.position.clone();
            const dist = op.group.position.distanceTo(op.lastPos);
            if (dist > 0.05) op.rollingBase.rotation.x -= dist * 0.15;
            op.lastPos.copy(op.group.position);
        });

        raceFX.render();
    }
    
    animateRace();

    const onResize = () => {
        raceCamera.aspect = window.innerWidth / window.innerHeight;
        raceCamera.updateProjectionMatrix();
        raceRenderer.setSize(window.innerWidth, window.innerHeight);
        raceFX.resize();
    };
    window.addEventListener('resize', onResize);

    endRace = () => {
        cancelAnimationFrame(raceAnimationId);
        clearTimeout(countdownDelay);
        clearInterval(countdownTimer);
        socket.off('sync_object', onRacerSync);
        socket.off('player_left', onPlayerLeft);
        socket.off('race_won', onRaceWon);
        window.removeEventListener('resize', onResize);
        raceFX.dispose();
        raceRenderer.dispose();
        raceRenderer.forceContextLoss();
        raceRenderer.domElement.remove();
        speedo.remove();
        lapCounter.remove();
        if (winnerBox) winnerBox.remove();
        document.getElementById('ui-text').style.display = 'none';
        document.getElementById('instructions').style.display = 'none';
    };
}