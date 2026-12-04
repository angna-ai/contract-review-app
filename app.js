// ---------- Config ----------
const INGEST_WEBHOOK_URL = 'http://localhost:5678/webhook/ef9db24c-cedd-4ced-8faf-4877bd1720b8';
const CHAT_WEBHOOK_URL = 'http://localhost:5678/webhook/1281dc3d-2735-4858-86cc-14a84413fed6';
const REQUEST_TIMEOUT_MS = 120000; // give a chat answer up to 2 minutes
const INGEST_TIMEOUT_MS = 300000;  // indexing a long contract can take longer
// Converts .docx to HTML in the browser, for the preview only
const MAMMOTH_URL = 'https://cdn.jsdelivr.net/npm/mammoth@1.11.0/mammoth.browser.min.js';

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

  try {
    await ingestWebhook(file);
    contractReady = true;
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

// Stop the browser from opening a PDF dropped outside the drop zone
window.addEventListener('dragover', e => e.preventDefault());
window.addEventListener('drop', e => e.preventDefault());

// ---------- Webhook ----------

// n8n usually explains a failure in the body, e.g. {"message":"Error in workflow"}
async function readErrorDetail(res) {
  let detail = '';
  try {
    const raw = (await res.text()).trim();
    try {
      const parsed = JSON.parse(raw);
      detail = parsed.message || parsed.error || parsed.hint || raw;
    } catch {
      detail = raw;
    }
  } catch { /* no readable body */ }
  return detail.length > 300 ? detail.slice(0, 300) + '…' : detail;
}

// Ingestion: the contract file as binary form-data in the field "data"
async function ingestWebhook(file) {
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

// Adds a chat row and returns the bubble so callers can add to it
function addMessage(text, role, extraClass = '') {
  const row = el('div', `message ${role}`);

  if (role === 'assistant') {
    const avatar = el('div', 'avatar', 'AI');
    avatar.setAttribute('aria-hidden', 'true');
    row.appendChild(avatar);
  }

  const bubble = el('div', `bubble ${extraClass}`.trim());
  if (text) bubble.appendChild(el('p', 'bubble-text', text));
  row.appendChild(bubble);

  messages.appendChild(row);
  scrollToBottom();
  return bubble;
}

function addAnswer({ response, citation, reasoning }) {
  const bubble = addMessage(response, 'assistant');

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

async function send(text) {
  text = text.trim();
  if (!text || waiting) return;

  if (!contractReady) {
    addMessage('Please upload a contract on the left first, then ask your question.', 'assistant', 'is-error');
    return;
  }

  addMessage(text, 'user');
  input.value = '';
  autoResize();

  waiting = true;
  updateSendState();
  const typing = showTyping();

  try {
    const answer = await askWebhook(text);
    typing.remove();
    addAnswer(answer);
  } catch (err) {
    typing.remove();
    addMessage(err.message, 'assistant', 'is-error');
  } finally {
    waiting = false;
    updateSendState();
    input.focus();
  }
}

form.addEventListener('submit', e => {
  e.preventDefault();
  send(input.value);
});

// Enter sends, Shift+Enter adds a new line
input.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    send(input.value);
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
