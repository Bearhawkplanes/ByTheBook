<script lang="ts">
  // Import from text: paste an outline (or JSON), see the checklist take shape, import it.
  import { app } from './app.svelte';
  import { parseOutline, AI_PROMPT, type Warning } from './outline';
  import Icon from './Icon.svelte';

  let text = $state(localStorage.getItem('btb.importDraft') ?? '');
  let name = $state('');
  let showHelp = $state(localStorage.getItem('btb.importHelp') !== '0');
  let ta: HTMLTextAreaElement | undefined = $state();
  let parsed = $state(parseOutline(text));
  let timer: ReturnType<typeof setTimeout>;

  // Re-read the text shortly after typing stops.
  $effect(() => {
    const t = text;
    clearTimeout(timer);
    timer = setTimeout(() => { parsed = parseOutline(t, name.trim() || 'Imported checklist'); localStorage.setItem('btb.importDraft', t); }, 180);
  });
  $effect(() => { ta?.focus(); });

  const warnText: Record<Warning['kind'], string> = {
    skip: 'Left out (not part of the outline)',
    field: 'Unknown field, left out',
    note: 'Added to the note above',
    nopage: 'No page number',
  };

  function goLine(ln: number) {
    if (!ta) return;
    const lines = text.split('\n');
    const start = lines.slice(0, ln).reduce((a, l) => a + l.length + 1, 0);
    ta.focus();
    ta.setSelectionRange(start, start + (lines[ln]?.length ?? 0));
    const lh = parseFloat(getComputedStyle(ta).lineHeight) || 20;
    ta.scrollTop = Math.max(0, ln * lh - ta.clientHeight / 3);
  }

  async function copyPrompt() {
    try { await navigator.clipboard.writeText(AI_PROMPT); app.say('Instructions copied. Paste them into any AI chatbot.'); }
    catch (e) { app.fail(e); }
  }

  async function doImport(mode: 'new' | 'append') {
    const p = parseOutline(text, name.trim() || 'Imported checklist');
    if (!p.doc.sections.length) { app.say('Nothing to import yet.'); return; }
    if (mode === 'new' && !name.trim() && !text.trim().startsWith('{')) {
      const n = (await app.prompt('Name the new checklist', p.doc.name, 'Create'))?.trim();
      if (!n) return;
      p.doc.name = n;
    }
    localStorage.removeItem('btb.importDraft');
    await app.importDoc(p.doc, mode);
  }

  function key(e: KeyboardEvent) {
    if (e.key === 'Escape' && !app.ask) { e.preventDefault(); app.importOpen = false; }
  }
  const help = (v: boolean) => { showHelp = v; localStorage.setItem('btb.importHelp', v ? '1' : '0'); };
</script>

<svelte:window onkeydown={key} />

<div class="scrim">
  <div class="dlg" role="dialog" aria-modal="true" aria-label="Import from text">
    <header>
      <h2>Import from text</h2>
      <button class="btn" onclick={copyPrompt}><Icon name="copy" size={16} />Copy instructions for an AI</button>
      <button class="btn ghost" aria-label="Close" onclick={() => (app.importOpen = false)}><Icon name="x" /></button>
    </header>

    {#if showHelp}
      <div class="help">
        <div>
          <code># Section</code> <span>add <code>[sign-off]</code> for supervisor sign-off</span>
          <code>## Main item</code> <span>one task</span>
          <code>- Step</code> <span>or <code>1. Step</code></span>
          <code>&gt; note</code> <span>notes for the line above</span>
          <code>| qty: 2 | size: M8 | spec: 25 Nm | p. 14 | pdf: Engine manual</code> <span>fields after any line</span>
        </div>
        <button class="btn sm ghost" onclick={() => help(false)}>Hide</button>
      </div>
    {:else}
      <button class="showhelp" onclick={() => help(true)}>How to write it</button>
    {/if}

    <div class="cols">
      <div class="left">
        {#if !app.doc}
          <input class="input" bind:value={name} placeholder="Name of the new checklist" />
        {/if}
        <textarea bind:this={ta} bind:value={text} spellcheck="false"
          placeholder={'Paste or type the outline here.\n\n# Prep\n## Required tools\n- Torque wrench | size: 3/8 in drive\n# Assembly [sign-off]\n## Fit the cover | p. 12\n- Clean the faces\n  > No scrapers on aluminium.'}></textarea>
      </div>
      <div class="right">
        <div class="ptitle">
          <span class="label">Preview</span>
          <span class="muted">{parsed.count.sections} sections · {parsed.count.items} main items · {parsed.count.steps} steps</span>
        </div>
        <div class="prev">
          {#if parsed.warnings.length}
            <div class="warns">
              {#each parsed.warnings.slice(0, 30) as w}
                <button onclick={() => goLine(w.line)}><b>Line {w.line + 1}</b> {warnText[w.kind]}: <span>{w.text}</span></button>
              {/each}
            </div>
          {/if}
          {#each parsed.doc.sections as s}
            <button class="ps" onclick={() => goLine(parsed.lineOf.get(s) ?? 0)}>{s.title}{#if s.sign}<em>sign-off</em>{/if}</button>
            {#each s.items as it}
              <button class="pi" onclick={() => goLine(parsed.lineOf.get(it) ?? 0)}>
                <span class="t" class:check={/\(check\)/i.test(it.text)}>{it.text}</span>
                <span class="f">{[it.qty && `×${it.qty}`, it.size, it.spec, it.page && `p.${it.page}`].filter(Boolean).join('   ')}</span>
              </button>
              {#each it.steps as st}
                <button class="pt" onclick={() => goLine(parsed.lineOf.get(st) ?? 0)}>
                  <span class="t" class:check={/\(check\)/i.test(st.text)}>{st.text}</span>
                  <span class="f">{[st.qty && `×${st.qty}`, st.size, st.spec, st.page && `p.${st.page}`].filter(Boolean).join('   ')}</span>
                </button>
              {/each}
            {/each}
          {:else}
            <p class="muted">The checklist shows here as you type.</p>
          {/each}
        </div>
      </div>
    </div>

    <footer>
      <span class="muted">Everything comes in unchecked. Check each value against the manual.</span>
      {#if app.doc}
        <button class="btn" onclick={() => doImport('new')}>Make a new checklist</button>
        <button class="btn primary" onclick={() => doImport('append')} disabled={!parsed.count.sections}>Add to this checklist</button>
      {:else}
        <button class="btn primary" onclick={() => doImport('new')} disabled={!parsed.count.sections}>Create checklist</button>
      {/if}
    </footer>
  </div>
</div>

<style>
  .scrim { z-index: 80; }
  .dlg { width: min(1180px, 94vw); height: min(820px, 92vh); background: var(--paper); display: flex; flex-direction: column; overflow: hidden; }
  header { display: flex; align-items: center; gap: 10px; padding: 16px 18px 12px; }
  header h2 { font-size: 20px; margin-right: auto; }
  .help { display: flex; align-items: flex-start; gap: 10px; margin: 0 18px 10px; padding: 10px 14px; background: var(--sheet); border: 1px solid var(--rule); border-radius: var(--radius); font-size: 13px; }
  .help > div { flex: 1; display: grid; grid-template-columns: max-content 1fr; gap: 3px 14px; align-items: baseline; }
  .help span { color: var(--ink-2); }
  code { font: 12.5px var(--mono); color: var(--ink); }
  .showhelp { align-self: flex-start; margin: -4px 18px 8px; border: 0; background: none; color: var(--accent); padding: 0; font-size: 13px; }
  .cols { flex: 1; display: grid; grid-template-columns: 1fr 1fr; gap: 14px; padding: 0 18px; min-height: 0; }
  .left { display: flex; flex-direction: column; gap: 8px; min-height: 0; }
  textarea { flex: 1; resize: none; font: 13.5px/1.55 var(--mono); padding: 12px 14px; border: 1px solid var(--rule-2); border-radius: var(--radius); background: var(--sheet); }
  textarea:focus { outline: none; border-color: var(--accent); }
  .right { display: flex; flex-direction: column; min-height: 0; }
  .ptitle { display: flex; justify-content: space-between; align-items: baseline; padding: 4px 2px 8px; font-size: 12.5px; }
  .prev { flex: 1; overflow: auto; background: var(--sheet); border: 1px solid var(--rule); border-radius: var(--radius); padding: 6px 0 20px; }
  .prev button { display: flex; gap: 12px; width: 100%; text-align: left; border: 0; background: none; padding: 3px 14px; }
  .prev button:hover { background: var(--accent-tint); }
  .ps { font-weight: 700; font-family: var(--font-display); font-size: 15px; margin-top: 10px; border-bottom: 1px solid var(--rule) !important; }
  .ps em { font-style: normal; font-size: 11px; font-weight: 700; color: var(--accent); text-transform: uppercase; letter-spacing: 0.06em; align-self: center; }
  .pi { font-weight: 600; padding-left: 22px !important; }
  .pt { padding-left: 42px !important; color: var(--ink-2); }
  .t { flex: 1; }
  .t.check { background: var(--warn-tint); }
  .f { color: var(--ink-3); font-size: 12.5px; white-space: pre; font-weight: 400; }
  .warns { margin: 4px 10px 8px; border-left: 3px solid var(--warn); background: var(--warn-tint); }
  .warns button { font-size: 12.5px; color: var(--ink-2); padding: 3px 10px; display: block; }
  .warns span { color: var(--ink-3); }
  footer { display: flex; align-items: center; gap: 8px; padding: 14px 18px; }
  footer .muted { margin-right: auto; font-size: 13px; }
</style>
