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
let preGameSnapshot = [];   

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
    const roomId = document.getElementById('joinId').value;
    const pass = document.getElementById('joinPass').value;
    currentPassword = pass; 
    if(roomId && pass) socket.emit('join_room', { roomId: roomId, password: pass });
    else alert("Please enter the Room ID and password.");
});

socket.on('room_created', (data) => {
    currentRoomId = data.roomId;
    alert(`Lobby Created! Send this Room ID to your partner: ${data.roomId}`);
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
        if (data.isProp) {
            let parent = data.attachedTo ? snowballs.find(b => b.userData.id === data.attachedTo) : scene;
            if (parent && obj.parent !== parent) {
                parent.add(obj); 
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
            obj.userData.targetScale = data.scale;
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

function restoreSnapshot() {
    snowballs.forEach(b => { scene.remove(b); if(b.userData.visualMesh) b.userData.visualMesh.geometry.dispose(); });
    props.forEach(p => scene.remove(p));
    snowballs = []; props = [];

    preGameSnapshot.forEach(item => {
        if (item.type === 'snowball') {
            let b = spawnChunkLocal(item.x, item.z, item.id, item.owner, item.ownerName);
            b.userData.level = item.level;
            b.position.set(item.x, item.y, item.z);
            b.userData.targetPos.copy(b.position);
            updateBallAppearance(b);
            b.userData._tempStackedOn = item.stackedOn;
            b.userData.isStacked = item.isStacked;
        } else if (item.type === 'prop') {
            let p = createProp(item.propType, item.x, item.z, item.id);
            p.position.set(item.x, item.y, item.z);
            p.userData.targetPos.copy(p.position);
            p.rotation.set(item.rotX, item.rotY, item.rotZ);
            p.userData._tempAttachedTo = item.attachedTo;
        }
    });

    snowballs.forEach(b => {
        if (b.userData._tempStackedOn) {
            b.userData.stackedOn = snowballs.find(s => s.userData.id === b.userData._tempStackedOn);
        }
        delete b.userData._tempStackedOn;
    });
    props.forEach(p => {
        if (p.userData._tempAttachedTo) {
            let parent = snowballs.find(s => s.userData.id === p.userData._tempAttachedTo);
            if (parent) {
                parent.add(p);
                p.userData.attachedTo = parent;
            }
        }
        delete p.userData._tempAttachedTo;
    });

    if (isHost) {
        setTimeout(() => {
            snowballs.forEach(b => broadcastSync(b, true));
            props.forEach(p => broadcastSync(p, true));
        }, 500);
    }
}

function executeLobbyReset() {
    if (currentGameMode === 'lobby') return; 
    const overlays = document.querySelectorAll('#win-overlay');
    overlays.forEach(overlay => overlay.remove()); 
    currentGameMode = 'lobby';
    const hc = document.getElementById('host-controls');
    if (hc) hc.style.display = isHost ? 'block' : 'none';
    
    camera.position.set(0, 3, 8); 
    camera.rotation.set(0, 0, 0); 
    floor.visible = true;

    buildLobbyEnvironment(); 
    restoreSnapshot();       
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
                socket.emit('start_game', { roomId: currentRoomId, mode: game });
                gameSelector.style.display = 'none';
                document.getElementById('host-controls').style.display = 'none'; 
            }
        });
    }
});

// 🚨 SPA TRANSPORT LOGIC 
socket.on('start_game', (data) => {
    document.getElementById('host-controls').style.display = 'none';

    if (data.mode === 'race') {
        currentGameMode = 'race';
        document.querySelectorAll('.ui-screen').forEach(el => el.style.display = 'none');
        cancelAnimationFrame(lobbyAnimationId);
        
        const oldCanvas = document.querySelector('canvas');
        if (oldCanvas) oldCanvas.remove();
        
        document.getElementById('instructions').style.display = 'block';
        initThreeJSRaceMap(data.laps || 3); 
        return;
    }
});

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

const ambientLight = new THREE.AmbientLight(0xabc4d9, 0.5); 
scene.add(ambientLight);

const sunGroup = new THREE.Group();
const sunMesh = new THREE.Mesh(new THREE.SphereGeometry(3, 32, 32), new THREE.MeshBasicMaterial({ color: 0xffffee }));
sunGroup.add(sunMesh);
const glowMesh = new THREE.Mesh(
    new THREE.SphereGeometry(4.5, 32, 32),
    new THREE.MeshBasicMaterial({ color: 0xffaa44, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending })
);
sunGroup.add(glowMesh);
sunGroup.position.set(-20, 40, 50); 
scene.add(sunGroup);

const directionalLight = new THREE.DirectionalLight(0xffffff, 0.7); 
directionalLight.position.copy(sunGroup.position); 
directionalLight.castShadow = true; 
directionalLight.shadow.camera.left = -1000; directionalLight.shadow.camera.right = 1000;
directionalLight.shadow.camera.top = 1000; directionalLight.shadow.camera.bottom = -1000;
directionalLight.shadow.mapSize.width = 4096; directionalLight.shadow.mapSize.height = 4096;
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
const floorMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true });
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
    const positions = floorGeometry.attributes.position; let modified = false; const healRate = 0.001; 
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
        const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6e4b33, flatShading: true });
        const foliageMat = new THREE.MeshStandardMaterial({ color: 0x6b8c42, flatShading: true });
        const snowMat = new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true });

        // Trunk
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.5, 2.5, 5), trunkMat);
        trunk.position.y = 1.25; trunk.castShadow = true; group.add(trunk);

        // Layer 1 (Bottom)
        const baseFoliage = new THREE.Mesh(new THREE.ConeGeometry(2, 2.5, 5), foliageMat);
        baseFoliage.position.y = 3.5; baseFoliage.castShadow = true; group.add(baseFoliage);
        const baseSnow = new THREE.Mesh(new THREE.ConeGeometry(2.1, 0.8, 5), snowMat);
        baseSnow.position.y = 4.4; baseSnow.castShadow = true; group.add(baseSnow);

        // Layer 2 (Middle)
        const midFoliage = new THREE.Mesh(new THREE.ConeGeometry(1.5, 2, 5), foliageMat);
        midFoliage.position.y = 5.0; midFoliage.rotation.y = Math.PI / 4; midFoliage.castShadow = true; group.add(midFoliage);
        const midSnow = new THREE.Mesh(new THREE.ConeGeometry(1.6, 0.6, 5), snowMat);
        midSnow.position.y = 5.7; midSnow.rotation.y = Math.PI / 4; midSnow.castShadow = true; group.add(midSnow);

        // Layer 3 (Top)
        const topFoliage = new THREE.Mesh(new THREE.ConeGeometry(1, 1.5, 5), foliageMat);
        topFoliage.position.y = 6.2; topFoliage.castShadow = true; group.add(topFoliage);
        const topSnow = new THREE.Mesh(new THREE.ConeGeometry(1.1, 0.5, 5), snowMat);
        topSnow.position.y = 6.7; topSnow.castShadow = true; group.add(topSnow);

        [baseFoliage, midFoliage, topFoliage].forEach(f => {
            f.userData = { originalRotX: f.rotation.x, originalRotZ: f.rotation.z, windOffset: sRandom() * Math.PI * 2 };
            animatableLeaves.push(f);
        });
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
    sunMesh.material.color.setHex(0xffffee); 
    glowMesh.material.color.setHex(0xffaa44);
    sunGroup.position.set(-20, 40, 50);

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
    }
    mesh.position.set(x, 0.1, z); mesh.castShadow = true;
    mesh.userData = { id: givenId || 'prop_' + Math.random().toString(36).substr(2,9), isProp: true, type: type, attachedTo: null, targetPos: new THREE.Vector3(x, 0.1, z) };
    scene.add(mesh); props.push(mesh); return mesh;
}
createProp('carrot', 2, 2); createProp('coal', 2.5, 2.5); createProp('coal', 2.8, 2.2);
createProp('coal', 3.1, 2.6); createProp('coal', 3.4, 2.4); 
createProp('stick', -3, 1); createProp('stick', -3.5, 1.5);
createProp('stick', 4, -2); createProp('carrot', -2, -4);

function updateBallAppearance(group) {
    let level = group.userData.level;
    group.userData.targetScale = Math.min(0.3 + (level * 0.15), 1.5); 
    const mesh = group.userData.visualMesh; mesh.geometry.dispose(); 
    if (level < 3) mesh.geometry = new THREE.IcosahedronGeometry(1, 0); 
    else if (level < 6) mesh.geometry = new THREE.IcosahedronGeometry(1, 1); 
    else if (level < 10) mesh.geometry = new THREE.IcosahedronGeometry(1, 2); 
    else { mesh.geometry = new THREE.SphereGeometry(1, 32, 32); mesh.material.flatShading = false; }
    mesh.material.needsUpdate = true;
}

function spawnChunkLocal(x, z, givenId = null, givenOwner = null, givenOwnerName = null) {
    const group = new THREE.Group(); 
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, flatShading: true });
    const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 0), mat); 
    mesh.userData.isSnowballMesh = true; mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh);
    
    const ownerId = givenOwner || (socket ? socket.id : 'local');
    
    let finalOwnerName = givenOwnerName; 
    if (!finalOwnerName) {
        finalOwnerName = (ownerId === 'local' || ownerId === socket.id) ? playerNickname : 'Partner';
    }
    
    const nameTag = createNameTag(finalOwnerName);
    nameTag.position.y = 1.5;
    group.add(nameTag);

    group.userData = { 
        id: givenId || ('ball_' + Math.random().toString(36).substr(2, 9)),
        owner: ownerId, 
        ownerName: finalOwnerName, 
        nameTag: nameTag,
        level: 1, targetScale: 0.45, rollDistance: 0, isStacked: false, stackedOn: null,
        targetPos: new THREE.Vector3(x, 0, z), lastTrailPos: new THREE.Vector3(x, 0, z), visualMesh: mesh 
    }; 
    group.scale.set(0.01, 0.01, 0.01); group.position.set(x, 0, z);
    scene.add(group); snowballs.push(group); updateBallAppearance(group); 
    return group;
}

function spawnChunk(x, z) {
    let newBall = spawnChunkLocal(x, z);
    broadcastSync(newBall, true);
}

const keys = { ArrowLeft: false, ArrowRight: false, ArrowUp: false, ArrowDown: false, w: false, a: false, s: false, d: false };
window.addEventListener('keydown', (e) => { if (keys.hasOwnProperty(e.key || e.code)) keys[e.key || e.code] = true; });
window.addEventListener('keyup', (e) => { if (keys.hasOwnProperty(e.key || e.code)) keys[e.key || e.code] = false; });

// ==========================================
// 5. INTERACTION (Drag, Drop, Decorate)
// ==========================================
window.addEventListener('pointerdown', (event) => {
    if (!isInGame || currentGameMode === 'race' || currentGameMode === 'race_countdown') return; 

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
            const ballIntersects = raycaster.intersectObjects(snowballs, true);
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
            const ballIntersects = raycaster.intersectObjects(snowballs, true);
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
                if (targetBall !== draggedItem) {
                    let dist = draggedItem.position.distanceTo(targetBall.position);
                    if (dist < draggedItem.scale.x + targetBall.scale.x) {
                        if (currentRoomId && targetBall.userData.owner !== socket.id && targetBall.userData.owner !== 'local') continue;

                        let heightDiff = draggedItem.position.y - targetBall.position.y;
                        if (heightDiff > targetBall.scale.x * 0.5 && draggedItem.userData.level <= targetBall.userData.level) {
                            draggedItem.userData.isStacked = true; draggedItem.userData.stackedOn = targetBall; 
                            draggedItem.userData.targetPos.x = targetBall.position.x; draggedItem.userData.targetPos.z = targetBall.position.z;
                            draggedItem.userData.targetPos.y = targetBall.position.y + (targetBall.scale.x * 0.65) + (draggedItem.userData.targetScale * 0.65);
                            interactionComplete = true; thumpSound.currentTime = 0; thumpSound.play().catch(e=>{}); break;
                        } else {
                            targetBall.userData.level += draggedItem.userData.level; updateBallAppearance(targetBall);
                            props.forEach(prop => {
                                if (prop.userData.attachedTo === draggedItem) {
                                    scene.attach(prop); prop.userData.attachedTo = null; prop.userData.targetPos.set(targetBall.position.x, 0.1, targetBall.position.z); broadcastSync(prop, true);
                                }
                            });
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
    
    if (frameCounter % 4 === 0) healSnow();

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
                                prop.userData.targetPos.set(activeBall.position.x + (Math.random() * 4 - 2), activeBall.position.y + 0.1, activeBall.position.z + (Math.random() * 4 - 2));
                                broadcastSync(prop, true);
                            }
                        });
                        snowballs.forEach(sb => { if (sb.userData.stackedOn === activeBall) { sb.userData.isStacked = false; sb.userData.stackedOn = null; broadcastSync(sb, true); } });
                        
                        let previousLevel = activeBall.userData.level; activeBall.userData.level = 1; updateBallAppearance(activeBall); activeBall.userData.rollDistance = 0; 
                        broadcastSync(activeBall, true);
                        for(let p = 0; p < Math.min(4, Math.floor(previousLevel / 2)); p++) spawnChunk(activeBall.position.x - (dx / distToObs) * 2 + (Math.random() - 0.5) * 4, activeBall.position.z - (dz / distToObs) * 2 + (Math.random() - 0.5) * 4);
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
                            activeBall.userData.level += targetBall.userData.level; updateBallAppearance(targetBall);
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
                let dist2D = Math.hypot(ballGroup.position.x - support.position.x, ballGroup.position.z - support.position.z);
                if (dist2D > support.scale.x * 0.9 && ballGroup.userData.owner === socket.id && currentGameMode !== 'race' && currentGameMode !== 'race_countdown') { 
                    ballGroup.userData.isStacked = false; ballGroup.userData.stackedOn = null; broadcastSync(ballGroup, true);
                } else { 
                    ballGroup.userData.targetPos.x = support.position.x; ballGroup.userData.targetPos.z = support.position.z; 
                    ballGroup.userData.targetPos.y = support.position.y + (support.scale.x * 0.65) + (newScale * 0.65);
                }
            }
        } else if (ballGroup !== draggedItem) { 
            let groundHeight = 0; 
            ballGroup.userData.targetPos.y = groundHeight + (newScale * 0.6); 
        }
        
        ballGroup.position.lerp(ballGroup.userData.targetPos, 0.15); 
    });

    props.forEach(prop => {
        if (!prop.userData.attachedTo && prop !== draggedItem) prop.position.lerp(prop.userData.targetPos, 0.15);
        else if (prop === draggedItem) prop.position.lerp(prop.userData.targetPos, 0.3);
    });
    renderer.render(scene, camera);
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
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.65);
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
        new THREE.MeshBasicMaterial({ color: 0xfff4d1 })
    );
    sunMesh.position.copy(dirLight.position);
    raceScene.add(sunMesh);

    // ==========================================
    // TERRAIN
    // ==========================================
    const groundGeo = new THREE.PlaneGeometry(4000, 4000, 200, 200);
    const positions = groundGeo.attributes.position;
    for (let i = 0; i < positions.count; i++) {
        positions.setZ(i, (Math.random() * 2.5)); 
    }
    groundGeo.computeVertexNormals(); 

    const groundMat = new THREE.MeshStandardMaterial({ 
        color: 0xffffff, roughness: 0.9, flatShading: true 
    });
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

    // Invisible Collision Tubes
    const invisibleMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
    const leftCollider = new THREE.Mesh(new THREE.TubeGeometry(leftCurve, 200, 1.2, 3, true), invisibleMat);
    const rightCollider = new THREE.Mesh(new THREE.TubeGeometry(rightCurve, 200, 1.2, 3, true), invisibleMat);
    raceScene.add(leftCollider);
    raceScene.add(rightCollider);

    const wallColliders = [leftCollider, rightCollider]; 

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

    // ==========================================
    // MULTIPLAYER SETUP & PLAYER CONTROLS (SPA)
    // ==========================================
    
    function cloneSnowmanForRace(ownerId) {
        const container = new THREE.Group();
        const rollingBase = new THREE.Group(); 
        const staticParts = new THREE.Group(); 
        container.add(rollingBase);
        container.add(staticParts);

        let baseBall = snowballs.find(b => b.userData.owner === ownerId && !b.userData.isStacked);
        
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
                let cloneMesh = part.clone();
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

    const spawnX = (Math.random() > 0.5) ? 5 : -5;
    const myId = socket ? socket.id : 'local';
    playerObj = createRaceSnowman(playerNickname, myId); 
    playerObj.group.position.set(spawnX, baseHeight + 2.5, 15); 

    socket.on('sync_object', (data) => {
        if (data.id === socket.id || data.type !== 'racer') return; 
        
        if (!otherPlayers[data.id]) {
            otherPlayers[data.id] = createRaceSnowman(data.ownerName || "Racer", data.id);
        }
        
        otherPlayers[data.id].group.position.lerp(new THREE.Vector3(data.x, data.y, data.z), 0.3);
        otherPlayers[data.id].group.rotation.set(data.rotX, data.rotY, data.rotZ);
    });

    socket.on('player_left', (id) => {
        if (otherPlayers[id]) {
            raceScene.remove(otherPlayers[id].group);
            delete otherPlayers[id];
        }
    });

    // ==========================================
    // DYNAMIC FOREST
    // ==========================================
    const animatableRaceLeaves = [];
    function createRaceTree(x, z) {
        const tree = new THREE.Group();
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.2, 5, 5), new THREE.MeshStandardMaterial({ color: 0x5c4033, flatShading: true }));
        trunk.position.y = 2.5; trunk.castShadow = true; tree.add(trunk);
        const leavesMat = new THREE.MeshStandardMaterial({ color: 0x3d7c47, flatShading: true });
        const snowMat = new THREE.MeshStandardMaterial({ color: 0xffffff, flatShading: true });
        
        const baseFoliage = new THREE.Mesh(new THREE.ConeGeometry(5, 6, 6), leavesMat); baseFoliage.position.y = 6; baseFoliage.castShadow = true; tree.add(baseFoliage);
        const baseSnow = new THREE.Mesh(new THREE.ConeGeometry(5.1, 1.2, 6), snowMat); baseSnow.position.y = 8; tree.add(baseSnow);
        
        const topFoliage = new THREE.Mesh(new THREE.ConeGeometry(3.5, 5, 6), leavesMat); topFoliage.position.y = 10; topFoliage.castShadow = true; tree.add(topFoliage);
        const topSnow = new THREE.Mesh(new THREE.ConeGeometry(3.6, 1, 6), snowMat); topSnow.position.y = 11.5; tree.add(topSnow);
        
        baseFoliage.userData = { origRotX: 0, origRotZ: 0, offset: Math.random() * 100 };
        topFoliage.userData = { origRotX: 0, origRotZ: 0, offset: Math.random() * 100 };
        animatableRaceLeaves.push(baseFoliage, topFoliage);
        
        tree.position.set(x, 0, z); 
        raceScene.add(tree);
    }

    for(let i = 0; i < 350; i++) { 
        const x = (Math.random() - 0.5) * 3500; 
        const z = (Math.random() - 0.5) * 3500;
        
        let spawn = true;
        const pt = new THREE.Vector3(x, 0, z);
        
        for(let t = 0; t <= 1; t += 0.002) {
            const curvePt = trackCurve.getPoint(t);
            curvePt.y = 0; 
            if (pt.distanceTo(curvePt) < 80) { 
                spawn = false;
                break;
            }
        }
        if (spawn) createRaceTree(x, z);
    }

    const snowCount = 6000; 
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
    const clock = new THREE.Clock();
    let countdownStep = 0;
    let raceFrameCount = 0;

    let currentSpeed = 0;
    const maxSpeed = 3.5;
    const acceleration = 0.04;
    const reverseAcceleration = 0.03;
    const friction = 0.02;

    setTimeout(() => {
        const timer = setInterval(() => {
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
        requestAnimationFrame(animateRace);
        const time = clock.getElapsedTime();
        raceFrameCount++;

        animatableRaceLeaves.forEach(leaf => {
            leaf.rotation.x = leaf.userData.origRotX + Math.sin(time * 1.5 + leaf.userData.offset) * 0.05;
            leaf.rotation.z = leaf.userData.origRotZ + Math.cos(time * 1.2 + leaf.userData.offset) * 0.03;
        });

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

                // CONTINUOUS COLLISION DETECTION (ANTI-TUNNELING)
                if (Math.abs(currentSpeed) > 0.01) {
                    let moveDist = Math.abs(currentSpeed);
                    let moveDir = direction.clone();
                    if (currentSpeed < 0) moveDir.negate();
                    
                    let rayOrigin = playerObj.group.position.clone(); rayOrigin.y += 2.5;
                    let sweptRay = new THREE.Raycaster(rayOrigin, moveDir, 0, moveDist + playerObj.radius + 0.5);
                    let hits = sweptRay.intersectObjects(wallColliders);
                    
                    if (hits.length > 0) {
                        let safeDist = Math.max(0, hits[0].distance - playerObj.radius - 0.5);
                        playerObj.group.position.addScaledVector(moveDir, safeDist);
                        playerObj.rollingBase.rotation.x -= (safeDist * 0.075 * Math.sign(currentSpeed));
                        currentSpeed *= 0.5; 
                    } else {
                        playerObj.group.position.addScaledVector(moveDir, moveDist);
                        playerObj.rollingBase.rotation.x -= (moveDist * 0.075 * Math.sign(currentSpeed));
                    }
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
                        } else {
                            lapCounter.innerText = `LAP ${currentLap} / ${totalLaps}`;
                        }
                    }
                }
            } 

            // TRACK HEIGHT DETECTION
            const downRay = new THREE.Raycaster(
                new THREE.Vector3(playerObj.group.position.x, playerObj.group.position.y + 100, playerObj.group.position.z), 
                new THREE.Vector3(0, -1, 0)
            );
            const hits = downRay.intersectObject(track);
            const validTrackHit = hits.find(h => h.point.y < playerObj.group.position.y + 15);
            
            if (validTrackHit) {
                playerObj.group.position.y = validTrackHit.point.y + playerObj.radius; 
            }

            // CONTINUOUS SLIDING RESOLVER
            if (Math.abs(currentSpeed) > 0.01) {
                const origin = playerObj.group.position.clone(); origin.y += 2.5; 
                const rayDirs = [
                    new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0),
                    new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1),
                    new THREE.Vector3(1, 0, 1).normalize(), new THREE.Vector3(-1, 0, 1).normalize(),
                    new THREE.Vector3(1, 0, -1).normalize(), new THREE.Vector3(-1, 0, -1).normalize()
                ];

                let hitWall = false;
                let pushVector = new THREE.Vector3(0, 0, 0);
                const slideCheckDist = playerObj.radius + 0.8; 

                for (let dir of rayDirs) {
                    const wallRay = new THREE.Raycaster(origin, dir, 0, slideCheckDist);
                    const wallHits = wallRay.intersectObjects(wallColliders);
                    if (wallHits.length > 0) {
                        hitWall = true;
                        const hit = wallHits[0];
                        const overlap = slideCheckDist - hit.distance;
                        if (overlap > 0) {
                            pushVector.add(dir.clone().multiplyScalar(-overlap));
                        }
                    }
                }

                if (hitWall) {
                    playerObj.group.position.add(pushVector);
                    currentSpeed *= 0.98; 
                }
            }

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

        raceRenderer.render(raceScene, raceCamera);
    }
    
    animateRace();

    window.addEventListener('resize', () => {
        raceCamera.aspect = window.innerWidth / window.innerHeight;
        raceCamera.updateProjectionMatrix();
        raceRenderer.setSize(window.innerWidth, window.innerHeight);
    });
}