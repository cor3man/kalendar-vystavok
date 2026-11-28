import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { isLayerActive } from '../../domain/layers.ts';
import { ru } from '../../i18n/ru.ts';
import { useCalendarStore } from '../../state/storeContext.ts';
import toolbar from '../toolbar/Toolbar.module.css';
import { LayersChip } from './LayersChip.tsx';
import styles from './layers.module.css';
import { LayersPanel } from './LayersPanel.tsx';

/**
 * Toolbar «Слои» (SPEC 5.2, 5.11): opens the filter popover, closed by Esc or a click outside.
 * Not disabled while read-only: like the year and format, the filter then applies to this window
 * only and is not written (approved M7).
 */
export function LayersButton() {
  const panelId = useId();
  const data = useCalendarStore((s) => s.data);
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && anchor.current?.contains(e.target) !== true) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Escape' || !open) return;
    e.preventDefault();
    e.stopPropagation();
    setOpen(false);
    button.current?.focus();
  }

  if (data === null) return null;
  const active = isLayerActive(data.settings.layers);
  return (
    <div className={styles.anchor}>
      <div ref={anchor} className={styles.anchor} onKeyDown={onKeyDown}>
        <button
          ref={button}
          type="button"
          className={active ? [toolbar.button, styles.active].join(' ') : toolbar.button}
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          onClick={() => {
            setOpen(!open);
          }}
        >
          {ru.layers.open}
        </button>
        {open && <LayersPanel id={panelId} data={data} />}
      </div>
      {active && <LayersChip data={data} />}
    </div>
  );
}
