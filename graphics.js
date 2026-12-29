// Procedural graphics: PBR snow, detailed snowballs, instanced forest, god rays and lens streak.
// Everything is generated in code, so there are no extra asset files.
const SnowGFX = (() => {
    // ---------- tileable noise ----------
    const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
    function noise(x, y, period) {
        const xi = Math.floor(x), yi = Math.floor(y);
        let fx = x - xi, fy = y - yi;
        fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
        const h = (a, b) => hash(a % period, b % period);
        const top = h(xi, yi) + (h(xi + 1, yi) - h(xi, yi)) * fx;
        const bottom = h(xi, yi + 1) + (h(xi + 1, yi + 1) - h(xi, yi + 1)) * fx;
        return top + (bottom - top) * fy;
    }

    // ---------- PBR snow maps (normal + roughness) ----------
    function canvasTexture(size, paint) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext('2d');
        const img = ctx.createImageData(size, size);
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
            const [r, g, b] = paint(x, y);
            img.data.set([r, g, b, 255], (y * size + x) * 4);
        }
        ctx.putImageData(img, 0, 0);
        const texture = new THREE.CanvasTexture(canvas);
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.anisotropy = 8;
        return texture;
    }

    const SIZE = 256;
    const height = (x, y) => {
        const u = ((x + SIZE) % SIZE) / SIZE, v = ((y + SIZE) % SIZE) / SIZE;
        return noise(u * 6, v * 6, 6) * 0.6 + noise(u * 24, v * 24, 24) * 0.3 + noise(u * 96, v * 96, 96) * 0.1;
    };
    const normalMap = canvasTexture(SIZE, (x, y) => {
        const n = new THREE.Vector3((height(x - 1, y) - height(x + 1, y)) * 6, (height(x, y + 1) - height(x, y - 1)) * 6, 1).normalize();
        return [n.x * 127 + 128, n.y * 127 + 128, n.z * 127 + 128];
    });
    // A few very smooth pixels make the snow sparkle
    const roughnessMap = canvasTexture(SIZE, (x, y) => { const r = hash(x, y) > 0.985 ? 60 : 225; return [r, r, r]; });

    function snowMaterial(repeatX = 1, repeatY = 1, strength = 0.6) {
        const n = normalMap.clone(), r = roughnessMap.clone();
        [n, r].forEach(t => { t.repeat.set(repeatX, repeatY); t.needsUpdate = true; });
        return new THREE.MeshStandardMaterial({
            color: 0xf4f8ff, roughness: 1, metalness: 0,
            normalMap: n, roughnessMap: r, normalScale: new THREE.Vector2(strength, strength)
        });
    }

    // ---------- softly rounded snowball ----------
    const balls = {};
    function lumpyBall(level) {
        level = Math.min(level, 8); // the shape stops changing here
        return balls[level] || (balls[level] = buildBall(level));
    }
    function buildBall(level) {
        const geo = new THREE.SphereGeometry(1, 64, 48);
        const pos = geo.attributes.position;
        const bump = Math.max(0.006, 0.035 - level * 0.004); // smoother as it grows
        const v = new THREE.Vector3();
        const wave = (a, b, c) => Math.sin(a * 3.1 + b * 1.7) * Math.sin(b * 2.9 + c * 2.3) * Math.sin(c * 3.7 + a * 1.3);
        for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i);
            const d = 1 + bump * (wave(v.x, v.y, v.z) + 0.2 * wave(v.x * 3, v.y * 3, v.z * 3));
            pos.setXYZ(i, v.x * d, v.y * d, v.z * d);
        }
        geo.computeVertexNormals();
        // join the normals along the sphere's seam so no line shows
        const normals = geo.attributes.normal, row = 65;
        for (let y = 0; y <= 48; y++) {
            const a = y * row, b = a + 64;
            const n = new THREE.Vector3().fromBufferAttribute(normals, a).add(new THREE.Vector3().fromBufferAttribute(normals, b)).normalize();
            normals.setXYZ(a, n.x, n.y, n.z); normals.setXYZ(b, n.x, n.y, n.z);
        }
        return geo;
    }

    function scarf() {
        const group = new THREE.Group();
        const wool = new THREE.MeshStandardMaterial({ color: 0xb3202a, roughness: 1, normalMap, normalScale: new THREE.Vector2(1.5, 1.5) });
        const loop = new THREE.Mesh(new THREE.TorusGeometry(0.74, 0.09, 12, 48), wool);
        loop.rotation.x = Math.PI / 2; loop.position.y = -0.68;
        const tail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.5, 0.05), wool);
        tail.position.set(0.3, -0.9, 0.84); tail.rotation.set(-0.5, 0.3, 0.15);
        group.add(loop, tail);
        group.children.forEach(m => { m.castShadow = true; });
        return group;
    }

    // ---------- procedural pine with snow on every tier ----------
    function merge(parts) {
        const positions = [];
        parts.forEach(g => { const flat = g.index ? g.toNonIndexed() : g; positions.push(...flat.attributes.position.array); });
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.computeVertexNormals();
        return geo;
    }
    // ragged branch tips; the offset depends only on position, so the surface stays closed
    function ragged(geo, amount) {
        const pos = geo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
            if (Math.hypot(x, z) < 0.01) continue;
            const k = 1 + (hash(Math.round(x * 50), Math.round(z * 50)) - 0.5) * amount;
            pos.setXYZ(i, x * k, y - (k - 1) * 0.6, z * k);
        }
        return geo;
    }
    function pineGeometry() {
        const leaves = [], snow = [];
        for (let i = 0; i < 5; i++) {
            const radius = 2.2 - i * 0.36, tall = 1.7 - i * 0.12, y = 2 + i * 1.0, turn = i * 0.7;
            leaves.push(ragged(new THREE.ConeGeometry(radius, tall, 9), 0.35).rotateY(turn).translate(0, y, 0));
            snow.push(ragged(new THREE.ConeGeometry(radius * 0.74, tall * 0.7, 9), 0.45).rotateY(turn).translate(0, y + tall * 0.24, 0));
        }
        return {
            trunk: new THREE.CylinderGeometry(0.25, 0.42, 2, 7).translate(0, 1, 0),
            leaves: merge(leaves),
            snow: merge(snow)
        };
    }
    let pine;
    const pineMaterials = {
        trunk: new THREE.MeshStandardMaterial({ color: 0x5a3d2b, roughness: 1 }),
        leaves: new THREE.MeshStandardMaterial({ color: 0x2f5d46, roughness: 0.85 }),
        snow: snowMaterial(2, 2, 0.8)
    };
    const parts = () => (pine = pine || pineGeometry());

    function tree() {
        const group = new THREE.Group();
        ['trunk', 'leaves', 'snow'].forEach(name => {
            const mesh = new THREE.Mesh(parts()[name], pineMaterials[name]);
            mesh.castShadow = mesh.receiveShadow = true;
            group.add(mesh);
        });
        return group;
    }

    // spots: [{x, z, s}]  -> one draw call per tree part, however many trees
    function forest(spots, shadows = true) {
        const group = new THREE.Group(), dummy = new THREE.Object3D();
        ['trunk', 'leaves', 'snow'].forEach(name => {
            const mesh = new THREE.InstancedMesh(parts()[name], pineMaterials[name], spots.length);
            spots.forEach((p, i) => {
                dummy.position.set(p.x, 0, p.z);
                dummy.rotation.y = hash(p.x, p.z) * Math.PI * 2;
                dummy.scale.set(p.s, p.s * (0.85 + hash(p.z, p.x) * 0.4), p.s);
                dummy.updateMatrix();
                mesh.setMatrixAt(i, dummy.matrix);
            });
            mesh.castShadow = mesh.receiveShadow = true;
            mesh.castShadow = shadows;
            mesh.frustumCulled = false; // r128 would cull all instances by the first one
            group.add(mesh);
        });
        return group;
    }

    // ---------- join still objects that look the same, so they draw in one go ----------
    function mergeStatic(root, skip) {
        root.updateMatrixWorld(true);
        const groups = new Map();
        const walk = o => {
            if (skip.has(o) || !o.visible) return;
            const m = o.material;
            if (o.isMesh && !o.isInstancedMesh && !Array.isArray(m) && !m.map && !m.normalMap && !m.transparent) {
                const key = [m.type, m.color.getHex(), m.roughness, m.metalness, o.castShadow].join();
                if (!groups.has(key)) groups.set(key, []);
                groups.get(key).push(o);
            }
            o.children.forEach(walk);
        };
        root.children.forEach(walk);
        groups.forEach(list => {
            const positions = [], normals = [];
            list.forEach(mesh => {
                const g = (mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()).applyMatrix4(mesh.matrixWorld);
                for (const v of g.attributes.position.array) positions.push(v);
                for (const v of g.attributes.normal.array) normals.push(v);
                mesh.parent.remove(mesh);
            });
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
            geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
            const merged = new THREE.Mesh(geo, list[0].material);
            merged.castShadow = list[0].castShadow;
            merged.receiveShadow = true;
            root.add(merged);
        });
    }

    // ---------- snowman accessories: each is one mesh, +Z points away from the snow ----------
    function joined(pieces) {
        const positions = [], normals = [], materials = [], geo = new THREE.BufferGeometry();
        let start = 0;
        pieces.forEach(([g, color], i) => {
            const flat = g.index ? g.toNonIndexed() : g;
            for (const v of flat.attributes.position.array) positions.push(v);
            for (const v of flat.attributes.normal.array) normals.push(v);
            const count = flat.attributes.position.count;
            geo.addGroup(start, count, i);
            start += count;
            materials.push(new THREE.MeshStandardMaterial({ color, roughness: 0.75 }));
        });
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        return new THREE.Mesh(geo, materials);
    }
    const tube = (r1, r2, h, z) => new THREE.CylinderGeometry(r1, r2, h, 16).rotateX(Math.PI / 2).translate(0, 0, z);
    const ball = (r, x, y, z) => new THREE.SphereGeometry(r, 10, 8).translate(x, y, z);
    const accessories = {
        tophat: () => joined([[tube(0.42, 0.42, 0.06, 0.02), 0x15151a], [tube(0.25, 0.27, 0.45, 0.27), 0x15151a], [tube(0.278, 0.278, 0.09, 0.11), 0xb3202a]]),
        santa: () => joined([[new THREE.ConeGeometry(0.3, 0.65, 16).rotateX(Math.PI / 2).translate(0, 0, 0.36), 0xc4202c], [new THREE.TorusGeometry(0.29, 0.08, 8, 20).translate(0, 0, 0.05), 0xffffff], [ball(0.1, 0, 0, 0.7), 0xffffff]]),
        beanie: () => joined([[new THREE.SphereGeometry(0.34, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), 0x2767c9], [new THREE.TorusGeometry(0.34, 0.07, 8, 22).translate(0, 0, 0.02), 0xf2c230], [ball(0.11, 0, 0, 0.38), 0xf2c230]]),
        glasses: () => joined([[new THREE.TorusGeometry(0.14, 0.03, 8, 20).translate(-0.18, 0, 0.08), 0x20232b], [new THREE.TorusGeometry(0.14, 0.03, 8, 20).translate(0.18, 0, 0.08), 0x20232b], [new THREE.BoxGeometry(0.1, 0.03, 0.03).translate(0, 0.03, 0.08), 0x20232b]]),
        bowtie: () => joined([[new THREE.ConeGeometry(0.14, 0.26, 4).rotateZ(-Math.PI / 2).translate(-0.14, 0, 0.08), 0x8e2fb0], [new THREE.ConeGeometry(0.14, 0.26, 4).rotateZ(Math.PI / 2).translate(0.14, 0, 0.08), 0x8e2fb0], [ball(0.07, 0, 0, 0.09), 0xf2c230]]),
        button: () => joined([[tube(0.13, 0.13, 0.07, 0.04), 0x1f9e6e], [ball(0.025, -0.04, 0, 0.085), 0x0b3a28], [ball(0.025, 0.04, 0, 0.085), 0x0b3a28]]),
        mitten: () => joined([[ball(0.18, 0, 0.04, 0.16), 0xd8432f], [ball(0.08, 0.17, 0, 0.16), 0xd8432f], [new THREE.CylinderGeometry(0.13, 0.13, 0.12, 12).translate(0, -0.17, 0.16), 0xffffff]])
    };
    function accessory(type) { return accessories[type] ? accessories[type]() : null; }

    // ---------- god rays + anamorphic streak ----------
    function effects(renderer, scene, camera, sun, sunRadius) {
        const size = renderer.getDrawingBufferSize(new THREE.Vector2());
        const Target = renderer.capabilities.isWebGL2 ? THREE.WebGLMultisampleRenderTarget : THREE.WebGLRenderTarget;
        const scaled = () => Math.min(1, Math.sqrt(1600 * 900 / (size.x * size.y)));
        let k = scaled();
        const main = new Target(Math.round(size.x * k), Math.round(size.y * k));
        const mask = new THREE.WebGLRenderTarget(Math.round(size.x * k) >> 2, Math.round(size.y * k) >> 2);

        const sunScene = new THREE.Scene();
        const sunDisc = new THREE.Mesh(new THREE.SphereGeometry(sunRadius, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffe6b0 }));
        sunScene.add(sunDisc);
        const black = new THREE.MeshBasicMaterial({ color: 0x000000, fog: false, side: THREE.DoubleSide });
        const blackSky = new THREE.Color(0x000000);

        const quadMaterial = new THREE.ShaderMaterial({
            uniforms: { base: { value: main.texture }, mask: { value: mask.texture }, sunPos: { value: new THREE.Vector2() }, power: { value: 0 } },
            vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
            fragmentShader: `
                uniform sampler2D base, mask; uniform vec2 sunPos; uniform float power; varying vec2 vUv;
                void main() {
                    vec3 color = texture2D(base, vUv).rgb;
                    // god rays: walk from this pixel towards the sun and gather unblocked light
                    vec2 stepUv = (sunPos - vUv) / 24.0, p = vUv;
                    float weight = 1.0; vec3 rays = vec3(0.0);
                    for (int i = 0; i < 24; i++) { p += stepUv; rays += texture2D(mask, p).rgb * weight; weight *= 0.9; }
                    // anamorphic streak: a thin blue horizontal flare
                    vec3 streak = vec3(0.0);
                    for (int i = -12; i <= 12; i++) {
                        float o = float(i);
                        streak += texture2D(mask, vUv + vec2(o * 0.028, 0.0)).rgb * (1.0 - abs(o) / 13.0);
                    }
                    color += (rays * 0.064 + streak * vec3(0.25, 0.45, 1.0) * 0.09) * power;
                    gl_FragColor = vec4(color, 1.0);
                }`,
            depthTest: false, depthWrite: false
        });
        const quadScene = new THREE.Scene(), quadCamera = new THREE.Camera();
        quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), quadMaterial));

        const projected = new THREE.Vector3(), forward = new THREE.Vector3();
        let low = false;
        SnowGFX.debug = renderer;
        return {
            render() {
                if (low !== !!SnowGFX.low) {
                    low = !!SnowGFX.low;
                    scene.traverse(o => { if (o.isDirectionalLight) o.castShadow = !low; });
                    renderer.setPixelRatio(low ? 0.75 : 1);
                    this.resize();
                }
                if (low) { renderer.setRenderTarget(null); renderer.render(scene, camera); return; }
                renderer.setRenderTarget(main);
                renderer.render(scene, camera);

                camera.getWorldDirection(forward);
                projected.copy(sun.position).sub(camera.position).normalize();
                const facing = forward.dot(projected);
                projected.copy(sun.position).project(camera);
                const offScreen = Math.max(Math.abs(projected.x), Math.abs(projected.y));
                const power = facing > 0 ? Math.max(0, Math.min(1, 2 - offScreen)) : 0;
                quadMaterial.uniforms.power.value = power;
                quadMaterial.uniforms.sunPos.value.set(projected.x * 0.5 + 0.5, projected.y * 0.5 + 0.5);

                if (power > 0) {
                    // mask: everything black except the sun
                    const hidden = [];
                    scene.traverse(o => { if (o.visible && (o.isSprite || o.isPoints || o === sun)) { o.visible = false; hidden.push(o); } });
                    const background = scene.background, shadows = renderer.shadowMap.autoUpdate;
                    scene.background = blackSky; scene.overrideMaterial = black; renderer.shadowMap.autoUpdate = false;
                    renderer.setRenderTarget(mask);
                    renderer.render(scene, camera);
                    renderer.autoClear = false;
                    sunDisc.position.copy(sun.position);
                    renderer.render(sunScene, camera);
                    renderer.autoClear = true;
                    scene.background = background; scene.overrideMaterial = null; renderer.shadowMap.autoUpdate = shadows;
                    hidden.forEach(o => { o.visible = true; });
                }
                renderer.setRenderTarget(null);
                renderer.render(quadScene, quadCamera);
            },
            resize() {
                renderer.getDrawingBufferSize(size);
                k = scaled();
                main.setSize(Math.round(size.x * k), Math.round(size.y * k));
                mask.setSize(Math.round(size.x * k) >> 2, Math.round(size.y * k) >> 2);
            },
            dispose() { main.dispose(); mask.dispose(); }
        };
    }

    return { snowMaterial, lumpyBall, scarf, tree, forest, effects, hash, mergeStatic, accessory, low: true }; // press L for full graphics
})();

// ---------- speed meter: press P to show or hide ----------
(() => {
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;top:10px;right:10px;z-index:3000;display:none;background:rgba(0,0,0,.75);color:#fff;font:14px/1.6 monospace;padding:8px 12px;border-radius:8px;white-space:pre;pointer-events:none';
    let last = performance.now(), since = last, frames = 0, worst = 0, gpu;
    function graphicsChip() {
        const gl = document.createElement('canvas').getContext('webgl');
        const info = gl && gl.getExtension('WEBGL_debug_renderer_info');
        return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown';
    }
    function tick(now) {
        frames++; worst = Math.max(worst, now - last); last = now;
        if (now - since >= 1000) {
            if (box.style.display !== 'none') {
                box.textContent = `FPS: ${Math.round(frames * 1000 / (now - since))}\nSlowest frame: ${Math.round(worst)} ms\nWindow: ${innerWidth} x ${innerHeight}\nGraphics: ${SnowGFX.low ? 'LOW' : 'full'} (press L)\n${gpu}`;
            }
            since = now; frames = 0; worst = 0;
        }
        requestAnimationFrame(tick);
    }
    window.addEventListener('keydown', (e) => {
        if (e.key.toLowerCase() !== 'p' || e.target.tagName === 'INPUT') return;
        if (!box.isConnected) document.body.appendChild(box);
        gpu = gpu || graphicsChip();
        box.textContent = 'measuring...';
        box.style.display = box.style.display === 'none' ? 'block' : 'none';
    });
    window.addEventListener('keydown', (e) => {
        if (e.key.toLowerCase() === 'l' && e.target.tagName !== 'INPUT') SnowGFX.low = !SnowGFX.low;
    });
    requestAnimationFrame(tick);
})();
