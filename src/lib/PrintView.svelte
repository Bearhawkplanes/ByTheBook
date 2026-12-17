<script lang="ts">
  // The checklist laid out for paper. Only shown while printing (see app.css @media print).
  import { app } from './app.svelte';
  import { mediaUrl } from './api';
  import { progress, complete, fmtTime, fmtDate, type Item } from './model';

  const o = $derived(app.printing!);
  const doc = $derived(app.doc!);
  const prog = $derived(progress(doc));
  const pdfName = (i: Item, p: Item | null) => {
    const n = app.pdfName(i, p);
    return n && doc.pdfs.length > 1 ? n : '';
  };
  const meta = (i: Item, p: Item | null) =>
    [i.qty && `×${i.qty}`, i.size, i.spec, i.page && `p.${i.page}${pdfName(i, p) ? ` (${pdfName(i, p)})` : ''}`].filter(Boolean).join('   ');
</script>

{#snippet row(i: Item, n: string, parent: Item | null)}
  <div class="r" class:main={!parent}>
    <span class="box">{o.progress && i.done ? '✓' : ''}</span>
    <span class="no">{n}</span>
    <div class="t">
      <div class="txt">{i.text || '(untitled)'}</div>
      {#if o.details && meta(i, parent)}<div class="meta">{meta(i, parent)}</div>{/if}
      {#if o.notes && i.desc}<div class="desc">{i.desc}</div>{/if}
      {#if o.pictures && i.media.some((m) => m.mime.startsWith('image/'))}
        <div class="pics">
          {#each i.media.filter((m) => m.mime.startsWith('image/')) as m (m.id)}
            <figure><img src={mediaUrl(m.id)} alt={m.name} />{#if m.cap}<figcaption>{m.cap}</figcaption>{/if}</figure>
          {/each}
        </div>
      {/if}
      {#if o.photos && o.progress && i.wp.length}
        <div class="pics">
          {#each i.wp as w (w.id)}
            <figure><img src={mediaUrl(w.id)} alt={w.name} /><figcaption>Work photo · {w.by}, {fmtTime(w.at)}</figcaption></figure>
          {/each}
        </div>
      {/if}
    </div>
    <span class="who">
      {#if o.progress && i.done}{i.by}<br /><small>{fmtTime(i.at)}</small>
      {:else}<span class="blank"></span>{/if}
    </span>
  </div>
{/snippet}

<div class="print-root">
  <header>
    <h1>{doc.name}</h1>
    <div class="sub">
      {#if o.progress}{prog.done} of {prog.total} items complete · {/if}Printed {fmtDate(Date.now())}
      {#if doc.pdfs.length}· Manual: {doc.pdfs.map((p) => p.name).join(', ')}{/if}
    </div>
    <div class="fields">
      {#each doc.mech ? ['Project', 'Serial no.', 'Technician', 'Inspector', 'Started', 'Completed'] : ['Name', 'Started', 'Completed'] as f (f)}
        <span class="fld">{f}<i></i></span>
      {/each}
    </div>
    <div class="cols"><span></span><span></span><span>Step</span><span>{o.progress ? 'Done by' : 'Initials / date'}</span></div>
  </header>

  {#each doc.sections as s, si (s.id)}
    <section>
      <h2><span>Section {si + 1}</span>{s.title || 'Untitled section'}{#if s.sign}<em>{doc.mech ? 'inspector sign-off' : 'sign-off'} required</em>{/if}</h2>
      {#each s.items as it, ii (it.id)}
        <div class="item">
          {@render row(it, `${ii + 1}`, null)}
          {#each it.steps as st, k (st.id)}{@render row(st, `${ii + 1}.${k + 1}`, it)}{/each}
          {#if s.sign}
            <div class="sign">
              {#if o.progress && it.sign}{doc.mech ? 'Inspector sign-off' : 'Signed off by'} <b>{it.sign.by}</b>, {fmtTime(it.sign.at)}{#if complete(s, it)} ✓{/if}
              {:else}{doc.mech ? 'Inspector sign-off' : 'Signed off by'} <span class="line"></span> Date <span class="line short"></span>{/if}
            </div>
          {/if}
        </div>
      {/each}
    </section>
  {/each}
</div>

<style>
  .print-root { display: none; color: #000; background: #fff; font: 10.5pt/1.35 var(--font, system-ui), sans-serif; }
  header { border-bottom: 2px solid #000; margin-bottom: 10pt; }
  h1 { font-size: 18pt; margin: 0 0 2pt; color: #000; }
  .sub { font-size: 9pt; color: #444; margin-bottom: 8pt; }
  .fields { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6pt 18pt; margin: 4pt 0 10pt; font-size: 9pt; }
  .fld { display: flex; align-items: flex-end; gap: 6pt; white-space: nowrap; }
  .fld i { flex: 1; border-bottom: 1px solid #000; height: 12pt; }
  .cols, .r { display: grid; grid-template-columns: 14pt 30pt 1fr 110pt; gap: 6pt; }
  .cols { font-size: 8pt; text-transform: uppercase; letter-spacing: 0.05em; color: #555; padding-bottom: 3pt; }
  section { margin-bottom: 12pt; }
  h2 { font-size: 12.5pt; margin: 10pt 0 4pt; padding-bottom: 2pt; border-bottom: 1px solid #000; color: #000; break-after: avoid; }
  h2 span { font-size: 8pt; text-transform: uppercase; letter-spacing: 0.06em; color: #555; margin-right: 8pt; font-weight: 600; }
  h2 em { font-style: normal; font-size: 8pt; font-weight: 600; margin-left: 8pt; border: 1px solid #000; padding: 0 4pt; border-radius: 2pt; vertical-align: 2pt; }
  .item { break-inside: avoid; border-bottom: 1px solid #ccc; padding: 3pt 0; }
  .r { padding: 2pt 0; align-items: start; }
  .r:not(.main) { padding-left: 14pt; grid-template-columns: 14pt 30pt 1fr 110pt; }
  .r.main .txt { font-weight: 700; }
  .box { width: 10pt; height: 10pt; border: 1px solid #000; display: grid; place-items: center; font-size: 9pt; line-height: 1; margin-top: 2pt; }
  .no { color: #555; font-variant-numeric: tabular-nums; }
  .meta { font-size: 9pt; color: #333; }
  .desc { font-size: 9pt; color: #333; white-space: pre-wrap; margin-top: 1pt; }
  .who { font-size: 9pt; }
  .who small { color: #555; }
  .blank { display: block; border-bottom: 1px solid #888; height: 12pt; }
  .sign { font-size: 9pt; padding: 3pt 0 2pt 50pt; }
  .line { display: inline-block; width: 140pt; border-bottom: 1px solid #000; margin: 0 8pt 0 4pt; }
  .line.short { width: 70pt; }
  .pics { display: flex; flex-wrap: wrap; gap: 6pt; margin: 4pt 0 2pt; }
  figure { margin: 0; break-inside: avoid; }
  img { max-height: 130pt; max-width: 220pt; display: block; border: 1px solid #ccc; }
  figcaption { font-size: 8pt; color: #444; max-width: 220pt; }
</style>
