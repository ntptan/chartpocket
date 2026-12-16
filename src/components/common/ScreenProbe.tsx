import { useEffect, useState } from 'react';

/** TEMPORARY: on-screen layout numbers for the iPhone home-screen bottom-gap bug. Remove once fixed. */
export function ScreenProbe() {
  const [txt, setTxt] = useState('');
  useEffect(() => {
    const measure = () => {
      const probe = document.createElement('div');
      probe.style.cssText = 'position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom);top:0;bottom:0';
      document.body.appendChild(probe);
      const cs = getComputedStyle(probe);
      const fixedH = probe.getBoundingClientRect().height;
      probe.remove();
      const dvh = document.createElement('div');
      dvh.style.cssText = 'position:absolute;visibility:hidden;height:100dvh;width:1px';
      document.body.appendChild(dvh);
      const dv = dvh.getBoundingClientRect().height;
      dvh.style.height = '100lvh';
      const lv = dvh.getBoundingClientRect().height;
      dvh.remove();
      const nav = document.querySelector('nav')?.getBoundingClientRect();
      setTxt(
        `scr ${screen.width}x${screen.height} in ${innerWidth}x${innerHeight} vv ${Math.round(window.visualViewport?.height ?? 0)} ` +
          `ch ${document.documentElement.clientHeight} fix ${Math.round(fixedH)} dvh ${Math.round(dv)} lvh ${Math.round(lv)} ` +
          `sa ${parseFloat(cs.paddingTop)}/${parseFloat(cs.paddingBottom)} nav ${nav ? Math.round(nav.bottom) : '-'}`,
      );
    };
    measure();
    const t = setInterval(measure, 1500);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="pointer-events-none fixed top-1 left-1/2 z-[60] -translate-x-1/2 rounded bg-black/80 px-2 py-0.5 font-mono text-[10px] whitespace-nowrap text-white">
      {txt}
    </div>
  );
}
