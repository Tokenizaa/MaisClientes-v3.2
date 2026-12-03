// MapScrape Browser Extension - Background Service Worker (Manifest V3)
importScripts('config.js');

const DEFAULT_API_BASE = (typeof MAPSCRAPE_DEFAULT_API_BASE === 'string' && MAPSCRAPE_DEFAULT_API_BASE)
  ? MAPSCRAPE_DEFAULT_API_BASE.replace(/\/+$/, '')
  : 'http://localhost:3000';

let extensionState = {
  isConnected: false,
  apiBase: DEFAULT_API_BASE,
  currentJob: null,
  activeTabId: null,
  isCollecting: false,
  collectedCount: 0,
  token: null,
};

async function loadStateFromStorage() {
  return new Promise((resolve) => {
    chrome.storage.local.get(
      ['mapscrape_token', 'mapscrape_api_base'],
      (result) => {
        extensionState.token = result.mapscrape_token || null;
        extensionState.apiBase = (result.mapscrape_api_base || DEFAULT_API_BASE).replace(/\/+$/, '');
        extensionState.isConnected = Boolean(extensionState.token && extensionState.apiBase);
        resolve(extensionState);
      }
    );
  });
}

void loadStateFromStorage();

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.mapscrape_token) {
    extensionState.token = changes.mapscrape_token.newValue || null;
  }
  if (changes.mapscrape_api_base) {
    extensionState.apiBase = (changes.mapscrape_api_base.newValue || DEFAULT_API_BASE).replace(/\/+$/, '');
  }
  extensionState.isConnected = Boolean(extensionState.token && extensionState.apiBase);
});

async function sendStartToTab(tabId, job) {
  for (let attempt = 1; attempt <= 10; attempt++) {
    try {
      const resp = await chrome.tabs.sendMessage(tabId, {
        action: 'startCollection',
        job,
      });
      if (resp && resp.success) return true;
    } catch {
      // Content script may still be loading
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  // Fallback: inject content script programmatically if needed
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js'],
    });
    await new Promise((r) => setTimeout(r, 500));
    const resp = await chrome.tabs.sendMessage(tabId, {
      action: 'startCollection',
      job,
    });
    return Boolean(resp && resp.success);
  } catch (err) {
    console.error('[MapScrape BG] Não foi possível iniciar o content script:', err);
    return false;
  }
}

function waitForTabComplete(tabId, timeoutMs = 20000) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      chrome.tabs.onUpdated.removeListener(listener);
      clearTimeout(timer);
      resolve();
    };
    const listener = (updatedTabId, info) => {
      if (updatedTabId === tabId && info.status === 'complete') {
        finish();
      }
    };
    const timer = setTimeout(finish, timeoutMs);
    chrome.tabs.onUpdated.addListener(listener);
  });
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  (async () => {
    await loadStateFromStorage();
    try {
      switch (request.action) {
        case 'getState':
          sendResponse({
            success: true,
            state: extensionState,
          });
          break;

        case 'saveConfig': {
          const cleanBase = String(request.apiBase || DEFAULT_API_BASE).trim().replace(/\/+$/, '');
          const cleanToken = String(request.token || '').trim();
          extensionState.apiBase = cleanBase;
          extensionState.token = cleanToken || null;
          extensionState.isConnected = Boolean(cleanBase && cleanToken);
          await chrome.storage.local.set({
            mapscrape_api_base: cleanBase,
            mapscrape_token: cleanToken,
          });
          sendResponse({ success: true, state: extensionState });
          break;
        }

        case 'startScraping': {
          if (!extensionState.token) {
            sendResponse({ success: false, error: 'Extensão não autenticada. Configure seu token primeiro.' });
            return;
          }
          const job = request.job;
          if (!job || !job.jobId || !job.segment || !job.location) {
            sendResponse({ success: false, error: 'Dados da coleta incompletos.' });
            return;
          }

          extensionState.currentJob = job;
          extensionState.isCollecting = true;
          extensionState.collectedCount = 0;

          const searchUrl = `https://www.google.com/maps/search/${encodeURIComponent(`${job.segment} ${job.location}`)}`;
          const tab = await chrome.tabs.create({ url: searchUrl, active: true });
          extensionState.activeTabId = tab.id || null;

          // Reply immediately so popup stays responsive, then trigger content script
          sendResponse({ success: true, jobId: job.jobId, tabId: tab.id });

          if (tab.id) {
            await waitForTabComplete(tab.id);
            await new Promise((r) => setTimeout(r, 1500));
            const started = await sendStartToTab(tab.id, job);
            if (!started) {
              extensionState.isCollecting = false;
              await updateJobStatus(
                job.jobId,
                'failed',
                'Não foi possível iniciar o coletor na aba do Google Maps.'
              );
            }
          }
          break;
        }

        case 'stopScraping': {
          const prevJob = extensionState.currentJob;
          const prevTabId = extensionState.activeTabId;
          extensionState.isCollecting = false;
          extensionState.currentJob = null;
          extensionState.activeTabId = null;

          if (prevTabId) {
            chrome.tabs.sendMessage(prevTabId, { action: 'stopCollection' }).catch(() => {});
          }
          if (prevJob && prevJob.jobId) {
            await updateJobStatus(prevJob.jobId, 'stopped', 'Coleta interrompida pelo usuário na extensão.');
          }
          sendResponse({ success: true });
          break;
        }

        case 'placesCollected': {
          const result = await sendPlacesBatch(request.places, request.jobId, Boolean(request.completed));
          if (result && typeof result.total_collected === 'number') {
            extensionState.collectedCount = result.total_collected;
          } else {
            extensionState.collectedCount += (request.places && request.places.length) || 0;
          }
          sendResponse({
            success: Boolean(result),
            collected: extensionState.collectedCount,
            batchSaved: result ? result.collected : 0,
            duplicates: result ? result.duplicates : 0,
          });
          break;
        }

        case 'collectionFinished': {
          const finishedJobId = request.jobId || (extensionState.currentJob && extensionState.currentJob.jobId);
          const totalCollected = extensionState.collectedCount;
          extensionState.isCollecting = false;
          extensionState.currentJob = null;
          extensionState.activeTabId = null;
          if (finishedJobId) {
            await updateJobStatus(
              finishedJobId,
              'completed',
              `Coleta concluída pela extensão! ${totalCollected} novo(s) contato(s) salvo(s).`
            );
          }
          sendResponse({ success: true, collected: totalCollected });
          break;
        }

        case 'getJobStatus':
          sendResponse({
            success: true,
            job: extensionState.currentJob,
            isCollecting: extensionState.isCollecting,
            collectedCount: extensionState.collectedCount,
          });
          break;

        default:
          sendResponse({ success: false, error: 'Ação desconhecida: ' + request.action });
      }
    } catch (err) {
      console.error('[MapScrape BG] Erro ao processar mensagem:', err);
      sendResponse({ success: false, error: err.message || String(err) });
    }
  })();
  return true;
});

async function sendPlacesBatch(places, jobId, completed = false) {
  if (!places || places.length === 0) return { collected: 0, duplicates: 0, total_collected: extensionState.collectedCount };
  if (!extensionState.token || !extensionState.apiBase) {
    console.error('[MapScrape BG] Token ou URL da plataforma não configurados.');
    return null;
  }

  const payload = {
    jobId,
    segment: extensionState.currentJob ? extensionState.currentJob.segment : '',
    location: extensionState.currentJob ? extensionState.currentJob.location : '',
    completed,
    places,
  };

  try {
    const response = await fetch(`${extensionState.apiBase}/api/v1/scrape/collect`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${extensionState.token}`,
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      console.error(`[MapScrape BG] Falha ao enviar lote: HTTP ${response.status} ${errorText}`);
      return null;
    }

    const data = await response.json();
    console.info(`[MapScrape BG] Lote enviado: ${data.collected || 0} salvo(s), ${data.duplicates || 0} duplicado(s).`);
    return data;
  } catch (err) {
    console.error('[MapScrape BG] Erro de rede ao enviar lote:', err);
    return null;
  }
}

async function updateJobStatus(jobId, status, statusMessage) {
  if (!extensionState.token || !extensionState.apiBase || !jobId) return;
  try {
    await fetch(`${extensionState.apiBase}/api/v1/jobs/${encodeURIComponent(jobId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${extensionState.token}`,
      },
      body: JSON.stringify({
        status,
        status_message: statusMessage,
        current_step: status === 'completed' ? 'Concluído' : status === 'stopped' ? 'Interrompida' : 'Falha',
      }),
    });
  } catch (err) {
    console.error('[MapScrape BG] Falha ao atualizar status do job:', err);
  }
}
