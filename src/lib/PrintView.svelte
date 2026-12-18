<script lang="ts">
  // The checklist laid out for paper (printdoc.ts). Only shown while printing or saving a PDF (see app.css @media print).
  import { app } from './app.svelte';
  import { mediaUrl } from './api';
  import { printParts } from './printdoc';

  const p = $derived(printParts(app.doc!, app.printing!, mediaUrl));
</script>

<svelte:head>{@html `<style>${p.page}\n${p.css}</style>`}</svelte:head>

<div class="print-root">{@html p.body}</div>

<style>
  .print-root { display: none; }
</style>
