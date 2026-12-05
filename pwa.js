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

// iPhone / iPad: Safari has no install prompt, so explain the two taps
if (ios) addEventListener('DOMContentLoaded', () =>
  installButton(() => alert('To install ClipMill: tap the Share button, then "Add to Home Screen".')));
