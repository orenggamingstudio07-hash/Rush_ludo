"use client";

/* eslint-disable @next/next/no-img-element */

import { useEffect, useRef } from "react";
import { exitGame, getLaunchCloseUrl } from "@/app/lib/server-game";

export function AppFrame({ screenClassName, backdrop, children, overlay = null }) {
  return (
    <main className="viewport-shell">
      <div className={`portrait-device ${screenClassName}`}>
        {backdrop}
        <div className="screen-content-shell">{children}</div>
        {overlay}
      </div>
    </main>
  );
}

export function GameBackdrop() {
  return (
    <div
      className="screen-background-shell game-background-shell"
      aria-hidden="true"
    />
  );
}

export function ProviderOpeningScreen({ message = "Loading game..." }) {
  return (
    <AppFrame screenClassName="screen-menu screen-provider-opening">
      <section
        className="provider-opening-panel"
        aria-busy="true"
        aria-live="polite"
      >
        <img
          src="/assets/orengelogo.png"
          alt="Orenge"
          className="provider-opening-logo"
        />
        <div
          className="provider-opening-progress"
          role="progressbar"
          aria-label={message}
        >
          <span className="provider-opening-progress-fill" />
        </div>
        <p className="provider-opening-sr-only">{message}</p>
      </section>
    </AppFrame>
  );
}

export function OperatorAccessBlockedScreen({ message }) {
  const closeUrl = getLaunchCloseUrl();
  return (
    <AppFrame
      screenClassName="screen-menu screen-access-blocked"
      backdrop={<GameBackdrop />}
    >
      <section className="access-blocked-panel" role="alert">
        <strong>{message}</strong>
        {closeUrl ? (
          <button
            type="button"
            className="level-card-join-button"
            style={{ marginTop: "1rem" }}
            onClick={() => exitGame(closeUrl)}
          >
            <span>Return to Lobby</span>
          </button>
        ) : null}
      </section>
    </AppFrame>
  );
}

export function ConfirmDialog({
  isOpen,
  title,
  message,
  confirmLabel = "Yes",
  cancelLabel = "No",
  onConfirm,
  onCancel,
}) {
  const dialogRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [isOpen]);

  if (!isOpen) {
    return null;
  }

  return (
    <dialog
      ref={dialogRef}
      className="dialog-scrim confirm-dialog"
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      onClick={onCancel}
    >
      <aside
        className="dialog-card"
        onClick={(event) => event.stopPropagation()}
      >
        <strong>{title}</strong>
        <p>{message}</p>
        <div className="dialog-actions">
          <button
            type="button"
            className="dialog-button dialog-button-secondary"
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className="dialog-button dialog-button-primary"
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </aside>
    </dialog>
  );
}
