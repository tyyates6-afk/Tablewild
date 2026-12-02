const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export function setupCampaignHome({ onCreate }) {
  const home = document.getElementById('campaign-home');
  const list = home.querySelector('#campaign-list');
  const template = home.querySelector('#campaign-card-template');
  const loading = home.querySelector('#campaign-loading');
  const empty = home.querySelector('#campaign-empty');
  const homeError = home.querySelector('#campaign-home-error');
  const status = home.querySelector('#campaign-home-status');
  const dialog = home.querySelector('#new-campaign-dialog');
  const form = home.querySelector('#new-campaign-form');
  const nameInput = home.querySelector('#campaign-name');
  const createError = home.querySelector('#campaign-create-error');
  const submit = home.querySelector('#create-campaign');
  const cancelButtons = Array.from(form.querySelectorAll('[data-cancel-campaign]'));

  let campaigns = [];
  let loaded = false;
  let creating = false;

  function makeCard(campaign) {
    const card = template.content.firstElementChild.cloneNode(true);
    card.dataset.campaignId = campaign.id;
    card.querySelector('.campaign-card-name').textContent = campaign.name;
    const scene = card.querySelector('.campaign-card-scene span');
    scene.textContent = campaign.mapName || 'No scene yet';
    scene.title = scene.textContent;

    const date = new Date(campaign.updatedAt ?? campaign.createdAt);
    const time = card.querySelector('.campaign-card-date');
    if (Number.isFinite(date.getTime())) {
      time.dateTime = date.toISOString();
      time.textContent = `Updated ${dateFormat.format(date)}`;
      time.hidden = false;
    }

    for (const link of card.querySelectorAll('[data-campaign-mode]')) {
      const params = new URLSearchParams({ campaign: campaign.id, mode: link.dataset.campaignMode });
      link.href = `?${params}`;
      link.setAttribute('aria-label', `${link.textContent} for ${campaign.name}`);
    }
    return card;
  }

  function updateVisibility() {
    loading.hidden = loaded || !homeError.hidden;
    empty.hidden = !loaded || !homeError.hidden || campaigns.length > 0;
    list.hidden = !campaigns.length;
  }

  function render(records) {
    loaded = true;
    campaigns = [...records].sort((left, right) =>
      (right.updatedAt ?? right.createdAt ?? 0) - (left.updatedAt ?? left.createdAt ?? 0));
    list.replaceChildren(...campaigns.map(makeCard));
    updateVisibility();
  }

  function setError(message = '') {
    homeError.textContent = message;
    homeError.hidden = !message;
    updateVisibility();
  }

  function setCreateError(message = '') {
    createError.textContent = message;
    createError.hidden = !message;
    nameInput.setAttribute('aria-invalid', String(Boolean(message)));
  }

  function setCreating(value) {
    creating = value;
    form.setAttribute('aria-busy', String(value));
    nameInput.readOnly = value;
    submit.disabled = value;
    submit.textContent = value ? 'Creating…' : 'Create campaign';
    for (const button of cancelButtons) button.disabled = value;
  }

  home.querySelector('#new-campaign').addEventListener('click', () => {
    if (dialog.open) return;
    form.reset();
    setCreateError();
    dialog.showModal();
    nameInput.focus();
  });

  for (const button of cancelButtons) {
    button.addEventListener('click', () => dialog.close());
  }
  dialog.addEventListener('cancel', event => {
    if (creating) event.preventDefault();
  });
  nameInput.addEventListener('input', () => setCreateError());

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (creating) return;
    const name = nameInput.value.trim();
    if (!name) {
      setCreateError('Enter a campaign name.');
      nameInput.focus();
      return;
    }

    setCreating(true);
    setCreateError();
    try {
      const created = await onCreate(name);
      render([created, ...campaigns.filter(campaign => campaign.id !== created.id)]);
      dialog.close();
      const newCard = Array.from(list.children).find(card => card.dataset.campaignId === created.id);
      newCard?.querySelector('.campaign-gm').focus();
      status.textContent = `Created ${created.name}.`;
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : 'Could not create the campaign. Try again.');
      nameInput.focus();
    } finally {
      setCreating(false);
    }
  });

  return { render, setError };
}
