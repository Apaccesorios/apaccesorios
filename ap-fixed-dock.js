(() => {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const root = document.documentElement;
  let frame = 0;
  let last = 0;
  function sync() {
    frame = 0;
    // Ignore pinch zoom and keyboards: do not pull the main menu into an edit.
    const editing = document.activeElement?.matches('input, textarea, select, [contenteditable="true"]');
    const height = root.clientHeight;
    const gutter = height - (viewport.height + viewport.offsetTop);
    const next = !editing && Math.abs(viewport.scale - 1) < .01 &&
      gutter > 1 && gutter < height * .25 ? Math.round(gutter) : 0;
    if (next === last) return;
    last = next;
    if (next) root.style.setProperty('--ap-viewport-bottom', next + 'px');
    else root.style.removeProperty('--ap-viewport-bottom');
  }
  function queue() {
    if (!frame) frame = requestAnimationFrame(sync);
  }
  viewport.addEventListener('resize', queue, {passive:true});
  viewport.addEventListener('scroll', queue, {passive:true});
  window.addEventListener('resize', queue, {passive:true});
  window.addEventListener('pageshow', queue, {passive:true});
  document.addEventListener('focusin', queue);
  document.addEventListener('focusout', queue);
  queue();
})();
