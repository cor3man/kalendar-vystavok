import { EMPTY_LAYERS, layerParts, layerSummaryText } from '../../domain/layers.ts';
import type { DataFile } from '../../domain/types.ts';
import { ru } from '../../i18n/ru.ts';
import { useStoreApi } from '../../state/storeContext.ts';
import styles from './layers.module.css';

/** The active filter next to «Слои»: the PDF subtitle's text and "×" to show all (SPEC 5.2). */
export function LayersChip({ data }: { data: DataFile }) {
  const store = useStoreApi();
  const text = layerSummaryText(layerParts(data));
  return (
    <span className={styles.chip} data-testid="layers-chip">
      <span className={styles.chipText} title={text}>
        <span className={styles.visuallyHidden}>{ru.layers.activeFilter}: </span>
        {text}
      </span>
      <button
        type="button"
        className={styles.chipReset}
        aria-label={ru.layers.reset}
        title={ru.layers.showAll}
        onClick={() => {
          store.getState().setLayers(EMPTY_LAYERS);
        }}
      >
        ×
      </button>
    </span>
  );
}
