// PHL-inspired tokens and timing. Source/provenance: THIRD_PARTY_NOTICES.md.
export const css = `
  .fishfm,.fm-float,.fm-spectrum-bg {
    --fm-canvas:hsl(220 20% 96%); --fm-surface:hsl(0 0% 100%);
    --fm-raised:hsl(0 0% 100%); --fm-sunken:hsl(220 20% 97%);
    --fm-hover:hsl(220 24% 95.5%); --fm-line:hsl(220 16% 90%);
    --fm-line-strong:hsl(220 14% 82%); --fm-ink:hsl(222 30% 13%);
    --fm-muted:hsl(220 10% 38%); --fm-faint:hsl(220 10% 45%);
    --fm-accent:hsl(219 84% 55%); --fm-accent-hover:hsl(219 84% 50%);
    --fm-accent-soft:hsl(219 84% 96%); --fm-accent-ink:hsl(219 74% 42%);
    --fm-on-accent:white; --fm-ok:hsl(152 62% 38%);
    --fm-warn:hsl(33 92% 46%); --fm-danger:hsl(356 70% 51%);
    --fm-shadow:0 8px 28px hsl(222 44% 22% / .08);
    --fm-popup-shadow:0 12px 38px hsl(222 44% 22% / .16);
    --fm-ease:cubic-bezier(.22,.61,.36,1);
    --fm-spring:cubic-bezier(.2,.8,.3,1.15);
    --fm-press:90ms; --fm-fast:160ms; --fm-base:220ms; --fm-page:260ms;
    --fm-sheen:650ms; --fm-motion-shift:6px;
    box-sizing:border-box; color:var(--fm-ink); font-family:inherit; font-size:13px; line-height:1.5;
    color-scheme:light;
  }
  :is([data-ds-dark-theme],.dark,[data-theme=dark]) :is(.fishfm,.fm-float,.fm-spectrum-bg),
  :is(.fishfm,.fm-float,.fm-spectrum-bg)[data-theme=dark] {
    --fm-canvas:hsl(224 18% 8%); --fm-surface:hsl(222 16% 12.5%);
    --fm-raised:hsl(222 15% 15%); --fm-sunken:hsl(224 18% 10%);
    --fm-hover:hsl(222 14% 18%); --fm-line:hsl(222 12% 21%);
    --fm-line-strong:hsl(222 10% 30%); --fm-ink:hsl(220 22% 93%);
    --fm-muted:hsl(220 9% 64%); --fm-faint:hsl(220 8% 56%);
    --fm-accent:hsl(216 88% 62%); --fm-accent-hover:hsl(216 88% 67%);
    --fm-accent-soft:hsl(216 60% 20%); --fm-accent-ink:hsl(216 88% 72%);
    --fm-on-accent:hsl(220 40% 8%); --fm-ok:hsl(152 55% 46%);
    --fm-warn:hsl(36 90% 56%); --fm-danger:hsl(356 72% 60%);
    --fm-shadow:0 8px 28px hsl(224 60% 2% / .2);
    --fm-popup-shadow:0 12px 38px hsl(224 60% 2% / .4); color-scheme:dark;
  }
  :is(.fishfm,.fm-float)[data-motion=reduced] {
    --fm-press:50ms; --fm-fast:88ms; --fm-base:121ms; --fm-page:143ms;
    --fm-sheen:358ms; --fm-motion-shift:2px;
  }
  :is(.fishfm,.fm-float)[data-motion=off] {
    --fm-press:0ms; --fm-fast:0ms; --fm-base:0ms; --fm-page:0ms; --fm-motion-shift:0px;
  }
  :is(.fishfm,.fm-float) * { box-sizing:border-box; }
  :is(.fishfm,.fm-float) button,:is(.fishfm,.fm-float) input,
  :is(.fishfm,.fm-float) select { font:inherit; }
  :is(.fishfm,.fm-float) button { cursor:pointer; }
  :is(.fishfm,.fm-float) button:disabled { opacity:.45; cursor:default; }
  :is(.fishfm,.fm-float) :focus-visible { outline:2px solid var(--fm-accent); outline-offset:3px; }
  .fishfm { container-type:inline-size; container-name:fishfm; width:100%; max-width:none; margin:0;
    padding:16px; background:var(--fm-canvas);
    height:100%; min-height:0; overflow:auto; overscroll-behavior:contain;
    animation:fm-page-in var(--fm-page) var(--fm-ease) both; }
  .fishfm h1,.fishfm h2,.fishfm p { margin:0; }
  .fm-wrap { max-width:840px; margin:0 auto; }
  .fm-doll-anchor { position:sticky; top:0; height:0; z-index:5; pointer-events:none; }
  .fm-doll-layer { display:block; position:absolute; top:0; left:0; pointer-events:none; }
  .fm-art .fm-effects-toggle { position:relative; margin-top:8px; z-index:6; }
  .fm-effects-toggle::before { content:''; position:absolute; inset:-5px; }
  .fm-top { display:flex; align-items:flex-start; flex-wrap:wrap; gap:12px;
    margin-bottom:12px; }
  .fm-heading { display:flex; align-items:center; gap:10px; min-width:0; flex:1; }
  .fm-brand { display:grid; place-items:center; width:36px; height:36px;
    flex:none; border-radius:9px; background:var(--fm-accent-soft); color:var(--fm-accent-ink); }
  .fishfm .fm-eyebrow { color:var(--fm-faint); font-size:10px; letter-spacing:.12em; }
  .fishfm h1 { font-size:20px; font-weight:650; letter-spacing:-.3px; }
  .fm-subtitle { margin-top:2px!important; color:var(--fm-muted); font-size:12px; }
  .fm-top-actions { display:flex; gap:6px; flex-wrap:wrap; }
  .fm-button { position:relative; display:inline-flex; align-items:center;
    justify-content:center; gap:7px; min-height:34px; padding:6px 12px; border:1px solid var(--fm-line);
    border-radius:7px; background:var(--fm-surface); color:var(--fm-ink);
    font-size:12px; font-weight:500; transition:background-color var(--fm-fast) var(--fm-ease),
    border-color var(--fm-fast) var(--fm-ease),transform var(--fm-press) var(--fm-ease); }
  .fm-button:hover:not(:disabled) { background:var(--fm-hover); border-color:var(--fm-line-strong); }
  .fm-button:active:not(:disabled),.fm-float-icon:active:not(:disabled) { transform:scale(.97); }
  .fm-primary { background:var(--fm-accent); border-color:transparent; color:var(--fm-on-accent); overflow:hidden; }
  .fm-primary:hover:not(:disabled) { background:var(--fm-accent-hover); border-color:transparent; }
  .fm-primary:after { content:''; pointer-events:none; position:absolute; inset:0;
    background:linear-gradient(110deg,transparent 20%,color-mix(in srgb,var(--fm-on-accent) 20%,transparent) 50%,transparent 80%);
    transform:translateX(-120%); transition:transform var(--fm-sheen) var(--fm-ease); }
  @media(prefers-reduced-motion:no-preference) {
    :is(.fishfm,.fm-float)[data-motion=full] .fm-primary:hover:after { transform:translateX(120%); }
  }
  :is(.fishfm,.fm-float):not([data-motion=full]) .fm-primary:after { display:none; }
  @media(prefers-reduced-motion:reduce) { .fm-primary:after { display:none; } }
  .fm-hero { display:grid; grid-template-columns:minmax(0,1fr) 88px; align-items:center; gap:10px 14px;
    padding:16px; margin-bottom:12px; background:var(--fm-surface); border:1px solid var(--fm-line);
    border-radius:12px; box-shadow:var(--fm-shadow); animation:fm-rise var(--fm-page) var(--fm-ease) both; }
  .fm-art { grid-column:2; grid-row:1 / span 2; display:grid; place-items:center;
    background:transparent; }
  .fm-art img { width:88px; height:106px; object-fit:contain; animation:fm-swap var(--fm-base) var(--fm-ease); }
  .fm-art picture { display:block; width:100%; }
  .fm-hero-copy { grid-column:1; grid-row:1; min-width:0; }
  .fm-live { display:flex; align-items:center; gap:7px; color:var(--fm-muted); font-size:11px; }
  .fm-dot { display:inline-block; width:6px; height:6px; flex:none;
    border-radius:50%; background:var(--fm-ok); }
  .fm-dot[data-off=true] { background:var(--fm-warn); }
  .fm-track { margin:6px 0 3px!important; font-size:22px; font-weight:650;
    letter-spacing:-.5px; line-height:1.3; overflow-wrap:anywhere; }
  .fm-artist { color:var(--fm-muted); font-size:12px; }
  .fm-track-swap { animation:fm-swap var(--fm-fast) var(--fm-ease) both; }
  .fm-seek { position:relative; min-width:0; height:24px; }
  .fm-seek[data-enabled=true] { cursor:pointer; touch-action:none; }
  .fm-seek[data-dragging=true] { cursor:grabbing; }
  .fm-seek-input { position:absolute; inset:0; width:100%; height:100%; margin:0; opacity:0;
    pointer-events:none; direction:ltr; }
  .fm-seek-rail { position:absolute; inset:50% 0 auto; height:4px; transform:translateY(-50%);
    border-radius:999px; background:var(--fm-line-strong); pointer-events:none;
    transition:height 120ms var(--fm-ease); }
  .fm-seek-fill { position:absolute; inset:0; width:100%; transform-origin:left center;
    transform:scaleX(var(--fm-seek-ratio,0)); will-change:transform;
    border-radius:inherit; background:var(--fm-accent); }
  .fm-seek[data-dragging=false][data-seeking=false] .fm-seek-fill { transition:transform 200ms linear; }
  .fm-seek[data-enabled=true]:hover .fm-seek-rail,.fm-seek-input:focus-visible ~ .fm-seek-rail,
  .fm-seek[data-dragging=true] .fm-seek-rail { height:6px; }
  .fm-seek-input:focus-visible ~ .fm-seek-rail { outline:2px solid var(--fm-accent); outline-offset:4px; }
  .fm-seek-thumb,.fm-seek-marker { display:none; position:absolute; top:50%; transform:translate(-50%,-50%); border-radius:50%; }
  .fm-seek-thumb { left:var(--fm-seek-position); width:12px; height:12px; will-change:left,transform;
    border:2px solid var(--fm-accent); background:var(--fm-surface); box-shadow:0 1px 4px rgba(0,0,0,.18);
    transition:transform 120ms var(--fm-ease); }
  .fm-seek[data-dragging=false][data-seeking=false] .fm-seek-thumb { transition:left 200ms linear,transform 120ms var(--fm-ease); }
  .fm-seek[data-dragging=true] .fm-seek-thumb { transform:translate(-50%,-50%) scale(1.18); }
  .fm-seek[data-enabled=true]:hover .fm-seek-thumb,.fm-seek-input:focus-visible ~ .fm-seek-rail .fm-seek-thumb,
  .fm-seek[data-dragging=true] .fm-seek-thumb { display:block; }
  .fm-seek-marker { left:var(--fm-seek-preview); width:6px; height:6px; background:var(--fm-ink); }
  .fm-seek[data-preview=true][data-dragging=false] .fm-seek-marker { display:block; }
  .fm-seek-tooltip { display:none; position:absolute; z-index:2; bottom:calc(50% + 10px);
    left:clamp(26px,var(--fm-seek-preview),calc(100% - 26px)); transform:translateX(-50%);
    padding:3px 7px; border-radius:5px; background:var(--fm-ink); color:var(--fm-surface);
    font-size:11px; font-variant-numeric:tabular-nums; white-space:nowrap; pointer-events:none; }
  .fm-seek[data-preview=true] .fm-seek-tooltip,
  .fm-seek-input:focus-visible ~ .fm-seek-tooltip { display:block; }
  .fm-seek-status { margin-top:3px; color:var(--fm-muted); font-size:11px; }
  .fm-seek-status:empty { position:absolute; margin:0; }
  .fm-seek-status[data-pending=true] { position:absolute; width:1px; height:1px; margin:0; overflow:hidden; clip-path:inset(50%); }
  .fm-seek-status[data-error=true] { color:var(--fm-danger); }
  .fm-time { display:flex; justify-content:space-between; gap:8px; color:var(--fm-faint);
    font-size:10px; font-variant-numeric:tabular-nums; }
  .fm-controls { grid-column:1; display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
  .fm-transport { min-width:94px; min-height:38px; }
  :is(.fishfm,.fm-float) button[aria-busy=true] { cursor:progress; }
  :is(.fishfm,.fm-float) button[aria-busy=true] svg { opacity:.5; }
  .fm-controls .fm-feedback-actions { margin-left:auto; }
  .fm-track-origin { text-align:center; overflow-wrap:anywhere; }
  .fm-feedback-note { grid-column:1/-1; color:var(--fm-muted); font-size:11px; overflow-wrap:anywhere; }
  .fm-wave { display:flex; align-items:center; gap:2px; height:12px; }
  .fm-wave i { width:2px; height:8px; background:var(--fm-ok); border-radius:2px;
    animation:fm-wave 850ms ease-in-out infinite alternate; }
  .fm-wave i:nth-child(2) { animation-delay:-300ms; height:12px; }
  .fm-wave i:nth-child(3) { animation-delay:-550ms; }
  .fm-grid { display:grid; grid-template-columns:minmax(0,1fr); align-items:start; gap:12px; }
  .fm-management { display:grid; grid-template-columns:minmax(0,1fr); align-items:start; gap:16px; }
  .fm-settings-shell { margin-top:16px; border-top:1px solid var(--fm-line); }
  .fm-settings-shell>summary { display:flex; align-items:center; gap:12px; padding:16px 0;
    color:var(--fm-muted); font-size:12px; cursor:pointer; list-style:none; }
  .fm-settings-shell>summary::-webkit-details-marker { display:none; }
  .fm-settings-shell>summary::before { content:'›'; transition:transform var(--fm-fast); }
  .fm-settings-shell[open]>summary::before { transform:rotate(90deg); }
  .fm-settings-content { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); align-items:start; gap:24px; padding-bottom:12px; }
  .fm-settings-content .fm-controls-column>section:first-child>h2 { margin-top:0; }
  .fm-save-line .fm-button { flex-shrink:0; }
  .fm-management>section>h2 { margin-top:0; }
  .fm-main-column,.fm-controls-column { min-width:0; }
  .fm-grid>*>section:first-child h2 { margin-top:0; }
  .fishfm section { min-width:0; }
  .fishfm h2 { display:flex; gap:8px; align-items:baseline; margin:12px 0 6px;
    font-size:13px; font-weight:600; }
  .fishfm h2 small { color:var(--fm-faint); font-size:9px; font-weight:500; letter-spacing:.1em; }
  .fm-card { padding:4px 14px; border:1px solid var(--fm-line); border-radius:9px; background:var(--fm-surface); }
  .fm-persona-card { padding:12px; }
  .fm-expression-settings { padding:4px 0 12px; border-bottom:1px solid var(--fm-line); margin-bottom:10px; }
  .fm-expression-example { display:grid; gap:3px; padding:9px 10px; border-radius:7px; background:var(--fm-sunken); overflow-wrap:anywhere; }
  .fm-expression-error { color:var(--fm-danger); }
  .fm-discoveries { margin-top:12px; }
  .fm-discoveries-card { padding:0 12px; }
  .fm-discoveries-card>summary { display:flex; align-items:center; justify-content:space-between; gap:10px;
    padding:12px 0; cursor:pointer; list-style:none; }
  .fm-discoveries-card>summary::-webkit-details-marker { display:none; }
  .fm-discoveries-card>summary .fm-label::before { content:'›'; display:inline-block; width:14px; color:var(--fm-faint); }
  .fm-discoveries-card[open]>summary .fm-label::before { content:'⌄'; }
  .fm-discoveries-note,.fm-discoveries-empty { padding:0 0 12px; }
  .fm-discoveries-list { list-style:none; padding:0; margin:0 0 10px; }
  .fm-discovery-item { padding:10px 0; border-top:1px solid var(--fm-line); }
  .fm-discovery-heading { display:flex; align-items:flex-start; gap:8px; flex-wrap:wrap; }
  .fm-discovery-copy { min-width:0; flex:1 1 140px; display:grid; gap:2px; overflow-wrap:anywhere; }
  .fm-discovery-copy strong { font-size:12px; font-weight:550; }
  .fm-discovery-badges { display:flex; flex-wrap:wrap; gap:4px; max-width:100%; }
  .fm-discovery-badges .fm-badge { font-size:10px; white-space:normal; }
  .fm-discovery-source { padding-top:5px; overflow-wrap:anywhere; }
  .fm-recommendation-status { margin:8px 0!important; padding:7px 9px; border-radius:6px; background:var(--fm-sunken); color:var(--fm-muted); font-size:11px; overflow-wrap:anywhere; }
  .fm-error-details { margin-top:6px; font-size:10px; }
  .fm-picks-head { display:flex; align-items:center; flex-wrap:wrap; gap:8px; }
  .fm-picks-head .fm-note { flex:1 1 160px; }
  .fm-picks { margin:8px 0; }
  .fm-pick { display:flex; align-items:center; gap:9px; width:100%; padding:7px 0; text-align:left;
    color:var(--fm-ink); background:transparent; border:0; border-bottom:1px solid var(--fm-line); }
  .fm-pick:last-child { border-bottom:0; }
  .fm-pick:hover:not(:disabled) { color:var(--fm-accent-ink); }
  .fm-pick-index { flex:none; width:16px; color:var(--fm-faint); font-size:10px; }
  .fm-pick-copy { min-width:0; flex:1; }
  .fm-pick-copy strong,.fm-pick-copy>span { display:block; overflow-wrap:anywhere; }
  .fm-pick-copy strong { font-size:12px; font-weight:550; }
  .fm-pick-copy>span { color:var(--fm-muted); font-size:11px; }
  .fm-pick-copy .fm-pick-reason { margin-top:3px; font-size:10px; }
  .fm-pick-play { flex:none; font-size:10px; color:var(--fm-accent-ink); }
  .fm-section-head { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; }
  .fm-facts { display:flex; flex-wrap:wrap; gap:5px; margin:8px 0; }
  .fm-fact { padding:3px 7px; border-radius:6px; background:var(--fm-sunken); color:var(--fm-muted); font-size:11px; overflow-wrap:anywhere; min-width:0; }
  .fm-summary { padding-top:10px; border-top:1px solid var(--fm-line); margin-top:10px; }
  .fishfm .fm-summary-text { margin:8px 0; white-space:pre-wrap; overflow-wrap:anywhere; line-height:1.65; font-size:13px; }
  .fm-summary-actions { display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin-top:8px; }
  .fm-summary-actions select { flex:1 1 180px; min-width:0; width:100%; max-width:100%; min-height:34px; padding:6px 9px; color:var(--fm-ink); background:var(--fm-surface); border:1px solid var(--fm-line); border-radius:7px; }
  .fm-token-strip { display:grid; grid-template-columns:1fr 1fr; gap:5px 12px; padding:10px; margin:10px 0 4px; background:var(--fm-sunken); border-radius:7px; }
  .fm-token-strip div { display:flex; align-items:baseline; flex-wrap:wrap; gap:3px 8px; min-width:0; }
  .fm-token-strip span,.fm-token-strip p { color:var(--fm-muted); font-size:10px; overflow-wrap:anywhere; }
  .fm-token-strip strong { font-size:16px; font-weight:600; font-variant-numeric:tabular-nums; overflow-wrap:anywhere; }
  .fm-token-strip small { font-size:10px; color:var(--fm-faint); font-weight:400; }
  .fm-token-strip p { grid-column:1/-1; }
  .fishfm details>summary { cursor:pointer; font-size:12px; line-height:1.7; overflow-wrap:anywhere; }
  .fm-disclosure { border-top:1px solid var(--fm-line); }
  .fm-disclosure:first-of-type { border-top:0; }
  .fm-disclosure>summary { padding:8px 0; }
  .fm-disclosure-meta { margin-left:8px; color:var(--fm-faint); font-size:10px; font-weight:400; }
  .fm-disclosure-body { padding-bottom:10px; }
  .fm-check-row { display:flex; align-items:center; gap:8px; font-size:12px; }
  .fm-check-row input { margin:0; accent-color:var(--fm-accent); }
  .fm-budget-row { display:flex; align-items:flex-end; flex-wrap:wrap; gap:8px; padding:8px 0; }
  .fm-budget-row label { display:flex; flex:1 1 180px; align-items:center; justify-content:space-between; gap:12px; }
  .fishfm input[type=number] { width:100px; min-width:0; min-height:34px; padding:6px 8px; color:var(--fm-ink); background:var(--fm-surface); border:1px solid var(--fm-line); border-radius:7px; }
  .fm-call-history { padding:12px 0 0; }
  .fm-call { margin-top:10px; padding:10px; background:var(--fm-sunken); border-radius:6px; overflow-wrap:anywhere; }
  .fm-call .fm-note { margin-bottom:0!important; }
  .fm-input-library { padding:9px 12px; border:1px solid var(--fm-line); border-radius:9px; background:var(--fm-surface); }
  .fm-input-library>summary { font-weight:550; }
  .fm-input-library[open]>summary { margin-bottom:8px; }
  .fm-platform-details { margin-top:8px; }
  .fm-platform-details section>h2 { display:none; }
  .fm-platform-details .fm-card { padding:0; border:0; }
  .fm-platform-details .fm-platform-actions { width:100%; min-width:0; }
  .fm-platform-actions select { max-width:100%; min-width:0; min-height:32px; padding:5px 8px; border:1px solid var(--fm-line); border-radius:6px; background:var(--fm-surface); color:var(--fm-ink); }
  .fm-profile-details>summary,.fm-interface-details>summary { padding:8px 0; font-weight:550; }
  .fm-interface-details { margin-top:0; }
  .fm-reply { grid-column:1/-1; border-top:1px solid var(--fm-line); padding-top:10px; min-width:0; }
  .fm-reply .fm-label { display:inline; margin-right:8px; color:var(--fm-accent-ink); font-size:11px; }
  .fishfm .fm-reply-text { display:inline; font-size:12px; line-height:1.6; overflow-wrap:anywhere; }
  .fm-reply details { color:var(--fm-muted); font-size:11px; }
  .fm-reply details { margin-top:6px; }
  .fm-reply details p { margin-top:6px; overflow-wrap:anywhere; }
  .fm-feedback-actions { display:flex; flex-wrap:wrap; gap:7px; }
  .fm-feedback-button[aria-pressed=true] { background:var(--fm-accent-soft); color:var(--fm-accent-ink); border-color:var(--fm-accent); }
  .fm-reset-confirm { padding:12px; border:1px solid var(--fm-line); border-radius:7px; background:var(--fm-sunken); }
  .fm-reset-confirm .fm-check-row { margin:10px 0; align-items:flex-start; font-size:11px; }
  .fm-reset-confirm input { flex:none; margin-top:2px; }
  .fm-model-playlist { margin:10px 0; border:1px solid var(--fm-line); border-radius:7px; overflow:hidden; }
  .fm-recommended-tracks>summary { padding:6px 0; color:var(--fm-muted); }
  .fm-model-song { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:7px 9px; border-bottom:1px solid var(--fm-line); }
  .fm-model-song:last-child { border-bottom:0; }
  .fm-model-song div { min-width:0; }
  .fm-model-song strong,.fm-model-song div>span { display:block; overflow-wrap:anywhere; }
  .fm-model-song strong { font-size:12px; font-weight:500; }
  .fm-model-song div>span { margin-top:3px; font-size:10px; color:var(--fm-muted); }
  .fm-row { display:flex; align-items:center; justify-content:space-between; gap:14px;
    padding:9px 0; border-bottom:1px solid var(--fm-line); }
  .fm-label { font-size:12px; font-weight:550; }
  .fm-row>div { min-width:0; }
  .fm-row p { margin-top:3px; color:var(--fm-muted); font-size:11px; overflow-wrap:anywhere; }
  .fm-profile-details .fm-row { flex-wrap:wrap; gap:6px; }
  .fm-profile-details .fm-row>span { overflow-wrap:anywhere; min-width:0; }
  .fm-toggle { width:32px; height:19px; padding:2px; border:0; border-radius:99px;
    flex:none; background:var(--fm-line-strong); transition:background var(--fm-fast) var(--fm-ease); }
  .fm-toggle[aria-checked=true] { background:var(--fm-accent); }
  .fm-toggle span { display:block; width:15px; height:15px; border-radius:50%; background:white;
    box-shadow:0 1px 3px hsl(222 44% 22% / .2); transition:transform var(--fm-base) var(--fm-spring); }
  .fm-toggle[aria-checked=true] span { transform:translateX(13px); }
  .fm-rate { padding:9px 0; }
  .fm-rate-head,.fm-save-line { display:flex; align-items:center; justify-content:space-between; gap:8px; }
  .fm-rate-head output { color:var(--fm-accent-ink); font-size:11px; font-variant-numeric:tabular-nums; }
  .fm-rate input { display:block; width:100%; height:4px; margin:11px 0; accent-color:var(--fm-accent); }
  .fm-save-line { align-items:flex-start; }
  .fm-save { color:var(--fm-muted); font-size:10px; overflow-wrap:anywhere; }
  .fm-modes { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:5px; }
  .fm-mode { position:relative; display:grid; place-items:center;
    min-height:36px; padding:6px; border:1px solid var(--fm-line); border-radius:7px;
    text-align:center; background:var(--fm-surface); color:var(--fm-ink);
    transition:background var(--fm-base) var(--fm-ease),border-color var(--fm-base) var(--fm-ease),transform var(--fm-press) var(--fm-ease); }
  .fm-mode strong { font-size:12px; font-weight:550; }
  .fm-mode span { position:absolute; width:1px; height:1px; padding:0; margin:-1px;
    overflow:hidden; clip-path:inset(50%); white-space:nowrap; }
  .fm-mode:hover:not(:disabled) { background:var(--fm-hover); }
  .fm-mode:active:not(:disabled) { transform:scale(.98); }
  .fm-mode[data-selected=true] { border-color:var(--fm-accent); background:var(--fm-accent-soft); }
  .fm-mode[data-selected=true] strong { color:var(--fm-accent-ink); }
  .fm-platform { display:flex; flex-wrap:wrap; align-items:center; gap:9px;
    padding:9px 0; border-bottom:1px solid var(--fm-line); }
  .fm-platform:last-child { border-bottom:0; }
  .fm-platform-mark { display:grid; place-items:center; width:26px; height:26px;
    border-radius:6px; background:var(--fm-sunken); color:var(--fm-accent-ink); font-size:12px; }
  .fm-platform-name { display:flex; align-items:center; gap:9px; flex:1; min-width:100px; font-size:12px; font-weight:500; }
  .fm-platform-actions { display:flex; flex-wrap:wrap; align-items:center; gap:6px; }
  .fm-badge { padding:2px 6px; border:1px solid var(--fm-line); border-radius:5px;
    color:var(--fm-muted); font-size:10px; white-space:nowrap; }
  .fm-badge[data-ok=true] { color:var(--fm-ok); background:color-mix(in srgb,var(--fm-ok) 8%,var(--fm-surface)); }
  .fm-platform-note,.fm-note { margin:7px 0!important; color:var(--fm-muted); font-size:11px; line-height:1.6; overflow-wrap:anywhere; }
  .fm-notice,.fm-import { padding:10px 12px; margin:10px 0; background:var(--fm-accent-soft);
    color:var(--fm-accent-ink); border:1px solid var(--fm-line); border-radius:7px; font-size:11px;
    overflow-wrap:anywhere; animation:fm-swap var(--fm-fast) var(--fm-ease); }
  .fm-notice[data-error=true] { background:color-mix(in srgb,var(--fm-danger) 8%,var(--fm-surface)); color:var(--fm-danger); }
  .fm-login { padding:14px; margin:10px 0; background:var(--fm-sunken);
    border:1px solid var(--fm-line); border-radius:8px; text-align:center; font-size:12px; }
  .fm-login img { display:block; width:170px; height:170px; max-width:100%; margin:12px auto; border-radius:5px; }
  .fm-login .fm-button { margin:8px 3px 0; }
  .fm-attempts { margin:8px 0; font-size:10px; color:var(--fm-muted); }
  .fm-attempts-title { margin:6px 0; font-weight:550; }
  .fm-attempt { display:flex; align-items:center; justify-content:space-between; padding:7px 0; border-top:1px solid var(--fm-line); }
  .fm-attempt-note { margin-left:8px; color:var(--fm-faint); }
  .fm-motion-row { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px; padding:8px 0; }
  .fm-network-address { display:grid; gap:6px; padding:8px 0; min-width:0; }
  .fm-network-address label { font-size:12px; }
  .fm-network-address input { width:100%; min-width:0; max-width:100%; min-height:34px; padding:6px 8px; color:var(--fm-ink); background:var(--fm-surface); border:1px solid var(--fm-line); border-radius:7px; }
  .fm-motion-row select { padding:5px 8px; border:1px solid var(--fm-line); border-radius:6px;
    color:var(--fm-ink); background:var(--fm-surface); font-size:11px; }
  .fm-widget-note { display:flex; gap:8px; align-items:center; padding:8px 0; color:var(--fm-muted); font-size:11px; }
  .fm-widget-note .fm-button { margin-left:auto; }
  .fm-foot { display:flex; flex-wrap:wrap; justify-content:space-between; gap:8px;
    margin-top:14px; padding-top:10px; border-top:1px solid var(--fm-line); color:var(--fm-faint); font-size:10px; }
  .fm-library-head { display:flex; align-items:center; flex-wrap:wrap; justify-content:space-between; gap:8px; margin:18px 0 8px; }
  .fm-library-head h2 { margin:0; }
  .fm-library-search { width:min(220px,100%); min-height:32px; padding:6px 10px;
    border:1px solid var(--fm-line); border-radius:7px; background:var(--fm-surface); color:var(--fm-ink); font-size:12px; }
  .fm-library-list { border:1px solid var(--fm-line); border-radius:9px; overflow:hidden; background:var(--fm-surface); }
  .fm-song-row { display:flex; align-items:stretch; border-bottom:1px solid var(--fm-line); }
  .fm-song-row:last-child { border-bottom:0; }
  .fm-song-row[data-current=true] { background:var(--fm-accent-soft); }
  .fm-song { display:flex; align-items:center; gap:9px; flex:1; min-width:0; padding:8px 10px;
    border:0; text-align:left; background:transparent; color:var(--fm-ink);
    transition:background var(--fm-fast) var(--fm-ease); }
  .fm-song:hover:not(:disabled) { background:var(--fm-hover); }
  .fm-song[data-current=true] { background:transparent; }
  .fm-song-seed { flex:none; display:inline-flex; align-items:center; gap:3px; padding:0 9px;
    border:0; border-left:1px solid color-mix(in srgb,var(--fm-line) 70%,transparent);
    background:transparent; color:var(--fm-muted); font-size:11px; white-space:nowrap;
    transition:background var(--fm-fast) var(--fm-ease),color var(--fm-fast) var(--fm-ease); }
  .fm-song-seed svg { width:12px; height:12px; color:var(--fm-accent); }
  .fm-song-seed:hover:not(:disabled) { background:var(--fm-hover); color:var(--fm-accent-ink); }
  .fm-song-index { width:24px; flex:none; text-align:center; color:var(--fm-faint); font-size:10px; }
  .fm-song-copy { display:block; min-width:0; flex:1; }
  .fm-song-title,.fm-song-artist { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .fm-song-title { font-size:12px; font-weight:500; }
  .fm-song-artist { margin-top:2px; color:var(--fm-muted); font-size:10px; }
  .fm-song-duration { color:var(--fm-faint); font-variant-numeric:tabular-nums; font-size:10px; }
  .fm-song svg { color:var(--fm-accent-ink); }
  .fm-library-empty { padding:24px 16px; text-align:center; color:var(--fm-muted); font-size:12px; }
  .fm-library-foot { display:flex; justify-content:space-between; align-items:center; gap:10px;
    margin-top:8px; color:var(--fm-faint); font-size:10px; }
  .fm-library-pages { display:flex; align-items:center; gap:7px; }
  .fm-library-pages .fm-button { min-height:28px; padding:3px 8px; font-size:11px; }
  .fm-spectrum-bg { position:absolute; z-index:1; overflow:hidden; pointer-events:none;
    contain:strict; }
  .fm-spectrum-bg:not([data-ready]) { display:none; }
  .fm-spectrum-bg canvas { display:block; width:100%; height:100%; margin:0; pointer-events:none;
    position:absolute; inset:0; font-family:ui-monospace,SFMono-Regular,Consolas,'Cascadia Mono',Menlo,monospace;
    font-size:10px; line-height:var(--fm-row,12px); color:#3b3b3b; opacity:.60;
    -webkit-mask-image:linear-gradient(90deg,#000 0%,#000 72%,rgba(0,0,0,.65) 90%,transparent 100%);
    mask-image:linear-gradient(90deg,#000 0%,#000 72%,rgba(0,0,0,.65) 90%,transparent 100%);
    transition:opacity var(--fm-base) var(--fm-ease); }
  :is([data-ds-dark-theme],.dark,[data-theme=dark]) .fm-spectrum-bg canvas { color:#b8b8b8; opacity:.48; }
  .fm-spectrum-bg[data-active=false] canvas { opacity:.26; }
  :is([data-ds-dark-theme],.dark,[data-theme=dark]) .fm-spectrum-bg[data-active=false] canvas { opacity:.24; }
  /* Native caption and macOS traffic lights are part of shell.overlay. The full
     measurement surface must not intercept clicks or become a no-drag region. */
  .fm-record-surface { position:absolute; z-index:25; pointer-events:none!important; inset:8px;
    top:calc(8px + var(--dsh-frame-overlay-top,var(--dsh-frame-top-clearance,0px))); }
  .fm-float { position:absolute; border-radius:50%; pointer-events:auto; user-select:none; }
  /* DSH applies squircle corners to controls, even at 50% radius. */
  .fm-float,.fm-float .fm-record,.fm-record *,.fm-float .fm-float-icon { corner-shape:round; }
  .fm-record,.fm-float-drawer { -webkit-app-region:no-drag; }
  .fm-float button.fm-record { position:absolute; inset:0; z-index:2; padding:0; border:0; border-radius:50%;
    touch-action:none; cursor:grab; background:#10131b; box-shadow:0 5px 13px #11182d35,0 1px 3px #10131b48,
      inset 0 0 0 1px #ffffff38; }
  .fm-float[data-dragging=true] .fm-record { cursor:grabbing; box-shadow:0 9px 22px #11182d50; }
  .fm-record * { pointer-events:none; }
  .fm-record-turn,.fm-record-pressing,.fm-record-progress { position:absolute; inset:0; width:100%; height:100%; border-radius:50%; }
  .fm-record-pressing { display:grid; place-items:center; overflow:hidden;
    background:radial-gradient(circle,transparent 47%,#0003 49%,transparent 51% 55%,#0005 56%,transparent 57% 63%,#0007 64%,transparent 65%),
      repeating-radial-gradient(circle,#ffffff13 0 .5px,#0002 1px 1.75px),
      conic-gradient(from 18deg,#141720,#383c49 11%,#11141e 18%,#151722 35%,#454d5a 43%,#161925 49%,#0e1118 62%,#2a3042 72%,#62687a 81%,#151824 91%,#141720);
    box-shadow:inset 0 0 0 3px #10121b,inset 0 0 0 4px #ffffff22; }
  .fm-record-label { display:grid; place-items:center; width:51%; height:51%; overflow:hidden; border-radius:50%;
    background:linear-gradient(145deg,#edf8ff,#98cbff); box-shadow:0 0 0 2px #111521,0 0 0 3px #ffffff40; }
  .fm-record-label picture,.fm-record-label img { width:100%; height:100%; display:block; min-height:0; object-fit:cover;
    object-position:50% 32%; -webkit-user-drag:none; }
  .fm-record-label picture { transform:scale(1.15); }
  .fm-record-progress { transform:rotate(-90deg); fill:none; stroke:#7bbcff; stroke-width:2.2; stroke-linecap:round; }
  .fm-record-progress circle { transition:stroke-dashoffset 200ms linear; }
  .fm-record[data-alert=true]:after { content:''; position:absolute; right:2px; top:5px; width:9px; height:9px;
    background:var(--fm-warn); border-radius:50%; box-shadow:0 0 0 2px var(--fm-raised); }
  @keyframes fm-record-spin { to { transform:rotate(1turn); } }
  .fm-float[data-motion=full] .fm-record-pressing { animation:fm-record-spin 14s linear infinite paused; }
  .fm-float[data-motion=full] .fm-record[data-playing=true] .fm-record-pressing { animation-play-state:running; }
  .fm-float[data-motion=full][data-expanded=true] .fm-record-turn { animation:fm-record-spin 620ms cubic-bezier(.38,.02,.14,1); }
  .fm-float-drawer { position:absolute; display:flex; flex-direction:column; pointer-events:auto;
    border-radius:36px; color:var(--fm-ink); background:var(--fm-raised);
    box-shadow:var(--fm-popup-shadow),inset 0 0 0 1px var(--fm-line);
    transform-origin:var(--fm-origin-x) var(--fm-origin-y); }
  .fm-float[data-above=true] .fm-float-drawer { flex-direction:column-reverse; }
  .fm-float-drawer[data-expanded=true],.fm-float[data-side=separate] .fm-float-drawer { border-radius:20px; }
  .fm-float[data-side=left][data-above=true] .fm-float-drawer { border-bottom-right-radius:36px; }
  .fm-float[data-side=right][data-above=true] .fm-float-drawer { border-bottom-left-radius:36px; }
  .fm-float[data-side=left][data-above=false] .fm-float-drawer { border-top-right-radius:36px; }
  .fm-float[data-side=right][data-above=false] .fm-float-drawer { border-top-left-radius:36px; }
  .fm-record-head { flex:none; display:flex; align-items:center; justify-content:center; flex-direction:column;
    height:72px; gap:3px; padding:0 16px; touch-action:none; cursor:grab; }
  .fm-float[data-side=right] .fm-record-head { padding-left:82px; }
  .fm-float[data-side=left] .fm-record-head { padding-right:82px; }
  .fm-record-song { display:flex; width:100%; align-items:baseline; justify-content:center; gap:6px; line-height:18px; }
  .fm-record-song>* { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .fm-record-song strong { font-size:13px; font-weight:600; }
  .fm-record-song span { flex-shrink:2; font-size:11px; color:var(--fm-muted); }
  .fm-float-actions { display:flex; align-items:center; justify-content:space-evenly; width:100%; max-width:158px; }
  .fm-float-actions .fm-float-icon { display:grid; place-items:center; padding:0; width:34px; height:34px;
    border-radius:50%; color:var(--fm-ink); border:0; background:none; touch-action:none; }
  .fm-float-icon:disabled { pointer-events:none; }
  .fm-float-actions .fm-float-icon:hover { background:var(--fm-hover); }
  .fm-float-actions .fm-float-icon:nth-child(2) { color:var(--fm-on-accent); background:var(--fm-accent); }
  .fm-float-actions .fm-float-icon:nth-child(2):hover { background:var(--fm-accent-hover); }
  .fm-record-detail { padding:10px 16px; overflow:auto; scrollbar-width:thin; overscroll-behavior:contain; }
  .fm-seed-button svg { width:13px; height:13px; color:var(--fm-accent); }
  .fm-seed-note { color:var(--fm-accent-ink); }
  .fm-record-lyric { margin:0 0 6px; min-height:20px; line-height:20px; font-size:12px; color:var(--fm-ink); }
  .fm-record-lyric-viewport { position:relative; overflow:hidden; margin-inline:-10px; padding-inline:10px;
    white-space:nowrap; }
  .fm-record-lyric-viewport[data-overflow=true] {
    -webkit-mask-image:linear-gradient(90deg,transparent 0,#000 10px,#000 calc(100% - 10px),transparent 100%);
    mask-image:linear-gradient(90deg,transparent 0,#000 10px,#000 calc(100% - 10px),transparent 100%); }
  .fm-record-lyric-track { display:inline-block; vertical-align:top; will-change:transform; }
  .fm-record-lyric-text { display:inline-block; white-space:nowrap; color:var(--fm-ink); }
  .fm-record-lyric-interlude { display:inline-block; color:var(--fm-faint); letter-spacing:.2em; }
  .fm-float[data-motion=full] .fm-record-lyric[data-animate=true] .fm-record-lyric-track[data-stream=run] .fm-record-lyric-text {
    -webkit-mask-image:linear-gradient(90deg,#000 0,#000 calc(50% - 24px),transparent 50%);
    mask-image:linear-gradient(90deg,#000 0,#000 calc(50% - 24px),transparent 50%);
    -webkit-mask-size:calc(200% + 48px) 100%; mask-size:calc(200% + 48px) 100%;
    -webkit-mask-repeat:no-repeat; mask-repeat:no-repeat;
    animation:fm-lyric-stream var(--fm-lyric-stream-ms,1200ms) linear 0ms forwards; }
  .fm-float[data-motion=full] .fm-record-lyric[data-animate=true] .fm-record-lyric-track[data-stream=run][data-overflow=true] {
    animation:fm-lyric-push var(--fm-lyric-push-ms,1200ms) linear var(--fm-lyric-push-delay,900ms) forwards; }
  .fm-float[data-motion=full] .fm-record-lyric[data-animate=false] .fm-record-lyric-viewport {
    margin-inline:0; padding-inline:0; -webkit-mask-image:none; mask-image:none; }
  .fm-float[data-motion=full] .fm-record-lyric[data-animate=false] .fm-record-lyric-track {
    display:block; max-width:100%; overflow:hidden; text-overflow:ellipsis; }
  .fm-float[data-motion=full] .fm-record-lyric[data-animate=false] .fm-record-lyric-text { display:inline; }
  .fm-float[data-motion=full] .fm-record-lyric[data-playing=false] .fm-record-lyric-track,
  .fm-float[data-motion=full] .fm-record-lyric[data-playing=false] .fm-record-lyric-text {
    animation-play-state:paused; }
  .fm-float:not([data-motion=full]) .fm-record-lyric-viewport {
    margin-inline:0; padding-inline:0; -webkit-mask-image:none; mask-image:none; }
  .fm-float:not([data-motion=full]) .fm-record-lyric-track { display:block; max-width:100%; overflow:hidden; text-overflow:ellipsis; }
  .fm-float:not([data-motion=full]) .fm-record-lyric-text { display:inline; }
  .fm-float[data-motion=reduced] .fm-record-lyric-track { animation:fm-page-in var(--fm-fast) var(--fm-ease); }
  @keyframes fm-lyric-stream {
    from { -webkit-mask-position:100% 0; mask-position:100% 0; }
    to { -webkit-mask-position:0% 0; mask-position:0% 0; }
  }
  @keyframes fm-lyric-push {
    from { transform:translateX(0); }
    to { transform:translateX(var(--fm-lyric-shift,0px)); }
  }
  .fm-record-detail .fm-volume { width:100%; grid-template-columns:auto minmax(0,1fr) 34px; margin:4px 0 7px; }
  .fm-record-detail .fm-volume-mute { min-height:32px; min-width:28px; padding:4px; }
  .fm-record-detail .fm-seek { margin:0; }
  .fm-record-detail .fm-seek-tooltip { top:calc(50% + 6px); bottom:auto; }
  .fm-record-detail .fm-time,.fm-record-empty { color:var(--fm-muted); font-size:11px; }
  .fm-record-detail .fm-time span:last-child { white-space:nowrap; }
  .fm-record-modes,.fm-record-foot { display:flex; align-items:center; gap:3px; flex-wrap:wrap; }
  .fm-record-modes { background:var(--fm-sunken); border-radius:10px; padding:3px; }
  .fm-record-modes button,.fm-record-foot button { padding:5px; border:0; border-radius:7px; font-size:12px;
    background:none; color:var(--fm-muted); white-space:nowrap; }
  .fm-record-modes button { flex:1; }
  .fm-record-modes button:hover,.fm-record-foot button:hover { color:var(--fm-accent-ink); background:var(--fm-hover); }
  .fm-record-modes button[aria-pressed=true] { background:var(--fm-raised); box-shadow:var(--fm-card-shadow);
    color:var(--fm-accent-ink); font-weight:600; }
  .fm-record-foot { margin-top:7px; justify-content:space-between; }
  .fm-record-foot button { font-size:11px; }
  .fm-float-drawer[data-phase=exit] { animation:fm-pop-out var(--fm-fast) var(--fm-ease) forwards; pointer-events:none; }
  .fm-float-drawer[data-phase=enter] { animation:fm-rise var(--fm-fast) var(--fm-ease); }
  .fm-float[data-motion=full] .fm-float-drawer[data-phase=enter] { animation:fm-record-unfold 210ms var(--fm-spring); }
  .fm-float[data-motion=full] .fm-float-drawer[data-phase=exit] { animation:fm-record-fold 180ms var(--fm-ease) forwards; }
  .fm-float[data-motion=full] .fm-float-drawer[data-expanded=true][data-phase=exit] { animation:fm-record-fold-detail 180ms var(--fm-ease) forwards; }
  .fm-float[data-motion=full][data-expanded=true] .fm-float-drawer[data-phase=enter] { animation:fm-record-reveal 560ms var(--fm-ease); }
  .fm-float[data-motion=full] .fm-record-detail>* {
    animation:fm-record-row 260ms var(--fm-ease) calc(160ms + var(--fm-step) * 62ms) backwards; }
  .fm-record-detail>*:nth-child(1) { --fm-step:0; }
  .fm-record-detail>*:nth-child(2) { --fm-step:1; }
  .fm-record-detail>*:nth-child(3) { --fm-step:2; }
  .fm-record-detail>*:nth-child(4) { --fm-step:3; }
  .fm-float[data-above=true] { --fm-row-start:12px; }
  .fm-float[data-motion=full][data-above=true] .fm-record-detail>* { animation-delay:calc(346ms - var(--fm-step) * 62ms); }
  @keyframes fm-record-unfold { from { opacity:0; transform:scale(.58,.84); } }
  @keyframes fm-record-fold { to { opacity:0; transform:scale(.58,.84); } }
  @keyframes fm-record-fold-detail { to { opacity:0; transform:scale(.84); } }
  @keyframes fm-record-reveal { from { clip-path:circle(72px at var(--fm-origin-x) var(--fm-origin-y)); }
    to { clip-path:circle(150% at var(--fm-origin-x) var(--fm-origin-y)); } }
  @keyframes fm-record-row { from { opacity:0; transform:translateY(var(--fm-row-start,-10px)); } }
  @media (pointer:coarse) {
    .fm-float-actions .fm-float-icon { width:44px; height:44px; }
    .fm-record-modes button,.fm-record-foot button { min-height:40px; }
  }
  .fm-feedback-filters { display:flex; flex-wrap:wrap; gap:8px; margin:10px 0; }
  .fm-feedback-filters .fm-library-search { flex:1 1 140px; min-width:0; width:auto; }
  .fm-feedback-filters select { max-width:100%; }
  .fm-feedback-records { list-style:none; margin:0; padding:0; max-height:360px; overflow-y:auto; scrollbar-gutter:stable; }
  .fm-feedback-record { display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding:10px 0; border-bottom:1px solid var(--fm-line); }
  .fm-feedback-record-copy { display:grid; gap:4px; flex:1 1 140px; min-width:0; overflow-wrap:anywhere; }
  .fm-feedback-record-copy strong { font-size:13px; }
  .fm-feedback-record .fm-button { flex-shrink:0; }
  /* Animate native details without replacing its keyboard or toggle behaviour. */
  @supports (interpolate-size:allow-keywords) and selector(details::details-content) {
    .fishfm details::details-content {
      interpolate-size:allow-keywords; block-size:0; overflow:clip; opacity:0;
      transition:block-size var(--fm-base) var(--fm-ease),
        opacity var(--fm-fast) var(--fm-ease),content-visibility var(--fm-base) allow-discrete;
    }
    .fishfm details[open]::details-content { block-size:auto; opacity:1; }
    .fishfm[data-motion=off] details::details-content { transition:none!important; }
    @media(prefers-reduced-motion:reduce) {
      .fishfm details::details-content { transition:none!important; }
    }
  }
  @keyframes fm-page-in { from{opacity:0} to{opacity:1} }
  @keyframes fm-rise { from{opacity:0;transform:translateY(var(--fm-motion-shift))} to{opacity:1;transform:none} }
  @keyframes fm-swap { from{opacity:0;transform:translateY(var(--fm-motion-shift))} to{opacity:1;transform:none} }
  @keyframes fm-pop-in { from{opacity:0;transform:translateY(var(--fm-motion-shift)) scale(.97)} to{opacity:1;transform:none} }
  @keyframes fm-pop-out { from{opacity:1;transform:none} to{opacity:0;transform:translateY(var(--fm-motion-shift)) scale(.98)} }
  @keyframes fm-wave { from{transform:scaleY(.35)} to{transform:scaleY(1)} }
  @container fishfm (max-width:640px) { .fm-settings-content{grid-template-columns:1fr;gap:16px} .fm-settings-shell>summary .fm-disclosure-meta{margin-left:auto;font-size:10px} }
  @container fishfm (max-width:460px) {
    .fm-top-actions{flex:1 1 100%;min-width:0;max-width:100%;flex-wrap:wrap}
    .fm-settings-shell>summary{flex-wrap:wrap;gap:6px}
    .fm-settings-shell>summary .fm-disclosure-meta{margin-left:14px;white-space:normal}
  }
  @container fishfm (max-width:740px) { .fm-grid,.fm-management{grid-template-columns:1fr;gap:12px} .fm-hero{grid-template-columns:minmax(0,1fr) 80px;padding:14px;gap:10px} .fm-art img{width:80px;height:96px} .fm-track{font-size:21px} }
  @container fishfm (max-width:460px) { .fm-top{gap:8px} .fm-heading{flex:1 1 108px;gap:8px} .fm-brand{width:28px;height:28px} .fishfm h1{font-size:18px;white-space:nowrap} .fm-top-actions{width:auto;flex-shrink:0} .fm-top-actions .fm-button{padding:6px 8px;gap:5px} .fm-subtitle{display:none} .fm-hero{grid-template-columns:minmax(0,1fr) 64px;padding:12px;gap:8px} .fm-art img{width:64px;height:82px} .fm-track{font-size:18px} .fm-controls .fm-button{padding:5px 8px;min-height:32px;font-size:11px} .fm-controls .fm-feedback-actions{margin-left:0} .fm-library-search{width:100%} .fm-summary-actions .fm-button{width:100%} .fm-library-foot{flex-wrap:wrap} .fm-profile-details .fm-badge{white-space:normal} }
  @container fishfm (max-width:460px) { .fm-art{grid-row:1} .fm-controls{grid-column:1/-1} }
  @media(max-width:600px) { .fishfm{padding:12px} }
  @media(prefers-reduced-motion:reduce) { :is(.fishfm,.fm-float) *, :is(.fishfm,.fm-float){animation:none!important;transition:none!important;scroll-behavior:auto!important} .fm-float-drawer[data-phase=exit]{opacity:0} .fm-record-lyric-viewport{margin-inline:0;padding-inline:0;-webkit-mask-image:none;mask-image:none} .fm-record-lyric-track{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis} .fm-record-lyric-text{display:inline;-webkit-mask-image:none;mask-image:none} }
  :is(.fishfm,.fm-float)[data-motion=off] *, :is(.fishfm,.fm-float)[data-motion=off]{animation:none!important;transition:none!important}
  .fm-float[data-motion=off] .fm-float-drawer[data-phase=exit] { opacity:0; }
  :is(.fishfm,.fm-float)[data-motion=reduced] .fm-wave i { animation:none; }
  /* U24: companion layout; all playback and preference ownership stays in Core/controller. */
  .fishfm { padding:24px 24px 0; font-size:14px; }
  .fishfm [hidden] { display:none!important; }
  .fm-wrap { max-width:960px; min-height:100%; width:100%; display:flex; flex-direction:column; }
  .fm-top { align-items:center; margin-bottom:18px; }
  .fm-heading { gap:11px; }
  .fishfm h1 { font-size:21px; font-weight:600; }
  .fm-brand-latin { margin-left:9px; font-size:11px; font-weight:400; letter-spacing:.03em; color:var(--fm-muted); }
  .fm-subtitle { font-size:12px; margin-top:3px!important; }
  .fm-top-actions .fm-button { min-height:36px; }
  .fm-page-nav { display:flex; flex-wrap:wrap; gap:0 24px; border-bottom:1px solid var(--fm-line); margin-bottom:24px; }
  .fm-page-nav button { padding:8px 0 13px; border:0; border-bottom:2px solid transparent; margin-bottom:-1px;
    background:transparent; color:var(--fm-muted); font-size:13px; white-space:nowrap; }
  .fm-page-nav button[aria-pressed=true] { color:var(--fm-ink); border-bottom-color:var(--fm-accent); font-weight:600; }
  .fm-listen-page { padding-bottom:28px; }
  .fm-guide { margin-bottom:24px; }
  .fm-guide h2 { font-size:20px; line-height:1.4; margin:0; }
  .fm-guide-intro { margin-top:6px!important; }
  .fm-guide-steps { list-style:none; padding:0; margin:16px 0 0; }
  .fm-guide-step { display:grid; grid-template-columns:28px minmax(0,1fr) auto; gap:10px 12px;
    align-items:center; padding:14px 0; border-bottom:1px solid var(--fm-line); }
  .fm-guide-step:last-child { border-bottom:0; }
  .fm-guide-step h3 { margin:0 0 3px; font-size:14px; line-height:1.5; }
  .fm-guide-step .fm-note { margin:0; }
  .fm-guide-footer { display:flex; justify-content:flex-end; flex-wrap:wrap; gap:8px; margin-top:12px; }
  .fm-guide-tip { padding:10px 12px; background:var(--fm-accent-soft); border-radius:8px; }
  .fm-guide-open { margin-top:10px; }
  .fm-guide-target-note { margin-bottom:10px!important; }
  @container fishfm (max-width:520px) {
    .fm-guide-step { grid-template-columns:28px minmax(0,1fr); align-items:start; }
    .fm-guide-step > .fm-button { grid-column:2; justify-self:start; }
  }
  .fm-companion-hero { grid-template-columns:minmax(180px,.85fr) minmax(0,1fr); gap:32px; align-items:center;
    padding:20px 30px 30px; margin:0 0 24px; border:0; background:transparent; box-shadow:none; border-radius:0; animation:none; }
  .fm-companion-hero .fm-art { grid-column:1; grid-row:1; min-height:250px; position:relative; isolation:isolate; }
  .fm-companion-hero .fm-art picture { position:relative; z-index:1; text-align:center; }
  .fm-companion-hero .fm-art img { width:224px; height:250px; max-width:100%; object-fit:contain; }
  .fm-character-halo { position:absolute; inset:12% 4%; z-index:0; border-radius:50%;
    background:radial-gradient(ellipse,color-mix(in srgb,var(--fm-accent) 12%,transparent),transparent 70%); }
  .fm-companion-hero .fm-hero-copy { grid-column:2; grid-row:1; }
  .fm-companion-hero .fm-track { font-size:32px; font-weight:600; letter-spacing:-.7px; margin-top:10px!important; }
  .fm-companion-hero .fm-artist { font-size:14px; margin-top:7px; }
  .fm-companion-hero .fm-live { font-size:12px; }
  .fm-mode-label { border-left:1px solid var(--fm-line-strong); margin-left:4px; padding-left:10px; color:var(--fm-muted); }
  .fm-companion-hero .fm-feedback-actions { margin-top:20px; }
  .fm-companion-hero .fm-feedback-button { min-height:34px; font-size:12px; }
  .fm-companion-hero .fm-feedback-note { margin-top:8px; font-size:12px; }
  .fm-companion-hero .fm-reply { margin-top:22px; padding:0 0 0 13px; border-top:0;
    border-left:2px solid color-mix(in srgb,var(--fm-accent) 28%,var(--fm-line)); }
  .fm-companion-hero .fm-reply .fm-label { display:block; font-size:12px; margin:0 0 5px; }
  .fishfm .fm-companion-hero .fm-reply-text { display:block; font-size:14px; line-height:1.8; }
  .fm-companion-hero .fm-reply details { font-size:12px; margin-top:10px; }
  .fm-companion-hero .fm-effects-toggle { position:relative; z-index:2; margin:8px auto 0; }
  .fm-persona-card { padding:22px 24px 16px; border-radius:14px; }
  .fm-pool-heading { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; }
  .fm-pool-heading h2 { margin:0; font-size:16px; }
  .fm-pool-count { font-size:12px; color:var(--fm-accent-ink); background:var(--fm-accent-soft); padding:3px 8px; border-radius:5px; white-space:nowrap; }
  .fishfm .fm-pool-status { margin-top:7px; color:var(--fm-muted); font-size:12px; line-height:1.65; }
  .fm-picks { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:20px; margin:20px 0 10px; }
  .fm-pick { padding:2px 0; align-items:flex-start; border:0; border-radius:0; min-width:0; }
  .fm-pick-index,.fm-pick-play { display:none; }
  .fm-pick-copy { display:grid; gap:5px; padding-left:12px; border-left:2px solid var(--fm-accent-soft); min-width:0; }
  .fm-pick-copy strong { font-size:14px; line-height:1.5; }
  .fm-pick-copy>span { font-size:12px; line-height:1.5; }
  .fm-pick-reason { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; }
  .fm-pick:hover .fm-pick-copy { border-left-color:var(--fm-accent); }
  .fm-all-picks { margin-top:14px; }
  .fm-all-picks>summary { text-align:center; font-size:12px; color:var(--fm-muted); }
  .fm-pool-footer { display:flex; align-items:center; justify-content:space-between; gap:14px; flex-wrap:wrap;
    margin-top:18px; padding-top:12px; border-top:1px solid var(--fm-line); color:var(--fm-muted); font-size:12px; }
  .fm-pool-footer .fm-button { border:0; background:transparent; color:var(--fm-accent-ink); padding:4px 0; }
  .fm-discover-page,.fm-taste-page,.fm-settings-page { padding:0 0 28px; }
  .fm-discover-page .fm-discoveries { margin-top:0; }
  .fm-taste-page .fm-main-column { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:24px; }
  .fm-taste-page h2 { margin-top:0; }
  .fm-player-dock { position:sticky; bottom:0; z-index:7; display:grid;
    grid-template-columns:minmax(100px,1fr) minmax(230px,1.5fr) minmax(180px,1fr); gap:20px; align-items:center;
    margin: auto -24px 0; padding:16px 24px; background:var(--fm-surface); border-top:1px solid var(--fm-line); }
  .fm-dock-track { display:grid; gap:3px; min-width:0; }
  .fm-dock-track strong { font-size:13px; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .fm-dock-track>span { font-size:12px; color:var(--fm-muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .fm-dock-center { min-width:0; }
  .fm-player-dock .fm-controls { display:grid; grid-template-columns:1fr 1.2fr 1fr; gap:8px; max-width:336px; margin-inline:auto; }
  .fm-player-dock .fm-transport { min-width:0; white-space:nowrap; }
  .fm-dock-timeline { display:flex; align-items:center; gap:9px; color:var(--fm-muted); font-size:11px;
    font-variant-numeric:tabular-nums; margin-top:2px; }
  .fm-dock-timeline .fm-seek { flex:1; }
  .fm-dock-timeline .fm-seek-tooltip { top:calc(50% + 6px); bottom:auto; }
  .fm-volume { justify-self:end; display:grid; grid-template-columns:auto minmax(70px,112px) 34px; align-items:center; gap:8px; min-width:0; }
  .fm-volume .fm-volume-mute { padding:8px; min-width:34px; background:transparent; border:0; color:var(--fm-muted); }
  .fm-volume-value { color:var(--fm-muted); font-size:12px; text-align:right; font-variant-numeric:tabular-nums; }
  .fm-volume-slider { appearance:none; -webkit-appearance:none; width:100%; height:28px; margin:0; padding:0; background:transparent; border:0; cursor:pointer; }
  .fm-volume-slider::-webkit-slider-runnable-track { height:4px; border-radius:999px; background:linear-gradient(to right,var(--fm-accent) var(--fm-volume-level),var(--fm-line-strong) var(--fm-volume-level)); }
  .fm-volume-slider::-webkit-slider-thumb { appearance:none; -webkit-appearance:none; width:12px; height:12px; margin-top:-4px; border:2px solid var(--fm-accent); border-radius:50%; background:var(--fm-surface); }
  .fm-volume-slider::-moz-range-track { height:4px; border-radius:999px; background:var(--fm-line-strong); }
  .fm-volume-slider::-moz-range-progress { height:4px; border-radius:999px; background:var(--fm-accent); }
  .fm-volume-slider::-moz-range-thumb { width:9px; height:9px; border:2px solid var(--fm-accent); border-radius:50%; background:var(--fm-surface); }
  .fm-volume-slider:focus-visible { outline:2px solid var(--fm-accent); outline-offset:3px; border-radius:4px; }
  .fm-volume-slider:disabled { opacity:.5; cursor:default; }
  .fm-volume-error { grid-column:1/-1; max-width:190px; color:var(--fm-danger); font-size:11px; overflow-wrap:anywhere; }
  .fm-settings-body { display:grid; grid-template-columns:minmax(0,1fr); gap:22px; padding:20px 0; }
  .fm-settings-page .fm-settings-body { grid-template-columns:minmax(0,.9fr) minmax(0,1.1fr); align-items:start; gap:28px; padding:0; }
  .fm-settings-body>* { min-width:0; }
  .fm-settings-body .fm-management { gap:22px; }
  .fm-settings-body h2 { margin:0 0 10px; font-size:15px; }
  .fm-settings-body h2 small { display:none; }
  .fm-settings-body .fm-card { padding:10px 14px; }
  .fm-settings-body .fm-recommendation-settings { padding:15px; }
  .fm-settings-body .fm-modes { margin-bottom:12px; }
  .fm-settings-body .fm-row { padding:13px 0; }
  .fm-settings-body .fm-controls-column>section+section { margin-top:22px; }
  .fm-settings-body .fm-label { font-size:13px; }
  .fishfm .fm-note,.fishfm .fm-platform-note { font-size:12px; }
  @container fishfm (max-width:740px) {
    .fm-companion-hero{grid-template-columns:minmax(140px,.8fr) minmax(0,1fr);gap:24px;padding:12px 8px 24px}
    .fm-companion-hero .fm-art{min-height:220px}.fm-companion-hero .fm-art img{width:190px;height:215px}
    .fm-companion-hero .fm-track{font-size:28px}.fm-picks{gap:16px}
    .fm-player-dock{grid-template-columns:minmax(0,1fr) auto;gap:10px}.fm-dock-track{display:none}
    .fm-taste-page .fm-main-column{grid-template-columns:1fr}
    .fm-settings-page .fm-settings-body{grid-template-columns:minmax(0,1fr);gap:22px}
  }
  @container fishfm (max-width:560px) {
    .fm-top{align-items:flex-start}.fm-top-actions{flex:0 1 auto;width:auto;gap:5px}.fm-brand-latin{display:none}
    .fm-top-actions .fm-button{font-size:12px;padding:6px 9px}.fm-top{flex-wrap:wrap}
    .fm-companion-hero{grid-template-columns:minmax(0,1fr);gap:15px;text-align:center;padding:6px 0 24px}
    .fm-companion-hero .fm-art{grid-column:1;grid-row:1;min-height:200px}.fm-companion-hero .fm-art img{width:172px;height:194px}
    .fm-companion-hero .fm-hero-copy{grid-column:1;grid-row:2}.fm-companion-hero .fm-live,.fm-companion-hero .fm-feedback-actions{justify-content:center}
    .fm-companion-hero .fm-reply{max-width:360px;margin-inline:auto;text-align:left}.fm-picks{grid-template-columns:1fr;gap:15px}
    .fm-persona-card{padding:19px 18px 14px}.fm-pick-reason{-webkit-line-clamp:2}.fm-pool-heading{gap:8px}
    .fm-pool-footer{gap:6px}.fm-page-nav{gap:0 22px}.fm-page-nav button{font-size:13px}
    .fm-player-dock .fm-controls .fm-button{font-size:12px;min-height:36px;padding:6px 9px}
    .fm-dock-timeline{gap:6px}
  }
  @container fishfm (max-width:480px) {
    .fm-player-dock { grid-template-columns:minmax(0,1fr);gap:8px; }
    .fm-volume { justify-self:center; }
  }
  @media(pointer:coarse) {
    .fm-seek { height:44px; }
    .fm-volume { grid-template-columns:auto minmax(60px,100px) 34px; }
    .fm-volume .fm-volume-mute { min-width:44px;min-height:44px; }
    .fm-volume-slider { height:44px; }
  }
  @media(max-width:600px) { .fishfm{padding:18px 14px 0}.fm-player-dock{margin-inline:-14px;padding-inline:14px} }
  @container fishfm (min-width:561px) {
    @media(max-height:800px) {
      .fishfm[data-view=main] .fm-companion-hero{padding:4px 16px 12px;gap:24px;margin-bottom:16px}
      .fishfm[data-view=main] .fm-companion-hero .fm-art{min-height:190px}
      .fishfm[data-view=main] .fm-companion-hero .fm-art img{width:180px;height:195px}
      .fishfm[data-view=main] .fm-companion-hero .fm-track{font-size:28px}
      .fishfm[data-view=main] .fm-companion-hero .fm-feedback-actions{margin-top:14px}
      .fishfm[data-view=main] .fm-companion-hero .fm-feedback-note[data-current-feedback=true]{display:none}
      .fishfm[data-view=main] .fm-companion-hero .fm-reply{margin-top:14px}
      .fishfm[data-view=main] .fm-companion-hero .fm-reply details{margin-top:7px}
    }
  }
  .fm-now-layout { display:grid;grid-template-columns:minmax(0,1.2fr) minmax(300px,1fr);gap:28px;align-items:start;margin:12px 0 26px; }
  .fishfm .fm-now-layout .fm-companion-hero { grid-template-columns:144px minmax(0,1fr);gap:22px;align-items:center;padding:16px 0;margin:0;min-width:0;text-align:left; }
  .fishfm .fm-now-layout .fm-companion-hero .fm-art { grid-column:1;grid-row:1;min-height:0;align-self:center; }
  .fishfm .fm-now-layout .fm-companion-hero .fm-art img { width:144px;height:176px; }
  .fishfm .fm-now-layout .fm-companion-hero .fm-hero-copy { grid-column:2;grid-row:1;min-width:0; }
  .fishfm .fm-now-layout .fm-companion-hero .fm-track { font-size:28px;letter-spacing:-.4px;overflow-wrap:anywhere; }
  .fishfm .fm-now-layout .fm-companion-hero .fm-artist { margin-top:6px;overflow-wrap:anywhere; }
  .fishfm .fm-now-layout .fm-companion-hero .fm-live { flex-wrap:wrap;justify-content:flex-start; }
  .fishfm .fm-now-layout .fm-companion-hero .fm-feedback-actions { justify-content:flex-start;gap:8px;margin-top:18px; }
  .fishfm .fm-now-layout .fm-companion-hero .fm-feedback-note[data-current-feedback=true] { display:none; }
  .fishfm .fm-now-layout .fm-companion-hero .fm-reply { margin:20px 0 0;max-width:none; }
  .fishfm .fm-now-layout .fm-companion-hero .fm-reply details { margin-top:8px; }
  .fishfm .fm-now-layout .fm-companion-hero .fm-character-halo { inset:0 -18%; }
  .fm-lyrics { min-width:0;border-left:1px solid var(--fm-line);padding-left:24px; }
  .fm-lyrics-heading { display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:36px;font-size:12px;color:var(--fm-muted); }
  .fm-lyric-options { display:flex;gap:6px; }
  .fm-lyric-option,.fm-lyric-return { border:0;background:transparent;color:var(--fm-muted);font:inherit;cursor:pointer;border-radius:6px;padding:5px 8px; }
  .fm-lyric-option[aria-pressed=true] { color:var(--fm-accent);background:color-mix(in srgb,var(--fm-accent) 9%,transparent); }
  .fm-lyric-option:disabled { opacity:.4;cursor:default; }
  .fm-lyrics-scroll { position:relative;height:292px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;padding:20px 8px 72px 0;box-sizing:border-box; }
  .fm-lyric-line { display:block;width:100%;padding:10px 0;border:0;text-align:left;background:transparent;color:var(--fm-muted);font:inherit;line-height:1.55;cursor:pointer;overflow-wrap:anywhere;border-radius:6px; }
  .fm-lyric-line:disabled { cursor:default;opacity:1; }
  .fm-lyric-original { display:block;font-size:20px;font-weight:500;white-space:pre-wrap; }
  .fm-lyric-line[data-active=true] .fm-lyric-original { color:var(--fm-accent);font-weight:650; }
  .fm-lyric-line:hover:not(:disabled) .fm-lyric-original { color:var(--fm-accent); }
  .fm-lyric-secondary { display:block;font-size:13px;line-height:1.7;margin-top:4px;white-space:pre-wrap;font-weight:400; }
  .fm-lyric-line[data-active=true] .fm-lyric-secondary { color:var(--fm-ink); }
  .fm-lyric-interlude { letter-spacing:5px;font-size:24px; }
  .fm-lyrics-empty { display:flex;min-height:200px;align-items:center;justify-content:center;flex-direction:column;gap:10px;text-align:center;color:var(--fm-muted);font-size:13px; }
  .fm-lyrics-plain { white-space:pre-wrap;line-height:2;color:var(--fm-muted);font-size:16px; }
  .fm-lyrics-footer { min-height:30px;display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding-top:4px; }
  .fm-lyric-hint { color:var(--fm-muted);font-size:11px; }
  .fm-lyric-return { color:var(--fm-accent);font-size:12px;padding-left:0; }
  .fm-lyrics :is(button,[tabindex]):focus-visible { outline:2px solid var(--fm-accent);outline-offset:2px; }
  @container fishfm (max-width:760px) {
    .fm-now-layout { grid-template-columns:minmax(0,1fr);gap:12px;margin-bottom:20px; }
    .fm-lyrics { border-left:0;border-top:1px solid var(--fm-line);padding:12px 0 0; }
    .fm-lyrics-scroll { height:250px;padding-top:10px; }
  }
  @container fishfm (max-width:560px) {
    .fishfm .fm-now-layout .fm-companion-hero { grid-template-columns:100px minmax(0,1fr);gap:16px;padding:12px 0; }
    .fishfm .fm-now-layout .fm-companion-hero .fm-art { padding-top:4px; }
    .fishfm .fm-now-layout .fm-companion-hero .fm-art img { width:100px;height:122px; }
    .fishfm .fm-now-layout .fm-companion-hero .fm-track { font-size:24px; }
    .fishfm .fm-now-layout .fm-companion-hero .fm-feedback-actions { margin-top:14px; }
    .fishfm .fm-now-layout .fm-companion-hero .fm-reply { margin-top:16px; }
  }
  @container fishfm (max-width:340px) {
    .fishfm .fm-now-layout .fm-companion-hero { grid-template-columns:70px minmax(0,1fr);gap:10px; }
    .fishfm .fm-now-layout .fm-companion-hero .fm-art img { width:70px;height:90px; }
    .fishfm .fm-now-layout .fm-companion-hero .fm-track { font-size:22px; }
    .fishfm .fm-now-layout .fm-companion-hero .fm-live { font-size:11px; }
    .fm-lyric-original { font-size:18px; }
  }
  @media (max-height:700px) { .fm-lyrics-scroll { height:220px; } }
  /* Proposal A + A1: refined native polish & modular draggable settings */
  .fishfm,.fm-float {
    --fm-r-sm:6px; --fm-r-md:10px; --fm-r-lg:14px;
    --fm-canvas:hsl(220 22% 96.5%); --fm-surface:hsl(0 0% 100%);
    --fm-sunken:hsl(220 22% 97.2%); --fm-hover:hsl(220 24% 94.5%);
    --fm-line:hsl(220 17% 89.5%); --fm-line-strong:hsl(220 15% 81%);
    --fm-dock-bg:color-mix(in srgb,var(--fm-surface) 92%,transparent);
    --fm-dock-shadow:0 -6px 20px hsl(222 44% 22% / .055);
    --fm-card-shadow:0 1px 2px hsl(222 44% 22% / .04),0 4px 16px hsl(222 44% 22% / .035);
    --fm-inner-rim:inset 0 1px 0 hsl(0 0% 100% / .7);
  }
  :is([data-ds-dark-theme],.dark,[data-theme=dark]) :is(.fishfm,.fm-float),
  :is(.fishfm,.fm-float)[data-theme=dark] {
    --fm-canvas:hsl(224 18% 8.5%); --fm-surface:hsl(222 15% 12.8%);
    --fm-raised:hsl(222 15% 15.2%); --fm-sunken:hsl(224 17% 10.4%);
    --fm-hover:hsl(222 14% 18.5%); --fm-line:hsl(222 13% 20.5%);
    --fm-line-strong:hsl(222 12% 30%);
    --fm-dock-bg:color-mix(in srgb,var(--fm-surface) 90%,transparent);
    --fm-dock-shadow:0 -8px 24px hsl(224 60% 2% / .32);
    --fm-card-shadow:0 1px 2px hsl(224 60% 2% / .25),0 6px 20px hsl(224 60% 2% / .18);
    --fm-inner-rim:inset 0 1px 0 hsl(220 40% 96% / .045);
  }
  .fishfm { padding:18px 24px 0; scrollbar-gutter:stable; }
  .fm-top { margin-bottom:14px; }
  .fm-brand { border-radius:var(--fm-r-md); box-shadow:var(--fm-inner-rim); }
  .fm-button { border-radius:var(--fm-r-sm); }
  .fm-card { border-radius:var(--fm-r-lg); box-shadow:var(--fm-card-shadow),var(--fm-inner-rim); }
  .fm-page-nav { gap:0 6px; margin-bottom:18px; }
  .fm-page-nav button { position:relative; padding:8px 12px 11px; border-radius:var(--fm-r-sm) var(--fm-r-sm) 0 0;
    transition:color var(--fm-fast) var(--fm-ease),background-color var(--fm-fast) var(--fm-ease); }
  .fm-page-nav button:hover { color:var(--fm-ink); background:var(--fm-hover); }
  .fm-page-nav button[aria-pressed=true] { background:transparent; border-bottom-color:transparent; }
  .fm-tab-ink { position:absolute; left:10px; right:10px; bottom:-1px; transform-origin:left; pointer-events:none;
    height:2.5px; border-radius:3px 3px 0 0; background:var(--fm-accent); }
  @container fishfm (max-width:360px) {
    .fm-page-nav { gap:0; justify-content:space-between; }
    .fm-page-nav button { padding-inline:4px; }
    .fm-tab-ink { left:3px; right:3px; }
  }
  /* Only newly visible content enters. Keep the dock, focus and form state in place. */
  .fm-wrap > [data-fm-page]:not([hidden]) {
    transition:opacity var(--fm-fast) ease-out,transform var(--fm-base) var(--fm-ease); }
  .fm-dock-track, :is(.fm-transport,.fm-float-actions) svg { transition:opacity var(--fm-fast) ease-out,transform var(--fm-fast) var(--fm-ease); }
  @starting-style {
    .fm-wrap > [data-fm-page]:not([hidden]) { opacity:.5; }
    .fishfm[data-motion=full] .fm-wrap > [data-fm-page]:not([hidden]) {
      transform:translateY(5px); }
    .fm-dock-track { opacity:.35; }
    :is(.fishfm,.fm-float)[data-motion=full] :is(.fm-transport,.fm-float-actions) svg {
      opacity:.45; transform:scale(.78); }
  }
  @media(prefers-reduced-motion:reduce) {
    .fm-tab-ink,.fm-setting-tile { transform:none!important; }
  }
  .fm-now-layout { margin:8px 0 22px; overflow:visible; }
  .fishfm .fm-now-layout .fm-companion-hero { align-items:start; overflow:visible; }
  .fishfm .fm-now-layout .fm-companion-hero .fm-art { padding-top:12px; }
  .fm-companion-hero .fm-feedback-button { border-radius:999px; padding:6px 14px;
    box-shadow:0 1px 2px hsl(222 44% 22% / .04); }
  .fishfm .fm-now-layout .fm-companion-hero .fm-reply { position:relative; z-index:4; margin-top:16px; padding:10px 14px 9px 15px;
    border-left:0; border-radius:12px;
    background:linear-gradient(135deg,color-mix(in srgb,var(--fm-accent) 5.5%,var(--fm-surface)),color-mix(in srgb,var(--fm-surface) 74%,transparent));
    box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--fm-line) 68%,transparent); }
  .fishfm .fm-now-layout .fm-companion-hero .fm-reply:has(.fm-reply-evidence[data-open=true]) { z-index:16; }
  .fishfm .fm-now-layout .fm-companion-hero .fm-reply:before { content:''; position:absolute; left:0; top:10px; bottom:10px;
    width:2.5px; border-radius:2px;
    background:linear-gradient(180deg,var(--fm-accent),color-mix(in srgb,var(--fm-accent) 22%,transparent)); }
  .fm-reply-head { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:4px; }
  .fm-companion-hero .fm-reply .fm-label { display:inline-flex; align-items:center; gap:5px; margin:0;
    font-size:11.5px; font-weight:600; letter-spacing:.02em; color:var(--fm-accent-ink); }
  .fm-companion-hero .fm-reply .fm-label svg { width:12px; height:12px; color:var(--fm-accent); }
  .fm-reply-tag { display:inline-flex; align-items:center; padding:1px 7px; border-radius:999px;
    font-size:10.5px; font-weight:500; color:var(--fm-muted);
    background:color-mix(in srgb,var(--fm-accent) 7%,var(--fm-sunken)); }
  .fishfm .fm-companion-hero .fm-reply-text { display:block; margin:0; font-size:13.5px; line-height:1.65; color:var(--fm-ink); }
  .fm-companion-hero .fm-reply .fm-reply-evidence { margin-top:6px; font-size:11.5px; color:var(--fm-muted); }
  .fm-reply-evidence-trigger { display:inline-flex; align-items:center; gap:4px; padding:1px 0; border:0; background:none;
    color:var(--fm-faint); font-size:11px; text-decoration:none; transition:color var(--fm-fast) var(--fm-ease); }
  .fm-reply-evidence-trigger:after { content:'▾'; font-size:10px; transition:transform var(--fm-fast) var(--fm-ease); }
  .fm-reply-evidence[data-open=true] .fm-reply-evidence-trigger { color:var(--fm-accent-ink); }
  .fm-reply-evidence[data-open=true] .fm-reply-evidence-trigger:after { transform:rotate(180deg); }
  .fm-reply-evidence-trigger:hover { color:var(--fm-accent-ink); }
  .fm-reply-popover { position:absolute; left:0; right:0; top:calc(100% + 6px); z-index:18;
    padding:10px 12px; border-radius:10px; background:var(--fm-raised);
    border:1px solid var(--fm-line); box-shadow:var(--fm-popup-shadow);
    animation:fm-pop-in var(--fm-fast) var(--fm-ease); }
  .fm-reply-meta { display:flex; flex-wrap:wrap; gap:5px; }
  .fm-reply-chip { display:inline-flex; align-items:center; padding:2px 8px; border-radius:999px;
    font-size:10.5px; color:var(--fm-muted); background:var(--fm-sunken);
    border:1px solid color-mix(in srgb,var(--fm-line) 75%,transparent); }
  .fm-reply-footnote { margin:7px 0 0!important; font-size:10.5px; line-height:1.45; color:var(--fm-faint); }
  .fm-lyrics { padding-left:26px; }
  .fm-lyric-option { padding:3px 10px; border-radius:999px; border:1px solid var(--fm-line);
    background:var(--fm-surface); font-size:11px; transition:all var(--fm-fast) var(--fm-ease); }
  .fm-lyric-option:hover:not(:disabled) { border-color:var(--fm-line-strong); color:var(--fm-ink); }
  .fm-lyric-option[aria-pressed=true] { border-color:color-mix(in srgb,var(--fm-accent) 45%,transparent);
    background:var(--fm-accent-soft); color:var(--fm-accent-ink); font-weight:550; }
  .fm-lyrics-scroll { padding:26px 10px 76px 0; overflow-x:hidden;
    -webkit-mask-image:linear-gradient(to bottom,transparent 0%,#000 11%,#000 84%,transparent 100%);
    mask-image:linear-gradient(to bottom,transparent 0%,#000 11%,#000 84%,transparent 100%); }
  .fm-lyric-line { padding:9px 10px; margin:0; width:100%; border-radius:var(--fm-r-md);
    transition:background-color var(--fm-fast) var(--fm-ease),opacity var(--fm-fast) var(--fm-ease); }
  .fm-lyric-line:hover:not(:disabled) { background:var(--fm-hover); }
  .fm-lyric-original { opacity:.58; transition:color var(--fm-fast) var(--fm-ease),opacity var(--fm-fast) var(--fm-ease),
    transform var(--fm-base) var(--fm-ease); }
  .fm-lyric-line[data-active=true] .fm-lyric-original { opacity:1; }
  @media(prefers-reduced-motion:no-preference) {
    .fishfm[data-motion=full] .fm-lyric-line[data-active=true] .fm-lyric-original { transform:translateX(4px); }
    .fishfm[data-motion=full] .fm-feedback-button > span { transition:transform var(--fm-base) var(--fm-spring); }
    .fishfm[data-motion=full] .fm-feedback-button[aria-pressed=true] > span { transform:scale(1.2); }
  }
  .fm-lyric-line:hover:not(:disabled) .fm-lyric-original { opacity:.95; }
  .fm-persona-card { padding:20px 22px 16px; }
  .fm-picks { gap:12px; margin:16px 0 8px; }
  .fm-pick { position:relative; padding:12px 13px; border-radius:var(--fm-r-md);
    background:var(--fm-sunken); border:1px solid color-mix(in srgb,var(--fm-line) 70%,transparent);
    align-items:center; gap:10px;
    transition:background-color var(--fm-fast) var(--fm-ease),border-color var(--fm-fast) var(--fm-ease),transform var(--fm-press) var(--fm-ease); }
  .fm-pick:hover:not(:disabled) { background:var(--fm-hover);
    border-color:color-mix(in srgb,var(--fm-accent) 42%,var(--fm-line)); transform:translateY(-1px); }
  .fm-pick-copy { padding-left:10px; gap:3px; border-left:2.5px solid color-mix(in srgb,var(--fm-accent) 32%,var(--fm-line)); }
  .fm-pick-play { display:grid; place-items:center; width:28px; height:28px; border-radius:50%;
    background:var(--fm-surface); border:1px solid var(--fm-line); color:var(--fm-muted);
    font-size:10px; opacity:.55; transition:all var(--fm-fast) var(--fm-ease); }
  .fm-pick:hover:not(:disabled) .fm-pick-play { opacity:1; background:var(--fm-accent); border-color:transparent; color:var(--fm-on-accent); }
  .fm-pool-footer .fm-button { padding:5px 12px; border-radius:var(--fm-r-sm);
    border:1px solid color-mix(in srgb,var(--fm-accent) 28%,var(--fm-line));
    background:var(--fm-accent-soft); color:var(--fm-accent-ink); }
  .fm-pool-footer .fm-button:hover:not(:disabled) { background:color-mix(in srgb,var(--fm-accent) 16%,var(--fm-surface)); }
  .fm-player-dock { padding:13px 24px; background:var(--fm-dock-bg);
    backdrop-filter:blur(12px); -webkit-backdrop-filter:blur(12px); box-shadow:var(--fm-dock-shadow); }
  .fm-player-dock .fm-transport { min-height:34px; padding:5px 13px; border-radius:var(--fm-r-md); }
  .fm-player-dock .fm-controls .fm-transport { padding-inline:3px; gap:4px; }
  .fm-player-dock .fm-transport svg { flex-shrink:0; }
  @container fishfm (max-width:320px) {
    .fm-player-dock .fm-controls { gap:4px; }
    .fm-player-dock .fm-transport svg { width:15px; }
    .fm-player-dock .fm-transport[aria-busy=true] svg { display:none; }
  }
  .fm-dock-timeline .fm-seek-tooltip { bottom:calc(50% + 10px); top:auto; box-shadow:0 4px 12px rgba(0,0,0,.18); }
  .fm-volume-slider::-webkit-slider-runnable-track { height:4px; transition:height 140ms ease; }
  .fm-volume-slider:hover::-webkit-slider-runnable-track { height:6px; }
  .fm-volume-slider:hover::-webkit-slider-thumb { margin-top:-3px; }
  .fm-discover-page .fm-discoveries-card { padding:6px 18px 14px; }
  .fm-discover-page .fm-discoveries-card>summary .fm-label::before { content:none; }
  .fm-badge[data-tone=info] { color:var(--fm-accent-ink); background:var(--fm-accent-soft);
    border-color:color-mix(in srgb,var(--fm-accent) 24%,transparent); }
  .fm-affinity-row { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center;
    gap:6px 12px; padding:10px 0; border-bottom:1px solid var(--fm-line); }
  .fm-affinity-row:last-of-type { border-bottom:0; }
  .fm-affinity-row strong { font-size:12.5px; font-weight:550; overflow-wrap:anywhere; }
  .fm-affinity-bar { grid-column:1/-1; height:4px; border-radius:99px; background:var(--fm-sunken); overflow:hidden; }
  .fm-affinity-bar>i { display:block; height:100%; border-radius:inherit;
    background:linear-gradient(90deg,color-mix(in srgb,var(--fm-accent) 65%,transparent),var(--fm-accent)); }
  .fm-danger-btn { color:var(--fm-danger); border-color:color-mix(in srgb,var(--fm-danger) 32%,var(--fm-line)); }
  .fm-danger-btn:hover:not(:disabled) { background:color-mix(in srgb,var(--fm-danger) 8%,var(--fm-surface));
    border-color:color-mix(in srgb,var(--fm-danger) 55%,var(--fm-line)); }
  .fm-stop-wrap { margin-top:12px; padding-top:12px; border-top:1px solid var(--fm-line);
    display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; }
  .fm-stop-wrap .fm-note { margin:0!important; }
  .fm-settings-page .fm-settings-body.fm-settings-modular { display:block; padding:0; }
  .fm-settings-toolbar { display:flex; align-items:center; justify-content:flex-end; gap:8px; flex-wrap:wrap;
    margin:-4px 0 12px; }
  .fm-settings-toolbar-actions { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
  .fm-settings-toolbar .fm-button { min-height:28px; padding:4px 10px; font-size:11.5px; }
  .fm-layout-menu-wrap { position:relative; }
  .fm-layout-menu-trigger[aria-expanded=true] { background:var(--fm-accent-soft); color:var(--fm-accent-ink);
    border-color:color-mix(in srgb,var(--fm-accent) 36%,var(--fm-line)); }
  .fm-layout-menu { position:absolute; top:calc(100% + 6px); right:0; z-index:12;
    min-width:196px; max-width:calc(100cqi - 32px); padding:6px; border-radius:var(--fm-r-md);
    background:var(--fm-raised); border:1px solid var(--fm-line);
    box-shadow:var(--fm-popup-shadow),var(--fm-inner-rim);
    display:grid; gap:2px; animation:fm-pop-in var(--fm-fast) var(--fm-ease) both; }
  .fm-layout-menu-item { display:flex; align-items:center; gap:8px; width:100%; padding:7px 9px;
    border:0; border-radius:6px; background:transparent; color:var(--fm-ink);
    font-size:12px; font-weight:500; text-align:left;
    transition:background-color var(--fm-fast) var(--fm-ease),color var(--fm-fast) var(--fm-ease); }
  .fm-layout-menu-item:hover { background:var(--fm-hover); }
  .fm-layout-menu-item.fm-autofill-toggle[aria-checked=true] { background:var(--fm-accent-soft); color:var(--fm-accent-ink); }
  .fm-autofill-dot { width:7px; height:7px; flex:none; border-radius:50%; background:var(--fm-line-strong);
    transition:background-color var(--fm-fast) var(--fm-ease); }
  .fm-autofill-toggle[aria-checked=true] .fm-autofill-dot { background:var(--fm-accent); }
  .fm-layout-menu-hint { margin:4px 0 0!important; padding:6px 9px 3px; border-top:1px solid var(--fm-line);
    font-size:11px; color:var(--fm-muted); line-height:1.45; }
  .fm-settings-board { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); grid-auto-flow:dense;
    align-items:start; gap:12px; overflow-anchor:none; }
  .fm-settings-board[data-auto-fill=true] { grid-auto-rows:1px; row-gap:0; column-gap:12px; }
  .fm-settings-board[data-auto-fill=true] .fm-setting-tile { align-self:start; margin-bottom:12px; }
  .fm-tile-frame { display:flex; flex-direction:column; min-width:0; }
  .fm-setting-tile { display:flex; flex-direction:column; min-width:0;
    background:var(--fm-surface); border:1px solid var(--fm-line); border-radius:var(--fm-r-lg);
    box-shadow:var(--fm-card-shadow),var(--fm-inner-rim);
    transition:border-color var(--fm-fast) var(--fm-ease),box-shadow var(--fm-fast) var(--fm-ease),opacity var(--fm-fast) var(--fm-ease); }
  .fm-setting-tile[data-size=compact]:hover { border-color:var(--fm-line-strong); }
  .fm-setting-tile[data-size=wide] { grid-column:1/-1; }
  .fm-setting-tile[data-dragging=true] { opacity:.42; transform:scale(.985); }
  .fm-setting-tile[data-drop-target=true] { outline:2px dashed var(--fm-accent); outline-offset:2px;
    background:color-mix(in srgb,var(--fm-accent-soft) 32%,var(--fm-surface)); }
  .fm-tile-head { display:flex; align-items:center; gap:8px; padding:11px 12px; min-height:48px;
    cursor:pointer; user-select:none; border-bottom:1px solid transparent; transition:border-color var(--fm-base) var(--fm-ease); }
  .fm-setting-tile:not([data-size=compact]) .fm-tile-head { border-bottom-color:var(--fm-line); }
  .fm-tile-grip { display:grid; place-items:center; width:22px; height:26px; flex:none; padding:0; border:0;
    border-radius:5px; background:transparent; color:var(--fm-faint); cursor:grab;
    transition:background var(--fm-fast) var(--fm-ease),color var(--fm-fast) var(--fm-ease); }
  .fm-tile-grip:hover { background:var(--fm-hover); color:var(--fm-ink); }
  .fm-tile-grip:active { cursor:grabbing; }
  .fm-tile-title-wrap { min-width:0; flex:1; display:flex; flex-direction:column; gap:2px; }
  .fm-tile-title-row { display:flex; align-items:center; gap:7px; flex-wrap:wrap; }
  .fm-tile-title { font-size:13.5px; font-weight:600; color:var(--fm-ink); }
  .fm-tile-pill { font-size:10.5px; font-weight:500; padding:1px 7px; border-radius:999px;
    background:var(--fm-sunken); border:1px solid var(--fm-line); color:var(--fm-muted);
    max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .fm-tile-pill[data-ok=true] { color:var(--fm-ok); background:color-mix(in srgb,var(--fm-ok) 9%,var(--fm-surface));
    border-color:color-mix(in srgb,var(--fm-ok) 24%,var(--fm-line)); }
  .fm-tile-pill[data-accent=true] { color:var(--fm-accent-ink); background:var(--fm-accent-soft);
    border-color:color-mix(in srgb,var(--fm-accent) 24%,transparent); }
  .fm-tile-sub-wrap { display:grid; grid-template-rows:1fr; opacity:1;
    transition:grid-template-rows var(--fm-base) var(--fm-ease),opacity var(--fm-fast) ease; }
  .fm-setting-tile:not([data-size=compact]) .fm-tile-sub-wrap { grid-template-rows:0fr; opacity:0; }
  .fm-tile-sub { overflow:hidden; min-height:0; font-size:11px; color:var(--fm-muted); text-overflow:ellipsis; white-space:nowrap; }
  .fm-tile-actions { display:flex; align-items:center; gap:4px; flex:none; }
  .fm-tile-btn { display:inline-flex; align-items:center; gap:4px; height:26px; padding:0 8px;
    border:1px solid var(--fm-line); border-radius:6px; background:var(--fm-sunken);
    color:var(--fm-muted); font-size:11px; font-weight:500; white-space:nowrap;
    transition:all var(--fm-fast) var(--fm-ease); }
  .fm-tile-btn:hover { background:var(--fm-hover); color:var(--fm-ink); border-color:var(--fm-line-strong); }
  .fm-tile-btn[aria-pressed=true] { background:var(--fm-accent-soft); color:var(--fm-accent-ink);
    border-color:color-mix(in srgb,var(--fm-accent) 35%,transparent); }
  .fm-setting-tile[data-size=compact] .fm-tile-widen-btn { display:none; }
  .fm-tile-quick-wrap { display:grid; grid-template-rows:1fr; opacity:1;
    transition:grid-template-rows var(--fm-base) var(--fm-ease),opacity var(--fm-fast) ease; }
  .fm-setting-tile:not([data-size=compact]) .fm-tile-quick-wrap { grid-template-rows:0fr; opacity:0; pointer-events:none; }
  .fm-tile-quick-inner { overflow:hidden; min-height:0; }
  .fm-tile-quick { display:flex; align-items:center; gap:5px; flex-wrap:wrap; padding:0 12px 11px 42px; }
  .fm-quick-chip { padding:3px 9px; border-radius:999px; border:1px solid var(--fm-line);
    background:var(--fm-sunken); color:var(--fm-muted); font-size:11px; font-weight:500;
    transition:all var(--fm-fast) var(--fm-ease); }
  .fm-quick-chip:hover:not(:disabled) { color:var(--fm-ink); border-color:var(--fm-line-strong); }
  .fm-quick-chip[aria-pressed=true] { background:var(--fm-accent-soft); color:var(--fm-accent-ink);
    border-color:color-mix(in srgb,var(--fm-accent) 42%,transparent); font-weight:600; }
  .fm-tile-collapse { display:grid; grid-template-rows:0fr; opacity:0;
    transition:grid-template-rows var(--fm-page) var(--fm-ease),opacity var(--fm-base) ease; }
  .fm-setting-tile:not([data-size=compact]) .fm-tile-collapse { grid-template-rows:1fr; opacity:1; }
  .fm-setting-tile[data-guide-reveal] :is(.fm-tile-collapse,.fm-tile-sub-wrap,.fm-tile-quick-wrap) { transition:none!important; }
  .fm-tile-collapse-inner { overflow:hidden; min-height:0; }
  .fm-tile-body { padding:12px 14px 14px; }
  .fm-tile-body>section>h2 { display:none; }
  .fm-tile-body .fm-card { border:0; box-shadow:none; padding:0; background:transparent; border-radius:0; }
  .fm-tile-body .fm-recommendation-settings { padding:0; }
  .fm-tile-body .fm-platform-details { margin-top:0; }
  .fm-tile-body .fm-row:first-child { padding-top:2px; }
  .fm-tile-body .fm-row:last-child { border-bottom:0; padding-bottom:2px; }
  .fm-tile-section { margin-top:14px; padding-top:12px; border-top:1px solid var(--fm-line); }
  .fm-tile-section-title { font-size:11.5px; font-weight:600; color:var(--fm-muted); margin-bottom:6px; letter-spacing:.02em; }
  .fm-tile-platform-pane > section > h2 { font-size:12px; font-weight:600; color:var(--fm-muted); margin:0 0 8px; }
  .fm-tile-wide-grid { display:grid; grid-template-columns:minmax(0,1fr); gap:12px; }
  .fm-setting-tile[data-size=wide] .fm-tile-wide-grid { grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:18px; align-items:start; }
  @container fishfm (max-width:640px) {
    .fm-settings-toolbar .fm-autofill-toggle { display:none; }
    .fm-settings-board { grid-template-columns:1fr; }
    .fm-settings-board[data-auto-fill=true] { grid-auto-rows:auto; row-gap:12px; }
    .fm-settings-board[data-auto-fill=true] .fm-setting-tile { grid-row-end:auto!important; margin-bottom:0; }
    .fm-setting-tile[data-size=wide] { grid-column:auto; }
    .fm-setting-tile[data-size=wide] .fm-tile-wide-grid { grid-template-columns:1fr; }
    .fm-tile-widen-btn { display:none; }
  }
  @container fishfm (max-width:560px) {
    .fm-picks { grid-template-columns:1fr; gap:10px; }
  }
  @container fishfm (max-width:760px) {
    .fm-lyrics { padding-left:0; }
  }
`;
