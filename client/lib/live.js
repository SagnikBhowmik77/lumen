// Phase S: a Gemini Live conversation straight from the browser. The server hands out a one-use
// token locked to the model, voice and instructions (POST /api/studio/live); the real key never
// reaches the page. Microphone → 16 kHz 16-bit PCM chunks; camera or screen → one JPEG a second;
// the model answers with 24 kHz PCM audio plus written transcripts of both sides.
const WS_URL = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained';

// Sends raw microphone samples to the page in small blocks.
const WORKLET = `class LumenMic extends AudioWorkletProcessor {
  process(inputs) { const ch = inputs[0] && inputs[0][0]; if (ch) this.port.postMessage(ch.slice(0)); return true; }
}
registerProcessor('lumen-mic', LumenMic);`;

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const fromBase64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export class LiveConversation {
  // onStatus(text), onLines(lines), onPartial({ user, assistant }), onLevel(0..1), onEnd(reason)
  constructor({ token, model, onStatus, onLines, onPartial, onLevel, onEnd }) {
    Object.assign(this, { token, model, onStatus, onLines, onPartial, onLevel, onEnd });
    this.lines = [];
    this.userText = '';
    this.botText = '';
    this.sources = new Set();
    this.playAt = 0;
    this.muted = false;
    this.ended = false;
  }

  // video: 'camera' | 'screen' | null; videoEl: a <video> to preview it in.
  async start({ video, videoEl }) {
    this.onStatus?.('Connecting…');
    // Ask for the devices first: if they are refused, nothing has been spent on Google.
    this.mic = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    if (video === 'camera') this.cam = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } });
    if (video === 'screen') this.cam = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false });
    if (this.cam && videoEl) { videoEl.srcObject = this.cam; videoEl.muted = true; await videoEl.play().catch(() => {}); }
    this.cam?.getVideoTracks()[0]?.addEventListener('ended', () => this.stop('Screen sharing stopped'));

    await new Promise((resolve, reject) => {
      this.ws = new WebSocket(`${WS_URL}?access_token=${encodeURIComponent(this.token)}`);
      const timer = setTimeout(() => reject(new Error('Gemini Live did not answer. Try again in a minute.')), 15_000);
      this.ws.onopen = () => this.ws.send(JSON.stringify({ setup: { model: `models/${this.model}` } }));
      this.ws.onmessage = async (e) => {
        const raw = typeof e.data === 'string' ? e.data : await e.data.text();
        let m;
        try { m = JSON.parse(raw); } catch { return; }
        if (m.setupComplete) { clearTimeout(timer); resolve(); return; }
        this.handle(m);
      };
      this.ws.onerror = () => { clearTimeout(timer); reject(new Error('Could not connect to Gemini Live')); };
      this.ws.onclose = (e) => {
        clearTimeout(timer);
        reject(new Error(e.reason || 'The live connection closed'));
        if (!this.ended) this.stop(e.code === 1000 ? 'The session ended' : `Disconnected${e.reason ? `: ${e.reason}` : ''}`);
      };
    });

    // Microphone: resampled by the browser to 16 kHz, sent every ~100 ms.
    this.inCtx = new AudioContext({ sampleRate: 16000 });
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    await this.inCtx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    const node = new AudioWorkletNode(this.inCtx, 'lumen-mic');
    this.inCtx.createMediaStreamSource(this.mic).connect(node);
    let pending = [];
    let count = 0;
    node.port.onmessage = (e) => {
      if (this.muted || this.ws?.readyState !== WebSocket.OPEN) return;
      pending.push(e.data);
      count += e.data.length;
      if (count < 1600) return;
      const pcm = new Int16Array(count);
      let at = 0;
      let peak = 0;
      for (const block of pending) for (const v of block) { const s = Math.max(-1, Math.min(1, v)); pcm[at++] = s < 0 ? s * 0x8000 : s * 0x7fff; peak = Math.max(peak, Math.abs(s)); }
      pending = []; count = 0;
      this.onLevel?.(peak);
      this.send({ realtimeInput: { audio: { data: toBase64(new Uint8Array(pcm.buffer)), mimeType: 'audio/pcm;rate=16000' } } });
    };

    // Camera / screen: one picture a second, at most 768 px wide.
    if (this.cam && videoEl) {
      const canvas = document.createElement('canvas');
      this.frameTimer = setInterval(() => {
        if (!videoEl.videoWidth || this.ws?.readyState !== WebSocket.OPEN) return;
        const scale = Math.min(1, 768 / videoEl.videoWidth);
        canvas.width = Math.round(videoEl.videoWidth * scale);
        canvas.height = Math.round(videoEl.videoHeight * scale);
        canvas.getContext('2d').drawImage(videoEl, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(async (blob) => {
          if (!blob || this.ended) return;
          this.send({ realtimeInput: { video: { data: toBase64(new Uint8Array(await blob.arrayBuffer())), mimeType: 'image/jpeg' } } });
        }, 'image/jpeg', 0.7);
      }, 1000);
    }

    this.outCtx = new AudioContext({ sampleRate: 24000 });
    this.onStatus?.('Listening — just talk');
  }

  send(msg) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg)); }

  sendText(text) {
    if (!text.trim()) return;
    this.lines.push({ role: 'user', text: text.trim() });
    this.onLines?.([...this.lines]);
    this.send({ realtimeInput: { text: text.trim() } });
  }

  setMuted(muted) { this.muted = muted; }

  play(b64, mimeType) {
    const rate = Number(/rate=(\d+)/.exec(mimeType ?? '')?.[1]) || 24000;
    const bytes = fromBase64(b64);
    const pcm = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
    const buf = this.outCtx.createBuffer(1, pcm.length, rate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 0x8000;
    const src = this.outCtx.createBufferSource();
    src.buffer = buf;
    src.connect(this.outCtx.destination);
    const at = Math.max(this.outCtx.currentTime + 0.05, this.playAt);
    src.start(at);
    this.playAt = at + buf.duration;
    this.sources.add(src);
    src.onended = () => this.sources.delete(src);
  }

  // They started talking over the answer: stop the queued audio at once.
  hush() {
    for (const s of this.sources) { try { s.stop(); } catch { /* already done */ } }
    this.sources.clear();
    this.playAt = 0;
  }

  handle(m) {
    const sc = m.serverContent;
    if (m.goAway) this.onStatus?.('The session is about to end');
    if (!sc) return;
    if (sc.interrupted) this.hush();
    for (const p of sc.modelTurn?.parts ?? []) if (p.inlineData?.data && /^audio\//.test(p.inlineData.mimeType ?? 'audio/pcm')) this.play(p.inlineData.data, p.inlineData.mimeType);
    if (sc.inputTranscription?.text) this.userText += sc.inputTranscription.text;
    if (sc.outputTranscription?.text) this.botText += sc.outputTranscription.text;
    this.onPartial?.({ user: this.userText.trim(), assistant: this.botText.trim() });
    if (sc.turnComplete || sc.interrupted) {
      if (this.userText.trim()) this.lines.push({ role: 'user', text: this.userText.trim() });
      if (this.botText.trim()) this.lines.push({ role: 'assistant', text: this.botText.trim() });
      this.userText = ''; this.botText = '';
      this.onPartial?.({ user: '', assistant: '' });
      this.onLines?.([...this.lines]);
    }
  }

  stop(reason = 'Ended') {
    if (this.ended) return this.lines;
    this.ended = true;
    clearInterval(this.frameTimer);
    // Anything said but not yet finished is kept too.
    if (this.userText.trim()) this.lines.push({ role: 'user', text: this.userText.trim() });
    if (this.botText.trim()) this.lines.push({ role: 'assistant', text: this.botText.trim() });
    this.hush();
    try { this.ws?.close(1000); } catch { /* closed */ }
    for (const s of [this.mic, this.cam]) s?.getTracks().forEach((tr) => tr.stop());
    this.inCtx?.close().catch(() => {});
    this.outCtx?.close().catch(() => {});
    this.onEnd?.(reason, [...this.lines]);
    return [...this.lines];
  }
}
