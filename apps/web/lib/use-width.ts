import { useCallback, useState } from 'react';

/** The width an element has right now, for charts that place marks by hand. 0 until it is on the page. */
export function useWidth<E extends Element>(): [(element: E | null) => (() => void) | undefined, number] {
  const [width, setWidth] = useState(0);
  const ref = useCallback((element: E | null) => {
    if (!element) return;
    const watch = new ResizeObserver(() => setWidth(Math.round(element.getBoundingClientRect().width)));
    watch.observe(element);
    return () => watch.disconnect();
  }, []);
  return [ref, width];
}
