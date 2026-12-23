/**
 * Any uncaught error or rejected promise shows a small "Something broke" toast with a reload
 * button, instead of leaving players on a frozen screen. The first error is logged once.
 */
export function installErrorToast(): void {
  let shown = false;
  const show = (detail: string) => {
    console.error('[DDG] unhandled error:', detail);
    if (shown) return;
    shown = true;
    const el = document.createElement('div');
    el.id = 'error-toast';
    el.innerHTML = '<b>Oops — something broke.</b> <span>Grandma is fine, the game isn\'t.</span> <button type="button">Reload</button>';
    el.querySelector('button')!.addEventListener('click', () => location.reload());
    document.body.appendChild(el);
  };
  window.addEventListener('error', (e) => {
    if (!e.error && !e.message) return; // resource load errors etc.
    show(String(e.error?.stack ?? e.message));
  });
  window.addEventListener('unhandledrejection', (e) => show(String((e.reason as Error)?.stack ?? e.reason)));
}
