import type { LogoChange, LogoReport } from '../../domain/logoImport.ts';
import { ru } from '../../i18n/ru.ts';
import controls from '../common/controls.module.css';
import { Dialog } from '../common/Dialog.tsx';
import styles from './catalogue.module.css';
import { LogoReportSection as Section } from './LogoReportSection.tsx';

interface LogoImportDialogProps {
  report: LogoReport;
  onApply: () => void;
  onClose: () => void;
}

const t = ru.logoImport;

/** Exhibition name, file path and the JPG note of one change. */
function ChangeName({ change }: { change: LogoChange }) {
  return (
    <span className={styles.reportName}>
      {change.exhibitionName}
      <span className={controls.hint}>{change.file.path}</span>
      {change.file.kind === 'jpg' && <span className={controls.hint}>{t.jpgNote}</span>}
    </span>
  );
}

/**
 * SPEC 5.12 report: shown before anything changes; «Применить» is one undo step. Logos are only
 * ever drawn as <img>, so an SVG never runs as markup.
 */
export function LogoImportDialog({ report, onApply, onClose }: LogoImportDialogProps) {
  const changes = report.additions.length + report.replacements.length;
  return (
    <Dialog
      title={t.title}
      testId="logo-import-dialog"
      wide
      onClose={onClose}
      actions={
        changes === 0 ? (
          <button type="button" className={controls.button} onClick={onClose}>
            {ru.common.close}
          </button>
        ) : (
          <>
            <button type="button" className={controls.button} onClick={onClose}>
              {ru.common.cancel}
            </button>
            <button
              type="button"
              className={[controls.button, controls.primary].join(' ')}
              onClick={onApply}
            >
              {t.apply}
            </button>
          </>
        )
      }
    >
      <div className={styles.report}>
        {changes === 0 && <p>{t.nothingMatched}</p>}
        {report.additions.length > 0 && (
          <Section title={t.additions} testId="logo-additions">
            {report.additions.map((c) => (
              <li key={c.exhibitionId} className={styles.reportItem}>
                <img
                  className={styles.imagePreview}
                  src={c.image.dataUrl}
                  alt={`${t.newLogo}: ${c.exhibitionName}`}
                />
                <ChangeName change={c} />
              </li>
            ))}
          </Section>
        )}
        {report.replacements.length > 0 && (
          <Section title={t.replacements} testId="logo-replacements">
            {report.replacements.map((c) => (
              <li key={c.exhibitionId} className={styles.reportItem}>
                <img
                  className={styles.imagePreview}
                  src={c.oldImage.dataUrl}
                  alt={`${t.oldLogo}: ${c.exhibitionName}`}
                />
                <span aria-hidden="true">→</span>
                <img
                  className={styles.imagePreview}
                  src={c.image.dataUrl}
                  alt={`${t.newLogo}: ${c.exhibitionName}`}
                />
                <ChangeName change={c} />
              </li>
            ))}
          </Section>
        )}
        {report.notFound.length > 0 && (
          <Section title={t.notFound} testId="logo-not-found">
            {report.notFound.map((f) => (
              <li key={f.path}>{f.path}</li>
            ))}
          </Section>
        )}
        {report.ambiguous.length > 0 && (
          <Section title={t.ambiguousSection} testId="logo-ambiguous">
            {report.ambiguous.map((a) => (
              <li key={a.file.path}>
                {a.file.path} — {t.ambiguous(a.exhibitionNames.join(', '))}
              </li>
            ))}
          </Section>
        )}
        {report.duplicates.length > 0 && (
          <Section title={t.duplicates} testId="logo-duplicates">
            {report.duplicates.map((d) => (
              <li key={d.exhibitionName}>
                {d.exhibitionName}: {d.files.map((f) => f.path).join(', ')}
              </li>
            ))}
            <li className={controls.hint}>{t.duplicatesHint}</li>
          </Section>
        )}
        {report.unreadable.length > 0 && (
          <Section title={t.unreadable} testId="logo-unreadable">
            {report.unreadable.map((u) => (
              <li key={u.file.path}>
                {u.file.path} — {u.error === 'tooLarge' ? t.tooLarge : t.broken}
              </li>
            ))}
          </Section>
        )}
        {report.withoutLogo.length > 0 && (
          <Section title={t.withoutLogo} testId="logo-without">
            {report.withoutLogo.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </Section>
        )}
        {report.skipped > 0 && <p className={controls.hint}>{t.skipped(report.skipped)}</p>}
      </div>
    </Dialog>
  );
}
