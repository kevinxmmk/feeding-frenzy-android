/* Smoke test: load the real assets/index.html + all its scripts in jsdom
 * and check for load-time errors, then walk the single-player flow and
 * the lobby UI (offline path — real PeerJS/WebRTC is covered by
 * tests/mp-harness.js with a FakePeer instead).
 *
 * Run:  node smoke.js   (from /tmp/jsdomtest, after npm install jsdom)
 * Set FF_ASSETS to the assets dir under test, FF_ORIG to the original
 * repo assets dir (for files this change does not touch: css, images…).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const ASSETS = process.env.FF_ASSETS || '/home/hatch/workspace/feeding-frenzy-p2p/app/src/main/assets';
const ORIG = process.env.FF_ORIG || '/tmp/ff/app/src/main/assets';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* jsdom tidak mengeksekusi <script src> tanpa resource loader, jadi
   inline-kan semua script lokal (urutan sama seperti index.html). */
function inlineScripts(html) {
    return html.replace(/<script src="([^"]+)"><\/script>/g, (m, src) => {
        for (const base of [ASSETS, ORIG]) {
            const p = path.join(base, src);
            if (fs.existsSync(p)) return '<script>\n/* inlined: ' + src + ' */\n' + fs.readFileSync(p, 'utf8') + '\n</script>';
        }
        throw new Error('script tidak ditemukan: ' + src);
    }).replace(/<link[^>]*stylesheet[^>]*>/g, '');
}

let failures = 0;
function check(label, cond) {
    console.log((cond ? 'PASS' : 'FAIL') + '  ' + label);
    if (!cond) failures++;
}

async function makeDom() {
    const errors = [];
    const dom = new JSDOM(inlineScripts(fs.readFileSync(path.join(ASSETS, 'index.html'), 'utf8')), {
        url: 'https://appassets.androidplatform.net/assets/index.html',
        runScripts: 'dangerously',
        pretendToBeVisual: true,
        beforeParse(window) {
            window.HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
            window.HTMLMediaElement.prototype.load = function () {};
            window.addEventListener('error', (e) => errors.push('window error: ' + (e.message || e.error)));
        },
    });
    await sleep(1200);
    return { dom, errors };
}

(async () => {
    /* ---- Dom 1: lobby (offline path) ---- */
    const { dom, errors } = await makeDom();
    const { window } = dom;
    const { document } = window;
    check('FFMP global ada', typeof window.FFMP === 'object');
    check('PeerJS (vendor) termuat', typeof window.Peer === 'function');
    check('Title select terisi 8 title', document.getElementById('mpTitle').options.length === 8);
    check('Lobby ada tapi tersembunyi', document.getElementById('mpLobby').style.display === 'none');
    check('Tombol Mabar ada', !!document.getElementById('mpBtn'));
    document.getElementById('nameEnter').value = 'Tester';
    document.getElementById('mpBtn').click();
    check('8 slot di-render setelah lobby dibuka',
        document.querySelectorAll('#mpSlots .mp-slot').length === 8);
    check('Lobby tampil setelah klik Mabar', document.getElementById('mpLobby').style.display !== 'none');
    check('Nama tampil di lobby', document.getElementById('mpMyName').textContent === 'Tester');
    document.getElementById('mpCreateBtn').click();
    await sleep(9000); // timeout signaling 8 detik (jsdom tidak punya WebSocket/WebRTC)
    check('Buat Room offline: pesan jelas, tidak crash',
        /PeerJS tidak termuat|internet|signaling/i.test(document.getElementById('mpStatus').textContent));
    check('Tidak ada window error (lobby)', errors.length === 0);
    if (errors.length) console.log('      errors:', errors.slice(0, 5));
    window.close();

    /* ---- Dom 2: single-player flow utuh (tanpa sentuh Mabar) ---- */
    const d2 = await makeDom();
    const w2 = d2.dom.window;
    const doc2 = w2.document;
    doc2.getElementById('nameEnter').value = 'Tester';
    doc2.getElementById('btnGame').click();
    await sleep(900);
    check('SP: layar nama hilang setelah START', doc2.getElementById('EnterNameSec').style.display === 'none');
    doc2.getElementById('charBtn1').click();
    await sleep(2600); // musuh pertama spawn ~2,2 detik
    check('SP: game jalan, musuh muncul', w2.eval('fishEnemiesList.length') > 0);
    check('SP: ikan player tampil', doc2.getElementById('fishPlayer').style.display !== 'none');
    check('SP: skor masih 0, level 1', w2.eval('score') === 0 && w2.eval('level') === 1);
    check('Tidak ada window error (single-player)', d2.errors.length === 0);
    if (d2.errors.length) console.log('      errors:', d2.errors.slice(0, 5));
    w2.close();

    console.log(failures === 0 ? '\nALL GREEN' : `\n${failures} FAILURE(S)`);
    process.exit(failures === 0 ? 0 : 1);
})().catch((e) => { console.error('SMOKE ERROR', e); process.exit(2); });
