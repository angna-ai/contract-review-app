# Contract Review App

A simple web app for asking questions about a contract. Upload a PDF on the left, ask questions in the chat on the right, and get answers that cite the exact clauses they come from.

Built with plain HTML, CSS and JavaScript. No frameworks, no npm, no build step.

## Key features

- **PDF and Word upload with preview**: drag and drop a `.pdf` or `.docx`, or click to browse. The contract opens in the left panel so you can read it while you chat. Other file types are rejected with a clear message. The Word preview is a simplified rendering and loads [mammoth.js](https://github.com/mwilliamson/mammoth.js) from a CDN.
- **Side-by-side layout**: the contract and the chat each scroll on their own. On narrow screens the panels stack.
- **Automatic indexing**: right after upload the contract is sent to an [n8n](https://n8n.io) ingestion webhook. Chat unlocks once indexing succeeds.
- **AI answers with citations**: each question is sent to an n8n chat webhook. The reply shows:
  - the **answer**
  - numbered **citations**: the supporting clauses, with their section or page
  - a short **reasoning** note explaining how the citations support the answer
- **Suggested questions**: one-click prompts such as "Summarize key terms".
- **Helpful errors**: clear messages if no contract is uploaded, the webhook can't be reached, or the workflow returns an error.

## Run it locally

### Option 1: open the file

Download or clone this repository, then double-click `index.html` to open it in Chrome, Edge or Firefox.

### Option 2: use a local web server

If your browser blocks requests when the page is opened straight from a file, serve the folder instead. With [Python](https://www.python.org/downloads/) installed, run this in the project folder:

```bash
python -m http.server 8765
```

Then open <http://localhost:8765> in your browser.

## Configuration

The Supabase project and the webhook addresses are set in `config.js`, which is not committed. Create it from the example, then fill in your values:

```bash
cp config.example.js config.js
```

Use only the publishable (or anon) key. The database has two tables, `feedback` (visitors can only insert) and `chat_messages` (visitors can insert and read), plus a `chat_contracts` view for the history list.

The app has no login, so **anyone who can open it, or has the publishable key, can read all saved chats**.

## Connecting the webhooks

The two addresses are `ingestWebhookUrl` and `chatWebhookUrl` in `config.js`.

Both receive a `POST` request as `multipart/form-data`:

| Webhook   | When                  | Field     | Contents            |
|-----------|-----------------------|-----------|---------------------|
| Ingestion | Once, after upload    | `data`    | PDF or .docx (binary) |
| Chat      | Every question        | `message` | The user's question |

Any successful (2xx) reply from the ingestion webhook unlocks the chat, so it should respond only after indexing has finished.

The workflow uses one shared in-memory vector store that is cleared and rewritten on every upload, so only one contract is loaded at a time. Upload it again after restarting n8n.

The chat webhook must return a JSON object in this shape:

```json
{
  "response": "The answer, based only on the contract",
  "citation": ["Section 2.1 (Page 3): The exact clause text…"],
  "reasoning": "1–2 sentences on how the citations support the answer"
}
```

If the contract doesn't contain the answer, the reply is `"This information is not mentioned in the contract."` with `"citation": []` and `"reasoning": ""`.

In n8n:

- In both Webhook nodes, set **Allowed Origins (CORS)** so the browser can read the reply.
- A `webhook-test` URL only responds while the workflow is listening in the editor. For everyday use, switch to the production `/webhook/…` URL and turn the workflow on.

## Project files

| File         | Purpose                                  |
|--------------|------------------------------------------|
| `index.html` | Page structure                           |
| `styles.css` | Layout and styling (navy and orange)     |
| `app.js`     | Upload, preview, chat and webhook calls  |
