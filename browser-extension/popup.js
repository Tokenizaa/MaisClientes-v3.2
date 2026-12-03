/* MapScrape Browser Extension - Popup Script */
(function () {
  'use strict';

  const DEFAULT_API_BASE = (typeof MAPSCRAPE_DEFAULT_API_BASE === 'string' && MAPSCRAPE_DEFAULT_API_BASE)
    ? MAPSCRAPE_DEFAULT_API_BASE.replace(/\/+$/, '')
    : 'http://localhost:3000';

  const scrapeForm = document.getElementById('scrapeForm');
  const segmentInput = document.getElementById('segment');
  const locationInput = document.getElementById('location');
  const limitSelect = document.getElementById('limit');
  const startBtn = document.getElementById('startBtn');
  const stopBtn = document.getElementById('stopBtn');
  const openMapsBtn = document.getElementById('openMapsBtn');
  const connDot = document.getElementById('connDot');
  const connText = document.getElementById('connText');
  const toggleConfigBtn = document.getElementById('toggleConfigBtn');
  const configBox = document.getElementById('configBox');
  const apiBaseInput = document.getElementById('apiBaseInput');
  const tokenInput = document.getElementById('tokenInput');
  const saveConfigBtn = document.getElementById('saveConfigBtn');
  const errorMsg = document.getElementById('errorMsg');
  const successMsg = document.getElementById('successMsg');
  const statusCard = document.getElementById('statusCard');
  const statusJobId = document.getElementById('statusJobId');
  const statusCollected = document.getElementById('statusCollected');
  const statusText = document.getElementById('statusText');

  let apiBase = DEFAULT_API_BASE;
  let token = '';
  let currentJob = null;
  let pollInterval = null;

  function showError(msg) {
    if (!msg) { errorMsg.classList.remove('show'); return; }
    errorMsg.textContent = msg;
    errorMsg.classList.add('show');
    successMsg.classList.remove('show');
  }

  function showSuccess(msg) {
    if (!msg) { successMsg.classList.remove('show'); return; }
    successMsg.textContent = msg;
    successMsg.classList.add('show');
    errorMsg.classList.remove('show');
  }

  function setConnected(connected) {
    if (connected) {
      connDot.classList.remove('disconnected');
      connText.textContent = 'Conectado à plataforma';
    } else {
      connDot.classList.add('disconnected');
      connText.textContent = 'Configuração pendente';
    }
  }

  function setBusy(busy) {
    startBtn.disabled = busy;
    startBtn.textContent = busy ? 'Coletando...' : 'Iniciar Coleta no Google Maps';
    stopBtn.style.display = busy ? 'inline-block' : 'none';
  }

  async function apiFetch(path, init = {}) {
    const headers = new Headers(init.headers || {});
    if (token) headers.set('Authorization', `Bearer ${token}`);
    if (!headers.has('Content-Type') && init.body) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(`${apiBase.replace(/\/+$/, '')}${path}`, {
      ...init,
      headers,
      cache: 'no-store',
    });
  }

  async function saveAndTestConfig() {
    const nextBase = apiBaseInput.value.trim().replace(/\/+$/, '');
    const nextToken = tokenInput.value.trim();
    if (!nextBase || !nextToken) {
      showError('Informe a URL da plataforma e o Token de acesso.');
      return;
    }

    saveConfigBtn.disabled = true;
    saveConfigBtn.textContent = 'Testando conexão...';
    showError('');
    try {
      const testRes = await fetch(`${nextBase}/api/v1/jobs`, {
        headers: { Authorization: `Bearer ${nextToken}` },
        cache: 'no-store',
      });
      if (!testRes.ok) {
        throw new Error(testRes.status === 401 ? 'Token inválido ou expirado.' : `Servidor respondeu HTTP ${testRes.status}.`);
      }

      apiBase = nextBase;
      token = nextToken;
      await chrome.runtime.sendMessage({ action: 'saveConfig', apiBase, token });
      setConnected(true);
      configBox.style.display = 'none';
      showSuccess('Extensão conectada com sucesso!');
    } catch (err) {
      setConnected(false);
      showError(err.message || 'Não foi possível conectar ao servidor.');
    } finally {
      saveConfigBtn.disabled = false;
      saveConfigBtn.textContent = 'Salvar e Testar Conexão';
    }
  }

  async function createJob(segment, location, limit) {
    const res = await apiFetch('/api/v1/jobs', {
      method: 'POST',
      body: JSON.stringify({
        segment,
        location,
        limit,
        projectName: `${segment} · ${location}`,
        categoryName: segment,
        source: 'browser_extension',
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Falha HTTP ${res.status}`);
    return data.jobId || data.data?.jobId;
  }

  async function pollJob(jobId) {
    try {
      const res = await apiFetch(`/api/v1/jobs/${encodeURIComponent(jobId)}`);
      if (!res.ok) return;
      const body = await res.json();
      const job = body.data || body;
      statusCard.style.display = 'block';
      statusJobId.textContent = job.id || jobId;
      statusCollected.textContent = String(job.total_collected || 0);
      statusText.textContent = job.current_step || job.status_message || job.status;

      if (job.status !== 'running') {
        setBusy(false);
        if (pollInterval) { clearInterval(pollInterval); pollInterval = null; }
        if (job.status === 'completed') {
          showSuccess(`Coleta concluída! ${job.total_collected || 0} contato(s) salvo(s).`);
        } else if (job.status === 'failed') {
          showError(job.status_message || 'Falha na coleta.');
        }
      }
    } catch {
      // Ignore transient poll errors
    }
  }

  async function startCollection(e) {
    e.preventDefault();
    if (!token || !apiBase) {
      configBox.style.display = 'block';
      showError('Configure a URL da plataforma e o Token antes de iniciar.');
      return;
    }

    const segment = segmentInput.value.trim();
    const location = locationInput.value.trim();
    const limit = parseInt(limitSelect.value, 10) || 20;
    if (!segment || !location) {
      showError('Informe segmento e localização.');
      return;
    }

    try {
      setBusy(true);
      showError('');
      showSuccess('');

      const jobId = await createJob(segment, location, limit);
      currentJob = { jobId, segment, location, limit };

      const bgRes = await chrome.runtime.sendMessage({
        action: 'startScraping',
        job: currentJob,
      });
      if (!bgRes || !bgRes.success) {
        throw new Error((bgRes && bgRes.error) || 'Falha ao iniciar na extensão.');
      }

      statusCard.style.display = 'block';
      statusJobId.textContent = jobId;
      statusCollected.textContent = '0';
      statusText.textContent = 'Abrindo Google Maps...';

      if (pollInterval) clearInterval(pollInterval);
      pollInterval = setInterval(() => { void pollJob(jobId); }, 2500);
      showSuccess('Google Maps aberto! A coleta está em andamento.');
    } catch (err) {
      setBusy(false);
      showError(err.message || 'Erro ao iniciar coleta.');
    }
  }

  async function stopCollection() {
    setBusy(false);
    if (pollInterval) { clearInterval(pollInterval); pollInterval = null; }
    await chrome.runtime.sendMessage({ action: 'stopScraping' }).catch(() => {});
    statusText.textContent = 'Interrompida';
    showSuccess('Coleta interrompida.');
  }

  function openMaps() {
    const segment = segmentInput.value.trim();
    const location = locationInput.value.trim();
    const url = segment && location
      ? `https://www.google.com/maps/search/${encodeURIComponent(`${segment} ${location}`)}`
      : 'https://www.google.com/maps';
    chrome.tabs.create({ url });
  }

  async function init() {
    chrome.storage.local.get(['mapscrape_api_base', 'mapscrape_token'], (result) => {
      apiBase = (result.mapscrape_api_base || DEFAULT_API_BASE).replace(/\/+$/, '');
      token = result.mapscrape_token || '';
      apiBaseInput.value = apiBase;
      tokenInput.value = token;
      const connected = Boolean(apiBase && token);
      setConnected(connected);
      if (!connected) configBox.style.display = 'block';
    });

    const stateRes = await chrome.runtime.sendMessage({ action: 'getJobStatus' }).catch(() => null);
    if (stateRes && stateRes.isCollecting && stateRes.job) {
      currentJob = stateRes.job;
      setBusy(true);
      statusCard.style.display = 'block';
      statusJobId.textContent = currentJob.jobId;
      statusCollected.textContent = String(stateRes.collectedCount || 0);
      statusText.textContent = 'Coletando no Google Maps...';
      pollInterval = setInterval(() => { void pollJob(currentJob.jobId); }, 2500);
    }
  }

  toggleConfigBtn.addEventListener('click', () => {
    configBox.style.display = configBox.style.display === 'none' ? 'block' : 'none';
  });
  saveConfigBtn.addEventListener('click', saveAndTestConfig);
  scrapeForm.addEventListener('submit', startCollection);
  stopBtn.addEventListener('click', stopCollection);
  openMapsBtn.addEventListener('click', openMaps);

  void init();
})();
