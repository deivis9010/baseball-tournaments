import { useEffect, useId, useRef, useState } from 'react';
import Form from 'react-bootstrap/Form';

import { formatInstant } from '../../dates/instant';
import type { TranslationKey } from '../../i18n/types';
import { useTranslation } from '../../i18n/use-translation';
import { ActionButton } from '../../ui/ActionButton';
import { Notice } from '../../ui/Notice';

/** Outcome of the last "Copy link": copied, or the clipboard failed and the text is selected instead. */
type CopyState = 'idle' | 'copied' | 'manual';

/** What the link is for: the invitation of a new account, or a new link for an existing one. */
export type SetupLinkKind = 'invitation' | 'reset';

interface SetupLinkTexts {
  readonly title: TranslationKey;
  readonly description: TranslationKey;
  readonly label: TranslationKey;
}

const SETUP_LINK_TEXTS: Readonly<Record<SetupLinkKind, SetupLinkTexts>> = {
  invitation: { title: 'accounts.link.title', description: 'accounts.link.description', label: 'accounts.link.label' },
  reset: {
    title: 'accounts.newLink.title',
    description: 'accounts.newLink.description',
    label: 'accounts.newLink.label',
  },
};

export interface SetupLinkPanelProps {
  /** Sets the heading, the description and the label of the box. Defaults to `invitation`. */
  kind?: SetupLinkKind;
  /** Name of the account (its display name, else its email), shown in the heading. */
  accountName: string;
  /** The full link, token included. Shown here only; never logged or stored. */
  link: string;
  /** ISO 8601 instant after which the link no longer works. */
  expiresAt: string;
  /** Removes the link from the page (the caller drops the token from its state). */
  onDone: () => void;
}

/** The clipboard of the browser, or `undefined` where it is not available (an insecure origin). */
function browserClipboard(): Pick<Clipboard, 'writeText'> | undefined {
  const clipboard: Clipboard | undefined = navigator.clipboard;
  return clipboard;
}

/**
 * A password setup link, shown once (the invitation of a new account, or a new link for an existing
 * one): a read-only box with the link, a "Copy link" button, its expiry and a warning that whoever has it can set the password. When the clipboard fails or is not
 * available, the text of the box is selected so it can be copied by hand. Each outcome is announced
 * (`role="status"`). The heading receives the focus when the panel opens and is described by the warning.
 */
export function SetupLinkPanel({ kind = 'invitation', accountName, link, expiresAt, onDone }: SetupLinkPanelProps) {
  const { t, locale } = useTranslation();
  const [copy, setCopy] = useState<CopyState>('idle');
  const id = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const texts = SETUP_LINK_TEXTS[kind];
  const titleId = `${id}-title`;
  const warningId = `${id}-warning`;
  const expiryId = `${id}-expiry`;

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  function selectByHand() {
    setCopy('manual');
    inputRef.current?.focus();
    inputRef.current?.select();
  }

  async function handleCopy() {
    const clipboard = browserClipboard();
    if (clipboard === undefined) {
      selectByHand();
      return;
    }
    try {
      await clipboard.writeText(link);
      setCopy('copied');
    } catch {
      // Denied or failed: the user copies the selected text instead. Nothing is logged (it has the token).
      selectByHand();
    }
  }

  return (
    <section aria-labelledby={titleId} className="mb-4">
      <h2 id={titleId} ref={headingRef} tabIndex={-1} className="text-break" aria-describedby={warningId}>
        {t(texts.title, { name: accountName })}
      </h2>
      <p>{t(texts.description)}</p>
      <Notice id={warningId} variant="warning">
        {t('accounts.link.warning')}
      </Notice>
      <Form.Group className="mb-3" controlId={`${id}-link`}>
        <Form.Label>{t(texts.label)}</Form.Label>
        <Form.Control
          ref={inputRef}
          readOnly
          size="lg"
          spellCheck={false}
          value={link}
          aria-describedby={expiryId}
          onFocus={(event) => {
            event.currentTarget.select();
          }}
        />
        <Form.Text id={expiryId}>{t('accounts.link.expires', { date: formatInstant(expiresAt, locale) })}</Form.Text>
      </Form.Group>
      {/* Always there, so screen readers announce each outcome of "Copy link". */}
      <div role="status">
        {copy === 'copied' ? <Notice variant="success">{t('accounts.link.copied')}</Notice> : null}
        {copy === 'manual' ? <Notice variant="warning">{t('accounts.link.copyByHand')}</Notice> : null}
      </div>
      <div className="action-stack">
        <ActionButton
          variant="primary"
          icon="copy"
          onClick={() => {
            void handleCopy();
          }}
        >
          {t('accounts.link.copy')}
        </ActionButton>
        <ActionButton icon="check" onClick={onDone}>
          {t('accounts.link.done')}
        </ActionButton>
      </div>
    </section>
  );
}
