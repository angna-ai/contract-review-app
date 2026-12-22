// ---------- Config ----------
// URLs come from config.js (copy config.example.js to create it)
const CONFIG = window.APP_CONFIG || {};
const INGEST_WEBHOOK_URL = CONFIG.ingestWebhookUrl;
const CHAT_WEBHOOK_URL = CONFIG.chatWebhookUrl;
const REQUEST_TIMEOUT_MS = 120000; // give a chat answer up to 2 minutes
const INGEST_TIMEOUT_MS = 300000;  // indexing a long contract can take longer
// Converts .docx to HTML in the browser, for the preview only
const MAMMOTH_URL = CONFIG.mammothUrl;

// ---------- Contract upload & preview ----------
const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('file-input');
const viewer = document.getElementById('pdf-viewer');
const docxViewer = document.getElementById('docx-viewer');
const filePill = document.getElementById('file-pill');
const fileNameEl = document.getElementById('file-name');
const fileBadge = document.getElementById('file-badge');
const replaceBtn = document.getElementById('replace-btn');
const uploadError = document.getElementById('upload-error');
const ingestStatus = document.getElementById('ingest-status');

let currentUrl = null;
let contractReady = false; // true once the contract has been indexed
let indexing = false;      // true while the ingestion webhook is running
let previewId = 0;         // ignores a slow preview of a file that was replaced
let contractName = 'Untitled contract'; // name the chat is saved under
let threadName = null;     // contract whose conversation is in the chat panel

function showContract(file) {
  // The vector store is shared, so never run two ingestions at once
  if (indexing) return;
  uploadError.hidden = true;

  const name = file.name.toLowerCase();
  const isPdf = file.type === 'application/pdf' || name.endsWith('.pdf');
  const isDocx = name.endsWith('.docx');
  if (!isPdf && !isDocx) {
    uploadError.textContent = `“${file.name}” isn’t supported. Please choose a .pdf or .docx contract.`;
    uploadError.hidden = false;
    return;
  }

  clearPreview();
  if (isPdf) {
    // The browser's built-in PDF viewer renders the contract and scrolls
    // inside the iframe, separately from the chat panel.
    currentUrl = URL.createObjectURL(file);
    viewer.src = currentUrl;
    viewer.hidden = false;
  } else {
    showDocx(file);
  }
  dropZone.hidden = true;
  fileBadge.textContent = isPdf ? 'PDF' : 'DOCX';

  replaceBtn.hidden = false;
  fileBadge.hidden = false;
  filePill.hidden = false;
  fileNameEl.textContent = file.name;
  filePill.title = file.name;

  contractName = contractNameFrom(file.name);
  ingestContract(file);
}

function clearPreview() {
  previewId++;
  if (currentUrl) URL.revokeObjectURL(currentUrl);
  currentUrl = null;
  viewer.removeAttribute('src');
  viewer.hidden = true;
  docxViewer.removeAttribute('srcdoc');
  docxViewer.hidden = true;
}

let mammothLoading = null;
function loadMammoth() {
  if (window.mammoth) return Promise.resolve();
  mammothLoading ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = MAMMOTH_URL;
    script.onload = resolve;
    script.onerror = () => { script.remove(); mammothLoading = null; reject(new Error('load failed')); };
    document.head.appendChild(script);
  });
  return mammothLoading;
}

function docxPage(body) {
  return `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<style>
  body { margin: 0; padding: 24px; background: #E4E9F0; font: 14px/1.7 Georgia, serif; color: #1E2B3C; }
  main { max-width: 680px; margin: 0 auto; padding: 48px 52px; background: #fff; overflow-wrap: anywhere; }
  img { max-width: 100%; } table { border-collapse: collapse; } td, th { border: 1px solid #D5DCE6; padding: 4px 8px; }
</style><main>${body}</main>`;
}

// Browsers can't display Word files, so convert to HTML for reading
async function showDocx(file) {
  const id = previewId;
  docxViewer.srcdoc = docxPage('<p>Preparing preview…</p>');
  docxViewer.hidden = false;
  let body;
  try {
    await loadMammoth();
    const result = await window.mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
    body = result.value || '<p>This document has no readable text.</p>';
  } catch {
    body = '<p>A preview isn’t available for this Word file. You can still ask questions once it is indexed.</p>';
  }
  if (id === previewId) docxViewer.srcdoc = docxPage(body);
}

// Back to the empty upload area, e.g. after indexing fails
function resetContract() {
  clearPreview();
  dropZone.hidden = false;
  replaceBtn.hidden = true;
  fileBadge.hidden = true;
  filePill.hidden = true;
}

// Sends the contract to the ingestion webhook once, right after upload
async function ingestContract(file) {
  indexing = true;
  contractReady = false;
  replaceBtn.disabled = true;
  ingestStatus.hidden = false;
  updateSendState();

  // Fetched before the chat unlocks, so it can't include questions asked from now on
  const name = contractName;
  const saved = fetchConversation(name).catch(err => {
    console.warn('Saved chat could not be loaded:', err.message);
    return [];
  });

  try {
    await ingestWebhook(file);
    contractReady = true;
    showSavedChat(name, saved);
  } catch (err) {
    resetContract();
    uploadError.textContent = `${err.message} Please upload the contract again.`;
    uploadError.hidden = false;
  } finally {
    indexing = false;
    replaceBtn.disabled = false;
    ingestStatus.hidden = true;
    updateSendState();
  }
}

fileInput.addEventListener('change', () => {
  if (fileInput.files[0]) showContract(fileInput.files[0]);
  fileInput.value = ''; // allow re-selecting the same file
});

replaceBtn.addEventListener('click', () => fileInput.click());

['dragenter', 'dragover'].forEach(evt =>
  dropZone.addEventListener(evt, e => {
    e.preventDefault();
    dropZone.classList.add('dragover');
  })
);
['dragleave', 'drop'].forEach(evt =>
  dropZone.addEventListener(evt, e => {
    e.preventDefault();
    dropZone.classList.remove('dragover');
  })
);
dropZone.addEventListener('drop', e => {
  const file = e.dataTransfer.files[0];
  if (file) showContract(file);
});

// Stop the browser from opening a PDF dropped outside the drop zone,
// while still letting text be dragged into the text fields
function blockStrayDrop(e) {
  const intoField = e.target.closest?.('textarea, input');
  if (!intoField || e.dataTransfer.types.includes('Files')) e.preventDefault();
}
window.addEventListener('dragover', blockStrayDrop);
window.addEventListener('drop', blockStrayDrop);

// ---------- Webhook ----------

// n8n usually explains a failure in the body, e.g. {"message":"Error in workflow"}
async function readErrorDetail(res) {
  let detail = '';
  try {
    const raw = (await res.text()).trim();
    try {
      const parsed = JSON.parse(raw);
      const message = parsed.message || parsed.error || parsed.hint;
      detail = typeof message === 'string' && message ? message : raw;
    } catch {
      detail = raw;
    }
  } catch { /* no readable body */ }
  return detail.length > 300 ? detail.slice(0, 300) + '…' : detail;
}

// Ingestion: the contract file as binary form-data in the field "data"
async function ingestWebhook(file) {
  if (!INGEST_WEBHOOK_URL) throw new Error('config.js is missing the indexing webhook URL.');
  const body = new FormData();
  body.append('data', file, file.name);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), INGEST_TIMEOUT_MS);

  let res;
  try {
    res = await fetch(INGEST_WEBHOOK_URL, { method: 'POST', body, signal: controller.signal });
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('Indexing timed out.');
    throw new Error('Couldn’t reach the indexing workflow. Check that n8n is running, listening and allows requests from this page.');
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    const detail = await readErrorDetail(res);
    throw new Error(`Indexing failed (HTTP ${res.status})${detail ? `: ${detail.replace(/\.$/, '')}` : ''}.`);
  }
}

// Chat: only the typed message
async function askWebhook(message) {
  if (!CHAT_WEBHOOK_URL) throw new Error('config.js is missing the chat webhook URL.');
  const body = new FormData();
  body.append('message', message);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let res;
  try {
    res = await fetch(CHAT_WEBHOOK_URL, { method: 'POST', body, signal: controller.signal });
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('The request timed out. Please try again.');
    throw new Error('Couldn’t reach the contract assistant. Check your connection, and that the n8n workflow is active and allows requests from this page.');
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    const detail = await readErrorDetail(res);
    throw new Error(`The contract assistant returned an error (HTTP ${res.status})${detail ? `: ${detail}` : '.'}`);
  }

  let data;
  try {
    data = await res.json();
  } catch {
    throw new Error('The contract assistant sent a reply that isn’t valid JSON.');
  }

  // n8n sometimes wraps a single item in an array
  if (Array.isArray(data) && data.length === 1) data = data[0];

  if (!data || typeof data.response !== 'string') {
    throw new Error('The contract assistant’s reply is missing a "response" field.');
  }

  return {
    response: data.response,
    citation: Array.isArray(data.citation)
      ? data.citation.filter(c => typeof c === 'string' && c.trim() !== '')
      : [],
    reasoning: typeof data.reasoning === 'string' ? data.reasoning : '',
  };
}

// ---------- Chat ----------
const form = document.getElementById('chat-form');
const input = document.getElementById('chat-input');
const sendBtn = document.getElementById('send-btn');
const messages = document.getElementById('messages');

let waiting = false;

function scrollToBottom() {
  messages.scrollTop = messages.scrollHeight;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text; // textContent avoids injecting HTML
  return node;
}

const greeting = messages.firstElementChild;

// Adds a chat row and returns the bubble so callers can add to it.
// target is the live chat by default; the history view passes its own thread.
function addMessage(text, role, extraClass = '', target = messages) {
  const row = el('div', `message ${role}`);

  if (role === 'assistant') {
    const avatar = el('div', 'avatar', 'AI');
    avatar.setAttribute('aria-hidden', 'true');
    row.appendChild(avatar);
  }

  const bubble = el('div', `bubble ${extraClass}`.trim());
  if (text) bubble.appendChild(el('p', 'bubble-text', text));
  row.appendChild(bubble);

  target.appendChild(row);
  if (target === messages) scrollToBottom();
  return bubble;
}

function addAnswer({ response, citation, reasoning }, target = messages) {
  const bubble = addMessage(response, 'assistant', '', target);

  if (citation.length) {
    const sources = el('div', 'sources');
    sources.appendChild(el('p', 'sources-label', citation.length === 1 ? 'Citation' : 'Citations'));
    const list = el('ol', 'citations');
    citation.forEach(c => list.appendChild(el('li', 'citation', c)));
    sources.appendChild(list);
    bubble.appendChild(sources);
  }

  if (reasoning.trim()) {
    const why = el('div', 'reasoning');
    why.appendChild(el('span', 'reasoning-label', 'Reasoning'));
    why.appendChild(el('p', '', reasoning));
    bubble.appendChild(why);
  }

  if (target === messages) scrollToBottom();
}

// One saved question and answer
function addTurn(row, target) {
  addMessage(row.question, 'user', '', target);
  addAnswer({ response: row.response, citation: row.citation || [], reasoning: row.reasoning || '' }, target);
}

// A different contract gets its own thread, starting with what was saved for it
async function showSavedChat(name, saved) {
  if (name === threadName) return; // same contract: what's on screen is already its chat
  if (threadName !== null) messages.replaceChildren(greeting);
  threadName = name;
  const rows = await saved;
  if (threadName !== name || !rows.length) return;
  const fragment = document.createDocumentFragment();
  rows.forEach(row => addTurn(row, fragment));
  greeting.after(fragment); // above anything asked while this was loading
  scrollToBottom();
}

function showTyping() {
  const bubble = addMessage('', 'assistant');
  bubble.innerHTML = '<span class="typing" aria-label="Assistant is typing"><span></span><span></span><span></span></span>';
  return bubble.parentElement;
}

function updateSendState() {
  input.disabled = !contractReady;
  input.placeholder = contractReady
    ? 'Type a question about the contract…'
    : indexing ? 'Indexing contract…' : 'Upload a contract to start chatting…';
  sendBtn.disabled = !contractReady || waiting || input.value.trim() === '';
  document.querySelectorAll('.chip').forEach(chip => (chip.disabled = !contractReady || waiting));
}

function autoResize() {
  input.style.height = 'auto';
  input.style.height = input.scrollHeight + 'px';
  // Only show a scrollbar once the text is taller than the box's max height
  input.style.overflowY = input.scrollHeight > 160 ? 'auto' : 'hidden';
}

autoResize();
updateSendState(); // chat stays locked until a contract is indexed

async function send(text, fromInput = false) {
  text = text.trim();
  if (!text || waiting) return;

  if (!contractReady) {
    addMessage('Please upload a contract on the left first, then ask your question.', 'assistant', 'is-error');
    return;
  }

  addMessage(text, 'user');
  if (fromInput) { // a suggested question leaves the typed draft alone
    input.value = '';
    autoResize();
  }

  const askedAbout = contractName; // the contract may be replaced before the reply
  waiting = true;
  updateSendState();
  const typing = showTyping();

  try {
    const answer = await askWebhook(text);
    typing.remove();
    // Another contract's chat may be on screen by now; the answer is still saved
    if (threadName === askedAbout) addAnswer(answer);
    saveChatMessage(askedAbout, text, answer); // not awaited: never delays the chat
  } catch (err) {
    typing.remove();
    if (threadName === askedAbout) addMessage(err.message, 'assistant', 'is-error');
  } finally {
    waiting = false;
    updateSendState();
    input.focus();
  }
}

form.addEventListener('submit', e => {
  e.preventDefault();
  send(input.value, true);
});

// Enter sends, Shift+Enter adds a new line
input.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    send(input.value, true);
  }
});
input.addEventListener('input', () => {
  autoResize();
  updateSendState();
});

// Suggested questions send their text straight away
document.querySelectorAll('.chip').forEach(chip =>
  chip.addEventListener('click', () => send(chip.textContent))
);
