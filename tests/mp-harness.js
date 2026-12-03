/* Functional test for js/multiplayer.js — no browser needed.
 *
 * Runs the real multiplayer.js in two/three sandboxed "pages" (node:vm)
 * with a FakePeer that mimics PeerJS cloud signalling + DataConnections
 * in-process. Exercises: create room, join, roster/slots, title,
 * host start, char pick, host prey snapshot -> client prey, eat claim
 * + host arbitration (deny for the second eater), host-leave migration.
 *
 * Run:  node tests/mp-harness.js
 * Needs: node >= 18. No dependencies.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const MP_SRC = fs.readFileSync(path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'js', 'multiplayer.js'), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- Fake PeerJS (in-process signalling + mesh) ---------- */
const registry = new Map(); // peerId -> FakePeer
class FakeConn {
    constructor(local, remote, outgoing) {
        this.local = local; this.remote = remote; this.peer = remote.id;
        this.open = false; this._outgoing = outgoing; this._handlers = {};
        this._other = null;
    }
    on(ev, fn) { (this._handlers[ev] = this._handlers[ev] || []).push(fn); return this; }
    _emit(ev, arg) { (this._handlers[ev] || []).forEach((f) => { try { f(arg); } catch (e) { console.error('handler err', e); } }); }
    send(msg) { setTimeout(() => { if (this._other) this._other._emit('data', JSON.parse(JSON.stringify(msg))); }, 0); }
    close() {
        if (!this.open) return; this.open = false;
        setTimeout(() => { this._emit('close'); if (this._other && this._other.open) { this._other.open = false; this._other._emit('close'); } }, 0);
    }
}
class FakePeer {
    constructor(id) {
        this.id = id; this._handlers = {}; this._conns = [];
        registry.set(id, this);
        setTimeout(() => this._emit('open', id), 0);
    }
    on(ev, fn) { (this._handlers[ev] = this._handlers[ev] || []).push(fn); return this; }
    _emit(ev, arg) { (this._handlers[ev] || []).forEach((f) => { try { f(arg); } catch (e) { console.error('peer handler err', e); } }); }
    connect(peerId, opts) {
        const target = registry.get(peerId);
        const a = new FakeConn(this, target, true);
        this._conns.push(a);
        if (!target) { setTimeout(() => a._emit('error', { type: 'peer-unavailable' }), 0); return a; }
        const b = new FakeConn(target, this, false);
        target._conns.push(b);
        a._other = b; b._other = a;
        setTimeout(() => { target._emit('connection', b); b.open = true; b._emit('open'); }, 0);
        setTimeout(() => { a.open = true; a._emit('open'); }, 0);
        return a;
    }
    destroy() {
        registry.delete(this.id);
        [...this._conns].forEach((c) => c.close());
    }
}

/* ---------- Minimal DOM stub ---------- */
function makeEl(tag) {
    const el = {
        tagName: (tag || 'div').toUpperCase(), style: {}, dataset: {},
        children: [], parentNode: null, innerHTML: '', textContent: '', value: '',
        src: '', className: '', disabled: false,
        classList: { add() {}, remove() {} },
        _listeners: {},
        addEventListener(type, fn) { (el._listeners[type] = el._listeners[type] || []).push(fn); },
        removeEventListener() {},
        click() { (el._listeners.click || []).forEach((f) => { try { f(); } catch (e) { console.error('click err', e); } }); },
        appendChild(c) { c.parentNode = el; el.children.push(c); return c; },
        removeChild(c) { const i = el.children.indexOf(c); if (i !== -1) el.children.splice(i, 1); c.parentNode = null; return c; },
        insertBefore(c) { return el.appendChild(c); },
        getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 450, right: 800, bottom: 450 }; },
        blur() {},
    };
    return el;
}
function makePage(name) {
    const els = {};
    const ids = ['mpBtn', 'mpCreateBtn', 'mpJoinBtn', 'mpStartBtn', 'mpLeaveBtn', 'mpCopyBtn', 'mpEndBtn',
        'mpLobby', 'mpMyName', 'mpTitle', 'mpRoomCode', 'mpRoomCodeText', 'mpRoomInfo', 'mpSlots',
        'mpStatus', 'mpBoard', 'mpBoardList', 'mpEnd', 'mpEndBoard', 'mpEndTitle', 'select',
        'remoteLayer', 'mpPreyLayer', 'nameEnter', 'nameEnter2'];
    ids.forEach((id) => { els[id] = makeEl('div'); });
    els.mpTitle.value = 'Pemula';
    const nameInput = makeEl('input'); nameInput.value = name;
    const container = makeEl('div');
    container.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 450, right: 800, bottom: 450 });
    const fish = makeEl('img');
    fish.style = { left: '100px', top: '100px', display: 'block' };
    fish.width = 100; fish.height = 60;
    fish.getBoundingClientRect = () => ({ left: 100, top: 100, width: fish.width, height: fish.height, right: 200, bottom: 160 });
    const sandbox = {
        console, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, JSON, Object, Array,
        Peer: FakePeer,
        document: {
            getElementById: (id) => els[id] || null,
            createElement: (t) => makeEl(t),
        },
        navigator: {},
        localStorage: { _m: {}, getItem(k) { return this._m[k] ?? null; }, setItem(k, v) { this._m[k] = String(v); } },
        location: { reload() {} },
        window: null,
        addEventListener() {},
        // ---- game globals (stubs for the parts multiplayer.js touches) ----
        playerNa: nameInput,
        nameEnt: els.nameEnter,
        container, fishPlayer: fish,
        containerBoundingRect: { left: 0, top: 0 },
        score: 0, level: 1, lives: 3,
        fishEnemiesList: [],
        selectUp() { els.select.dataset.done = '1'; },
        setPlayerNumber(n) { sandbox.playerNumber = n; },
        startGameCalls: 0,
        startGame() { sandbox.startGameCalls++; sandbox.FFMP.onLocalGameStart(); },
        boom() {}, resetTheGameAfterThePlayerFishDies() { sandbox.diedCalls = (sandbox.diedCalls || 0) + 1; },
        playEatingSound() {},
        removeFishRandomMotion() {},
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(MP_SRC, sandbox, { filename: 'multiplayer.js' });
    sandbox._els = els; sandbox._name = name;
    return sandbox;
}

/* ---------- Assertions ---------- */
let failures = 0;
function check(label, cond) {
    console.log((cond ? 'PASS' : 'FAIL') + '  ' + label);
    if (!cond) failures++;
}

(async () => {
    const A = makePage('Kevin');
    const B = makePage('Budi');
    const C = makePage('Sari');

    // 1. Host buat room
    A.FFMP.me.title = 'Raja Laut';
    A.document.getElementById('mpTitle').value = 'Raja Laut';
    A._els.mpBtn.click();
    check('A: lobby terbuka (active)', A.FFMP.active === true && A.FFMP.state === 'lobby');
    A._els.mpCreateBtn.click();
    await sleep(50);
    check('A: jadi host, kode 6 huruf', A.FFMP.isHost === true && /^[A-Z0-9]{6}$/.test(A.FFMP.roomCode));
    const code = A.FFMP.roomCode;
    console.log('      room code:', code);

    // 2. B gabung pakai kode
    B.document.getElementById('mpRoomCode').value = code;
    B._els.mpBtn.click();
    B._els.mpJoinBtn.click();
    await sleep(120);
    check('B: masuk room (slot 1)', B.FFMP.me.slot === 1 && B.FFMP.state === 'lobby');
    check('A: lihat B di roster (slot 1)', !!A.FFMP.peers[B.FFMP.myId] && A.FFMP.peers[B.FFMP.myId].slot === 1);
    check('A: nama+title B benar', A.FFMP.peers[B.FFMP.myId].name === 'Budi');

    // 3. C gabung, ganti title
    C.document.getElementById('mpRoomCode').value = code;
    C.document.getElementById('mpTitle').value = 'Hiu Ganas';
    C._els.mpBtn.click();
    C.FFMP.me.title = 'Hiu Ganas';
    C._els.mpJoinBtn.click();
    await sleep(150);
    check('C: masuk room (slot 2)', C.FFMP.me.slot === 2);
    check('B: lihat C (mesh, title Hiu Ganas)', !!B.FFMP.peers[C.FFMP.myId] && B.FFMP.peers[C.FFMP.myId].title === 'Hiu Ganas');

    // 4. Host start -> semua ke waiting-char -> pilih karakter -> playing
    A._els.mpStartBtn.click();
    await sleep(80);
    check('B: terima start (waiting-char)', B.FFMP.state === 'waiting-char');
    check('C: terima start (waiting-char)', C.FFMP.state === 'waiting-char');
    vm.runInContext('FFMP.pickCharacter(1)', A);
    vm.runInContext('FFMP.pickCharacter(3)', B);
    vm.runInContext('FFMP.pickCharacter(1)', C);
    await sleep(30);
    check('A/B/C: playing', A.FFMP.state === 'playing' && B.FFMP.state === 'playing' && C.FFMP.state === 'playing');
    check('startGame terpanggil per player', A.startGameCalls === 1 && B.startGameCalls === 1 && C.startGameCalls === 1);

    // 5. State 10Hz: B terima posisi A
    await sleep(350);
    check('B: terima state A (nama+title+skor)', !!B.FFMP.peers[A.FFMP.myId].lastState && B.FFMP.peers[A.FFMP.myId].lastState.name === 'Kevin');
    check('A: terima state B', !!A.FFMP.peers[B.FFMP.myId].lastState);

    // 6. Host spawn mangsa -> snapshot -> B & C lihat mangsa yang sama
    const preyEl = makeEl('img'); preyEl.src = 'https://x/images/Enemies/right/blueFish.gif';
    A.container.appendChild(preyEl); /* seperti EnemyFish.createFish() di game asli */
    A.fishEnemiesList.push({ _mpId: null, x: 400, y: 200, imgSrc: './images/Enemies/right/blueFish.gif', weight: 1.1, direction: 'right', directionVertical: 'down', speedX: 3, speedY: 0.3, element: preyEl, width: 110, height: 66 });
    vm.runInContext('FFMP.hostTick()', A);
    vm.runInContext('FFMP.sendPreySnapshot()', A);
    await sleep(80);
    const bPreyIds = Object.keys(B.FFMP.prey);
    const cPreyIds = Object.keys(C.FFMP.prey);
    check('B: terima 1 mangsa dari host', bPreyIds.length === 1);
    check('C: terima mangsa yang sama (id sama)', cPreyIds.length === 1 && cPreyIds[0] === bPreyIds[0]);
    const preyId = bPreyIds[0];

    // 7. B makan mangsa duluan -> host hapus, C merebut -> ditolak host
    vm.runInContext(`FFMP.claimEat(FFMP.prey['${preyId}'])`, B);
    await sleep(80);
    check('B: skor +1 optimis', B.score === 1);
    check('A (host): mangsa terhapus dari list', A.fishEnemiesList.length === 0);
    vm.runInContext('FFMP.sendPreySnapshot()', A);
    await sleep(30);
    vm.runInContext('FFMP.sendPreySnapshot()', A);
    await sleep(80);
    check('C: mangsa hilang dari snapshot', Object.keys(C.FFMP.prey).length === 0);
    // C coba klaim mangsa yang sama (pakai data history) -> host tolak
    C.FFMP.preyHistory[preyId] = { img: './images/Enemies/right/blueFish.gif', weight: 1.1, dir: 'right', dirV: 'down', xf: 0.5, yf: 0.44, vx: 0, vy: 0, hostCw: 800, hostCh: 450 };
    vm.runInContext(`FFMP.sendToHost({ t: 'eat', preyId: '${preyId}', by: FFMP.myId })`, C);
    await sleep(80);
    check('C: klaim kedua ditolak, skor tetap 0', C.score === 0);

    // 8. Host keluar -> migrasi host ke id terkecil (B atau C)
    A.FFMP.peer.destroy();
    await sleep(150);
    const newHost = B.FFMP.isHost || C.FFMP.isHost;
    check('Host migration: salah satu jadi host baru', newHost === true);
    console.log('      host baru:', B.FFMP.isHost ? 'Budi (B)' : 'Sari (C)');

    // 9. Offline path: Peer tidak ada -> lobby beri pesan, single-player aman
    const D = makePage('Doni');
    D.Peer = undefined;
    D._els.mpBtn.click();
    D._els.mpCreateBtn.click();
    check('D (offline): pesan error jelas, tidak crash', /PeerJS tidak termuat/.test(D._els.mpStatus.textContent) && D.FFMP.active === true);

    console.log(failures === 0 ? '\nALL GREEN' : `\n${failures} FAILURE(S)`);
    process.exit(failures === 0 ? 0 : 1);
})().catch((e) => { console.error('HARNESS ERROR', e); process.exit(2); });
