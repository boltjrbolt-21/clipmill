// Installable app: registers the service worker and adds an "Install app" button to the header when the browser allows it.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
let deferred = null;

function installButton(onClick) {
  if (standalone || document.getElementById('installBtn')) return;
  const b = document.createElement('button');
  b.id = 'installBtn'; b.textContent = 'Install app';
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
if (new URLSearchParams(location.search).get('source') === 'twa' || document.referrer.startsWith('android-app://')) sessionStorage.cm_store = 'play';
if (sessionStorage.cm_store === 'play') {
  const st = document.createElement('style');
  st.textContent = '.buy,#pricing,a[href="#pricing"]{display:none!important}';
  document.head.append(st);
}

// iPhone / iPad: Safari has no install prompt, so explain the two taps
if (ios) addEventListener('DOMContentLoaded', () =>
  installButton(() => alert('To install ClipMill: tap the Share button, then "Add to Home Screen".')));
