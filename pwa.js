// Installable app: registers the service worker and adds an "Install app" button to the header when the browser allows it.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
let deferred = null;
const french = document.documentElement.lang === 'fr';

function installButton(onClick) {
  if (standalone || document.getElementById('installBtn')) return;
  const b = document.createElement('button');
  b.id = 'installBtn'; b.textContent = french ? 'Installer l’app' : 'Install app';
  b.onclick = onClick;
  const pro = document.getElementById('proBtn');
  pro ? pro.before(b) : document.querySelector('header')?.append(b);
}

addEventListener('beforeinstallprompt', e => {   // Chrome, Edge, Android
  e.preventDefault(); deferred = e;
  installButton(async () => {
    deferred.prompt();
    if ((await deferred.userChoice).outcome === 'accepted') document.getElementById('installBtn')?.remove();
    deferred = null;
  });
});
addEventListener('appinstalled', () => document.getElementById('installBtn')?.remove());

// Google Play app (TWA, launched on ?source=twa): Google forbids pointing to another payment system for digital goods,
// so prices and buy buttons are hidden; buyers from the website still unlock Pro by pasting their licence key.
// sessionStorage, not localStorage: the TWA shares storage with Chrome, the website must keep its buy buttons.
// Only ClipMill's own app: visitors sent by the Google or Facebook apps (android-app:// too) must see the prices.
let inPlay = new URLSearchParams(location.search).get('source') === 'twa' || document.referrer.startsWith('android-app://io.github.boltjrbolt21.clipmill');
try { if (inPlay) sessionStorage.cm_store = 'play'; else inPlay = sessionStorage.cm_store === 'play'; } catch {}   // storage blocked
if (inPlay) {
  const st = document.createElement('style');
  st.textContent = '.buy,.upsell,#pricing,a[href="#pricing"],a[href*="polar.sh"]{display:none!important}';
  document.head.append(st);
}

// iPhone / iPad: Safari has no install prompt, so explain the two taps
if (ios) addEventListener('DOMContentLoaded', () =>
  installButton(() => alert(french ? 'Pour installer ClipMill : touche le bouton Partager, puis « Sur l’écran d’accueil ».' : 'To install ClipMill: tap the Share button, then "Add to Home Screen".')));
