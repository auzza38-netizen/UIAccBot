import { jsonResponse } from './_ocrShared.mjs';

export default async function handler() {
  return jsonResponse(200, {
    status: 'ok',
    service: 'uiaccbot-netlify-functions',
    ocrConfigured: Boolean((process.env.GEMINI_API_KEY || '').trim()),
    timestamp: new Date().toISOString(),
  });
}
