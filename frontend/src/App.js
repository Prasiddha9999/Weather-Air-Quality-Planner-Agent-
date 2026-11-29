import React, { useCallback, useEffect, useRef, useState } from 'react';

const APP = 'weather_agent';
const STORE = 'wa_chat_v2';

const FEATURES = [
  { icon: '🌡️', title: 'Forecasts', text: 'Min/max temperature, rain and wind for any city, up to two weeks ahead.', prompt: "What's the weather in Pokhara this weekend?" },
  { icon: '🫁', title: 'Air quality', text: 'PM2.5, PM10 and a plain-language AQI category, with mask advice.', prompt: 'How is the air in Kathmandu right now?' },
  { icon: '🏃', title: 'Plan activities', text: 'Checks rain, heat, wind and air together before you head out.', prompt: 'Is tomorrow morning good for a run in Lalitpur?' },
  { icon: '🧥', title: 'What to wear', text: 'Clothing tips from the temperature range and conditions.', prompt: 'What should I wear in Delhi tomorrow?' },
  { icon: '⚖️', title: 'Compare days', text: 'Puts two days side by side so you can pick the better one.', prompt: 'Compare Saturday and Sunday for a picnic in Bhaktapur.' },
  { icon: '🗓️', title: 'Natural dates', text: '"Tomorrow", "next week", "Friday": resolved to real dates in Nepal time.', prompt: 'Will it rain in Chitwan next week?' },
];

const TOOL_LABELS = { get_weather: '🌡️ live forecast', get_air_quality: '🫁 live air quality' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const newId = (p) => `${p}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const now = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function load() {
  try { return JSON.parse(localStorage.getItem(STORE)) || null; } catch { return null; }
}
function save(state) {
  try { localStorage.setItem(STORE, JSON.stringify(state)); } catch { /* storage unavailable */ }
}

// The host occasionally answers with its own HTML 404 before the request reaches the app.
// Those never touched the server, so they are safe to resend.
async function post(path, body, tries = 4) {
  for (let i = 0; ; i++) {
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = (res.headers.get('content-type') || '').includes('application/json');
    if (res.status === 404 && !json && i < tries - 1) { await sleep(250 * (i + 1)); continue; }
    return { res, data: json ? await res.json() : null };
  }
}

async function createSession() {
  const user = newId('u');
  const session = newId('s');
  const { res } = await post(`/apps/${APP}/users/${user}/sessions/${session}`, {});
  if (!res.ok) throw new Error(`session ${res.status}`);
  return { user, session };
}

function readReply(events) {
  const list = Array.isArray(events) ? events : [];
  const tools = new Set();
  let text = '';
  for (const e of list) {
    for (const p of e?.content?.parts || []) {
      if (p.functionCall?.name) tools.add(p.functionCall.name);
      if (p.text && e.content.role !== 'user') text = p.text;
    }
  }
  return { text: text.trim(), tools: [...tools] };
}

const AQ_LEVEL = [
  [/hazardous|very poor|very unhealthy/i, 'bad'],
  [/unhealthy|poor/i, 'poor'],
  [/moderate|fair|sensitive/i, 'fair'],
  [/good/i, 'good'],
];

function Reply({ text }) {
  const lines = text.replace(/^"|"$/gm, '').split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const sources = lines.find((l) => /^sources?:/i.test(l));
  const body = lines.filter((l) => l !== sources);
  return (
    <div className="reply">
      {body.map((line, i) => {
        if (/^air quality:/i.test(line)) {
          const level = (AQ_LEVEL.find(([re]) => re.test(line)) || [null, 'fair'])[1];
          return <p key={i} className={`aq aq-${level}`}>{line}</p>;
        }
        const m = i === 0 && line.match(/^([^:]{6,80}):\s*(.*)$/);
        if (m) return <p key={i}><strong className="lead">{m[1]}</strong> {m[2]}</p>;
        return <p key={i}>{line}</p>;
      })}
      {sources && <p className="sources">{sources}</p>}
    </div>
  );
}

export default function App() {
  const saved = useRef(load());
  const [ids, setIds] = useState(saved.current?.ids || null);
  const [messages, setMessages] = useState(saved.current?.messages || []);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const endRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => { save({ ids, messages }); }, [ids, messages]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages, busy]);

  const ensureSession = useCallback(async (fresh = false) => {
    if (ids && !fresh) return ids;
    const next = await createSession();
    setIds(next);
    return next;
  }, [ids]);

  useEffect(() => { ensureSession().catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (raw) => {
    const text = (raw ?? input).trim();
    if (!text || busy) return;
    setInput('');
    setPanelOpen(false);
    setMessages((m) => [...m, { from: 'me', text, at: now() }]);
    setBusy(true);
    const started = performance.now();
    try {
      let s = await ensureSession();
      const ask = (sess) => post('/run', {
        app_name: APP, user_id: sess.user, session_id: sess.session,
        new_message: { role: 'user', parts: [{ text }] },
      });
      let { res, data } = await ask(s);
      if (res.status === 404 && /session/i.test(data?.detail || '')) {
        s = await ensureSession(true);
        ({ res, data } = await ask(s));
      }
      if (!res.ok) throw new Error(res.status === 429 || res.status >= 500 ? 'busy' : `HTTP ${res.status}`);
      const { text: reply, tools } = readReply(data);
      const secs = ((performance.now() - started) / 1000).toFixed(1);
      setMessages((m) => [...m, { from: 'bot', text: reply || 'No answer came back. Please try again.', tools, secs, at: now() }]);
    } catch (e) {
      const msg = e.message === 'busy'
        ? 'The AI model is busy right now. Please try again in a moment.'
        : 'Could not reach the assistant. Check your connection and try again.';
      setMessages((m) => [...m, { from: 'bot', text: msg, error: true, at: now() }]);
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  const newChat = async () => {
    setMessages([]);
    setIds(null);
    try { await ensureSession(true); } catch { /* retried on next send */ }
    inputRef.current?.focus();
  };

  return (
    <div className={`shell ${panelOpen ? 'panel-open' : ''}`}>
      <aside className="panel" aria-label="What this assistant can do">
        <div className="brand">
          <span className="brand-mark">🌤️</span>
          <div>
            <h1>Skycast</h1>
            <p>Weather &amp; air-quality planner</p>
          </div>
        </div>

        <button className="new-chat" onClick={newChat}>＋ New chat</button>

        <h2>What I can do</h2>
        <p className="hint">Tap a card to ask it.</p>
        <ul className="features">
          {FEATURES.map((f) => (
            <li key={f.title}>
              <button className="feature" onClick={() => send(f.prompt)} disabled={busy}>
                <span className="f-icon">{f.icon}</span>
                <span className="f-body">
                  <span className="f-title">{f.title}</span>
                  <span className="f-text">{f.text}</span>
                  <span className="f-prompt">“{f.prompt}”</span>
                </span>
              </button>
            </li>
          ))}
        </ul>

        <h2>How it works</h2>
        <ol className="pipeline">
          <li><b>You ask</b> in plain words</li>
          <li><b>Gemini</b> works out place and dates</li>
          <li><b>Live data</b> from Open-Meteo &amp; OpenWeather</li>
          <li><b>Answer</b> with advice and sources</li>
        </ol>
      </aside>

      <main className="chat">
        <header className="chat-head">
          <button className="menu" onClick={() => setPanelOpen((o) => !o)} aria-label="Show features">☰</button>
          <div className="title">
            <span className="dot" /> Assistant {busy ? 'is checking the sky…' : 'online'}
          </div>
          <button className="new-chat small" onClick={newChat}>New chat</button>
        </header>

        <section className="messages" aria-live="polite">
          {messages.length === 0 && (
            <div className="empty">
              <div className="sun" aria-hidden="true" />
              <h2>Where are you headed?</h2>
              <p>Ask about any city: forecast, air quality, what to wear, or the best day for plans.</p>
              <div className="chips">
                {FEATURES.slice(0, 4).map((f) => (
                  <button key={f.title} onClick={() => send(f.prompt)}>{f.icon} {f.prompt}</button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m, i) => (
            <div key={i} className={`msg ${m.from}${m.error ? ' error' : ''}`}>
              {m.from === 'bot' ? <Reply text={m.text} /> : <p>{m.text}</p>}
              <div className="meta">
                {m.tools?.map((t) => <span key={t} className="tool">{TOOL_LABELS[t] || t}</span>)}
                <span>{m.at}{m.secs ? ` · ${m.secs}s` : ''}</span>
              </div>
            </div>
          ))}

          {busy && (
            <div className="msg bot thinking">
              <span /><span /><span />
              <em>Fetching live data…</em>
            </div>
          )}
          <div ref={endRef} />
        </section>

        <form className="composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <input
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="e.g. Is Saturday good for a hike near Nagarkot?"
            aria-label="Message"
            autoFocus
          />
          <button type="submit" disabled={busy || !input.trim()} aria-label="Send">➤</button>
        </form>
      </main>
      <button className="scrim" aria-label="Close features" onClick={() => setPanelOpen(false)} />
    </div>
  );
}
