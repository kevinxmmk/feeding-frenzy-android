/* =====================================================================
   Feeding Frenzy — Multiplayer P2P (Mabar)
   ---------------------------------------------------------------------
   Mabar 1 room maks 8 orang, tiap player punya nama + title.

   Cara kerja (tanpa server sendiri):
   - Signaling gratis: PeerJS cloud (0.peerjs.com). Library PeerJS sudah
     di-vendor lokal (js/peerjs.min.js), jadi yang butuh internet hanya
     signaling + koneksi antar HP, bukan file gamenya.
   - Topologi: mesh penuh (setiap player terhubung ke semua player lain).
     Host = pembuat room, dia yang jadi wasit: dia yang men-spawn ikan
     mangsa, dan dia yang memutuskan siapa yang berhasil makan mangsa
     kalau dua player berebut mangsa yang sama.
   - Sinkronisasi: posisi ikan tiap player 10x/detik (state), posisi
     mangsa dari host 5x/detik (snapshot). Skor/level/nyawa ikut di
     state, jadi papan skor selalu dari data terbaru tiap player.
   - Kalau offline / PeerJS tidak bisa dihubungi: lobby menampilkan
     pesan jelas, dan mode single-player tetap jalan seperti biasa.
     File ini tidak pernah menyentuh gameplay single-player kalau
     FFMP.active === false (semua hook di main.js dijaga kondisi itu).
   ===================================================================== */

(function () {
'use strict';

/* ---------------- Konstanta ---------------- */
var MAX_PLAYERS = 8;
var STATE_MS = 100;      /* kirim posisi sendiri 10x/detik */
var PREY_MS = 200;       /* host siarkan mangsa 5x/detik */
var RENDER_MS = 50;      /* gambar ulang ikan remote + label */
var CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; /* tanpa I, O, 0, 1 */
var PEER_PREFIX = 'ff-frenzy-';
var SLOT_HUES = [0, 90, 180, 270, 45, 135, 225, 315]; /* bedakan warna ikan remote */

/* Title yang bisa dipilih tiap player (disimpan di localStorage). */
var TITLES = [
    'Pemula',
    'Pemburu Ikan',
    'Si Cepat',
    'Kapten Laut',
    'Raja Laut',
    'Hiu Ganas',
    'Pemburu Harta',
    'Legenda Samudra'
];

function $(id) { return document.getElementById(id); }
function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function rand4() { return Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0'); }
function genCode() {
    var s = '';
    for (var i = 0; i < 6; i++) s += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    return s;
}
function cleanName(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, 12);
}
function hostIdFor(code) { return (PEER_PREFIX + code + '-host').toLowerCase(); }
function myPeerId(code) { return (PEER_PREFIX + code + '-' + rand4()).toLowerCase(); }

/* ---------------- State ---------------- */
var FFMP = {
    active: false,          /* true kalau sedang di room (lobby / main) */
    isHost: false,
    state: 'off',           /* off | lobby | waiting-char | playing | ended */
    peer: null,
    myId: null,
    roomCode: null,
    hostId: null,
    me: { id: null, name: '', title: 'Pemula', char: 1, slot: 0 },
    peers: {},              /* id -> {id,name,title,char,slot,conn,lastState,el,tagEl,imgEl,tx,ty,dead} */
    conns: {},              /* id -> DataConnection */
    prey: {},               /* id -> {id,img,weight,dir,dirV,xf,yf,vx,vy,hostCw,hostCh,el,misses} */
    preySeq: 0,
    preyHistory: {},        /* id -> data mangsa terakhir (buat eat-deny) */
    pendingEats: {},        /* preyId -> true (makan optimis, nunggu host) */
    stateTimer: null,
    preyTimer: null,
    renderTimer: null,
    gameOverSent: false,
    winSent: false,
    endShown: false,
    lastDir: 'right'
};
window.FFMP = FFMP;

/* ---------------- Util DOM ---------------- */
function mpStatus(text) {
    var el = $('mpStatus');
    if (el) el.textContent = text;
}
function mpShow(el, show) { if (el) el.style.display = show ? '' : 'none'; }

/* ---------------- Lobby ---------------- */
function fillTitleSelect() {
    var sel = $('mpTitle');
    if (!sel) return;
    var saved = null;
    try { saved = localStorage.getItem('ffmp_title'); } catch (e) { /* WebView blokir: abaikan */ }
    sel.innerHTML = '';
    TITLES.forEach(function (t) {
        var o = document.createElement('option');
        o.value = t; o.textContent = t;
        sel.appendChild(o);
    });
    if (saved && TITLES.indexOf(saved) !== -1) sel.value = saved;
    sel.addEventListener('change', function () {
        FFMP.me.title = sel.value;
        try { localStorage.setItem('ffmp_title', sel.value); } catch (e) { /* abaikan */ }
        renderSlots();
        broadcast({ t: 'hello', id: FFMP.myId, name: FFMP.me.name, title: FFMP.me.title, char: FFMP.me.char, slot: FFMP.me.slot });
    });
}

function renderSlots() {
    var box = $('mpSlots');
    if (!box) return;
    var all = [{ id: FFMP.myId, name: FFMP.me.name, title: FFMP.me.title, char: FFMP.me.char, slot: FFMP.me.slot, self: true }];
    Object.keys(FFMP.peers).forEach(function (id) {
        var p = FFMP.peers[id];
        all.push({ id: id, name: p.name, title: p.title, char: p.char, slot: p.slot });
    });
    all.sort(function (a, b) { return a.slot - b.slot; });
    var html = '';
    for (var s = 0; s < MAX_PLAYERS; s++) {
        var found = null;
        for (var i = 0; i < all.length; i++) if (all[i].slot === s) found = all[i];
        if (found) {
            html += '<div class="mp-slot mp-slot-full">' +
                '<span class="mp-slot-num">' + (s + 1) + '</span>' +
                '<span class="mp-slot-name">' + escapeHtml(found.name) + (found.self ? ' (kamu)' : '') + (s === 0 ? ' 👑' : '') + '</span>' +
                '<span class="mp-slot-title">' + escapeHtml(found.title) + '</span></div>';
        } else {
            html += '<div class="mp-slot mp-slot-empty"><span class="mp-slot-num">' + (s + 1) + '</span>' +
                '<span class="mp-slot-name">— kosong —</span></div>';
        }
    }
    box.innerHTML = html;
    var startBtn = $('mpStartBtn');
    if (startBtn) {
        startBtn.disabled = !FFMP.isHost;
        startBtn.textContent = FFMP.isHost ? '▶ Mulai Game (Host)' : '▶ Menunggu host memulai…';
    }
}
function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
}

function renderBoard() {
    var list = $('mpBoardList');
    if (!list) return;
    var rows = [];
    rows.push({ name: FFMP.me.name, title: FFMP.me.title, score: (typeof score !== 'undefined' ? score : 0),
        level: (typeof level !== 'undefined' ? level : 1), lives: (typeof lives !== 'undefined' ? lives : 3),
        alive: (typeof lives !== 'undefined' ? lives > 0 : true), self: true });
    Object.keys(FFMP.peers).forEach(function (id) {
        var p = FFMP.peers[id];
        var st = p.lastState;
        rows.push({ name: p.name, title: p.title,
            score: st ? st.score : 0, level: st ? st.level : 1, lives: st ? st.lives : 3,
            alive: st ? st.alive : true });
    });
    rows.sort(function (a, b) { return b.score - a.score; });
    list.innerHTML = rows.map(function (r, i) {
        return '<div class="mp-board-row">' + (i + 1) + '. ' + escapeHtml(r.name) +
            ' <span class="mp-board-title">' + escapeHtml(r.title) + '</span> — ' + r.score +
            ' pts · Lv' + r.level + ' · ' + (r.alive ? '❤' + r.lives : '💀') +
            (r.self ? ' (kamu)' : '') + '</div>';
    }).join('');
    mpShow($('mpBoard'), FFMP.state === 'playing');
}

/* ---------------- PeerJS: koneksi ---------------- */
function openLobby() {
    var name = cleanName(playerNa.value);
    if (!name) { mpStatus('Isi dulu namamu di kolom atas.'); return; }
    try { localStorage.setItem('ffmp_name', name); } catch (e) { /* abaikan */ }
    FFMP.me.name = name;
    FFMP.me.title = ($('mpTitle') && $('mpTitle').value) || FFMP.me.title;
    /* Sembunyikan layar nama (animasi sama seperti tombol START). */
    if (nameEnt && !nameEnt.dataset.done) {
        nameEnt.dataset.done = '1';
        playerNa.blur();
        nameEnt.style.animationDelay = '0s';
        nameEnt.style.animationDuration = '0.6s';
        nameEnt.classList.add('fadeOutUp');
        setTimeout(function () { nameEnt.style.display = 'none'; }, 700);
    } else if (nameEnt) { nameEnt.style.display = 'none'; }
    mpShow($('mpLobby'), true);
    $('mpMyName').textContent = name;
    FFMP.active = true;
    FFMP.state = 'lobby';
    renderSlots();
    mpStatus('Pilih Buat Room atau Gabung dengan kode room temanmu.');
}

function createRoom() {
    if (typeof Peer === 'undefined') { mpStatus('❌ PeerJS tidak termuat — mabar butuh internet sekali untuk signaling. Coba lagi saat online, atau main sendiri.'); return; }
    var code = genCode();
    startPeer(code, true);
}

function joinRoom() {
    if (typeof Peer === 'undefined') { mpStatus('❌ PeerJS tidak termuat — mabar butuh internet sekali untuk signaling. Coba lagi saat online, atau main sendiri.'); return; }
    var code = cleanName($('mpRoomCode').value).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 6) { mpStatus('Kode room harus 6 huruf/angka. Minta kode dari host.'); return; }
    startPeer(code, false);
}

function startPeer(code, asHost) {
    if (FFMP.peer) { try { FFMP.peer.destroy(); } catch (e) { /* abaikan */ } }
    if (FFMP._peerOpenTimer) { clearTimeout(FFMP._peerOpenTimer); FFMP._peerOpenTimer = null; }
    FFMP.roomCode = code;
    FFMP.isHost = asHost;
    FFMP.hostId = hostIdFor(code);
    FFMP.myId = asHost ? FFMP.hostId : myPeerId(code);
    FFMP.me.id = FFMP.myId;
    FFMP.me.slot = 0;
    FFMP.peers = {};
    FFMP.conns = {};
    mpStatus(asHost ? 'Membuat room ' + code + '…' : 'Mencari room ' + code + '…');
    var peer = new Peer(FFMP.myId, {
        debug: 0,
        config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }
    });
    FFMP.peer = peer;

    /* Kalau signaling tidak menjawab (offline / sinyal lemah), jangan
       gantung di "Membuat room…" selamanya — beri pesan jelas. */
    var opened = false;
    FFMP._peerOpenTimer = setTimeout(function () {
        if (!opened && FFMP.peer === peer) {
            try { peer.destroy(); } catch (e) { /* abaikan */ }
            mpStatus('❌ Tidak bisa ke server signaling (butuh internet / sinyal lemah). Coba lagi saat online, atau main sendiri.');
        }
    }, 8000);

    peer.on('open', function (id) {
        opened = true;
        if (FFMP._peerOpenTimer) { clearTimeout(FFMP._peerOpenTimer); FFMP._peerOpenTimer = null; }
        if (asHost) {
            mpStatus('Room ' + code + ' jadi! Kasih kode ini ke temanmu, lalu pencet Mulai Game.');
            mpShow($('mpRoomInfo'), true);
            $('mpRoomCodeText').textContent = code;
            renderSlots();
        } else {
            mpStatus('Ketemu sinyal… menghubungi host room ' + code + '…');
            connectTo(FFMP.hostId, true);
        }
    });
    peer.on('connection', function (conn) { wireConn(conn, false); });
    peer.on('error', function (err) {
        var type = (err && err.type) || '';
        if (type === 'unavailable-id') mpStatus('❌ Kode room sudah dipakai orang lain. Buat room dengan kode lain, atau gabung ke room itu.');
        else if (type === 'peer-unavailable') mpStatus('❌ Room tidak ditemukan — cek lagi kodenya, pastikan host sudah buat room.');
        else if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed')
            mpStatus('❌ Tidak bisa ke server signaling (butuh internet). Coba lagi saat online, atau main sendiri.');
        else mpStatus('❌ Gagal koneksi (' + type + '). Coba lagi, atau main sendiri.');
    });
}

function connectTo(peerId, isHostConn) {
    if (!FFMP.peer || FFMP.conns[peerId]) return;
    var conn = FFMP.peer.connect(peerId, {
        reliable: true,
        metadata: { name: FFMP.me.name, title: FFMP.me.title, char: FFMP.me.char }
    });
    conn._ffOutgoing = true;
    conn._ffIsHost = !!isHostConn;
    wireConn(conn, true);
}

/* Satu koneksi per pasangan player: kalau dua arah kebuka bersamaan,
   yang dipertahankan hanya satu — yang id-nya lebih kecil yang menelepon. */
function wireConn(conn, outgoing) {
    conn.on('open', function () {
        var pid = conn.peer;
        var existing = FFMP.conns[pid];
        if (existing && existing !== conn && existing.open) {
            if (outgoing && FFMP.myId > pid) { try { conn.close(); } catch (e) {} return; }
            if (!outgoing && FFMP.myId < pid) { try { conn.close(); } catch (e) {} return; }
            try { existing.close(); } catch (e) {}
        }
        FFMP.conns[pid] = conn;
        if (outgoing && pid === FFMP.hostId) {
            sendTo(conn, { t: 'join', id: FFMP.myId, name: FFMP.me.name, title: FFMP.me.title, char: FFMP.me.char });
        } else if (!outgoing) {
            sendTo(conn, { t: 'hello', id: FFMP.myId, name: FFMP.me.name, title: FFMP.me.title, char: FFMP.me.char, slot: FFMP.me.slot });
        }
    });
    conn.on('data', function (msg) { handleMessage(conn.peer, msg); });
    conn.on('close', function () { handlePeerGone(conn.peer); });
    conn.on('error', function () { handlePeerGone(conn.peer); });
}

function sendTo(conn, msg) {
    try { if (conn && conn.open) conn.send(msg); } catch (e) { /* abaikan */ }
}
function broadcast(msg, exceptId) {
    Object.keys(FFMP.conns).forEach(function (id) {
        if (id !== exceptId) sendTo(FFMP.conns[id], msg);
    });
}
function sendToHost(msg) {
    if (FFMP.isHost) return;
    sendTo(FFMP.conns[FFMP.hostId], msg);
}

/* ---------------- Pesan masuk ---------------- */
function handleMessage(fromId, msg) {
    if (!msg || typeof msg.t !== 'string') return;
    switch (msg.t) {
        case 'join': onJoin(fromId, msg); break;
        case 'welcome': onWelcome(msg); break;
        case 'reject': mpStatus('❌ ' + (msg.reason === 'full' ? 'Room sudah penuh (8 orang).' : msg.reason === 'started' ? 'Game di room ini sudah mulai.' : 'Tidak bisa gabung.')); break;
        case 'hello': onHello(fromId, msg); break;
        case 'roster': onRoster(msg); break;
        case 'state': onState(fromId, msg); break;
        case 'prey': onPreySnapshot(msg); break;
        case 'eat': onEatClaim(fromId, msg); break;
        case 'eat-deny': onEatDeny(msg); break;
        case 'start': onStart(msg); break;
        case 'win': onWin(msg); break;
        case 'end': showMpEnd(msg.winner, msg.board); break;
        case 'new-host': onNewHost(msg); break;
        case 'bye': handlePeerGone(fromId); break;
    }
}

function onJoin(fromId, msg) {
    if (!FFMP.isHost) return;
    if (FFMP.state === 'playing' || FFMP.state === 'waiting-char' || FFMP.state === 'ended') {
        sendTo(FFMP.conns[fromId], { t: 'reject', reason: 'started' });
        return;
    }
    var used = Object.keys(FFMP.peers).length + 1; /* + host sendiri */
    if (used >= MAX_PLAYERS) {
        sendTo(FFMP.conns[fromId], { t: 'reject', reason: 'full' });
        return;
    }
    var slot = 0;
    var taken = {};
    taken[FFMP.me.slot] = true; /* slot host sendiri sudah terisi */
    Object.keys(FFMP.peers).forEach(function (id) { taken[FFMP.peers[id].slot] = true; });
    while (taken[slot]) slot++;
    var p = { id: fromId, name: cleanName(msg.name) || 'Player', title: msg.title || 'Pemula',
        char: (msg.char === 3 ? 3 : 1), slot: slot, conn: FFMP.conns[fromId] };
    FFMP.peers[fromId] = p;
    var peersList = rosterList();
    sendTo(FFMP.conns[fromId], { t: 'welcome', you: { id: fromId, slot: slot }, peers: peersList, hostId: FFMP.hostId });
    broadcast({ t: 'roster', peers: peersList });
    renderSlots();
    mpStatus(peersList.length + ' / ' + MAX_PLAYERS + ' player di room. Pencet Mulai Game kalau sudah siap.');
}

function rosterList() {
    var list = [{ id: FFMP.myId, name: FFMP.me.name, title: FFMP.me.title, char: FFMP.me.char, slot: FFMP.me.slot }];
    Object.keys(FFMP.peers).forEach(function (id) {
        var p = FFMP.peers[id];
        list.push({ id: id, name: p.name, title: p.title, char: p.char, slot: p.slot });
    });
    return list;
}

function onWelcome(msg) {
    FFMP.me.slot = msg.you.slot;
    (msg.peers || []).forEach(function (p) {
        if (p.id === FFMP.myId) return;
        upsertPeer(p);
        if (p.id !== FFMP.hostId) connectTo(p.id, false);
    });
    mpShow($('mpRoomInfo'), true);
    $('mpRoomCodeText').textContent = FFMP.roomCode;
    renderSlots();
    mpStatus('Masuk room! Menunggu host memulai game…');
}

function onRoster(msg) {
    var seen = {};
    (msg.peers || []).forEach(function (p) {
        if (p.id === FFMP.myId) return;
        seen[p.id] = true;
        upsertPeer(p);
    });
    Object.keys(FFMP.peers).forEach(function (id) {
        if (!seen[id] && id !== FFMP.hostId) handlePeerGone(id);
    });
    renderSlots();
}

function upsertPeer(p) {
    var ex = FFMP.peers[p.id];
    if (ex) { ex.name = p.name; ex.title = p.title; ex.char = p.char; ex.slot = p.slot; return ex; }
    var np = { id: p.id, name: cleanName(p.name) || 'Player', title: p.title || 'Pemula',
        char: (p.char === 3 ? 3 : 1), slot: (typeof p.slot === 'number' ? p.slot : 0),
        conn: FFMP.conns[p.id] || null, lastState: null, el: null, tagEl: null, imgEl: null, tx: 0, ty: 0 };
    FFMP.peers[p.id] = np;
    return np;
}

function onHello(fromId, msg) {
    upsertPeer({ id: fromId, name: msg.name, title: msg.title, char: msg.char, slot: msg.slot });
    sendTo(FFMP.conns[fromId], { t: 'hello', id: FFMP.myId, name: FFMP.me.name, title: FFMP.me.title, char: FFMP.me.char, slot: FFMP.me.slot });
    renderSlots();
}

function handlePeerGone(id) {
    if (!id || id === FFMP.myId) return;
    var wasHost = (id === FFMP.hostId);
    if (FFMP.conns[id]) { try { FFMP.conns[id].close(); } catch (e) {} delete FFMP.conns[id]; }
    var p = FFMP.peers[id];
    if (p) {
        if (p.el && p.el.parentNode) p.el.parentNode.removeChild(p.el);
        delete FFMP.peers[id];
    }
    renderSlots();
    if (FFMP.state === 'playing') renderBoard();
    if (wasHost && FFMP.active && FFMP.state !== 'ended') {
        /* Host keluar: player dengan id terkecil jadi host baru. */
        var ids = Object.keys(FFMP.peers).concat([FFMP.myId]).sort();
        if (ids[0] === FFMP.myId) becomeHost();
        else mpStatus('Host keluar — menunggu host baru…');
    }
}

function becomeHost() {
    FFMP.isHost = true;
    FFMP.hostId = FFMP.myId;
    clearPrey();
    broadcast({ t: 'new-host', id: FFMP.myId });
    mpStatus('Kamu jadi host baru — mangsa dilanjutkan dari kamu.');
    if (FFMP.state === 'playing' && !FFMP.preyTimer) {
        FFMP.preyTimer = setInterval(sendPreySnapshot, PREY_MS);
    }
    renderSlots();
}

function onNewHost(msg) {
    FFMP.hostId = msg.id;
    FFMP.isHost = (msg.id === FFMP.myId);
    clearPrey();
    renderSlots();
}

/* ---------------- State pemain (10 Hz) ---------------- */
function myRect() {
    var cr = container.getBoundingClientRect();
    var fr = fishPlayer.getBoundingClientRect();
    return { cr: cr, fr: fr };
}
function sendState() {
    if (!FFMP.active || FFMP.state !== 'playing') return;
    var r = myRect();
    var x = (r.fr.left - r.cr.left) / Math.max(1, r.cr.width);
    var y = (r.fr.top - r.cr.top) / Math.max(1, r.cr.height);
    var cx = r.fr.left + r.fr.width / 2;
    if (cx > (FFMP._lastCx || 0) + 2) FFMP.lastDir = 'right';
    else if (cx < (FFMP._lastCx || 0) - 2) FFMP.lastDir = 'left';
    FFMP._lastCx = cx;
    broadcast({ t: 'state', id: FFMP.myId, name: FFMP.me.name, title: FFMP.me.title,
        char: FFMP.me.char, slot: FFMP.me.slot,
        x: x, y: y, dir: FFMP.lastDir,
        w: r.fr.width, h: r.fr.height, cw: r.cr.width, ch: r.cr.height,
        score: (typeof score !== 'undefined' ? score : 0),
        level: (typeof level !== 'undefined' ? level : 1),
        lives: (typeof lives !== 'undefined' ? lives : 3),
        alive: (typeof lives === 'undefined' ? true : lives > 0) });
}

function onState(fromId, msg) {
    var p = upsertPeer({ id: fromId, name: msg.name, title: msg.title, char: msg.char, slot: msg.slot });
    p.lastState = msg;
    ensureRemoteEl(p);
}

/* ---------------- Gambar ikan remote + label nama/title ---------------- */
function remoteLayer() {
    var layer = $('remoteLayer');
    if (!layer) {
        layer = document.createElement('div');
        layer.id = 'remoteLayer';
        container.insertBefore(layer, container.firstChild);
    }
    return layer;
}
function ensureRemoteEl(p) {
    if (p.el) return;
    var wrap = document.createElement('div');
    wrap.className = 'mp-remote';
    var img = document.createElement('img');
    img.className = 'mp-remote-fish';
    img.src = './images/Characters/player' + p.char + '-right.gif';
    var tag = document.createElement('div');
    tag.className = 'mp-tag';
    wrap.appendChild(tag);
    wrap.appendChild(img);
    remoteLayer().appendChild(wrap);
    p.el = wrap; p.imgEl = img; p.tagEl = tag;
    var hue = SLOT_HUES[p.slot % SLOT_HUES.length];
    img.style.filter = hue ? 'hue-rotate(' + hue + 'deg)' : '';
    p.tx = null; p.ty = null;
}

function renderRemote() {
    if (!FFMP.active || FFMP.state !== 'playing') return;
    var cr = container.getBoundingClientRect();
    Object.keys(FFMP.peers).forEach(function (id) {
        var p = FFMP.peers[id];
        var st = p.lastState;
        if (!st || !p.el) return;
        var w = st.w * (cr.width / Math.max(1, st.cw));
        var h = st.h * (cr.height / Math.max(1, st.ch));
        var tx = st.x * cr.width, ty = st.y * cr.height;
        if (p.tx === null) { p.tx = tx; p.ty = ty; }
        p.tx += (tx - p.tx) * 0.5; p.ty += (ty - p.ty) * 0.5; /* lerp biar mulus */
        p.el.style.width = Math.round(w) + 'px';
        p.el.style.height = Math.round(h) + 'px';
        p.el.style.left = Math.round(p.tx) + 'px';
        p.el.style.top = Math.round(p.ty) + 'px';
        p.el.style.opacity = st.alive ? '1' : '0.35';
        p.imgEl.src = './images/Characters/player' + p.char + '-' + (st.dir === 'left' ? 'left' : 'right') + '.gif';
        p.tagEl.innerHTML = escapeHtml(p.name) + '<br><span>' + escapeHtml(p.title) + '</span>' + (st.alive ? '' : '<br>💀');
    });
    /* Label nama+title di atas ikan sendiri. */
    var myTag = $('mpMyTag');
    if (!myTag) {
        myTag = document.createElement('div');
        myTag.id = 'mpMyTag';
        myTag.className = 'mp-tag mp-my-tag';
        container.appendChild(myTag);
    }
    var r = myRect();
    myTag.innerHTML = escapeHtml(FFMP.me.name) + '<br><span>' + escapeHtml(FFMP.me.title) + '</span>';
    myTag.style.left = Math.round(r.fr.left + r.fr.width / 2) + 'px';
    myTag.style.top = Math.round(r.fr.top - 4) + 'px';
    renderBoardThrottled();
}
var _lastBoardRender = 0;
function renderBoardThrottled() {
    var now = Date.now();
    if (now - _lastBoardRender > 500) { _lastBoardRender = now; renderBoard(); }
}

/* ---------------- Mangsa: host siarkan, klien tampilkan ---------------- */
function hostTick() {
    /* Beri id pada mangsa yang baru muncul dari createEnemyFishes(). */
    for (var i = 0; i < fishEnemiesList.length; i++) {
        if (!fishEnemiesList[i]._mpId) fishEnemiesList[i]._mpId = 'p' + (++FFMP.preySeq);
    }
}
function preyImgRel(f) {
    try {
        var u = f.element.src;
        var i = u.indexOf('/images/');
        if (i !== -1) return '.' + u.slice(i);
    } catch (e) { /* abaikan */ }
    return f.imgSrc;
}
function sendPreySnapshot() {
    if (!FFMP.active || !FFMP.isHost || FFMP.state !== 'playing') return;
    var cr = container.getBoundingClientRect();
    var cw = Math.max(1, cr.width), ch = Math.max(1, cr.height);
    var list = [];
    for (var i = 0; i < fishEnemiesList.length; i++) {
        var f = fishEnemiesList[i];
        if (!f._mpId || !f.element || !f.element.parentNode) continue;
        list.push({ id: f._mpId, img: preyImgRel(f), w: f.weight, d: f.direction, dv: f.directionVertical,
            x: f.x / cw, y: f.y / ch,
            vx: ((f.direction === 'right' ? 1 : -1) * f.speedX * 50) / cw,
            vy: ((f.directionVertical === 'down' ? 1 : -1) * f.speedY * 50) / ch });
    }
    broadcast({ t: 'prey', list: list, cw: cw, ch: ch, seq: (FFMP._preySeq = (FFMP._preySeq || 0) + 1) });
}

function preyLayer() {
    var layer = $('mpPreyLayer');
    if (!layer) {
        layer = document.createElement('div');
        layer.id = 'mpPreyLayer';
        container.insertBefore(layer, container.firstChild);
    }
    return layer;
}
function onPreySnapshot(msg) {
    if (FFMP.isHost) return;
    var seen = {};
    (msg.list || []).forEach(function (pd) {
        seen[pd.id] = true;
        var pr = FFMP.prey[pd.id];
        if (!pr) {
            var img = document.createElement('img');
            img.className = 'mp-prey';
            img.src = pd.img;
            preyLayer().appendChild(img);
            pr = FFMP.prey[pd.id] = { id: pd.id, el: img, misses: 0 };
        }
        pr.img = pd.img; pr.weight = pd.w; pr.dir = pd.d; pr.dirV = pd.dv;
        pr.xf = pd.x; pr.yf = pd.y; pr.vx = pd.vx; pr.vy = pd.vy;
        pr.hostCw = msg.cw; pr.hostCh = msg.ch;
        pr.misses = 0;
        if (pr.el.src.indexOf(pd.img.replace('./', '')) === -1) pr.el.src = pd.img;
    });
    Object.keys(FFMP.prey).forEach(function (id) {
        var pr = FFMP.prey[id];
        if (!seen[id]) {
            pr.misses++;
            if (pr.misses >= 2) { /* hilang 2 snapshot beruntun = sudah dimakan/keluar layar */
                if (pr.el.parentNode) pr.el.parentNode.removeChild(pr.el);
                delete FFMP.prey[id];
            }
        }
    });
}
function clearPrey() {
    Object.keys(FFMP.prey).forEach(function (id) {
        var pr = FFMP.prey[id];
        if (pr.el && pr.el.parentNode) pr.el.parentNode.removeChild(pr.el);
    });
    FFMP.prey = {};
}

/* Klien: gerakkan mangsa (interpolasi) + tabrakan dengan ikan sendiri.
   Dipanggil dari UpdateGameGrid, menggantikan create/move/collision
   mangsa lokal — tapi skor/level/nyawa tetap dihitung lokal seperti biasa. */
function clientTick() {
    if (FFMP.state !== 'playing') return;
    var cr = container.getBoundingClientRect();
    var dt = RENDER_MS / 1000;
    var fr = fishPlayer.getBoundingClientRect();
    if (fishPlayer.style.display === 'none') return;
    var fishH = fr.height, fishW = fr.width;
    Object.keys(FFMP.prey).forEach(function (id) {
        var pr = FFMP.prey[id];
        pr.xf += (pr.vx || 0) * dt;
        pr.yf += (pr.vy || 0) * dt;
        var sx = cr.width / Math.max(1, pr.hostCw || cr.width);
        var sy = cr.height / Math.max(1, pr.hostCh || cr.height);
        var w = 100 * pr.weight * sx, h = 60 * pr.weight * sy;
        var x = pr.xf * cr.width, y = pr.yf * cr.height;
        pr.el.style.width = Math.round(w) + 'px';
        pr.el.style.height = Math.round(h) + 'px';
        pr.el.style.left = Math.round(x) + 'px';
        pr.el.style.top = Math.round(y) + 'px';
        /* Tabrakan (AABB, toleransi sama seperti game aslinya: tepi 20px). */
        var overlap = fr.left < x + w && fr.left + fishW > x &&
            fr.top < y + h - 20 && fr.top + fishH > y + 20;
        if (!overlap) return;
        if (fishH < h) {
            /* Dimakan mangsa yang lebih besar. */
            boom();
            resetTheGameAfterThePlayerFishDies();
            sendState();
        } else {
            claimEat(pr);
        }
    });
}

/* Makan mangsa (klien): hapus optimis di layar sendiri, skor +1, lalu
   minta host mengesahkan. Kalau host menolak (sudah dimakan orang lain),
   skor dikembalikan dan mangsanya muncul lagi dari data terakhir. */
function claimEat(pr) {
    if (FFMP.pendingEats[pr.id]) return;
    FFMP.pendingEats[pr.id] = true;
    FFMP.preyHistory[pr.id] = { img: pr.img, weight: pr.weight, dir: pr.dir, dirV: pr.dirV,
        xf: pr.xf, yf: pr.yf, vx: pr.vx, vy: pr.vy, hostCw: pr.hostCw, hostCh: pr.hostCh };
    if (pr.el.parentNode) pr.el.parentNode.removeChild(pr.el);
    delete FFMP.prey[pr.id];
    try { playEatingSound(); } catch (e) { /* abaikan */ }
    score++;
    sendToHost({ t: 'eat', preyId: pr.id, by: FFMP.myId });
    sendState();
}
function onEatDeny(msg) {
    var id = msg.preyId;
    if (!FFMP.pendingEats[id]) return;
    delete FFMP.pendingEats[id];
    score = Math.max(0, score - 1); /* batalkan skor optimis */
    var pd = msg.prey || FFMP.preyHistory[id];
    if (pd) { /* munculkan lagi mangsanya dari data terakhir */
        var img = document.createElement('img');
        img.className = 'mp-prey';
        img.src = pd.img;
        preyLayer().appendChild(img);
        FFMP.prey[id] = { id: id, el: img, img: pd.img, weight: pd.w || pd.weight, dir: pd.d || pd.dir,
            dirV: pd.dv || pd.dirV, xf: pd.x !== undefined ? pd.x : pd.xf, yf: pd.y !== undefined ? pd.y : pd.yf,
            vx: pd.vx || 0, vy: pd.vy || 0, hostCw: pd.cw || pd.hostCw, hostCh: pd.ch || pd.hostCh, misses: 0 };
    }
    sendState();
}

/* Host: sahkan klaim makan. Yang pertama sampai yang dapat mangsanya. */
function onEatClaim(fromId, msg) {
    if (!FFMP.isHost) return;
    var idx = -1;
    for (var i = 0; i < fishEnemiesList.length; i++) {
        if (fishEnemiesList[i]._mpId === msg.preyId) { idx = i; break; }
    }
    if (idx === -1) {
        var known = FFMP.preyHistory[msg.preyId];
        if (known) sendTo(FFMP.conns[fromId], { t: 'eat-deny', preyId: msg.preyId, prey: known });
        return;
    }
    var f = fishEnemiesList[idx];
    FFMP.preyHistory[msg.preyId] = { id: msg.preyId, img: preyImgRel(f), w: f.weight, d: f.direction,
        dv: f.directionVertical, x: f.x / Math.max(1, container.getBoundingClientRect().width),
        y: f.y / Math.max(1, container.getBoundingClientRect().height), vx: 0, vy: 0 };
    try { container.removeChild(f.element); } catch (e) { /* abaikan */ }
    fishEnemiesList.splice(idx, 1);
    try { removeFishRandomMotion(idx); } catch (e) { /* abaikan */ }
    delete FFMP.pendingEats[msg.preyId];
}

/* ---------------- Alur game ---------------- */
function hostStartGame() {
    if (!FFMP.isHost) return;
    if (Object.keys(FFMP.peers).length < 0) return; /* host sendiri pun boleh start */
    broadcast({ t: 'start' });
    enterWaitingChar();
    mpStatus('Game dimulai! Pilih karaktermu.');
}
function enterWaitingChar() {
    FFMP.state = 'waiting-char';
    mpShow($('mpLobby'), false);
    mpShow($('mpBoard'), false);
    var sel = $('select');
    if (sel) { sel.style.display = 'block'; sel.classList.remove('bounceOutUp'); }
}
function onStart() {
    if (FFMP.state === 'playing' || FFMP.state === 'waiting-char') return;
    enterWaitingChar();
}
function pickCharacter(num) {
    if (FFMP.state !== 'waiting-char') return;
    FFMP.me.char = num;
    selectUp();
    setPlayerNumber(num);
    startGame();
}
function onLocalGameStart() {
    if (!FFMP.active || FFMP.state !== 'waiting-char') return;
    FFMP.state = 'playing';
    FFMP.gameOverSent = false;
    FFMP.winSent = false;
    FFMP.endShown = false;
    mpShow($('mpBoard'), true);
    renderBoard();
    if (FFMP.stateTimer) clearInterval(FFMP.stateTimer);
    FFMP.stateTimer = setInterval(sendState, STATE_MS);
    if (FFMP.renderTimer) clearInterval(FFMP.renderTimer);
    FFMP.renderTimer = setInterval(renderRemote, RENDER_MS);
    if (FFMP.isHost && !FFMP.preyTimer) FFMP.preyTimer = setInterval(sendPreySnapshot, PREY_MS);
    sendState();
}
function stopMpLoops() {
    if (FFMP.stateTimer) { clearInterval(FFMP.stateTimer); FFMP.stateTimer = null; }
    if (FFMP.preyTimer) { clearInterval(FFMP.preyTimer); FFMP.preyTimer = null; }
    if (FFMP.renderTimer) { clearInterval(FFMP.renderTimer); FFMP.renderTimer = null; }
}
function onLocalGameOver() {
    if (!FFMP.active || FFMP.gameOverSent) return;
    FFMP.gameOverSent = true;
    sendState();
    if (FFMP.state === 'playing') {
        /* Cek apakah semua player sudah mati — host yang mengumumkan akhir. */
        if (FFMP.isHost) maybeEndGame();
    }
}
function onLocalWin() {
    if (!FFMP.active || FFMP.winSent) return;
    FFMP.winSent = true;
    broadcast({ t: 'win', id: FFMP.myId, name: FFMP.me.name });
    finishGame(FFMP.me.name);
}
function onWin(msg) {
    if (FFMP.endShown) return;
    finishGame(msg.name);
}
function maybeEndGame() {
    var anyAlive = (typeof lives !== 'undefined' && lives > 0);
    Object.keys(FFMP.peers).forEach(function (id) {
        var st = FFMP.peers[id].lastState;
        if (st && st.alive) anyAlive = true;
    });
    if (!anyAlive) {
        var board = buildBoard();
        broadcast({ t: 'end', winner: board.length ? board[0].name : '-', board: board });
        showMpEnd(board.length ? board[0].name : '-', board);
    }
}
function buildBoard() {
    var rows = [{ name: FFMP.me.name, title: FFMP.me.title, score: (typeof score !== 'undefined' ? score : 0) }];
    Object.keys(FFMP.peers).forEach(function (id) {
        var p = FFMP.peers[id];
        rows.push({ name: p.name, title: p.title, score: p.lastState ? p.lastState.score : 0 });
    });
    rows.sort(function (a, b) { return b.score - a.score; });
    return rows;
}
function finishGame(winnerName) {
    stopMpLoops();
    FFMP.state = 'ended';
    showMpEnd(winnerName, buildBoard());
}
function showMpEnd(winner, board) {
    if (FFMP.endShown) return;
    FFMP.endShown = true;
    FFMP.state = 'ended';
    stopMpLoops();
    var box = $('mpEndBoard');
    if (box) {
        box.innerHTML = '<div class="mp-end-winner">🏆 Pemenang: <b>' + escapeHtml(winner) + '</b></div>' +
            (board || []).map(function (r, i) {
                return '<div class="mp-board-row">' + (i + 1) + '. ' + escapeHtml(r.name) +
                    ' <span class="mp-board-title">' + escapeHtml(r.title) + '</span> — ' + r.score + ' pts</div>';
            }).join('');
    }
    mpShow($('mpEnd'), true);
    mpShow($('mpBoard'), false);
}

/* ---------------- Tombol lobby ---------------- */
function bindMpButtons() {
    var mpBtn = $('mpBtn');
    if (mpBtn) mpBtn.addEventListener('click', function () { openLobby(); });
    var createBtn = $('mpCreateBtn');
    if (createBtn) createBtn.addEventListener('click', createRoom);
    var joinBtn = $('mpJoinBtn');
    if (joinBtn) joinBtn.addEventListener('click', joinRoom);
    var startBtn = $('mpStartBtn');
    if (startBtn) startBtn.addEventListener('click', hostStartGame);
    var leaveBtn = $('mpLeaveBtn');
    if (leaveBtn) leaveBtn.addEventListener('click', function () { location.reload(); });
    var copyBtn = $('mpCopyBtn');
    if (copyBtn) copyBtn.addEventListener('click', function () {
        var code = FFMP.roomCode || '';
        function done(ok) { mpStatus(ok ? 'Kode room disalin: ' + code : 'Kode room: ' + code + ' (salin manual)'); }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(code).then(function () { done(true); }, function () { done(false); });
        } else done(false);
    });
    var endBtn = $('mpEndBtn');
    if (endBtn) endBtn.addEventListener('click', function () { location.reload(); });
    window.addEventListener('beforeunload', function () {
        try { broadcast({ t: 'bye', id: FFMP.myId }); } catch (e) { /* abaikan */ }
    });
}

/* ---------------- API yang dipakai main.js + harness ----------------
   (main.js memanggil FFMP.clientTick/hostTick/pickCharacter/
   onLocalGameStart/onLocalGameOver/onLocalWin — jadi harus ditempel
   di objek FFMP, bukan cuma fungsi lokal di dalam IIFE ini.) */
FFMP.openLobby = openLobby;
FFMP.createRoom = createRoom;
FFMP.joinRoom = joinRoom;
FFMP.hostStartGame = hostStartGame;
FFMP.pickCharacter = pickCharacter;
FFMP.clientTick = clientTick;
FFMP.hostTick = hostTick;
FFMP.onLocalGameStart = onLocalGameStart;
FFMP.onLocalGameOver = onLocalGameOver;
FFMP.onLocalWin = onLocalWin;
FFMP.sendPreySnapshot = sendPreySnapshot;
FFMP.claimEat = claimEat;
FFMP.sendToHost = sendToHost;
FFMP.TITLES = TITLES;
FFMP.MAX_PLAYERS = MAX_PLAYERS;

/* ---------------- Init ---------------- */
fillTitleSelect();
try {
    var savedName = localStorage.getItem('ffmp_name');
    if (savedName && playerNa && !playerNa.value) playerNa.value = savedName;
} catch (e) { /* WebView blokir localStorage: abaikan */ }
bindMpButtons();

})();
