import { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n/useI18n";

interface Props {
  /** True once the draft has been written to this browser. */
  saved: boolean;
  /** True when an older or unreadable draft was found and kept as a backup. */
  keptOld: boolean;
  /** True when there is anything to delete. */
  hasDraft: boolean;
  onDelete: () => void;
}

/** "Draft saved" status (polite live region), the backup notice and a Delete draft button with a confirm step. */
export function DraftBar({ saved, keptOld, hasDraft, onDelete }: Props) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState(false);
  const keepRef = useRef<HTMLButtonElement>(null);
  const deleteRef = useRef<HTMLButtonElement>(null);
  const wasConfirming = useRef(false);

  useEffect(() => {
    if (confirming) keepRef.current?.focus();
    else if (wasConfirming.current) deleteRef.current?.focus();
    wasConfirming.current = confirming;
  }, [confirming]);

  return (
    <div className="draft-bar">
      <p aria-live="polite" className="draft-status" data-testid="draft-status">
        {saved ? t("draft.saved") : ""}
      </p>
      {keptOld ? (
        <p className="draft-kept" role="note">
          {t("draft.keptOld")}
        </p>
      ) : null}
      {hasDraft ? (
        confirming ? (
          <div role="group" aria-label={t("draft.confirmGroup")} className="draft-confirm">
            <p>{t("draft.confirm")}</p>
            <button
              type="button"
              className="btn btn-small"
              onClick={() => {
                setConfirming(false);
                onDelete();
              }}
            >
              {t("draft.confirmYes")}
            </button>
            <button
              type="button"
              ref={keepRef}
              className="btn btn-small"
              onClick={() => setConfirming(false)}
            >
              {t("draft.confirmNo")}
            </button>
          </div>
        ) : (
          <button
            type="button"
            ref={deleteRef}
            className="btn btn-small"
            onClick={() => setConfirming(true)}
          >
            {t("draft.delete")}
          </button>
        )
      ) : null}
    </div>
  );
}
