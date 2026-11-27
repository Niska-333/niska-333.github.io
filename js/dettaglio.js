// dettaglio.js – la pagina dei singoli occhiali:
//   1. il visore 3D (si gira trascinando)
//   2. la galleria con le viste (frontale, laterale, retro, superiore, sottostante):
//      si scorre con le frecce ‹ › o con i tasti ← → della tastiera
//   3. "Prova modello": apre la fotocamera, riconosce il volto e ci appoggia sopra gli occhiali;
//      si può scattare una foto e scaricarla
// Il file da mostrare è scritto nella pagina: <body data-modello="...">
import * as THREE from 'three';
import { caricaOcchiali, illumina } from './occhiali.js';

const file = document.body.dataset.modello;


// =====================================================================
// 1. il visore 3D
// =====================================================================
const visore = document.getElementById('visore');
const scena = new THREE.Scene();
scena.background = new THREE.Color('#f4f1eb');
const camera = new THREE.PerspectiveCamera(40, visore.clientWidth / visore.clientHeight, 0.1, 100);
camera.position.set(0, 0, 4.2);
camera.lookAt(0, 0, 0);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(visore.clientWidth, visore.clientHeight);
visore.appendChild(renderer.domElement);
illumina(scena, renderer);

const perno = new THREE.Group();        // gira lui, il modello sta dentro
scena.add(perno);
let occhiali = null;                    // il modello, quando è caricato

const stato = document.createElement('p');
stato.className = 'scheda-stato';
stato.textContent = 'Caricamento…';
visore.appendChild(stato);

const aiuto = document.createElement('p');
aiuto.className = 'visore-aiuto';
aiuto.textContent = 'Trascina per ruotare · rotella o pizzico per lo zoom';
visore.appendChild(aiuto);

const bottoneProva = document.getElementById('prova-modello');

caricaOcchiali(file, function(modello) {
    occhiali = modello;
    perno.add(occhiali);
    stato.remove();
    bottoneProva.disabled = false;
    // le foto della galleria: al fotogramma dopo, quando materiali e luci sono pronti
    requestAnimationFrame(function() { requestAnimationFrame(fotografaViste); });
}, function(e) {
    console.warn('Modello non caricato:', file, e);
    stato.textContent = 'Modello non disponibile';
});

// i comandi:
//   - mouse:    trascina = ruota          rotella = zoom
//   - touchpad: clic e trascina = ruota   pizzico = zoom
//   - touch:    un dito = ruota           due dita (pizzico) = zoom
//   - tastiera: + e - = zoom (dopo aver cliccato sugli occhiali)
const asseY = new THREE.Vector3(0, 1, 0);
const asseX = new THREE.Vector3(1, 0, 0);
const tela = renderer.domElement;
tela.tabIndex = 0;                      // così il visore può ricevere i tasti + e -
tela.setAttribute('aria-label', 'Occhiali 3D: trascina per ruotarli, rotella, pizzico o + e - per lo zoom');

const DISTANZA_INIZIALE = camera.position.z;
const ZOOM_MIN = 1.6;                   // più vicino di così si entra negli occhiali
const ZOOM_MAX = 9;
let distanzaScelta = DISTANZA_INIZIALE;

function zoom(fattore) {
    // fattore > 1 allontana, < 1 avvicina
    distanzaScelta = THREE.MathUtils.clamp(distanzaScelta * fattore, ZOOM_MIN, ZOOM_MAX);
}

const puntatori = new Map();            // le dita (o il mouse) appoggiati e la loro posizione
let distanzaDita = 0;                   // distanza tra due dita, per il pizzico

tela.addEventListener('pointerdown', function(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    tela.setPointerCapture(e.pointerId);
    puntatori.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (puntatori.size === 2) {
        const [a, b] = [...puntatori.values()];
        distanzaDita = Math.hypot(a.x - b.x, a.y - b.y);
    }
});
tela.addEventListener('pointermove', function(e) {
    const prima = puntatori.get(e.pointerId);
    if (!prima) return;
    const dopo = { x: e.clientX, y: e.clientY };
    puntatori.set(e.pointerId, dopo);

    if (puntatori.size === 1) {
        inMovimento = false;            // giri a mano: la vista scelta smette di "tirare"
        perno.rotateOnWorldAxis(asseY, (dopo.x - prima.x) * 0.01);
        perno.rotateOnWorldAxis(asseX, (dopo.y - prima.y) * 0.01);
    } else if (puntatori.size === 2) {
        const [a, b] = [...puntatori.values()];
        const nuovaDistanza = Math.hypot(a.x - b.x, a.y - b.y);
        if (distanzaDita > 0) zoom(distanzaDita / nuovaDistanza);
        distanzaDita = nuovaDistanza;
    }
});
function lascia(e) {
    puntatori.delete(e.pointerId);
    distanzaDita = 0;
}
tela.addEventListener('pointerup', lascia);
tela.addEventListener('pointercancel', lascia);

// rotella del mouse e pizzico del touchpad (arriva come rotella con ctrlKey = true)
tela.addEventListener('wheel', function(e) {
    e.preventDefault();                 // la pagina non scorre mentre fai zoom sugli occhiali
    const passo = e.deltaMode === 0 ? e.deltaY : e.deltaY * 40;   // righe → pixel
    zoom(Math.exp(passo * (e.ctrlKey ? 0.01 : 0.0015)));
}, { passive: false });

// Safari su Mac: il pizzico sul touchpad arriva come "gesture"
let scalaGesto = 1;
tela.addEventListener('gesturestart', function(e) { e.preventDefault(); scalaGesto = 1; });
tela.addEventListener('gesturechange', function(e) {
    e.preventDefault();
    zoom(scalaGesto / e.scale);
    scalaGesto = e.scale;
});

tela.addEventListener('keydown', function(e) {
    if (e.key === '+' || e.key === '=') zoom(0.9);
    else if (e.key === '-') zoom(1.1);
    else return;
    e.preventDefault();
});


// =====================================================================
// 2. la galleria delle viste
// =====================================================================
// la camera resta ferma davanti; per ogni vista giriamo gli occhiali (rotazione x, y, z in radianti)
const VISTE = {
    frontale:    [0, 0, 0],
    laterale:    [0, -Math.PI / 2, 0],
    retro:       [0, Math.PI, 0],
    superiore:   [Math.PI / 2, 0, 0],
    sottostante: [-Math.PI / 2, 0, 0]
};
function rotazioneVista(nome) {
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(...VISTE[nome]));
}

const bottoniVista = Array.from(document.querySelectorAll('.galleria-item'));
const frecciaPrima = document.querySelector('.galleria-freccia-prima');
const frecciaDopo = document.querySelector('.galleria-freccia-dopo');
const obiettivo = new THREE.Quaternion();
let inMovimento = false;                // true mentre gli occhiali girano verso la vista scelta
let indice = 0;                         // la vista scelta

function vaiAllaVista(i) {
    indice = THREE.MathUtils.clamp(i, 0, bottoniVista.length - 1);
    const bottone = bottoniVista[indice];
    obiettivo.copy(rotazioneVista(bottone.dataset.vista));
    inMovimento = true;
    bottoniVista.forEach(function(b) {
        const scelto = b === bottone;
        b.classList.toggle('selected', scelto);
        b.setAttribute('aria-current', scelto ? 'true' : 'false');
    });
    // la foto scelta diventa visibile nella galleria (block: 'nearest' = la pagina non salta su o giù)
    bottone.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    frecciaPrima.disabled = indice === 0;
    frecciaDopo.disabled = indice === bottoniVista.length - 1;
}

bottoniVista.forEach(function(b, i) {
    b.addEventListener('click', function() { vaiAllaVista(i); });
});
frecciaPrima.addEventListener('click', function() { vaiAllaVista(indice - 1); });
frecciaDopo.addEventListener('click', function() { vaiAllaVista(indice + 1); });

// i tasti ← → della tastiera (non mentre è aperta la prova con la fotocamera)
document.addEventListener('keydown', function(e) {
    if (!finestraProva.hidden) return;
    if (e.target.closest && e.target.closest('input, textarea, select')) return;
    if (e.key === 'ArrowLeft') vaiAllaVista(indice - 1);
    else if (e.key === 'ArrowRight') vaiAllaVista(indice + 1);
    else return;
    e.preventDefault();
    if (document.activeElement && document.activeElement.classList.contains('galleria-item')) {
        bottoniVista[indice].focus({ preventScroll: true });
    }
});

vaiAllaVista(0);
perno.quaternion.copy(obiettivo);       // si parte già in vista frontale

// fotografiamo il modello da ogni vista con lo stesso renderer del visore, poi rimettiamo tutto com'era
function fotografaViste() {
    const LARGHEZZA = 400, ALTEZZA = 300;
    const rotazione = perno.quaternion.clone();
    const W = tela.width, H = tela.height;
    const rapporto = LARGHEZZA / ALTEZZA;
    const sh = Math.min(H, W / rapporto) * 0.85;
    const sw = sh * rapporto;
    const sx = (W - sw) / 2, sy = (H - sh) / 2;

    const foto = document.createElement('canvas');
    foto.width = LARGHEZZA;
    foto.height = ALTEZZA;
    const ctx = foto.getContext('2d');

    // le foto sempre con lo zoom di partenza, anche se nel visore hai ingrandito
    const distanzaAttuale = camera.position.z;
    camera.position.z = DISTANZA_INIZIALE;

    bottoniVista.forEach(function(b) {
        perno.quaternion.copy(rotazioneVista(b.dataset.vista));
        renderer.render(scena, camera);
        ctx.drawImage(tela, sx, sy, sw, sh, 0, 0, LARGHEZZA, ALTEZZA);
        b.querySelector('img').src = foto.toDataURL('image/jpeg', 0.85);
    });

    perno.quaternion.copy(rotazione);
    camera.position.z = distanzaAttuale;
    renderer.render(scena, camera);
}

renderer.setAnimationLoop(function() {
    if (inMovimento) {
        perno.quaternion.slerp(obiettivo, 0.1);     // gira piano piano verso la vista scelta
        if (perno.quaternion.angleTo(obiettivo) < 0.001) {
            perno.quaternion.copy(obiettivo);
            inMovimento = false;
        }
    }
    // zoom morbido: la camera si avvicina piano piano alla distanza scelta
    camera.position.z = THREE.MathUtils.lerp(camera.position.z, distanzaScelta, 0.15);
    renderer.render(scena, camera);
});

window.addEventListener('resize', function() {
    camera.aspect = visore.clientWidth / visore.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(visore.clientWidth, visore.clientHeight);
    if (!finestraProva.hidden) adattaInquadratura();
});


// =====================================================================
// 3. prova modello: fotocamera + riconoscimento del volto (MediaPipe Face Landmarker)
// =====================================================================
const MEDIAPIPE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const MODELLO_VOLTO = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

// quanto sono larghi gli occhiali rispetto al volto (1 = da una tempia all'altra)
const LARGHEZZA_OCCHIALI = 1.05;
// di quanto abbassare gli occhiali rispetto alla radice del naso (in larghezze del volto)
const ABBASSA = 0.03;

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

let flusso = null;              // lo stream della fotocamera
let landmarker = null;          // il riconoscimento del volto, quando è pronto
let landmarkerInArrivo = null;
let idAnimazione = 0;
let ultimoTempo = -1;
let W = 1280, H = 720;          // le dimensioni del video, in pixel

// la scena della prova: sfondo trasparente (sotto c'è il video), camera "piatta" grande come il video
const provaScena = new THREE.Scene();
const provaCamera = new THREE.OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, -10000, 10000);
const provaRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
provaRenderer.setClearColor(0x000000, 0);
provaRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
specchio.appendChild(provaRenderer.domElement);
illumina(provaScena, provaRenderer);

// "volto" segue la testa: origine sulla radice del naso, 1 unità = larghezza del volto
const volto = new THREE.Group();
volto.visible = false;
provaScena.add(volto);

// una testa invisibile: non si vede ma nasconde le stanghette quando passano dietro la testa
const testa = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 24),
    new THREE.MeshBasicMaterial({ colorWrite: false })
);
testa.renderOrder = -1;                 // va disegnata per prima
testa.position.set(0, -0.15, -0.62);
testa.scale.set(0.46, 0.7, 0.62);
volto.add(testa);

let occhialiProva = null;

// una copia degli occhiali per la prova, con il "ponte" (centro, davanti) nell'origine e larga 1
function preparaOcchialiProva() {
    const copia = occhiali.clone(true);
    copia.traverse(function(o) {
        if (!o.isMesh) return;
        const adatta = function(m) {
            // le lenti trasparenti "vere" (transmission) su sfondo trasparente diventerebbero nere:
            // per la prova usiamo una semplice trasparenza
            if (!m || !m.transmission) return m;
            const c = m.clone();
            c.transmission = 0;
            c.transparent = true;
            c.opacity = 0.35;
            c.depthWrite = false;
            return c;
        };
        o.material = Array.isArray(o.material) ? o.material.map(adatta) : adatta(o.material);
    });
    const box = new THREE.Box3().setFromObject(copia);
    const misure = box.getSize(new THREE.Vector3());
    const centro = box.getCenter(new THREE.Vector3());
    // il punto d'appoggio: al centro in larghezza e altezza, un po' dietro il fronte degli occhiali
    copia.position.sub(new THREE.Vector3(centro.x, centro.y, box.max.z - misure.x * 0.12));
    const gruppo = new THREE.Group();
    gruppo.add(copia);
    gruppo.scale.setScalar(LARGHEZZA_OCCHIALI / misure.x);
    gruppo.position.y = -ABBASSA;
    return gruppo;
}

// carica MediaPipe la prima volta che serve
function caricaLandmarker() {
    if (landmarkerInArrivo) return landmarkerInArrivo;
    landmarkerInArrivo = (async function() {
        let vision;
        try { vision = await import(MEDIAPIPE + '/vision_bundle.mjs'); }
        catch (e) { vision = await import(MEDIAPIPE + '/+esm'); }
        const fileset = await vision.FilesetResolver.forVisionTasks(MEDIAPIPE + '/wasm');
        const opzioni = function(delegate) {
            return {
                baseOptions: { modelAssetPath: MODELLO_VOLTO, delegate: delegate },
                runningMode: 'VIDEO',
                numFaces: 1
            };
        };
        try { return await vision.FaceLandmarker.createFromOptions(fileset, opzioni('GPU')); }
        catch (e) { return await vision.FaceLandmarker.createFromOptions(fileset, opzioni('CPU')); }
    })();
    landmarkerInArrivo.catch(function() { landmarkerInArrivo = null; });   // al prossimo click riprova
    return landmarkerInArrivo;
}

function mostraStato(testo) {
    statoProva.textContent = testo;
    statoProva.hidden = !testo;
}

// l'inquadratura ha le stesse proporzioni del video e sta tutta nella finestra
function adattaInquadratura() {
    const spazio = inquadratura.parentElement;
    const maxL = spazio.clientWidth;
    const maxA = Math.max(200, window.innerHeight * 0.68);
    let l = maxL, a = maxL * H / W;
    if (a > maxA) { a = maxA; l = a * W / H; }
    inquadratura.style.width = Math.round(l) + 'px';
    inquadratura.style.height = Math.round(a) + 'px';
    provaRenderer.setSize(Math.round(l), Math.round(a));
}

async function apriProva() {
    if (!occhiali) return;
    finestraProva.hidden = false;
    document.body.classList.add('prova-aperta');
    bottoneChiudi.focus();
    mostraFotoScattata(false);
    adattaInquadratura();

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
            video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false
        });
    } catch (e) {
        console.warn(e);
        mostraStato('Non è stato possibile usare la fotocamera. Controlla i permessi del browser.');
        return;
    }
    if (finestraProva.hidden) { fermaFotocamera(); return; }   // chiusa nel frattempo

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
        try {
            landmarker = await caricaLandmarker();
        } catch (e) {
            console.warn(e);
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

// i punti del volto che usiamo (numeri dei landmark di MediaPipe)
const TEMPIA_DX = 234, TEMPIA_SX = 454, FRONTE = 10, MENTO = 152, RADICE_NASO = 168;
const vX = new THREE.Vector3(), vY = new THREE.Vector3(), vZ = new THREE.Vector3();
const matrice = new THREE.Matrix4();
const rotazioneVolto = new THREE.Quaternion();
const posizioneVolto = new THREE.Vector3();
let primoFotogramma = true;

// da coordinate di MediaPipe (0–1, y in giù, z verso lo schermo) a pixel della scena
function punto(p, fuori) {
    return fuori.set(p.x * W - W / 2, -(p.y * H - H / 2), -p.z * W);
}

function seguiVolto(punti) {
    const dx = punto(punti[TEMPIA_DX], new THREE.Vector3());
    const sx = punto(punti[TEMPIA_SX], new THREE.Vector3());
    const su = punto(punti[FRONTE], new THREE.Vector3());
    const giu = punto(punti[MENTO], new THREE.Vector3());
    punto(punti[RADICE_NASO], posizioneVolto);

    // gli assi della testa: x da una tempia all'altra, y dal mento alla fronte, z verso la camera
    vX.subVectors(sx, dx);
    const larghezza = vX.length();
    vX.normalize();
    vY.subVectors(su, giu);
    vY.addScaledVector(vX, -vY.dot(vX)).normalize();
    vZ.crossVectors(vX, vY);
    rotazioneVolto.setFromRotationMatrix(matrice.makeBasis(vX, vY, vZ));

    // un po' di morbidezza, così gli occhiali non tremano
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

// la foto: il video e gli occhiali, specchiati come li vedi sullo schermo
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
    const url = foto.toDataURL('image/png');
    fotoScattata.src = url;
    linkScarica.href = url;
    mostraFotoScattata(true);
    inquadratura.classList.remove('flash');
    void inquadratura.offsetWidth;          // fa ripartire l'animazione del flash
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
    bottoneProva.focus();
}

bottoneProva.addEventListener('click', apriProva);
bottoneChiudi.addEventListener('click', chiudiProva);
bottoneScatta.addEventListener('click', scattaFoto);
bottoneRiprova.addEventListener('click', function() {
    mostraFotoScattata(false);
    bottoneScatta.focus();
});
// clic sullo sfondo scuro o tasto Esc = chiude
finestraProva.addEventListener('click', function(e) {
    if (e.target === finestraProva) chiudiProva();
});
document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape' && !finestraProva.hidden) chiudiProva();
});
