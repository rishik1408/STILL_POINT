// Vercel Serverless Function: GET /api/health
export default function handler(_req, res) {
  const groqKey = (process.env.GROQ_API_KEY || process.env.VITE_GROQ_API_KEY || '').trim();
  const geminiKey = (process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '').trim();

  res.status(200).json({
    status: 'ok',
    service: 'STILL POINT Vercel API Gateway',
    jurisdiction: 'Bengaluru (BBMP)',
    groqConfigured: Boolean(groqKey && groqKey.startsWith('gsk_')),
    geminiConfigured: Boolean(geminiKey && !geminiKey.startsWith('gsk_')),
    models: {
      primary: 'qwen/qwen3.8-27b',
      fallback: 'gemini-3.5-flash-lite',
    },
    timestamp: new Date().toISOString(),
  });
}
