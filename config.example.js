// Copy this file to config.js and fill in your own values.
window.APP_CONFIG = {
  // Supabase: the public anon/publishable key only, never a secret or service_role key
  supabaseUrl: 'YOUR_SUPABASE_URL',
  supabaseAnonKey: 'YOUR_SUPABASE_ANON_KEY',

  // n8n webhooks
  ingestWebhookUrl: 'YOUR_INGEST_WEBHOOK_URL',
  chatWebhookUrl: 'YOUR_CHAT_WEBHOOK_URL',

  // Library for the Word (.docx) preview
  mammothUrl: 'https://cdn.jsdelivr.net/npm/mammoth@1.11.0/mammoth.browser.min.js',
};
