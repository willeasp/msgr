import type { ReactNode } from 'react';
import AlertBanner from '../../sacred/components/AlertBanner';
import Divider from '../../sacred/components/Divider';
import { COMPUTER } from './icons';
import { DialogMessage, MacDialog } from './MacDialog';
import { MenuBar } from './MenuBar';
import { Muted } from './Muted';
import { PixelIcon } from './PixelIcon';
import { ThemeMenu } from './ThemeMenu';
import type { Bitmap } from '../../lib/pixels';
import styles from './DialogPage.module.css';

/** A page that is one dialog in the middle of the desktop: sign-in, storage, not found. */
export function DialogPage({
  menuBar,
  children,
}: {
  /** For someone signed out, unless a view under `SignedIn` gives its own. */
  menuBar?: ReactNode;
  /** The dialog. */
  children: ReactNode;
}) {
  return (
    <div className={styles.screen}>
      {menuBar ?? <MenuBar menus={<ThemeMenu />} />}
      <main className={styles.desktop}>{children}</main>
    </div>
  );
}

/** An alert's words, a line in Chicago and one of detail below it, beside its icon. */
export function Notice({
  icon,
  title,
  children,
}: {
  icon: Bitmap;
  title: string;
  children: ReactNode;
}) {
  return (
    <DialogMessage icon={icon}>
      <p className={styles.title}>{title}</p>
      <Muted>{children}</Muted>
    </DialogMessage>
  );
}

interface WelcomePageProps {
  /** The dialog's. */
  readonly title: string;
  readonly headline: ReactNode;
  readonly hint?: ReactNode;
  /** Why the last try didn't work. */
  readonly error?: string;
  /** The last one is still under way, so another waits. */
  readonly busy: boolean;
  readonly onSubmit: () => void;
  /** The fields and buttons. */
  readonly children: ReactNode;
}

/** The way in for someone signed out: a greeting over a form. */
export function WelcomePage({
  title,
  headline,
  hint,
  error,
  busy,
  onSubmit,
  children,
}: WelcomePageProps) {
  return (
    <DialogPage>
      <MacDialog title={title}>
        <div className={styles.welcome}>
          <PixelIcon bitmap={COMPUTER} scale={3} />
          <h1 className={styles.headline}>{headline}</h1>
          {hint && <Muted>{hint}</Muted>}
        </div>
        <Divider />
        <form
          className={styles.form}
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) onSubmit();
          }}
        >
          {error && (
            <div role="alert">
              <AlertBanner>{error}</AlertBanner>
            </div>
          )}
          {children}
        </form>
      </MacDialog>
    </DialogPage>
  );
}
