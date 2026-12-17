<script lang="ts">
  // Small line icons drawn on a 20-unit grid.
  const P: Record<string, string> = {
    back: 'M12.5 4.5 7 10l5.5 5.5',
    chev: 'M7.5 5 12.5 10 7.5 15',
    down: 'M5 7.5 10 12.5 15 7.5',
    up: 'M10 15V5M5.5 9.5 10 5l4.5 4.5',
    dn: 'M10 5v10M5.5 10.5 10 15l4.5-4.5',
    plus: 'M10 4.5v11M4.5 10h11',
    x: 'M5.5 5.5l9 9M14.5 5.5l-9 9',
    trash: 'M4 6h12M8 6V4.5h4V6M6 6l.7 9.5h6.6L14 6',
    image: 'M3.5 4.5h13v11h-13zM3.5 13l4-4 3.5 3.5 2-2 3.5 3.5M12.5 8a1 1 0 1 0 0-.01',
    file: 'M5.5 3h6l3 3v11h-9zM11.5 3v3h3',
    book: 'M3.5 4.5h5a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 0-1.5-1.5h-5zM16.5 4.5h-5A1.5 1.5 0 0 0 10 6v10a1.5 1.5 0 0 1 1.5-1.5h5z',
    folder: 'M3 5.5h5l1.5 1.5H17v8.5H3z',
    pencil: 'M4 16l1-3.5L13 4.5l2.5 2.5-8 8zM11.5 6l2.5 2.5',
    log: 'M5 4.5h10M5 8.5h10M5 12.5h6M5 16h8',
    import: 'M10 3.5v9M6 9l4 4 4-4M4 16.5h12',
    copy: 'M7 7h9v9H7zM4 13V4h9',
    check: 'M4.5 10.5l3.5 3.5 7.5-8',
    sign: 'M3.5 14.5c2-1 3-5 4.5-5s.5 4 2 4 2-3 3.5-3 1 2 3 2M3.5 17h13',
    dots: 'M5 10h.01M10 10h.01M15 10h.01',
    zoomin: 'M8.5 3.5a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 12l4.5 4.5M8.5 6.5v4M6.5 8.5h4',
    gear: 'M15.88 8.03 L18.08 8.58 L18.08 11.42 L15.88 11.97 L15.55 12.77 L16.72 14.70 L14.70 16.72 L12.77 15.55 L11.97 15.88 L11.42 18.08 L8.58 18.08 L8.03 15.88 L7.23 15.55 L5.30 16.72 L3.28 14.70 L4.45 12.77 L4.12 11.97 L1.92 11.42 L1.92 8.58 L4.12 8.03 L4.45 7.23 L3.28 5.30 L5.30 3.28 L7.23 4.45 L8.03 4.12 L8.58 1.92 L11.42 1.92 L11.97 4.12 L12.77 4.45 L14.70 3.28 L16.72 5.30 L15.55 7.23ZM10 7.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2z',
    more: 'M3.6 10a0.9 0.9 0 1 0 1.8 0 0.9 0.9 0 1 0-1.8 0zM9.1 10a0.9 0.9 0 1 0 1.8 0 0.9 0.9 0 1 0-1.8 0zM14.6 10a0.9 0.9 0 1 0 1.8 0 0.9 0.9 0 1 0-1.8 0z',
    search: 'M8.5 3.5a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12.2 12.2l4.3 4.3',
    camera: 'M3 6.5h3.2L7.7 4.5h4.6l1.5 2H17v9.5H3zM10 8.3a2.9 2.9 0 1 0 0 5.8 2.9 2.9 0 0 0 0-5.8z',
    undo: 'M7.5 4.5 4 8l3.5 3.5M4 8h8a4 4 0 0 1 0 8H9',
    redo: 'M12.5 4.5 16 8l-3.5 3.5M16 8H8a4 4 0 0 0 0 8h3',
    print: 'M6 7.5V3.5h8v4M6 14H4v-6.5h12V14h-2M6 11.5h8v5H6z',
    share: 'M10 12.5V3.5M6.5 7 10 3.5 13.5 7M4.5 10v6.5h11V10',
    history: 'M3.5 10a6.5 6.5 0 1 0 2-4.7M3.5 3.5v3h3M10 6.5V10l2.5 1.5',
    move: 'M3 5.5h5l1.5 1.5H17v8.5H3zM8 11.5h5M11 9.5l2 2-2 2',
    newfolder: 'M3 5.5h5l1.5 1.5H17v8.5H3zM10 9v4.5M7.75 11.25h4.5',
    list: 'M4 5.5h12M4 10h12M4 14.5h12',
    save: 'M4 4h9.5L16 6.5V16H4zM7 4v4h6V4M7 16v-4.5h6V16',
    expand: 'M4 8V4h4M16 8V4h-4M4 12v4h4M16 12v4h-4',
    zoomout: 'M8.5 3.5a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 12l4.5 4.5M6.5 8.5h4',
  };
  let { name, size = 18, stroke = 1.6 }: { name: string; size?: number; stroke?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width={name === 'dots' ? 3 : stroke}
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={P[name] ?? ''} /></svg>
