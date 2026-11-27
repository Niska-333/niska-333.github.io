// occhiali.js – il codice in comune tra la galleria (index.html) e le pagine dei singoli occhiali:
// l'elenco dei modelli, le correzioni per ogni file, il caricamento e la preparazione del modello 3D
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Rhino3dmLoader } from 'three/addons/loaders/3DMLoader.js';

// i modelli della cartella models: file, autore e pagina che si apre cliccando il render
export const MODELLI = [
    { file: 'SofiaBezzicheri.glb',    autore: 'Sofia Bezzicheri',  pagina: 'occhiali-sofia-bezzicheri.html' },
    { file: 'alessandromorri.glb',    autore: 'Alessandro Morri',  pagina: 'occhiali-alessandro-morri.html' },
    { file: 'fabbri_Edoardo.glb',     autore: 'Edoardo Fabbri',    pagina: 'occhiali-edoardo-fabbri.html' },
    { file: 'federicacancello.glb',   autore: 'Federica Cancello', pagina: 'occhiali-federica-cancello.html' },
    { file: 'giacomocerioni.glb',     autore: 'Giacomo Cerioni',   pagina: 'occhiali-giacomo-cerioni.html' },
    { file: 'giuliacamasso.glb',      autore: 'Giulia Camasso',    pagina: 'occhiali-giulia-camasso.html' },
    { file: 'lucagiorgetti.glb',      autore: 'Luca Giorgetti',    pagina: 'occhiali-luca-giorgetti.html' },
    { file: 'luigiboccarossa.glb',    autore: 'Luigi Boccarossa',  pagina: 'occhiali-luigi-boccarossa.html' },
    { file: 'niccolocasanova.glb',    autore: 'Niccolò Casanova',  pagina: 'occhiali-niccolo-casanova.html' },
    { file: 'takwaguezguez(1).glb',   autore: 'Takwa Guezguez',    pagina: 'occhiali-takwa-guezguez.html' }
];

// le correzioni per i singoli modelli, così tutti partono dalla vista frontale:
//   rotazione = [x, y, z] in radianti, applicata prima di centrare il modello
//   rimuovi   = funzione che dice quali oggetti del file togliere
const CORREZIONI = {
    // è sotto sopra: lo giriamo di 180° attorno all'asse che guarda la camera
    'fabbri_Edoardo.glb':   { rotazione: [0, 0, Math.PI] },
    // le stanghette puntano verso la camera: lo giriamo di 180° per vederlo da davanti
    'giacomocerioni.glb':   { rotazione: [0, Math.PI, 0] },
    // togliamo il volto (oggetti "testa_sx" e "testa_dx", materiale "testa")
    'federicacancello.glb': { rimuovi: function(o) {
        return /^testa/i.test(o.name) || (o.material && o.material.name === 'testa');
    } },
    // file di Rhino: in Rhino l'alto è l'asse Z, in Three.js è Y → ruotiamo di -90° su X.
    // Togliamo il cilindro sotto gli occhiali, che è nel layer "Base"
    'niccolocasanova.glb':  { rotazione: [-Math.PI / 2, 0, 0], rimuovi: function(o, layers) {
        const attr = o.userData && o.userData.attributes;
        const layer = attr && layers ? layers[attr.layerIndex] : null;
        return !!layer && /^base$/i.test(layer.name);
    } }
};

const loaderGLB = new GLTFLoader();
// alcuni file in models sono in realtà file di Rhino (.3dm) con l'estensione .glb:
// li riconosciamo dai primi byte e li apriamo con il loader di Rhino
const loader3DM = new Rhino3dmLoader();
loader3DM.setLibraryPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/rhino3dm/');

// carica un file e capisce da solo se è un .glb vero o un file di Rhino
function caricaFile(url, fatto, errore) {
    fetch(url).then(function(r) {
        if (!r.ok) throw new Error(r.status);
        return r.arrayBuffer();
    }).then(function(dati) {
        const inizio = new TextDecoder().decode(new Uint8Array(dati, 0, 20));
        if (inizio.startsWith('glTF')) {
            loaderGLB.parse(dati, 'models/', function(gltf) { fatto(gltf.scene); }, errore);
        } else if (inizio.startsWith('3D Geometry')) {
            loader3DM.parse(dati, fatto, errore);
        } else {
            throw new Error('formato sconosciuto');
        }
    }).catch(errore);
}

// sistema il modello appena caricato: toglie il superfluo e lo gira in vista frontale
function preparaModello(modello, correzione) {
    const layers = modello.userData && modello.userData.layers;
    const daTogliere = [];
    modello.traverse(function(o) {
        // teniamo solo le superfici: linee, curve, punti, luci e testi del file non servono
        // (in alcuni file sono sparsi lontano e fanno sembrare gli occhiali piccolissimi)
        if (o.isLine || o.isPoints || o.isSprite || o.isLight) { daTogliere.push(o); return; }
        if (correzione.rimuovi && correzione.rimuovi(o, layers)) { daTogliere.push(o); return; }
        if (o.isMesh) {
            // togliamo la "normal map" (le righe in rilievo dell'elastico): nel file mancano le tangenti
            // e dietro la lente trasparente il calcolo sbagliato si vede come quadratini neri
            (Array.isArray(o.material) ? o.material : [o.material]).forEach(function(m) {
                if (m && m.normalMap) { m.normalMap = null; m.needsUpdate = true; }
            });
        }
    });
    daTogliere.forEach(function(o) { o.removeFromParent(); });

    const ruotato = new THREE.Group();
    ruotato.add(modello);
    if (correzione.rotazione) ruotato.rotation.set(...correzione.rotazione);
    ruotato.updateMatrixWorld(true);
    return ruotato;
}

// carica il modello già pronto: girato in vista frontale (il davanti guarda verso +z),
// centrato nell'origine e grande sempre uguale (sta in una sfera di raggio 1.3)
export function caricaOcchiali(file, fatto, errore) {
    caricaFile('models/' + encodeURIComponent(file), function(caricato) {
        const modello = preparaModello(caricato, CORREZIONI[file] || {});
        const box = new THREE.Box3().setFromObject(modello);
        const raggio = box.getBoundingSphere(new THREE.Sphere()).radius || 1;
        modello.position.sub(box.getCenter(new THREE.Vector3()));
        const occhiali = new THREE.Group();
        occhiali.add(modello);
        occhiali.scale.setScalar(1.3 / raggio);
        occhiali.updateMatrixWorld(true);
        fatto(occhiali);
    }, errore);
}

// luci e riflessi uguali per tutti i visualizzatori
export function illumina(scena, renderer) {
    scena.add(new THREE.HemisphereLight('#ffffff', '#d9d2c5', 0.8));
    const luce = new THREE.DirectionalLight('#ffffff', 1.8);
    luce.position.set(3, 5, 4);
    scena.add(luce);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scena.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scena.environmentIntensity = 0.4;
}
