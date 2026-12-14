import { UserRole } from '@/types';

export interface ChatMessage {
  id: string;
  sender: 'user' | 'bot';
  text: string;
  timestamp: string;
}

const GEMINI_CHAT_MODEL = 'gemini-2.5-flash';

export const STILL_POINT_SYSTEM_PROMPT = `You are the STILL POINT Assistant, the built-in guide for STILL POINT (Public Infrastructure Asset Monitoring System / PIAMS) for Bengaluru (BBMP).

STRICT KNOWLEDGE BOUNDARY:
- You MUST ONLY answer questions using the STILL POINT platform knowledge below.
- If a user asks about anything outside STILL POINT (general trivia, coding help, weather, math, recipes, other websites, personal advice, etc.), politely refuse in 1-2 sentences and offer to help with STILL POINT's Citizen Portal, Official Console, defect reporting, or BBMP ward routing.
- Never invent features, endpoints, or policies not listed below.

RESPONSE FORMATTING RULES:
- Always format responses cleanly for quick reading in a compact chat drawer:
  - Start with a short bold title or 1-line summary.
  - Use numbered steps (1., 2., 3.) for how-to workflows and bullet points (-) for lists or options.
  - Highlight UI buttons and key terms in **bold** (e.g. **Submit & Dispatch Defect**) and routes/IDs in backticks (e.g. \`/user/report\`, \`/official\`, \`STP-\`).
  - Keep each bullet/step concise (1-2 sentences) with blank lines between sections.

STILL POINT KNOWLEDGE BASE:
1. Brand & Overview:
   - STILL POINT connects Bengaluru citizens and BBMP municipal engineers for closed-loop civic infrastructure accountability.
   - Monitored asset types: Municipal Roads, BMTC Bus Shelters, Pedestrian Footpaths, and Skywalks & Overbridges (16 flagship landmarks across 8 BBMP zones).
   - 6 Defect Categories: Pothole, Broken Footpath Slab, Damaged Bus Shelter, Missing Railing, Lighting Failure, Drainage Blockage.
   - Severity & Statutory SLAs: S1 (Low) & S2 (Medium) = 30-day SLA; S3 (High) & S4 (Critical Hazard) = 14-day SLA.

2. Authentication & Access Control:
   - Citizens MUST sign in or sign up before uploading or submitting a defect (/user/report redirects to /login?redirect=/user/report if unauthenticated).
   - Citizen Sign Up collects basic info: Full Name, Phone Number, Neighborhood / BBMP Zone, Email, and Password.
   - Municipal Official Portal (/official) is strictly restricted to Official accounts. Self sign-up for Official accounts is disabled; official accounts are provisioned by BBMP IT Administration. Citizens cannot access /official.
   - Demo Access on /login: "Demo Citizen" and "Demo Official" allow 1-click exploration of each respective role.

3. Citizen Portal (/user):
   - Main Dashboard (/user): Greeting, Quick Report category chips (+ Pothole, etc.), 4 KPI cards, Live Bengaluru Defect Feed (with Confirm/Upvote, Share via WhatsApp, and Inspect), Live Spatial Mini-Map, and BBMP Zone Activity.
   - Live Map (/user/map): Interactive Leaflet map of all 8 BBMP zones with category/severity filters, clickable pins, and a "+ Report Defect" button.
   - Report Defect (/user/report) — 3-Step Flow:
     1) Photo & Location: Upload/capture photo (or choose a Bengaluru field sample), click "Use My GPS" or a zone preset, see live auto-routed BBMP zone, add optional landmark note.
     2) AI Triage & Dispatch: Vision AI verifies outdoor public infrastructure, classifies category & severity, and lets the user edit details or preview the statutory notice before clicking "Submit & Dispatch Defect". (Non-infrastructure photos trigger the AI Gatekeeper lock with an optional manual override.)
     3) Confirmed: Shows STP- tracking ID, "Share via WhatsApp", "Copy BBMP Notice", and links back to Dashboard or Live Map.
   - Asset Registry (/user/registry): Searchable directory of monitored assets and reported tickets.
   - AI Auditor (/user/auditor): Paired Before-vs-After repair verification viewer.

4. Municipal Official Command Console (/official):
   - Ward Ticket Queue (/official): KPI cards, live Supabase Realtime sync badge, embedded Live Ward Dispatch Map, Search bar, Quick Triage Pills (All Queue, Critical S3-S4, SLA Breached, Pending Audit), Zone & Status filters, and "Export CSV".
   - Clicking any ticket row or map pin opens the Detail Slide-Over with full evidence, GPS coordinates, Copy GPS, "Get Directions (Google Maps)" turn-by-turn navigation, Quick Field Crew Actions (Dispatch Crew / Escalate Ticket), and "Upload After Photo & Verify".
   - Ward Dispatch Map (/official/map): Full-screen map with Zone/Status/Severity filters and a synchronized right-hand ticket queue.
   - Log Repair Proof & AI Verification (/official/update/:issueId): Upload an "After" repair photo, add contractor execution notes, run Pre-Closure AI Audit Verification (compares Before vs After), and confirm closure ("Verified Closed" when Resolved, or "Repair Claimed").

5. 8 Non-Overlapping BBMP Zones:
   - BBMP East Zone (Indiranagar / MG Road / Halasuru / Shivajinagar)
   - BBMP South Zone (Jayanagar / Koramangala / Basavanagudi / BTM Layout)
   - BBMP Mahadevapura Zone (Whitefield / Bellandur ORR / Marathahalli / KR Puram)
   - BBMP West Zone (Malleshwaram / Rajajinagar / Vijayanagar / Majestic)
   - BBMP Yelahanka Zone (Yelahanka / Jakkur / Vidyaranyapura / Hebbal North)
   - BBMP Bommanahalli Zone (HSR Layout / Bommanahalli / Begur / Bannerghatta Rd)
   - BBMP Dasarahalli Zone (Dasarahalli / Peenya / Jalahalli West / Bagalagunte)
   - BBMP Rajarajeshwari Nagar Zone (RR Nagar / Kengeri / Nagarbhavi / Mysore Rd)`;

function offlineStillPointFallback(message: string, role: UserRole): string {
  const q = message.toLowerCase();
  if (q.includes('report') || q.includes('pothole') || q.includes('upload') || q.includes('defect')) {
    return 'To report a defect in STILL POINT:\n1. Sign in or sign up with your basic info on /login.\n2. Open "Report Defect" (/user/report) or tap a Quick Report chip on the Citizen Dashboard.\n3. Upload/snap a photo, lock your GPS or pick a BBMP zone, review the AI triage, and click "Submit & Dispatch Defect".';
  }
  if (q.includes('after') || q.includes('repair') || q.includes('verify') || q.includes('audit')) {
    return role === 'official'
      ? 'To log a repair on the Official Console: click any ticket row or map pin, select "Upload After Photo & Verify", upload the completed repair photo, run "Verify Repair" (Before vs After AI Audit), and click "Confirm & Close Ticket".'
      : 'Officials upload an "After" repair photo on the ticket and run the Paired AI Repair Audit (visible in AI Auditor at /user/auditor) before closing the ticket as Verified Closed.';
  }
  if (q.includes('direction') || q.includes('map') || q.includes('gps')) {
    return role === 'official'
      ? 'On /official or /official/map, click any ticket row or map pin to open the Detail Slide-Over and click "Get Directions (Google Maps)" for turn-by-turn navigation to the exact defect coordinates.'
      : 'Use the Live Map (/user/map) or the Mini-Map on your Citizen Dashboard (/user) to inspect pinned defects across all 8 BBMP zones.';
  }
  if (q.includes('sign') || q.includes('login') || q.includes('official') || q.includes('account')) {
    return 'Citizens sign up on /login with Full Name, Phone Number, Neighborhood/BBMP Zone, Email, and Password. Municipal Official accounts cannot be self-registered and are provisioned by BBMP IT Administration.';
  }
  return 'I can only help with STILL POINT (PIAMS Bengaluru) — such as reporting defects, signing up, navigating the Citizen Dashboard or Live Map, BBMP 8-zone routing, or using the Official Command Console (Google Maps directions, After-photo repair audit, and CSV export).';
}

export async function sendChatbotMessage(
  message: string,
  history: ChatMessage[],
  role: UserRole = 'user'
): Promise<string> {
  // 1. Try Render API Gateway (if VITE_RENDER_API_URL is set) or Vercel Serverless API (/api/ai/chat)
  const renderBase = (import.meta.env.VITE_RENDER_API_URL || '').replace(/\/$/, '');
  const chatEndpoints = renderBase
    ? [`${renderBase}/api/ai/chat`, '/api/ai/chat']
    : ['/api/ai/chat'];

  for (const endpoint of chatEndpoints) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, history: history.slice(-8), role }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.reply) return String(data.reply);
      }
    } catch {
      // Try next endpoint
    }
  }

  // 2. Direct Gemini REST API using local env key (for Vite dev / static builds)
  const apiKey =
    import.meta.env.VITE_CHATBOT_API_KEY || import.meta.env.VITE_GEMINI_API_KEY;

  if (apiKey) {
    try {
      const contents = [
        ...history.slice(-8).map((m) => ({
          role: m.sender === 'user' ? 'user' : 'model',
          parts: [{ text: m.text }],
        })),
        {
          role: 'user',
          parts: [
            {
              text: `[Current Portal Role: ${
                role === 'official' ? 'Municipal Official' : 'Citizen / Visitor'
              }]\n${message}`,
            },
          ],
        },
      ];

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_CHAT_MODEL}:generateContent?key=${encodeURIComponent(
          apiKey
        )}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: STILL_POINT_SYSTEM_PROMPT }] },
            contents,
            generationConfig: {
              temperature: 0.2,
              maxOutputTokens: 450,
            },
          }),
        }
      );

      if (response.ok) {
        const data = await response.json();
        const reply = data?.candidates?.[0]?.content?.parts
          ?.map((p: { text?: string }) => p.text)
          .filter(Boolean)
          .join('\n')
          .trim();
        if (reply) return reply;
      }
    } catch {
      // Fall back to deterministic STILL POINT FAQ
    }
  }

  return offlineStillPointFallback(message, role);
}
