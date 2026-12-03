/* MapScrape Browser Extension - Content Script
 * Executa nas páginas do Google Maps para extrair cards de estabelecimentos
 * e enviar lotes progressivos para o background script.
 */

(function () {
  'use strict';

  const SCROLL_DELAY_MS = 2800;

  let isRunning = false;
  let currentJob = null;
  let collectedCount = 0;
  let seenUrls = new Set();
  let stopRequested = false;
  let overlayEl = null;

  function ensureOverlay() {
    if (overlayEl && document.body.contains(overlayEl)) return overlayEl;
    overlayEl = document.createElement('div');
    overlayEl.className = 'mapscrape-overlay';
    overlayEl.innerHTML = `
      <span class="mapscrape-label">MapScrape</span>
      <span class="mapscrape-count" id="mapscrapeOverlayCount">0</span>
      <button type="button" class="mapscrape-stop" id="mapscrapeOverlayStop">Parar</button>
    `;
    document.body.appendChild(overlayEl);
    const stopBtn = overlayEl.querySelector('#mapscrapeOverlayStop');
    if (stopBtn) {
      stopBtn.addEventListener('click', () => {
        stopRequested = true;
        isRunning = false;
        chrome.runtime.sendMessage({ action: 'stopScraping' }).catch(() => {});
        hideOverlay();
      });
    }
    return overlayEl;
  }

  function updateOverlay(text) {
    const el = ensureOverlay();
    el.classList.add('active');
    const countEl = el.querySelector('#mapscrapeOverlayCount');
    if (countEl) countEl.textContent = text;
  }

  function hideOverlay() {
    if (overlayEl) overlayEl.classList.remove('active');
  }

  function parseCityState(loc) {
    const raw = String(loc || '').trim();
    const parts = raw.split(/[,-]/).map((p) => p.trim()).filter(Boolean);
    let state = '';
    let city = parts[0] || '';
    for (let i = parts.length - 1; i >= 0; i--) {
      if (/^[A-Z]{2}$/i.test(parts[i])) {
        state = parts[i].toUpperCase();
        if (i > 0) city = parts[i - 1];
        break;
      }
    }
    return { city, state };
  }

  function extractPlacesFromPage() {
    const results = [];
    const links = Array.from(document.querySelectorAll('a[href*="/maps/place/"]'));
    const locInfo = parseCityState(currentJob ? currentJob.location : '');

    for (const link of links) {
      const href = link.href || link.getAttribute('href') || '';
      if (!href || !href.includes('/maps/place/')) continue;
      const cleanKey = href.split('?')[0];
      if (seenUrls.has(cleanKey)) continue;
      seenUrls.add(cleanKey);

      // Select the individual place card (NOT the entire feed!)
      const card =
        link.closest('[role="article"]') ||
        link.closest('.Nv2PK') ||
        link.parentElement?.parentElement ||
        link.parentElement;

      const cardText = card ? (card.innerText || '') : '';
      const lines = cardText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);

      const ariaName = (link.getAttribute('aria-label') || '').trim();
      const headlineEl = card ? card.querySelector('.qBF1Pd, .fontHeadlineSmall') : null;
      const name =
        ariaName ||
        (headlineEl && headlineEl.textContent ? headlineEl.textContent.trim() : '') ||
        lines[0] ||
        '';

      if (!name || name.length < 2) continue;

      let phone = '';
      let rating = '';
      let reviewCount = '';
      let address = '';

      const phoneMatch = cardText.match(/(\+?\d{2}\s*)?\(?\d{2}\)?\s*9?\d{4}[\s\-]?\d{4}/);
      if (phoneMatch) phone = phoneMatch[0].trim();

      const ratingMatch = cardText.match(/\b([0-5][.,]\d)\s*\(([\d.,]+(?:\s*mil)?)\)/i);
      if (ratingMatch) {
        rating = ratingMatch[1].replace(',', '.');
        reviewCount = ratingMatch[2];
      } else {
        const simpleRating = cardText.match(/\b([0-5][.,]\d)\b/);
        if (simpleRating) rating = simpleRating[1].replace(',', '.');
      }

      // Try to detect street address line in the card
      const addrLine = lines.find((line) =>
        /(?:^|\b)(?:R\.|Rua|Av\.|Avenida|Al\.|Alameda|Trav\.|Praça|Rod\.|Estrada|BR-|SP-)\b/i.test(line)
      );
      if (addrLine) {
        address = addrLine.replace(/^[^·]*·\s*/, '').trim();
      }

      results.push({
        id: 'place_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
        name,
        category: currentJob ? currentJob.segment : '',
        address: address || (currentJob ? currentJob.location : ''),
        phone,
        website: '',
        rating,
        review_count: reviewCount,
        city: locInfo.city,
        state: locInfo.state,
        source_url: href,
        maps_url: href,
        collected_at: new Date().toISOString(),
      });
    }

    return results;
  }

  async function sendBatchToBackground(places) {
    if (!places || places.length === 0) return;
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'placesCollected',
        places,
        jobId: currentJob ? currentJob.jobId : null,
      });
      if (response && typeof response.collected === 'number') {
        collectedCount = response.collected;
      }
    } catch (err) {
      console.error('[MapScrape CS] Falha ao enviar lote:', err);
    }
  }

  function isEndOfFeed() {
    const text = (document.body?.innerText || '').toLowerCase();
    return (
      text.includes('você chegou ao final da lista') ||
      text.includes('você chegou ao fim da lista') ||
      text.includes("you've reached the end of the list")
    );
  }

  function scrollPage() {
    if (stopRequested) return;
    const feed = document.querySelector('div[role="feed"]');
    if (feed) {
      feed.scrollTo({ top: feed.scrollHeight, behavior: 'smooth' });
    } else {
      window.scrollBy(0, 900);
    }
  }

  async function collectionLoop(limit) {
    let stagnantRounds = 0;
    const maxRounds = Math.max(12, Math.ceil(limit / 4));

    updateOverlay(`0/${limit}`);

    // Wait briefly for initial Google Maps results to appear
    for (let w = 0; w < 10; w++) {
      if (document.querySelectorAll('a[href*="/maps/place/"]').length > 0) break;
      await new Promise((r) => setTimeout(r, 800));
    }

    for (let round = 0; round < maxRounds; round++) {
      if (stopRequested || !isRunning || collectedCount >= limit) break;

      const places = extractPlacesFromPage();
      if (places.length > 0) {
        stagnantRounds = 0;
        const remaining = Math.max(1, limit - collectedCount);
        const batch = places.slice(0, remaining + 5);
        await sendBatchToBackground(batch);
        updateOverlay(`${collectedCount}/${limit}`);
      } else {
        stagnantRounds++;
      }

      if (collectedCount >= limit || isEndOfFeed() || stagnantRounds >= 6) break;

      scrollPage();
      await new Promise((r) => setTimeout(r, SCROLL_DELAY_MS));
    }

    const wasStopped = stopRequested;
    isRunning = false;
    updateOverlay(wasStopped ? 'Interrompido' : `Concluído (${collectedCount})`);
    setTimeout(hideOverlay, 4000);

    if (!wasStopped) {
      try {
        await chrome.runtime.sendMessage({
          action: 'collectionFinished',
          jobId: currentJob ? currentJob.jobId : null,
          collected: collectedCount,
        });
      } catch {
        // Ignore if background worker suspended
      }
    }
  }

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    try {
      switch (request.action) {
        case 'startCollection':
          if (isRunning) {
            sendResponse({ success: false, error: 'Coleta já em andamento.' });
            return true;
          }
          if (!request.job) {
            sendResponse({ success: false, error: 'Job não informado.' });
            return true;
          }
          currentJob = request.job;
          isRunning = true;
          stopRequested = false;
          collectedCount = 0;
          seenUrls = new Set();
          sendResponse({ success: true });
          setTimeout(() => {
            void collectionLoop(Number(request.job.limit) || 20);
          }, 800);
          break;

        case 'stopCollection':
          stopRequested = true;
          isRunning = false;
          hideOverlay();
          sendResponse({ success: true });
          break;

        case 'getState':
          sendResponse({
            success: true,
            isRunning,
            collectedCount,
            job: currentJob,
          });
          break;

        default:
          sendResponse({ success: false, error: 'Ação desconhecida.' });
      }
    } catch (err) {
      sendResponse({ success: false, error: err.message || String(err) });
    }
    return true;
  });

  console.info('[MapScrape CS] Content script pronto em:', window.location.href);
})();
