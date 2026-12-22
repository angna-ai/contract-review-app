// Saving and loading chat messages in Supabase
const HISTORY_LIMIT = 200; // latest questions loaded per contract

// File name without its extension, e.g. "Lease 2026.pdf" -> "Lease 2026"
function contractNameFrom(fileName) {
  return String(fileName || '').trim().replace(/\.(pdf|docx)$/i, '').trim() || 'Untitled contract';
}

// Never awaited by the chat, and never shows an error: a failed save is only logged
async function saveChatMessage(contractName, question, { response, citation, reasoning }) {
  try {
    await db.insert('chat_messages', {
      contract_name: contractName,
      question,
      response,
      citation: citation.length ? citation : null,
      reasoning: reasoning.trim() ? reasoning : null,
    });
  } catch (err) {
    console.warn('Chat message was not saved to history:', err.message);
  }
}

function fetchContracts() {
  return db.select('chat_contracts', {
    select: 'contract_name,question_count,last_message_at',
    order: 'last_message_at.desc',
    limit: HISTORY_LIMIT,
  });
}

// The latest rows for one contract, returned oldest first
async function fetchConversation(contractName) {
  const rows = await db.select('chat_messages', {
    select: 'question,response,citation,reasoning',
    contract_name: `eq.${contractName}`,
    order: 'created_at.desc,id.desc',
    limit: HISTORY_LIMIT,
  });
  return rows.reverse();
}
