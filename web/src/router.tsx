import { type AnchorHTMLAttributes, useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();
const changed = () => {
  for (const listener of listeners) listener();
};

/** Something that must hear about it before the page changes, such as a recorder. */
let guard: (() => boolean) | null = null;
export const setGuard = (next: (() => boolean) | null) => {
  guard = next;
};

let here = location.href;
window.addEventListener('popstate', () => {
  if (guard && !guard()) {
    history.pushState(null, '', here);
    return;
  }
  here = location.href;
  changed();
});

export function go(to: string, replace = false) {
  if (!replace && guard && !guard()) return;
  history[replace ? 'replaceState' : 'pushState'](null, '', to);
  here = location.href;
  if (!replace) window.scrollTo(0, 0);
  changed();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const usePath = () => useSyncExternalStore(subscribe, () => location.pathname);
export const useQuery = () => new URLSearchParams(useSyncExternalStore(subscribe, () => location.search));

export function Link({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <a
      href={href}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        go(href);
      }}
      {...rest}
    />
  );
}
