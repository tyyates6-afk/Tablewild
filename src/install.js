const button = document.getElementById('install-app');
const instructions = document.getElementById('install-dialog');
const standalone = window.matchMedia('(display-mode: standalone)');
let installPrompt;
let installed = false;

function updateButton() {
  button.hidden = !window.isSecureContext || installed || standalone.matches || navigator.standalone === true;
}

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
});

window.addEventListener('appinstalled', () => {
  installPrompt = undefined;
  installed = true;
  updateButton();
});

standalone.addEventListener('change', updateButton);
button.addEventListener('click', async () => {
  if (!installPrompt) {
    instructions.showModal();
    return;
  }
  const prompt = installPrompt;
  installPrompt = undefined;
  button.disabled = true;
  try {
    const { outcome } = await prompt.prompt();
    installed = outcome === 'accepted';
    updateButton();
  } catch {
    instructions.showModal();
  } finally {
    button.disabled = false;
  }
});

updateButton();
