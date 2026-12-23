const backendRevisions = new Map();

export function recordBackendRevision(service, response) {
  const revision = response.headers?.get('X-Tablewild-Backend-Revision');
  if (!/^v\d+$/.test(revision ?? '') || backendRevisions.get(service) === revision) return;
  backendRevisions.set(service, revision);
  for (const label of globalThis.document?.querySelectorAll('[data-backend-revision]') ?? []) {
    if (label.dataset.backendRevision !== service) continue;
    label.textContent = ` · ${service} API ${revision}`;
    label.hidden = false;
  }
}

async function readMetadata(path) {
  try {
    const response = await fetch(new URL(path, import.meta.url), { cache: 'no-cache' });
    return response.ok ? await response.json() : {};
  } catch {
    return {};
  }
}

async function showRelease() {
  const [release, build] = await Promise.all([
    readMetadata('../package.json'), readMetadata('../build-info.json'),
  ]);
  const version = /^(\d+\.\d+\.\d+)(-beta)?$/.exec(release.version ?? '');
  if (version) {
    const revision = /^[a-f0-9]{7,40}$/i.test(build.frontendRevision ?? '') ? build.frontendRevision.slice(0, 7) : '';
    const releaseLabel = `v${version[1]}${version[2] ? ' Beta' : ''}`;
    const buildLabel = revision ? ` · ${build.local ? 'Local' : 'Web'} ${revision}${build.local && build.dirty ? ' (modified)' : ''}` : '';
    for (const label of document.querySelectorAll('[data-release-version]')) {
      label.textContent = releaseLabel + buildLabel;
    }
  }
}

if (globalThis.document) void showRelease();
