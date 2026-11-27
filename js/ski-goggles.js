// ski-goggles.js – la pagina "Ski Goggles" (modello di Sofia Bezzicheri)
//   1. apertura: la telecamera gira attorno agli occhiali (3/4 basso → retro → alto → frontale)
//   2. galleria: foto del modello da più punti di vista
//   3. sul casco: si tira l'elastico e gli occhiali si appoggiano su un casco (segue lo scroll)
//   4. esploso: i pezzi si separano e compaiono le etichette (segue lo scroll)
//   5. colore: si scelgono i colori delle quattro parti e si gira il modello
//   6. prova: fotocamera + riconoscimento del volto, con foto da scaricare
//   7. acquisto
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const FILE = 'models/SofiaBezzicheri.glb';
const LARGHEZZA = 2;            // gli occhiali (la scocca) diventano larghi 2 unità
const PREZZO = 300;
const riduciMovimento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Le parti del modello. Nel file gli oggetti non hanno nome: li riconosciamo dall'ordine
// (stesso materiale e stessa posizione):
//   oggetto 0       → lente esterna nera ("lente" → doppia lente)
//   oggetti 1–24    → lente interna rossa e il suo bordo ("internolente" → spessore lente)
//   oggetti 25–39   → scocca menta ("livello01" → scocca gommata)
//   oggetto 40      → elastico verde
const PARTI = ['lente', 'interno', 'scocca', 'elastico'];
function parteDelNodo(i) {
    if (i === 0) return 'lente';
    if (i <= 24) return 'interno';
    if (i <= 39) return 'scocca';
    return 'elastico';
}


// =====================================================================
// utilità
// =====================================================================
const clamp01 = function(x) { return Math.min(1, Math.max(0, x)); };
const tratto = function(p, a, b) { return clamp01((p - a) / (b - a)); };       // 0→1 tra a e b
const morbido = function(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const elasticoEase = function(t) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    return Math.pow(2, -8 * t) * Math.sin((t * 8 - 0.75) * (2 * Math.PI / 3)) + 1;
};
const lerp = THREE.MathUtils.lerp;
const rad = THREE.MathUtils.degToRad;

// quanto la sezione "a scorrimento" è stata percorsa: 0 all'inizio, 1 alla fine
function progresso(sezione) {
    const r = sezione.getBoundingClientRect();
    const corsa = r.height - window.innerHeight;
    return corsa > 0 ? clamp01(-r.top / corsa) : 0;
}

// posizione della camera su una sfera attorno a "centro": azimut 0 = davanti, elevazione in gradi
function suSfera(az, el, r, centro, fuori) {
    const a = rad(az), e = rad(el);
    return (fuori || new THREE.Vector3()).set(
        centro.x + r * Math.cos(e) * Math.sin(a),
        centro.y + r * Math.sin(e),
        centro.z + r * Math.cos(e) * Math.cos(a)
    );
}

// a che distanza mettere la camera perché una sfera di raggio "raggio" stia tutta nell'inquadratura
function distanzaPer(raggio, camera) {
    const vfov = rad(camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
    return raggio / Math.sin(Math.min(vfov, hfov) / 2);
}

// luci e riflessi per lo sfondo nero; il taglio di luce lime da dietro fa "underground"
function illumina(scena, renderer) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    scena.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    scena.environmentIntensity = 0.6;
    scena.add(new THREE.HemisphereLight('#ffffff', '#1a1a1a', 0.6));
    const chiave = new THREE.DirectionalLight('#ffffff', 2.2);
    chiave.position.set(3, 5, 4);
    const taglio = new THREE.DirectionalLight('#d4ff3a', 1.6);
    taglio.position.set(-5, 2, -4);
    const contro = new THREE.DirectionalLight('#ffffff', 1.0);
    contro.position.set(4, -2, -5);
    scena.add(chiave, taglio, contro);
}

function nuovoRenderer(opzioni) {
    const renderer = new THREE.WebGLRenderer(Object.assign({ antialias: true }, opzioni));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.05;
    return renderer;
}

// un visualizzatore 3D dentro un contenitore: si ridisegna solo quando è sullo schermo
const viste = [];
function creaVista(contenitore, sfondo) {
    const renderer = nuovoRenderer({ alpha: sfondo == null, preserveDrawingBuffer: false });
    contenitore.prepend(renderer.domElement);
    const scena = new THREE.Scene();
    if (sfondo != null) scena.background = new THREE.Color(sfondo);
    illumina(scena, renderer);
    const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 200);
    const vista = { contenitore, renderer, scena, camera, visibile: false, aggiorna: null };

    function adatta() {
        const l = contenitore.clientWidth, a = contenitore.clientHeight;
        if (!l || !a) return;
        renderer.setSize(l, a, false);
        camera.aspect = l / a;
        camera.updateProjectionMatrix();
    }
    new ResizeObserver(adatta).observe(contenitore);
    adatta();
    new IntersectionObserver(function(voci) {
        vista.visibile = voci[0].isIntersecting;
    }, { rootMargin: '150px' }).observe(contenitore);

    viste.push(vista);
    return vista;
}


// =====================================================================
// caricamento e preparazione del modello
// =====================================================================
const scrittaCarica = document.getElementById('carica');
let modello = null;

const modelloPronto = new Promise(function(fatto, errore) {
    new GLTFLoader().load(FILE, function(gltf) {
        modello = prepara(gltf.scene);
        fatto(modello);
    }, function(e) {
        if (e.lengthComputable) scrittaCarica.textContent = 'Caricamento ' + Math.round(e.loaded / e.total * 100) + '%';
    }, errore);
});

// divide il modello nelle quattro parti, lo centra sulla scocca e lo porta a larghezza 2.
// Struttura: radice → scala → [lente, interno, scocca, elastico]
// L'elastico ha il "perno" davanti, dove si attacca alla scocca: così si può allungare all'indietro.
function prepara(scenaGltf) {
    const parti = {};
    PARTI.forEach(function(n) { parti[n] = new THREE.Group(); parti[n].name = n; });
    scenaGltf.children.slice().forEach(function(nodo, i) {
        nodo.traverse(function(o) {
            if (!o.isMesh) return;
            // senza tangenti nel file la normal map fa quadratini neri: la togliamo
            (Array.isArray(o.material) ? o.material : [o.material]).forEach(function(m) {
                if (m && m.normalMap) { m.normalMap = null; m.needsUpdate = true; }
            });
        });
        parti[parteDelNodo(i)].add(nodo);
    });

    const scatola = function(o) { return new THREE.Box3().setFromObject(o); };
    const bScocca = scatola(parti.scocca);
    const centro = bScocca.getCenter(new THREE.Vector3());
    const s = LARGHEZZA / bScocca.getSize(new THREE.Vector3()).x;

    const bElastico = scatola(parti.elastico);
    const perno = new THREE.Vector3(
        (bElastico.min.x + bElastico.max.x) / 2,
        (bElastico.min.y + bElastico.max.y) / 2,
        bElastico.max.z
    );
    const forma = new THREE.Group();
    forma.name = 'elastico-forma';
    parti.elastico.children.slice().forEach(function(c) { forma.add(c); });
    forma.position.copy(perno).negate();
    parti.elastico.add(forma);
    parti.elastico.position.copy(perno);

    const scala = new THREE.Group();
    scala.name = 'scala';
    scala.scale.setScalar(s);
    scala.position.copy(centro).multiplyScalar(-s);
    PARTI.forEach(function(n) {
        parti[n].userData.base = parti[n].position.toArray();
        scala.add(parti[n]);
    });

    const radice = new THREE.Group();
    radice.add(scala);
    radice.updateMatrixWorld(true);

    // le misure di ogni parte, già in scala (radice ferma nell'origine)
    const misure = {};
    PARTI.forEach(function(n) { misure[n] = scatola(parti[n]); });
    const sfera = scatola(radice).getBoundingSphere(new THREE.Sphere());

    return {
        radice, misure, sfera, s,
        perno: perno.clone().sub(centro).multiplyScalar(s)     // il perno dell'elastico, in scala
    };
}

// una copia degli occhiali; con materialiPropri = true ha materiali suoi (per cambiare i colori)
function copia(materialiPropri) {
    const radice = modello.radice.clone(true);
    const parti = {};
    const materiali = {};
    PARTI.forEach(function(n) {
        parti[n] = radice.getObjectByName(n);
        materiali[n] = [];
        if (!materialiPropri) return;
        const mappa = new Map();
        const sostituisci = function(m) {
            if (!mappa.has(m)) mappa.set(m, m.clone());
            return mappa.get(m);
        };
        parti[n].traverse(function(o) {
            if (!o.isMesh) return;
            o.material = Array.isArray(o.material) ? o.material.map(sostituisci) : sostituisci(o.material);
        });
        materiali[n] = Array.from(mappa.values());
    });
    return { radice, parti, materiali };
}

// sposta una parte rispetto alla sua posizione di partenza (in unità della scena)
function spostaParte(parte, dx, dy, dz) {
    const b = parte.userData.base;
    const k = 1 / modello.s;
    parte.position.set(b[0] + dx * k, b[1] + dy * k, b[2] + dz * k);
}


// =====================================================================
// 1. apertura
// =====================================================================
const eroe = document.getElementById('inizio');
const vEroe = creaVista(document.getElementById('visore-eroe'), '#050505');
const hudVista = document.getElementById('hud-vista');

// i punti di vista: [azimut, elevazione, nome]
const TAPPE = [[40, -16, '3/4 basso'], [180, 6, 'Retro'], [270, 80, 'Superiore'], [360, 0, 'Frontale']];
const ATTESA = 0.8, VIAGGIO = 2.1, SOSTA = 0.45;
const DURATA = ATTESA + (TAPPE.length - 1) * (VIAGGIO + SOSTA);
let tempoEroe = riduciMovimento ? DURATA : 0;
let svelato = false;
let tempoLibero = 0;
const puntatore = { x: 0, y: 0 };
window.addEventListener('pointermove', function(e) {
    puntatore.x = e.clientX / window.innerWidth - 0.5;
    puntatore.y = e.clientY / window.innerHeight - 0.5;
});

function posizioneEroe(t) {
    let resto = t - ATTESA;
    if (resto <= 0) return TAPPE[0];
    for (let i = 0; i < TAPPE.length - 1; i++) {
        if (resto < VIAGGIO) {
            const k = morbido(resto / VIAGGIO);
            const a = TAPPE[i], b = TAPPE[i + 1];
            return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), k < 0.5 ? a[2] : b[2]];
        }
        resto -= VIAGGIO;
        if (resto < SOSTA) return TAPPE[i + 1];
        resto -= SOSTA;
    }
    return TAPPE[TAPPE.length - 1];
}

function avviaEroe() {
    const c = copia(false);
    vEroe.scena.add(c.radice);
    const centro = modello.sfera.center.clone();
    const posizione = new THREE.Vector3();

    vEroe.aggiorna = function(dt) {
        tempoEroe += dt;
        const raggio = distanzaPer(modello.sfera.radius * 1.08, vEroe.camera);
        let [az, el, nome] = posizioneEroe(tempoEroe);
        if (tempoEroe >= DURATA) {
            if (!svelato) {
                svelato = true;
                tempoLibero = 0;
                eroe.classList.add('svelato');
            }
            // finita l'orbita: la camera ondeggia piano e segue un po' il mouse
            tempoLibero += dt;
            const entra = clamp01(tempoLibero / 1.5);
            az += (Math.sin(tempoLibero * 0.4) * 8 + puntatore.x * 18) * entra;
            el += (Math.sin(tempoLibero * 0.3) * 3 - puntatore.y * 10) * entra;
        }
        if (hudVista.textContent !== nome) hudVista.textContent = nome;
        vEroe.camera.position.copy(suSfera(az, el, raggio, centro, posizione));
        vEroe.camera.lookAt(centro);
    };
}

document.getElementById('rivedi').addEventListener('click', function() {
    tempoEroe = 0;
    svelato = false;
    eroe.classList.remove('svelato');
});


// =====================================================================
// 2. galleria
// =====================================================================
function creaGalleria() {
    const renderer = nuovoRenderer({ alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    const scena = new THREE.Scene();
    illumina(scena, renderer);
    scena.add(copia(false).radice);
    const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 100);
    const centro = new THREE.Vector3();

    document.querySelectorAll('.tessera[data-vista]').forEach(function(tessera) {
        const [az, el, zoom, cx, cy, cz] = tessera.dataset.vista.split(',').map(Number);
        const largo = tessera.classList.contains('larga');
        const l = largo ? 1600 : 900, a = 900;
        renderer.setSize(l, a, false);
        camera.aspect = l / a;
        camera.updateProjectionMatrix();
        centro.copy(modello.sfera.center);
        if (!isNaN(cx)) centro.set(cx, cy, cz);
        suSfera(az, el, distanzaPer(modello.sfera.radius * zoom, camera), centro, camera.position);
        camera.lookAt(centro);
        renderer.render(scena, camera);
        const img = tessera.querySelector('img');
        img.src = renderer.domElement.toDataURL('image/png');
        img.decode().catch(function() {}).then(function() { tessera.classList.add('pronta'); });
    });
    renderer.dispose();
    renderer.forceContextLoss();
}


// =====================================================================
// 3. sul casco
// =====================================================================
const sezioneCasco = document.getElementById('casco');
const vCasco = creaVista(document.getElementById('visore-casco'), '#050505');
const passiCasco = Array.from(sezioneCasco.querySelectorAll('.passi li'));
const barraCasco = sezioneCasco.querySelector('.barra-scorrimento span');

// il casco: le misure sono in "larghezze di occhiali / 2" (gli occhiali sono larghi 2)
const CASCO = { rx: 1.13, ry: 1.06, rz: 1.32 };

function creaCasco() {
    const casco = new THREE.Group();
    const forma = new THREE.Group();
    forma.scale.set(CASCO.rx, CASCO.ry, CASCO.rz);
    casco.add(forma);

    const guscio = new THREE.MeshPhysicalMaterial({
        color: '#26262a', roughness: 0.35, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.2, side: THREE.DoubleSide
    });
    const opaco = new THREE.MeshStandardMaterial({ color: '#0b0b0b', roughness: 0.9 });
    const tessuto = new THREE.MeshStandardMaterial({ color: '#1a1a1a', roughness: 1 });
    const accento = new THREE.MeshStandardMaterial({ color: '#d4ff3a', roughness: 0.5 });

    const fine = Math.PI * 0.6;          // il guscio scende un po' sotto l'equatore
    forma.add(new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64, 0, Math.PI * 2, 0, fine), guscio));

    // il bordo in fondo al guscio
    const bordo = new THREE.Mesh(new THREE.TorusGeometry(Math.sin(fine), 0.035, 16, 160), opaco);
    bordo.rotation.x = Math.PI / 2;
    bordo.position.y = Math.cos(fine);
    forma.add(bordo);

    // le prese d'aria sulla calotta
    const presa = new THREE.CapsuleGeometry(0.032, 0.36, 6, 16).rotateX(Math.PI / 2);
    [[-0.34, 0.2], [-0.12, 0.17], [0.12, 0.17], [0.34, 0.2], [-0.2, -0.2], [0, -0.17], [0.2, -0.2]].forEach(function(p) {
        const perno = new THREE.Group();
        perno.rotation.order = 'YXZ';
        perno.rotation.y = p[0] + (p[1] < 0 ? Math.PI : 0);
        perno.rotation.x = Math.abs(p[1]) * Math.PI;
        const m = new THREE.Mesh(presa, opaco);
        m.position.y = 1.0;
        m.scale.set(1, 0.4, 1);
        perno.add(m);
        forma.add(perno);
    });

    // i paraorecchie
    [-1, 1].forEach(function(lato) {
        const orecchio = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), tessuto);
        orecchio.position.set(lato * (CASCO.rx - 0.06), -0.48, 0.02);
        orecchio.scale.set(0.12, 0.32, 0.34);
        casco.add(orecchio);
    });

    // la clip dietro per l'elastico
    const clip = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.08), accento);
    casco.add(clip);
    casco.userData.clip = clip;
    return casco;
}

// L'elastico sul casco: al posto dell'elastico del modello usiamo una fascia continua
// (stesso materiale e stessa altezza) che parte dai due lati della scocca.
// La sua forma è una linea di punti ("anello") che ricalcoliamo a ogni fotogramma:
//   - anelloLibero: l'elastico in aria, un mezzo ovale dietro gli occhiali; si allunga solo in lunghezza
//   - anelloCasco: l'elastico appoggiato, che gira attorno al casco aderendo alla superficie
// "alfa" inclina il piano dell'elastico verso l'alto (0 = orizzontale, dietro gli occhiali).
const PUNTI_FASCIA = 120, DRITTI = 10;

function creaFascia(materiale) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PUNTI_FASCIA * 4 * 3), 3));
    const indici = [];
    for (let i = 0; i < PUNTI_FASCIA - 1; i++) {
        for (let k = 0; k < 4; k++) {
            const a = i * 4 + k, b = i * 4 + (k + 1) % 4, c = (i + 1) * 4 + (k + 1) % 4, d = (i + 1) * 4 + k;
            indici.push(a, b, c, a, c, d);
        }
    }
    geo.setIndex(indici);
    const fascia = new THREE.Mesh(geo, materiale);
    fascia.frustumCulled = false;
    return fascia;
}

// costruisce la fascia lungo i punti: larga "alto" (verso la normale del piano), spessa "spessore"
const _t = new THREE.Vector3(), _b = new THREE.Vector3(), _n = new THREE.Vector3();
function disegnaFascia(fascia, punti, normali, alto, spessore) {
    const a = fascia.geometry.attributes.position.array;
    const N = punti.length;
    for (let i = 0; i < N; i++) {
        _t.subVectors(punti[Math.min(i + 1, N - 1)], punti[Math.max(i - 1, 0)]).normalize();
        _b.crossVectors(_t, normali[i]).normalize();
        _n.crossVectors(_b, _t).normalize();
        const p = punti[i];
        [[1, 1], [1, -1], [-1, -1], [-1, 1]].forEach(function(seg, k) {
            const j = (i * 4 + k) * 3;
            a[j]     = p.x + _n.x * seg[0] * alto / 2 + _b.x * seg[1] * spessore / 2;
            a[j + 1] = p.y + _n.y * seg[0] * alto / 2 + _b.y * seg[1] * spessore / 2;
            a[j + 2] = p.z + _n.z * seg[0] * alto / 2 + _b.z * seg[1] * spessore / 2;
        });
    }
    fascia.geometry.attributes.position.needsUpdate = true;
    fascia.geometry.computeVertexNormals();
}

function avviaCasco() {
    const casco = creaCasco();
    vCasco.scena.add(casco);
    const c = copia(false);
    vCasco.scena.add(c.radice);
    const m = modello.misure;

    // l'elastico del modello lo nascondiamo: al suo posto la fascia
    let materialeElastico = null;
    c.parti.elastico.traverse(function(o) { if (o.isMesh && !materialeElastico) materialeElastico = o.material; });
    c.parti.elastico.visible = false;
    const materialeFascia = materialeElastico.clone();
    materialeFascia.side = THREE.DoubleSide;
    const fascia = creaFascia(materialeFascia);
    vCasco.scena.add(fascia);

    // misure dell'elastico originale (in coordinate degli occhiali)
    const xc = (m.elastico.min.x + m.elastico.max.x) / 2;
    const xa = (m.elastico.max.x - m.elastico.min.x) / 2 * 0.96;    // metà larghezza, dove si attacca
    const ya = (m.elastico.min.y + m.elastico.max.y) / 2;
    const za = modello.perno.z - 0.04;                               // appena dentro la scocca
    const ALTO = (m.elastico.max.y - m.elastico.min.y) * 0.9;
    const SPESSORE = 0.035;
    const D0 = modello.perno.z - m.elastico.min.z;                   // profondità a riposo
    const D_LUNGO = 2.8;                                             // profondità quando è tirato
    const ALZA = rad(60);                                            // inclinazione quando è tirato
    const ALFA_FINALE = rad(15);                                     // appoggiato: sale un po' verso il retro
    const MARGINE = SPESSORE / 2 + 0.015;

    const punti = Array.from({ length: PUNTI_FASCIA }, function() { return new THREE.Vector3(); });
    const normali = Array.from({ length: PUNTI_FASCIA }, function() { return new THREE.Vector3(); });
    const puntiC = Array.from({ length: PUNTI_FASCIA }, function() { return new THREE.Vector3(); });
    const normaliC = Array.from({ length: PUNTI_FASCIA }, function() { return new THREE.Vector3(); });
    const dir = new THREE.Vector3(), nor = new THREE.Vector3(), attacco = new THREE.Vector3();

    // in aria: mezzo ovale dal lato sinistro al lato destro, profondo D, nel piano inclinato di alfa
    function anelloLibero(D, alfa) {
        const M = c.radice.matrixWorld;
        dir.set(0, Math.sin(alfa), -Math.cos(alfa));
        nor.set(0, Math.cos(alfa), Math.sin(alfa)).applyQuaternion(c.radice.quaternion);
        for (let i = 0; i < PUNTI_FASCIA; i++) {
            const f = -Math.PI / 2 + Math.PI * i / (PUNTI_FASCIA - 1);
            punti[i].set(xc + xa * Math.sin(f), ya, za).addScaledVector(dir, D * Math.cos(f)).applyMatrix4(M);
            normali[i].copy(nor);
        }
    }

    // appoggiato: il piano inclinato di alfa taglia il casco (un ellissoide) lungo un ovale;
    // la fascia va dritta dagli attacchi fino a toccare l'ovale, poi lo segue dietro al casco
    function anelloCasco(alfa) {
        attacco.set(xc, ya, za).applyMatrix4(c.radice.matrixWorld);
        const A = CASCO.rx + MARGINE, B = CASCO.ry + MARGINE, C = CASCO.rz + MARGINE;
        const sa = Math.sin(alfa), ca = Math.cos(alfa);
        const y0 = attacco.y, z0 = attacco.z;
        const K = sa * sa / (B * B) + ca * ca / (C * C);
        const L = y0 * sa / (B * B) - z0 * ca / (C * C);
        const c0 = y0 * y0 / (B * B) + z0 * z0 / (C * C) - 1;
        const tc = -L / K, R = L * L / K - c0;
        if (R <= 0.01) return false;
        const S = A * Math.sqrt(R), T = Math.sqrt(R / K);
        // il punto dell'ovale dove la fascia, partendo dall'attacco, lo tocca (tangente)
        function tangente(x, lato) {
            const u = x / S, w = -tc / T, r = Math.hypot(u, w);
            if (r <= 1.001) return null;
            const base = Math.atan2(w, u), g = Math.acos(1 / r);
            const a1 = base + g, a2 = base - g;
            return (Math.cos(a1) - Math.cos(a2)) * lato > 0 ? a1 : a2;
        }
        const xL = attacco.x - xa, xR = attacco.x + xa;
        let tL = tangente(xL, -1), tR = tangente(xR, 1);
        if (tL === null || tR === null) return false;
        while (tL < Math.PI / 2) tL += Math.PI * 2;
        while (tL > Math.PI * 1.5) tL -= Math.PI * 2;
        while (tR < -Math.PI / 2) tR += Math.PI * 2;
        while (tR > Math.PI / 2) tR -= Math.PI * 2;
        dir.set(0, sa, -ca);
        nor.set(0, ca, sa);
        const archi = PUNTI_FASCIA - 2 * DRITTI;
        for (let i = 0; i < PUNTI_FASCIA; i++) {
            let x, t;
            if (i < DRITTI) {
                const k = i / DRITTI;
                x = lerp(xL, S * Math.cos(tL), k);
                t = lerp(0, tc + T * Math.sin(tL), k);
            } else if (i >= PUNTI_FASCIA - DRITTI) {
                const k = (i - (PUNTI_FASCIA - DRITTI)) / (DRITTI - 1);
                x = lerp(S * Math.cos(tR), xR, k);
                t = lerp(tc + T * Math.sin(tR), 0, k);
            } else {
                const a = lerp(tL, tR, (i - DRITTI) / (archi - 1));
                x = S * Math.cos(a);
                t = tc + T * Math.sin(a);
            }
            puntiC[i].set(x, y0, z0).addScaledVector(dir, t);
            normaliC[i].copy(nor);
        }
        return true;
    }

    // dove si appoggiano gli occhiali: davanti al casco, con l'elastico un po' sotto la metà
    const fronte = function(y) { return CASCO.rz * Math.sqrt(Math.max(0, 1 - (y / CASCO.ry) ** 2)); };
    const yFinale = -0.2 - ya;
    const arrivo = new THREE.Vector3(0, yFinale, fronte(yFinale) - m.scocca.min.z - 0.06);
    const partenza = arrivo.clone().add(new THREE.Vector3(0, 0.15, 1.8));

    // la clip dietro al casco, dove passa l'elastico appoggiato
    c.radice.position.copy(arrivo);
    c.radice.updateMatrixWorld(true);
    if (anelloCasco(ALFA_FINALE)) {
        const clip = casco.userData.clip;
        clip.position.copy(puntiC[PUNTI_FASCIA >> 1]).multiplyScalar(1.03);
        clip.lookAt(0, 0, 0);
    }

    const ritorno = function(t) { const k = 1.2; return 1 + (k + 1) * Math.pow(t - 1, 3) + k * Math.pow(t - 1, 2); };
    const centro = new THREE.Vector3(0, 0.45, 0.5);
    const posizione = new THREE.Vector3();

    vCasco.aggiorna = function() {
        const p = progresso(sezioneCasco);
        const tira = morbido(tratto(p, 0.05, 0.3));         // 1. tira l'elastico (si allunga e si alza)
        const porta = morbido(tratto(p, 0.33, 0.6));        // 2. appoggia gli occhiali sul casco
        const lascia = tratto(p, 0.63, 0.9);                // 3. rilascia: l'elastico scende e aderisce

        c.radice.position.lerpVectors(partenza, arrivo, porta);
        c.radice.rotation.x = lerp(-0.12, 0, porta);
        c.radice.rotation.y = lerp(0.3, 0, porta);
        c.radice.updateMatrixWorld(true);

        let alfa = ALZA * tira;
        if (lascia > 0) alfa = lerp(ALZA, ALFA_FINALE, ritorno(lascia));
        anelloLibero(lerp(D0, D_LUNGO, tira), alfa);
        const k = morbido(tratto(lascia, 0, 0.22));
        if (k > 0 && anelloCasco(alfa)) {
            for (let i = 0; i < PUNTI_FASCIA; i++) {
                punti[i].lerp(puntiC[i], k);
                normali[i].lerp(normaliC[i], k).normalize();
            }
        }
        disegnaFascia(fascia, punti, normali, ALTO, SPESSORE);

        const az = lerp(-60, -34, p), el = lerp(22, 12, p);
        const raggio = distanzaPer(3.1, vCasco.camera);
        vCasco.camera.position.copy(suSfera(az, el, raggio, centro, posizione));
        vCasco.camera.lookAt(centro);

        const passo = lascia > 0 ? 2 : porta > 0 ? 1 : 0;
        passiCasco.forEach(function(li, i) { li.classList.toggle('attivo', i === passo); });
        barraCasco.style.transform = 'scaleX(' + p.toFixed(4) + ')';
    };
}


// =====================================================================
// 4. esploso
// =====================================================================
const sezioneEsploso = document.getElementById('esploso');
const vEsploso = creaVista(document.getElementById('visore-esploso'), '#050505');
const lineeEsploso = document.getElementById('esploso-linee');
const barraEsploso = sezioneEsploso.querySelector('.barra-scorrimento span');
const SPOSTA = { lente: 1.35, interno: 0.6, scocca: 0, elastico: -1.25 };
// dove sta ogni etichetta: lato e altezza (frazione dello schermo)
const POSTO = { lente: ['dx', 0.26], interno: ['sx', 0.4], scocca: ['dx', 0.66], elastico: ['sx', 0.78] };

function avviaEsploso() {
    const c = copia(false);
    vEsploso.scena.add(c.radice);
    const m = modello.misure;
    // il punto della parte a cui arriva la barra
    const ancore = {
        lente:    new THREE.Vector3(m.lente.max.x * 0.45, (m.lente.min.y + m.lente.max.y) / 2 + 0.1, m.lente.max.z),
        interno:  new THREE.Vector3(m.interno.min.x * 0.55, (m.interno.min.y + m.interno.max.y) / 2, m.interno.max.z - 0.05),
        scocca:   new THREE.Vector3(m.scocca.max.x * 0.96, (m.scocca.min.y + m.scocca.max.y) / 2, (m.scocca.min.z + m.scocca.max.z) / 2),
        elastico: new THREE.Vector3((m.elastico.min.x + m.elastico.max.x) / 2, (m.elastico.min.y + m.elastico.max.y) / 2, m.elastico.min.z)
    };
    const etichette = {};
    const ns = 'http://www.w3.org/2000/svg';
    PARTI.forEach(function(n) {
        etichette[n] = {
            el: sezioneEsploso.querySelector('.etichetta[data-parte="' + n + '"]'),
            linea: lineeEsploso.appendChild(document.createElementNS(ns, 'path')),
            punto: lineeEsploso.appendChild(document.createElementNS(ns, 'circle'))
        };
        etichette[n].punto.setAttribute('r', 5);
    });

    const centro = modello.sfera.center.clone();
    const posizione = new THREE.Vector3();
    const v = new THREE.Vector3();

    vEsploso.aggiorna = function() {
        const p = progresso(sezioneEsploso);
        const e = morbido(tratto(p, 0.06, 0.5));
        PARTI.forEach(function(n) { spostaParte(c.parti[n], 0, 0, SPOSTA[n] * e); });

        const raggio = distanzaPer(modello.sfera.radius * lerp(1.1, 1.75, e), vEsploso.camera);
        vEsploso.camera.position.copy(suSfera(lerp(28, 52, p), lerp(10, 18, p), raggio, centro, posizione));
        vEsploso.camera.lookAt(centro);
        vEsploso.camera.updateMatrixWorld();

        const L = vEsploso.contenitore.clientWidth, A = vEsploso.contenitore.clientHeight;
        const margine = Math.min(56, L * 0.04);
        PARTI.forEach(function(n, i) {
            const et = etichette[n];
            const vis = morbido(tratto(p, 0.5 + i * 0.06, 0.6 + i * 0.06));
            v.copy(ancore[n]).z += SPOSTA[n] * e;
            v.project(vEsploso.camera);
            const ax = (v.x + 1) / 2 * L, ay = (1 - v.y) / 2 * A;
            const [lato, alto] = POSTO[n];
            const w = et.el.offsetWidth, h = et.el.offsetHeight;
            const ex = lato === 'dx' ? L - margine - w : margine;
            const ey = Math.min(A - h - 50, Math.max(130, A * alto - h / 2));
            et.el.style.opacity = vis;
            et.el.style.transform = 'translate(' + (ex + (lato === 'dx' ? 1 : -1) * 20 * (1 - vis)) + 'px,' + ey + 'px)';
            // la barra: dal pezzo all'etichetta, con un gomito
            const bx = lato === 'dx' ? ex : ex + w;
            const by = ey + h / 2;
            const gx = bx + (lato === 'dx' ? -28 : 28);
            et.linea.setAttribute('d', 'M' + ax + ' ' + ay + ' L' + gx + ' ' + by + ' L' + bx + ' ' + by);
            const lunghezza = Math.hypot(gx - ax, by - ay) + 28;
            et.linea.style.strokeDasharray = lunghezza;
            et.linea.style.strokeDashoffset = lunghezza * (1 - vis);
            et.punto.setAttribute('cx', ax);
            et.punto.setAttribute('cy', ay);
            et.punto.style.opacity = vis;
        });
        barraEsploso.style.transform = 'scaleX(' + p.toFixed(4) + ')';
    };
}

// "Esploso" nel menu: scorre fino a quando i pezzi sono già separati (l'animazione si vede passando)
document.querySelector('[data-vai-esploso]').addEventListener('click', function(e) {
    e.preventDefault();
    const corsa = sezioneEsploso.offsetHeight - window.innerHeight;
    window.scrollTo({ top: sezioneEsploso.offsetTop + corsa * 0.8, behavior: riduciMovimento ? 'auto' : 'smooth' });
});


// =====================================================================
// 5. colore
// =====================================================================
const COLORI = {
    lente: { titolo: 'Lente', voci: [
        { nome: 'Nero onice', hex: '#0b0b0b', metallo: 0, ruvido: 0.05 },
        { nome: 'Specchio oro', hex: '#e0a92a', metallo: 0.9, ruvido: 0.12 },
        { nome: 'Ghiaccio blu', hex: '#3d8bff', metallo: 0.85, ruvido: 0.1 },
        { nome: 'Fuoco rosa', hex: '#ff3d8b', metallo: 0.85, ruvido: 0.1 },
        { nome: 'Smeraldo', hex: '#19c37d', metallo: 0.85, ruvido: 0.1 },
        { nome: 'Argento', hex: '#cfd3d8', metallo: 1, ruvido: 0.08 }
    ] },
    interno: { titolo: 'Interno lente', voci: [
        { nome: 'Rosso', hex: '#da2d2d' }, { nome: 'Arancio', hex: '#ff7a1a' }, { nome: 'Giallo', hex: '#ffd31a' },
        { nome: 'Lime', hex: '#d4ff3a' }, { nome: 'Bianco', hex: '#f2f2ee' }, { nome: 'Nero', hex: '#121212' }
    ] },
    scocca: { titolo: 'Scocca', voci: [
        { nome: 'Menta', hex: '#b2ecd6' }, { nome: 'Nero', hex: '#161616' }, { nome: 'Bianco neve', hex: '#f2f2ee' },
        { nome: 'Viola', hex: '#7b4dff' }, { nome: 'Arancio', hex: '#ff7a1a' }, { nome: 'Lime', hex: '#d4ff3a' }
    ] },
    elastico: { titolo: 'Elastico', voci: [
        { nome: 'Verde bosco', hex: '#2dab8f' }, { nome: 'Nero', hex: '#161616' }, { nome: 'Rosa', hex: '#ff3d8b' },
        { nome: 'Blu', hex: '#3d8bff' }, { nome: 'Giallo', hex: '#ffd31a' }, { nome: 'Bianco', hex: '#f2f2ee' }
    ] }
};
const scelti = { lente: 0, interno: 0, scocca: 0, elastico: 0 };

const vColore = creaVista(document.getElementById('visore-colore'), null);
let occhialiColore = null;
let controlli = null;

// i campioni di colore (sono "radio": uno solo scelto per parte, si scorre anche con le frecce)
const gruppiColore = document.getElementById('gruppi-colore');
PARTI.forEach(function(n) {
    const gruppo = document.createElement('div');
    gruppo.className = 'gruppo-colore';
    gruppo.innerHTML = '<h3><span id="tit-' + n + '">' + COLORI[n].titolo + '</span><span class="mono" data-nome></span></h3>';
    const campioni = document.createElement('div');
    campioni.className = 'campioni';
    campioni.setAttribute('role', 'radiogroup');
    campioni.setAttribute('aria-labelledby', 'tit-' + n);
    COLORI[n].voci.forEach(function(voce, i) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'campione' + (voce.metallo > 0.5 ? ' specchio' : '');
        b.style.setProperty('--c', voce.hex);
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-label', voce.nome);
        b.title = voce.nome;
        b.addEventListener('click', function() { scegliColore(n, i); });
        b.addEventListener('keydown', function(e) {
            const passo = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
            if (!passo) return;
            e.preventDefault();
            const j = (i + passo + COLORI[n].voci.length) % COLORI[n].voci.length;
            scegliColore(n, j);
            campioni.children[j].focus();
        });
        campioni.appendChild(b);
    });
    gruppo.appendChild(campioni);
    gruppiColore.appendChild(gruppo);
});
gruppiColore.style.display = 'grid';
gruppiColore.style.gap = '22px';

function scegliColore(parte, i) {
    scelti[parte] = i;
    const voce = COLORI[parte].voci[i];
    const gruppo = gruppiColore.children[PARTI.indexOf(parte)];
    gruppo.querySelector('[data-nome]').textContent = voce.nome;
    Array.from(gruppo.querySelectorAll('.campione')).forEach(function(b, j) {
        b.setAttribute('aria-checked', j === i ? 'true' : 'false');
        b.tabIndex = j === i ? 0 : -1;
    });
    if (occhialiColore) {
        occhialiColore.materiali[parte].forEach(function(m) {
            m.color.set(voce.hex);
            if (voce.metallo !== undefined) m.metalness = voce.metallo;
            if (voce.ruvido !== undefined) m.roughness = voce.ruvido;
        });
    }
    aggiornaRiepilogo();
    fotoAcquistoDopo();
}

function avviaColore() {
    occhialiColore = copia(true);
    vColore.scena.add(occhialiColore.radice);
    const centro = modello.sfera.center.clone();
    const r = distanzaPer(modello.sfera.radius * 1.05, vColore.camera);
    suSfera(32, 12, r, centro, vColore.camera.position);
    controlli = new OrbitControls(vColore.camera, vColore.renderer.domElement);
    controlli.target.copy(centro);
    controlli.enableDamping = true;
    controlli.enablePan = false;
    controlli.minDistance = r * 0.45;
    controlli.maxDistance = r * 1.8;
    controlli.autoRotate = !riduciMovimento;
    controlli.autoRotateSpeed = 1.4;
    controlli.addEventListener('start', function() { controlli.autoRotate = false; });
    controlli.update();
    vColore.aggiorna = function() { controlli.update(); };
    PARTI.forEach(function(n) { scegliColore(n, scelti[n]); });
}


// =====================================================================
// 6. acquisto
// =====================================================================
const fotoAcquisto = document.getElementById('foto-acquisto');
const riepilogo = document.getElementById('riepilogo');
const uscitaQuantita = document.getElementById('quantita');
const bottoneCompra = document.getElementById('compra');
const prezzo = document.getElementById('prezzo');
const conferma = document.getElementById('conferma');
let quantita = 1;
let attesaFoto = 0;

function soldi(n) { return '$' + n.toLocaleString('en-US'); }

function aggiornaRiepilogo() {
    riepilogo.innerHTML = '';
    PARTI.forEach(function(n) {
        const voce = COLORI[n].voci[scelti[n]];
        const li = document.createElement('li');
        li.innerHTML = '<span>' + COLORI[n].titolo + '</span><span class="scelta"><span class="pallino"></span></span>';
        li.querySelector('.pallino').style.setProperty('--c', voce.hex);
        li.querySelector('.scelta').append(voce.nome);
        riepilogo.appendChild(li);
    });
    conferma.hidden = true;
}

function aggiornaQuantita(q) {
    quantita = Math.max(1, Math.min(9, q));
    uscitaQuantita.textContent = quantita;
    prezzo.textContent = soldi(PREZZO * quantita);
    bottoneCompra.textContent = 'Acquista · ' + soldi(PREZZO * quantita);
    conferma.hidden = true;
}
document.getElementById('meno').addEventListener('click', function() { aggiornaQuantita(quantita - 1); });
document.getElementById('piu').addEventListener('click', function() { aggiornaQuantita(quantita + 1); });
bottoneCompra.addEventListener('click', function() {
    const colori = PARTI.map(function(n) { return COLORI[n].voci[scelti[n]].nome.toLowerCase(); }).join(' / ');
    conferma.textContent = 'Ordine ricevuto: ' + quantita + ' × Ski Goggles (' + colori + ') per ' +
        soldi(PREZZO * quantita) + '. Pagina dimostrativa: nessun pagamento è stato effettuato.';
    conferma.hidden = false;
});

// la foto degli occhiali con i colori scelti: la scatta il visore del configuratore, da una vista fissa
function fotoAcquistoDopo() {
    clearTimeout(attesaFoto);
    attesaFoto = setTimeout(scattaFotoAcquisto, 250);
}
function scattaFotoAcquisto() {
    if (!occhialiColore) return;
    const camera = new THREE.PerspectiveCamera(28, vColore.camera.aspect, 0.05, 100);
    const centro = modello.sfera.center;
    suSfera(30, 10, distanzaPer(modello.sfera.radius * 1.05, camera), centro, camera.position);
    camera.lookAt(centro);
    vColore.renderer.render(vColore.scena, camera);
    fotoAcquisto.src = vColore.renderer.domElement.toDataURL('image/png');
    vColore.renderer.render(vColore.scena, vColore.camera);
}
aggiornaQuantita(1);
PARTI.forEach(function(n) { scegliColore(n, 0); });     // i colori di partenza (quelli del modello)


// =====================================================================
// il giro di animazione unico per tutti i visualizzatori
// =====================================================================
const orologio = new THREE.Clock();
let pronto = false;
function ciclo() {
    const dt = Math.min(orologio.getDelta(), 0.05);
    viste.forEach(function(v) {
        if (!v.visibile) return;
        if (pronto && v.aggiorna) v.aggiorna(dt);
        v.renderer.render(v.scena, v.camera);
    });
    requestAnimationFrame(ciclo);
}
requestAnimationFrame(ciclo);

const testata = document.getElementById('testata');
window.addEventListener('scroll', function() {
    testata.classList.toggle('scorsa', window.scrollY > 40);
}, { passive: true });

modelloPronto.then(function() {
    scrittaCarica.hidden = true;
    avviaEroe();
    avviaCasco();
    avviaEsploso();
    avviaColore();
    pronto = true;
    orologio.getDelta();
    requestAnimationFrame(function() {
        creaGalleria();
        scattaFotoAcquisto();
    });
}).catch(function(e) {
    console.warn('Modello non caricato:', e);
    scrittaCarica.textContent = 'Modello non disponibile';
});


// =====================================================================
// 7. prova: fotocamera + riconoscimento del volto (MediaPipe Face Landmarker)
// =====================================================================
const MEDIAPIPE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODELLO_VOLTO = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

const LARGHEZZA_OCCHIALI = 1.12;    // quanto sono larghi rispetto al volto (1 = da una tempia all'altra)
const ABBASSA = 0.035;              // di quanto scendono rispetto alla radice del naso

const finestraProva = document.getElementById('prova');
const inquadratura = finestraProva.querySelector('.prova-inquadratura');
const specchio = finestraProva.querySelector('.prova-specchio');
const video = finestraProva.querySelector('video');
const statoProva = finestraProva.querySelector('.prova-stato');
const fotoScattata = finestraProva.querySelector('.prova-foto');
const bottoneScatta = document.getElementById('scatta');
const bottoneRiprova = document.getElementById('riprova');
const linkScarica = document.getElementById('scarica');
const bottoneChiudi = finestraProva.querySelector('.prova-chiudi');

let flusso = null;
let landmarker = null;
let landmarkerInArrivo = null;
let idAnimazione = 0;
let ultimoTempo = -1;
let W = 1280, H = 720;
let apertoDa = null;

const provaScena = new THREE.Scene();
const provaCamera = new THREE.OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, -10000, 10000);
const provaRenderer = nuovoRenderer({ alpha: true, preserveDrawingBuffer: true });
provaRenderer.setClearColor(0x000000, 0);
specchio.appendChild(provaRenderer.domElement);
illumina(provaScena, provaRenderer);

// "volto" segue la testa: origine sulla radice del naso, 1 unità = larghezza del volto
const volto = new THREE.Group();
volto.visible = false;
provaScena.add(volto);

// una testa invisibile: nasconde l'elastico quando passa dietro la testa
const testa = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), new THREE.MeshBasicMaterial({ colorWrite: false }));
testa.renderOrder = -1;
testa.position.set(0, -0.12, -0.62);
testa.scale.set(0.47, 0.72, 0.62);
volto.add(testa);

let occhialiProva = null;

// una copia degli occhiali del configuratore (stessi materiali → stessi colori, anche se li cambi)
function preparaOcchialiProva() {
    const copiaProva = occhialiColore.radice.clone(true);
    const m = modello.misure;
    // il retro della scocca appena dietro la radice del naso
    copiaProva.position.z = -m.scocca.min.z - 0.1;

    // l'elastico del modello resterebbe davanti agli occhi: lo nascondiamo e mettiamo una fascia
    // che dai lati della scocca gira dietro la testa (dietro la testa la copre la "testa invisibile")
    const elastico = copiaProva.getObjectByName('elastico');
    let materiale = null;
    elastico.traverse(function(o) { if (o.isMesh && !materiale) materiale = o.material; });
    elastico.visible = false;
    materiale.side = THREE.DoubleSide;          // stesso materiale del configuratore: segue il colore scelto
    const scalaProva = LARGHEZZA_OCCHIALI / LARGHEZZA;
    const xc = (m.elastico.min.x + m.elastico.max.x) / 2;
    const xa = (m.elastico.max.x - m.elastico.min.x) / 2 * 0.96;
    const ya = (m.elastico.min.y + m.elastico.max.y) / 2;
    const za = modello.perno.z - 0.04;
    // il retro della testa, in coordinate degli occhiali
    const retro = testa.position.z / scalaProva - copiaProva.position.z - testa.scale.z / scalaProva - 0.05;
    const D = za - retro;
    const punti = [], normali = [];
    for (let i = 0; i < PUNTI_FASCIA; i++) {
        const f = -Math.PI / 2 + Math.PI * i / (PUNTI_FASCIA - 1);
        const s = Math.sin(f);
        // un ovale "pieno": resta largo lungo i lati della testa e si chiude dietro
        punti.push(new THREE.Vector3(xc + xa * Math.sign(s) * Math.pow(Math.abs(s), 0.35), ya, za - D * Math.cos(f)));
        normali.push(new THREE.Vector3(0, 1, 0));
    }
    const fascia = creaFascia(materiale);
    disegnaFascia(fascia, punti, normali, (m.elastico.max.y - m.elastico.min.y) * 0.9, 0.035);
    copiaProva.add(fascia);

    const gruppo = new THREE.Group();
    gruppo.add(copiaProva);
    gruppo.scale.setScalar(LARGHEZZA_OCCHIALI / LARGHEZZA);
    gruppo.position.y = -ABBASSA;
    return gruppo;
}

function caricaLandmarker() {
    if (landmarkerInArrivo) return landmarkerInArrivo;
    landmarkerInArrivo = (async function() {
        let vision;
        try { vision = await import(MEDIAPIPE + '/vision_bundle.mjs'); }
        catch (e) { vision = await import(MEDIAPIPE + '/+esm'); }
        const fileset = await vision.FilesetResolver.forVisionTasks(MEDIAPIPE + '/wasm');
        const opzioni = function(delegate) {
            return { baseOptions: { modelAssetPath: MODELLO_VOLTO, delegate: delegate }, runningMode: 'VIDEO', numFaces: 1 };
        };
        try { return await vision.FaceLandmarker.createFromOptions(fileset, opzioni('GPU')); }
        catch (e) { return await vision.FaceLandmarker.createFromOptions(fileset, opzioni('CPU')); }
    })();
    landmarkerInArrivo.catch(function() { landmarkerInArrivo = null; });
    return landmarkerInArrivo;
}

function mostraStato(testo) {
    statoProva.textContent = testo;
    statoProva.hidden = !testo;
}

function adattaInquadratura() {
    const spazio = inquadratura.parentElement;
    const maxL = spazio.clientWidth;
    const maxA = Math.max(200, window.innerHeight * 0.66);
    let l = maxL, a = maxL * H / W;
    if (a > maxA) { a = maxA; l = a * W / H; }
    inquadratura.style.width = Math.round(l) + 'px';
    inquadratura.style.height = Math.round(a) + 'px';
    provaRenderer.setSize(Math.round(l), Math.round(a));
}

async function apriProva(e) {
    apertoDa = e && e.currentTarget;
    finestraProva.hidden = false;
    document.body.classList.add('prova-aperta');
    bottoneChiudi.focus();
    mostraFotoScattata(false);
    adattaInquadratura();

    if (!modello) {
        mostraStato('Caricamento degli occhiali…');
        try { await modelloPronto; } catch (err) { mostraStato('Modello non disponibile.'); return; }
        if (finestraProva.hidden) return;
    }
    if (!occhialiProva) {
        occhialiProva = preparaOcchialiProva();
        volto.add(occhialiProva);
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        mostraStato('La fotocamera non è disponibile: apri la pagina da https o da localhost.');
        return;
    }
    mostraStato('Avvio della fotocamera…');
    try {
        flusso = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false
        });
    } catch (err) {
        console.warn(err);
        mostraStato('Non è stato possibile usare la fotocamera. Controlla i permessi del browser.');
        return;
    }
    if (finestraProva.hidden) { fermaFotocamera(); return; }

    video.srcObject = flusso;
    await video.play().catch(function() {});
    W = video.videoWidth || 1280;
    H = video.videoHeight || 720;
    provaCamera.left = -W / 2;
    provaCamera.right = W / 2;
    provaCamera.top = H / 2;
    provaCamera.bottom = -H / 2;
    provaCamera.updateProjectionMatrix();
    adattaInquadratura();

    if (!landmarker) {
        mostraStato('Caricamento del riconoscimento del volto…');
        try { landmarker = await caricaLandmarker(); }
        catch (err) {
            console.warn(err);
            mostraStato('Il riconoscimento del volto non si è caricato. Controlla la connessione e riprova.');
            return;
        }
    }
    if (finestraProva.hidden) return;
    mostraStato('Inquadra il tuo volto');
    bottoneScatta.disabled = false;
    ultimoTempo = -1;
    cancelAnimationFrame(idAnimazione);
    idAnimazione = requestAnimationFrame(passoProva);
}

const TEMPIA_DX = 234, TEMPIA_SX = 454, FRONTE = 10, MENTO = 152, RADICE_NASO = 168;
const vX = new THREE.Vector3(), vY = new THREE.Vector3(), vZ = new THREE.Vector3();
const matrice = new THREE.Matrix4();
const rotazioneVolto = new THREE.Quaternion();
const posizioneVolto = new THREE.Vector3();
let primoFotogramma = true;

function punto(p, fuori) {
    return fuori.set(p.x * W - W / 2, -(p.y * H - H / 2), -p.z * W);
}

function seguiVolto(punti) {
    const dx = punto(punti[TEMPIA_DX], new THREE.Vector3());
    const sx = punto(punti[TEMPIA_SX], new THREE.Vector3());
    const su = punto(punti[FRONTE], new THREE.Vector3());
    const giu = punto(punti[MENTO], new THREE.Vector3());
    punto(punti[RADICE_NASO], posizioneVolto);

    vX.subVectors(sx, dx);
    const larghezza = vX.length();
    vX.normalize();
    vY.subVectors(su, giu);
    vY.addScaledVector(vX, -vY.dot(vX)).normalize();
    vZ.crossVectors(vX, vY);
    rotazioneVolto.setFromRotationMatrix(matrice.makeBasis(vX, vY, vZ));

    const t = primoFotogramma ? 1 : 0.55;
    volto.position.lerp(posizioneVolto, t);
    volto.quaternion.slerp(rotazioneVolto, t);
    volto.scale.setScalar(THREE.MathUtils.lerp(volto.scale.x, larghezza, t));
    primoFotogramma = false;
}

function passoProva() {
    if (finestraProva.hidden) return;
    if (landmarker && video.readyState >= 2 && video.currentTime !== ultimoTempo) {
        ultimoTempo = video.currentTime;
        const risultato = landmarker.detectForVideo(video, performance.now());
        const punti = risultato.faceLandmarks && risultato.faceLandmarks[0];
        if (punti) {
            seguiVolto(punti);
            volto.visible = true;
            mostraStato('');
        } else {
            volto.visible = false;
            primoFotogramma = true;
            mostraStato('Inquadra il tuo volto');
        }
    }
    provaRenderer.render(provaScena, provaCamera);
    idAnimazione = requestAnimationFrame(passoProva);
}

function scattaFoto() {
    const foto = document.createElement('canvas');
    foto.width = W;
    foto.height = H;
    const ctx = foto.getContext('2d');
    ctx.translate(W, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, W, H);
    provaRenderer.render(provaScena, provaCamera);
    ctx.drawImage(provaRenderer.domElement, 0, 0, W, H);
    // la firma in basso, dritta (non specchiata)
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.font = 'bold ' + Math.round(H * 0.05) + 'px Anton, Impact, sans-serif';
    ctx.fillStyle = '#d4ff3a';
    ctx.fillText('SKI GOGGLES', H * 0.04, H * 0.95);
    const url = foto.toDataURL('image/png');
    fotoScattata.src = url;
    linkScarica.href = url;
    mostraFotoScattata(true);
    inquadratura.classList.remove('flash');
    void inquadratura.offsetWidth;
    inquadratura.classList.add('flash');
}

function mostraFotoScattata(si) {
    fotoScattata.hidden = !si;
    linkScarica.hidden = !si;
    bottoneRiprova.hidden = !si;
    bottoneScatta.hidden = si;
    if (si) linkScarica.focus();
}

function fermaFotocamera() {
    if (flusso) flusso.getTracks().forEach(function(t) { t.stop(); });
    flusso = null;
    video.srcObject = null;
}

function chiudiProva() {
    finestraProva.hidden = true;
    document.body.classList.remove('prova-aperta');
    cancelAnimationFrame(idAnimazione);
    fermaFotocamera();
    volto.visible = false;
    primoFotogramma = true;
    bottoneScatta.disabled = true;
    if (apertoDa) apertoDa.focus({ preventScroll: true });
}

document.querySelectorAll('[data-apri-prova]').forEach(function(b) { b.addEventListener('click', apriProva); });
bottoneChiudi.addEventListener('click', chiudiProva);
bottoneScatta.addEventListener('click', scattaFoto);
bottoneRiprova.addEventListener('click', function() {
    mostraFotoScattata(false);
    bottoneScatta.focus();
});
finestraProva.addEventListener('click', function(e) { if (e.target === finestraProva) chiudiProva(); });
document.addEventListener('keydown', function(e) { if (e.key === 'Escape' && !finestraProva.hidden) chiudiProva(); });
window.addEventListener('resize', function() { if (!finestraProva.hidden) adattaInquadratura(); });
