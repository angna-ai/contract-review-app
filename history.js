// Chat history dialog: contracts with saved chats, then one contract's conversation.
// Messages are drawn with the same addMessage/addAnswer functions as the live chat.
(() => {
  const openBtn = document.getElementById('history-btn');
  const dialog = document.getElementById('history-dialog');
  const title = document.getElementById('history-title');
  const desc = document.getElementById('history-desc');
  const backBtn = document.getElementById('history-back');
  const closeBtn = document.getElementById('history-close');
  const loading = document.getElementById('history-loading');
  const empty = document.getElementById('history-empty');
  const errorBox = document.getElementById('history-error');
  const retryBtn = document.getElementById('history-retry');
  const list = document.getElementById('history-list');
  const thread = document.getElementById('history-thread');

  let requestId = 0;      // ignores replies to a view the user has already left
  let retry = () => {};

  function show(view) {
    loading.hidden = view !== loading;
    empty.hidden = view !== empty;
    errorBox.hidden = view !== errorBox;
    list.hidden = view !== list;
    thread.hidden = view !== thread;
  }

  async function load(fetcher, render) {
    const id = ++requestId;
    retry = () => load(fetcher, render);
    show(loading);
    try {
      const rows = await fetcher();
      if (id !== requestId) return;
      if (!rows.length) return show(empty);
      render(rows);
    } catch (err) {
      console.warn('Chat history could not be loaded:', err.message);
      if (id === requestId) show(errorBox);
    }
  }

  const questionLabel = n => `${n} question${n === 1 ? '' : 's'}`;
  const timeLabel = iso => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

  function renderList(contracts) {
    list.replaceChildren(...contracts.map(c => {
      const button = el('button', 'history-item');
      button.type = 'button';
      button.title = c.contract_name;
      button.append(
        el('span', 'history-name', c.contract_name),
        el('span', 'history-meta', `${questionLabel(c.question_count)} · Last message ${timeLabel(c.last_message_at)}`),
      );
      button.addEventListener('click', () => openConversation(c.contract_name));
      const item = el('li');
      item.appendChild(button);
      return item;
    }));
    show(list);
  }

  function openList() {
    title.textContent = 'Chat history';
    desc.textContent = 'Saved questions and answers for each contract.';
    backBtn.hidden = true;
    load(fetchContracts, renderList);
  }

  function openConversation(name) {
    title.textContent = name;
    desc.textContent = 'Saved conversation';
    backBtn.hidden = false;
    closeBtn.focus();
    load(() => fetchConversation(name), rows => {
      thread.replaceChildren();
      show(thread);
      rows.forEach(row => addTurn(row, thread));
      thread.scrollTop = 0;
    });
  }

  openBtn.addEventListener('click', () => {
    dialog.showModal();
    openList(); // always refetched, so new messages appear
  });
  backBtn.addEventListener('click', () => { closeBtn.focus(); openList(); });
  retryBtn.addEventListener('click', () => retry());
  closeBtn.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => { requestId++; openBtn.focus(); });
})();
