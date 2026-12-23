import '@fontsource/kavoon/latin-400.css';
import '@fontsource/alegreya-sans/latin-500.css';
import '@fontsource/alegreya-sans/latin-800.css';
import './style.css';
import { AudioEngine } from './audio.js';
import { Game, renderThumbnails } from './game.js';
import { UI } from './ui.js';
import { cleanCode } from './network.js';

function boot() {
  try {
    const audio = new AudioEngine(), ui = new UI(audio);
    const game = new Game(document.getElementById('scene'), audio, ui);
    ui.build(game, renderThumbnails());
    const params = new URLSearchParams(location.search), room = cleanCode(params.get('room'));
    if (room) ui.lobby.open('duel', room); // link undangan langsung bergabung, mode mengikuti room
    // ?debug membuka akses konsol untuk pengujian, misalnya __game.spawnGhost('genderuwo', 2)
    if (params.has('debug')) window.__game = game;
  } catch (err) {
    console.error(err);
    const el = document.getElementById('loading');
    if (el) el.textContent = 'Game tidak bisa dimuat. Pastikan browser mendukung WebGL 2 dan akselerasi grafis aktif.';
  }
}
// beri browser kesempatan menampilkan layar muat sebelum tekstur dibuat
requestAnimationFrame(() => setTimeout(boot, 0));
