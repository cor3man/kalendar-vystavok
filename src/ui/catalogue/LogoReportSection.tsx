import type { ReactNode } from 'react';
import styles from './catalogue.module.css';

interface LogoReportSectionProps {
  title: string;
  testId: string;
  children: ReactNode;
}

/** One titled list of the logo import report (SPEC 5.12). */
export function LogoReportSection({ title, testId, children }: LogoReportSectionProps) {
  return (
    <section className={styles.reportSection} data-testid={testId}>
      <h3 className={styles.reportTitle}>{title}</h3>
      <ul className={styles.reportList}>{children}</ul>
    </section>
  );
}
